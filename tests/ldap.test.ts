// LDAP by hand: the BER messages sign-in sends and reads, the address rule, what an entry says, and which way a sign-in goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bindRequest, searchRequest, startTlsRequest, unbindRequest, readTlv, parseMessage, tlv, int, octets, filterBytes, resultText } from "../src/lib/ldap-ber-core.ts";
import { checkLdapUrl, checkAttr, checkDn, entryProfile, entryGroups, signInRoute, userFilter, usernameOk } from "../src/lib/ldap-core.ts";

test("a simple bind is encoded as RFC 4511 says, and an empty password is refused", () => {
  // message 30 12 | id 02 01 01 | bind 60 0d | version 02 01 03 | name 04 04 "cn=a" | simple [0] 80 02 "pw"
  assert.equal(bindRequest(1, "cn=a", "pw").toString("hex"), "3012020101600d020103" + "0404636e3d61" + "80027077");
  assert.throws(() => bindRequest(1, "cn=a", ""), /password is required/);
  assert.equal(unbindRequest(5).toString("hex"), "300502010542" + "00");
  assert.equal(startTlsRequest(1).toString("hex"), "301d02010177188016" + Buffer.from("1.3.6.1.4.1.1466.20037").toString("hex"));
  assert.equal(int(128).toString("hex"), "02020080", "a leading zero keeps 128 positive");
  // Long lengths use the long form.
  const big = octets("x".repeat(300));
  assert.equal(big.subarray(0, 4).toString("hex"), "0482012c");
});

test("a search carries the base, a subtree scope and the filter as BER, never as filter text", () => {
  const f = userFilter("sAMAccountName", "jdoe)(|(cn=*");
  assert.equal(filterBytes({ eq: ["uid", "a"] }).toString("hex"), "a308" + "0403756964" + "040161");
  const req = searchRequest(3, "dc=example,dc=test", f, ["cn"]);
  const t = readTlv(req)!;
  assert.equal(t.end, req.length);
  // The tricky value travels as an octet string inside the equality match: nothing in it is parsed as filter syntax.
  assert.ok(req.includes(Buffer.from("jdoe)(|(cn=*")));
  assert.ok(req.includes(Buffer.from([0x0a, 0x01, 0x02])), "scope wholeSubtree");
});

test("answers are read whole or not at all, and entries come back with lower-case attribute names", () => {
  const entry = tlv(0x30, Buffer.concat([int(2), tlv(0x64, Buffer.concat([octets("CN=Jo Doe,OU=Staff,DC=example,DC=test"), tlv(0x30, Buffer.concat([
    tlv(0x30, Buffer.concat([octets("displayName"), tlv(0x31, octets("Jo Doe"))])),
    tlv(0x30, Buffer.concat([octets("memberOf"), tlv(0x31, Buffer.concat([octets("CN=RMF-Users,OU=Groups,DC=example,DC=test"), octets("CN=RMF\\, Admins,OU=Groups,DC=example,DC=test")]))])),
  ]))]))]));
  assert.equal(readTlv(entry.subarray(0, entry.length - 1)), null, "a partial message waits for the rest");
  const m = parseMessage(readTlv(entry)!);
  assert.equal(m.kind, "entry");
  if (m.kind !== "entry") return;
  assert.equal(m.id, 2);
  assert.deepEqual(m.entry.attrs.displayname, ["Jo Doe"]);
  assert.deepEqual(entryGroups(m.entry), ["CN=RMF-Users,OU=Groups,DC=example,DC=test", "RMF-Users", "CN=RMF\\, Admins,OU=Groups,DC=example,DC=test", "RMF, Admins"]);
  const bindFail = parseMessage(readTlv(tlv(0x30, Buffer.concat([int(1), tlv(0x61, Buffer.concat([int(49, 0x0a), octets(""), octets("80090308: AcceptSecurityContext error")]))])))!);
  assert.equal(bindFail.kind, "bind");
  if (bindFail.kind === "bind") { assert.equal(bindFail.result.code, 49); assert.match(resultText(bindFail.result), /^invalidCredentials \(80090308/); }
  assert.throws(() => readTlv(Buffer.from([0x30, 0x85, 1, 1, 1, 1, 1])), /unsupported length/);
});

test("the directory address must be encrypted, except to this machine", () => {
  assert.deepEqual(checkLdapUrl("ldaps://dc1.example.test", false), { url: "ldaps://dc1.example.test", host: "dc1.example.test", port: 636, tls: "ldaps" });
  assert.deepEqual(checkLdapUrl("ldap://dc1.example.test:3268", true), { url: "ldap://dc1.example.test:3268", host: "dc1.example.test", port: 3268, tls: "starttls" });
  assert.equal((checkLdapUrl("ldap://127.0.0.1:1389", false) as { tls: string }).tls, "none");
  for (const bad of ["ldap://dc1.example.test", "https://dc1.example.test", "ldaps://u:p@dc1.example.test", "ldaps://dc1.example.test/dc=example", "nonsense"]) assert.ok("problem" in checkLdapUrl(bad, false), bad);
  assert.ok(checkAttr("sAMAccountName") && checkAttr("uid") && !checkAttr("uid)(cn=*") && !checkAttr(""));
  assert.ok(checkDn("DC=example,DC=test") && !checkDn(" ") && !checkDn("DC=a\nDC=b"));
  assert.ok(usernameOk("jdoe") && !usernameOk("j doe") && !usernameOk("jd"));
});

test("an entry gives a name, a checked email, groups and Active Directory's disabled flag", () => {
  const p = entryProfile({ dn: "CN=x", attrs: { cn: ["Jo"], mail: ["not an email"], useraccountcontrol: ["514"] } });
  assert.deepEqual(p, { displayName: "Jo", email: null, disabled: true, groups: [] });
  assert.equal(entryProfile({ dn: "CN=x", attrs: { useraccountcontrol: ["512"], mail: ["jo@example.test"] } }).disabled, false);
  assert.equal(entryProfile({ dn: "CN=x", attrs: { mail: ["jo@example.test"] } }).email, "jo@example.test");
});

test("linked accounts sign in only through the directory; administrators and assessors keep local passwords", () => {
  const on = { enabled: true, provision: false, link: false };
  assert.equal(signInRoute({ ldap_dn: "CN=x", is_admin: 0 }, on), "ldap");
  assert.equal(signInRoute({ ldap_dn: null, is_admin: 0 }, on), "local");
  assert.equal(signInRoute({ ldap_dn: null, is_admin: 0 }, { ...on, link: true }), "ldap");
  assert.equal(signInRoute({ ldap_dn: null, is_admin: 1 }, { ...on, link: true }), "local");
  assert.equal(signInRoute({ ldap_dn: null, is_admin: 0, external_org: "C3PAO" }, { ...on, link: true }), "local");
  assert.equal(signInRoute(undefined, on), "unknown");
  assert.equal(signInRoute(undefined, { ...on, provision: true }), "ldap");
  assert.equal(signInRoute({ ldap_dn: "CN=x", is_admin: 0 }, { enabled: false, provision: true, link: true }), "local", "off: the local check, which a linked account's random password never passes");
});
