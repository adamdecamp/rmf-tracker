// Directory sign-in against a stand-in LDAP server on this machine: who goes to the directory and who doesn't, binding as
// the person, creating and linking accounts, groups to roles, a reused login name, lockout, and the account check.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { all, get, run, setSetting } from "../../src/lib/db.ts";
import { hashPassword } from "../../src/lib/auth.ts";
import { passwordSignIn, syncLinkedAccounts } from "../../src/lib/ldap.ts";
import { readTlv, tlv, int, octets, type Tlv } from "../../src/lib/ldap-ber-core.ts";
import { system, user } from "./fixtures.ts";

const kids = (b: Buffer) => { const out: Tlv[] = []; for (let at = 0; at < b.length;) { const t = readTlv(b, at)!; out.push(t); at = t.end; } return out; };
const str = (t: Tlv) => t.value.toString("utf8");
type Person = { dn: string; login: string; password: string; attrs: Record<string, string[]> };
const BASE = "DC=example,DC=test", SVC = "CN=svc-ramp,OU=Service,DC=example,DC=test";
const people: Person[] = [
  { dn: `CN=Jo Doe,OU=Staff,${BASE}`, login: "jdoe", password: "jo-directory-pass", attrs: { displayName: ["Jo Doe"], mail: ["jdoe@example.test"], memberOf: [`CN=RMF-LDT-ISSO,OU=Groups,${BASE}`] } },
  { dn: `CN=Off User,OU=Staff,${BASE}`, login: "offuser", password: "off-pass", attrs: { userAccountControl: ["514"] } },
  { dn: `CN=Twin A,OU=Staff,${BASE}`, login: "twin", password: "a", attrs: {} },
  { dn: `CN=Twin B,OU=Staff,${BASE}`, login: "twin", password: "b", attrs: {} },
  { dn: `CN=Kim Local,OU=Staff,${BASE}`, login: "kimlocal", password: "kim-directory-pass", attrs: { displayName: ["Kim Local"], mail: ["kim@example.test"] } },
];
const binds: string[] = [];
const msg = (id: number, op: Buffer) => tlv(0x30, Buffer.concat([int(id), op]));
const result = (tag: number, code: number) => tlv(tag, Buffer.concat([int(code, 0x0a), octets(""), octets("")]));
const srv = net.createServer((sock) => {
  let buf = Buffer.alloc(0), bound = "";
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    for (let t = readTlv(buf); t; t = readTlv(buf)) {
      buf = buf.subarray(t.end);
      const [idT, op] = kids(t.value), id = idT.value.readUIntBE(0, idT.value.length);
      if (op.tag === 0x60) {
        const [, name, pw] = kids(op.value), dn = str(name), password = str(pw);
        binds.push(dn);
        const ok = (dn === SVC && password === "svc-pass") || people.some((p) => p.dn === dn && p.password === password && password !== "");
        if (ok) bound = dn;
        sock.write(msg(id, result(0x61, ok ? 0 : 49)));
      } else if (op.tag === 0x63) {
        if (bound !== SVC) { sock.write(msg(id, result(0x65, 50))); continue; }
        const parts = kids(op.value), filter = parts[6];
        const eqs = kids(filter.value).map((f) => kids(f.value).map(str));
        const login = eqs.find(([a]) => a === "sAMAccountName")?.[1];
        for (const p of people.filter((x) => x.login === login))
          sock.write(msg(id, tlv(0x64, Buffer.concat([octets(p.dn), tlv(0x30, Buffer.concat(Object.entries(p.attrs).map(([k, v]) => tlv(0x30, Buffer.concat([octets(k), tlv(0x31, Buffer.concat(v.map((x) => octets(x))))])))))]))));
        sock.write(msg(id, result(0x65, 0)));
      } else if (op.tag === 0x42) sock.end();
    }
  });
  sock.on("error", () => {});
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
after(() => srv.close());
const port = (srv.address() as { port: number }).port;

const sys = system("LDAP Test System");
run("UPDATE systems SET acronym = 'LDT' WHERE id = ?", sys);
const turnOn = () => {
  process.env.RMF_LDAP_BIND_PASSWORD = "svc-pass";
  for (const [k, v] of Object.entries({ ldap_enabled: "1", ldap_url: `ldap://127.0.0.1:${port}`, ldap_starttls: "0", ldap_bind_dn: SVC, ldap_base_dn: BASE, ldap_user_attr: "sAMAccountName", ldap_provision: "1", ldap_link: "1", ldap_group_map: "RMF-LDT-ISSO = ISSO @ LDT", ldap_require_group: "0" }))
    setSetting(k, v);
};

test("while directory sign-in is off, nothing goes to the directory", async () => {
  const r = await passwordSignIn("jdoe", "jo-directory-pass");
  assert.equal(r.user, undefined);
  assert.equal(binds.length, 0);
});

test("a new person signs in with their directory password and gets an account and the roles their groups map to", async () => {
  turnOn();
  const bad = await passwordSignIn("jdoe", "wrong");
  assert.equal(bad.error, "Invalid username or password.");
  assert.equal(get("SELECT 1 AS x FROM users WHERE username = 'jdoe'"), undefined, "no account until the directory accepts the password");
  const r = await passwordSignIn("jdoe", "jo-directory-pass");
  assert.equal(r.via, "ldap");
  const u = get<{ id: number; display_name: string; email: string; ldap_dn: string; password_hash: string }>("SELECT * FROM users WHERE username = 'jdoe'")!;
  assert.equal(r.user!.id, u.id);
  assert.equal(u.display_name, "Jo Doe"); assert.equal(u.email, "jdoe@example.test"); assert.equal(u.ldap_dn, people[0].dn);
  assert.deepEqual(all("SELECT role, source FROM system_roles WHERE user_id = ? AND system_id = ?", u.id, sys).map((x) => ({ ...x })), [{ role: "ISSO", source: "ldap" }]);
  assert.ok(binds.includes(SVC) && binds.includes(people[0].dn), "bound as the service account, then as the person");
  // An empty password never reaches the directory as an anonymous bind.
  const before = binds.length;
  assert.equal((await passwordSignIn("jdoe", "")).error, "Invalid username or password.");
  assert.equal(binds.length, before);
});

test("groups the person left take away the roles they gave, but not roles given by hand", async () => {
  const id = get<{ id: number }>("SELECT id FROM users WHERE username = 'jdoe'")!.id;
  run("INSERT INTO system_roles(system_id, user_id, role) VALUES (?, ?, 'SO')", sys, id);
  people[0].attrs.memberOf = [];
  setSetting("ldap_group_map", "RMF-LDT-ISSO = ISSO @ LDT\nRMF-Users = signin");
  await passwordSignIn("jdoe", "jo-directory-pass");
  assert.deepEqual(all("SELECT role FROM system_roles WHERE user_id = ? ORDER BY role", id).map((x) => x.role), ["SO"]);
  setSetting("ldap_require_group", "1");
  assert.match((await passwordSignIn("jdoe", "jo-directory-pass")).error!, /None of your directory groups/);
  setSetting("ldap_require_group", "0");
  people[0].attrs.memberOf = [`CN=RMF-LDT-ISSO,OU=Groups,${BASE}`];
});

test("an existing staff account is linked on its first directory sign-in, and its local password stops working", async () => {
  const kim = user({ name: "kimlocal" });
  run("UPDATE users SET username = 'kimlocal', email = 'someone.else@example.test', password_hash = ? WHERE id = ?", hashPassword("kim-local-password-long"), kim.id);
  assert.equal((await passwordSignIn("kimlocal", "kim-local-password-long")).user, undefined);
  // The same login name alone doesn't make the directory entry this account's person: the emails must match too.
  assert.match((await passwordSignIn("kimlocal", "kim-directory-pass")).error!, /email doesn't match/);
  assert.equal(get<{ ldap_dn: string | null }>("SELECT ldap_dn FROM users WHERE id = ?", kim.id)!.ldap_dn, null);
  run("UPDATE users SET email = NULL WHERE id = ?", kim.id);
  assert.match((await passwordSignIn("kimlocal", "kim-directory-pass")).error!, /email doesn't match/, "no email on the account: not linked");
  run("UPDATE users SET email = 'Kim@Example.test' WHERE id = ?", kim.id);
  const r = await passwordSignIn("kimlocal", "kim-directory-pass");
  assert.equal(r.user!.id, kim.id);
  assert.equal(get<{ ldap_dn: string }>("SELECT ldap_dn FROM users WHERE id = ?", kim.id)!.ldap_dn, people[4].dn);
  assert.equal(all("SELECT 1 FROM audit_log WHERE action = 'Account linked to the directory' AND user_id = ?", kim.id).length, 1);
});

test("administrators keep their local password and never touch the directory", async () => {
  const a = user({ admin: true });
  run("UPDATE users SET username = 'ldapadmin', password_hash = ? WHERE id = ?", hashPassword("admin-local-password"), a.id);
  const before = binds.length;
  const r = await passwordSignIn("ldapadmin", "admin-local-password");
  assert.equal(r.user!.id, a.id); assert.equal(r.via, "password");
  assert.equal(binds.length, before);
});

test("disabled directory accounts, ambiguous names and a reused login name are refused", async () => {
  assert.match((await passwordSignIn("offuser", "off-pass")).error!, /disabled in the directory/);
  assert.match((await passwordSignIn("twin", "a")).error!, /directory could not check your sign-in/);
  assert.ok(all<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Directory sign-in failed'").some((x) => /More than one directory entry/.test(x.details)));
  // jdoe's login name now belongs to a different entry: the account stays with the entry it was linked to.
  const old = people[0].dn;
  people[0].dn = `CN=Someone Else,OU=Staff,${BASE}`;
  assert.match((await passwordSignIn("jdoe", "jo-directory-pass")).error!, /directory entry has changed/);
  // Without the right password a stranger learns nothing about the link.
  assert.equal((await passwordSignIn("jdoe", "a-guess")).error, "Invalid username or password.");
  people[0].dn = old;
  run("UPDATE users SET failed_logins = 0 WHERE username = 'jdoe'");
});

test("wrong directory passwords count toward the lockout", async () => {
  for (let i = 0; i < 5; i++) await passwordSignIn("kimlocal", "nope");
  assert.match((await passwordSignIn("kimlocal", "kim-directory-pass")).error!, /locked/);
  // A try while locked must not lift the lock: the next right password is still refused until the time is up.
  assert.match((await passwordSignIn("kimlocal", "kim-directory-pass")).error!, /locked/);
  run("UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE username = 'kimlocal'");
});

test("the account check disables linked accounts whose entry is gone or disabled, and ends their sessions", async () => {
  const kim = get<{ id: number }>("SELECT id FROM users WHERE username = 'kimlocal'")!.id;
  run("INSERT INTO sessions(token_hash, user_id, expires_at, last_seen_at) VALUES ('ldap-test-hash', ?, '2999-01-01', '2026-01-01')", kim);
  people[4].attrs.userAccountControl = ["514"];
  const r = await syncLinkedAccounts(null);
  assert.ok(r.checked >= 2);
  assert.deepEqual(r.disabled, ["kimlocal (disabled in the directory)"]);
  const k = get<{ active: number; disabled_reason: string }>("SELECT active, disabled_reason FROM users WHERE id = ?", kim)!;
  assert.equal(k.active, 0); assert.equal(k.disabled_reason, "Directory: disabled in the directory");
  assert.equal(get("SELECT 1 AS x FROM sessions WHERE user_id = ?", kim), undefined);
  assert.equal(get<{ active: number }>("SELECT active FROM users WHERE username = 'jdoe'")!.active, 1);
});

test("the service account's password must be right", async () => {
  process.env.RMF_LDAP_BIND_PASSWORD = "wrong";
  await assert.rejects(syncLinkedAccounts(null), /service account/);
  process.env.RMF_LDAP_BIND_PASSWORD = "svc-pass";
});
