import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { atoReminder, poamReminders, privacyReminder, agreementReminders, csspReminder, policyReminders, milestoneReminders, artifactReminders, ownerReminders, approvalReminder, buildDigests, renderDigest, runDue, digestTip, digestOrder, contingencyReminders, supplierReminders, scanReminders, stigReminders, ppsmReminders, incidentReminders, DEFAULT_POLICY, type PoamRow } from "../src/lib/reminder-core.ts";
import { sendMail, buildMessage, validAddress } from "../src/lib/smtp.ts";

const today = "2026-11-28";
const P = DEFAULT_POLICY;

test("authorization and POA&M reminders", () => {
  const sys = { id: 1, name: "DMA", ato_status: "ATO", ato_expiration: "2027-03-01" };
  assert.equal(atoReminder(sys, today, P)?.urgency, "Due soon");
  assert.match(atoReminder(sys, today, P)!.title, /in 93 days/);
  assert.equal(atoReminder({ ...sys, ato_expiration: "2027-12-01" }, today, P), null, "outside lead time");
  assert.equal(atoReminder({ ...sys, ato_expiration: "2026-11-01" }, today, P)?.urgency, "Overdue");
  assert.equal(atoReminder({ ...sys, ato_status: "DATO" }, today, P), null);
  const row = (o: Partial<PoamRow>): PoamRow => ({ id: 7, system_id: 1, system: "DMA", weakness: "Unsupported OS", control_id: "r4_sa-22", severity: "High", status: "Open", scheduled_completion: "2026-12-05", ...o });
  const r = poamReminders([row({}), row({ id: 8, scheduled_completion: "2026-11-20" }), row({ id: 9, scheduled_completion: "2027-02-01" }), row({ id: 10, status: "Completed", scheduled_completion: "2026-01-01" }), row({ id: 11, scheduled_completion: null })], today, P);
  assert.deepEqual(r.map((x) => [x.title.slice(0, 3), x.urgency]), [["#7 ", "Due soon"], ["#8 ", "Overdue"]]);
  assert.match(r[0].title, /#7 High SA-22: Unsupported OS \(due in 7 days\)/);
  assert.match(r[1].title, /8 days late/);
});

test("privacy, agreement and approval reminders", () => {
  const s = { id: 2, name: "ECS" };
  assert.deepEqual(privacyReminder(s, { status: "Submitted", review: "Not approved", nextReview: null, required: true, started: true })?.roles, ["PO"]);
  assert.equal(privacyReminder(s, { status: "Approved", review: "Overdue", nextReview: "2026-10-01", required: true, started: true })?.urgency, "Overdue");
  assert.equal(privacyReminder(s, { status: "Approved", review: "Current", nextReview: "2029-01-01", required: true, started: true }), null);
  const a = agreementReminders([
    { system_id: 2, system: "ECS", name: "To HR", state: "No agreement", due: null, expiration: null },
    { system_id: 2, system: "ECS", name: "To SaaS", state: "Expiring", due: "2027-01-10", expiration: "2027-01-10" },
    { system_id: 2, system: "ECS", name: "To DISA", state: "Current", due: "2027-06-01", expiration: "2029-01-01" },
  ]);
  assert.deepEqual(a.map((x) => x.urgency), ["Overdue", "Due soon"]);
  assert.match(a[0].title, /no agreement/);
  assert.match(approvalReminder({ system_id: 2, system: "ECS", name: "System Security & Privacy Plan", role: "AO", submitted_at: "2026-11-25 10:00:00" }, today).title, /waiting for AO review \(submitted 3 days ago\)/);
});

test("digests go to users by role, once per item", () => {
  const items = [
    atoReminder({ id: 1, name: "DMA", ato_status: "ATO", ato_expiration: "2027-01-01" }, today, P)!,
    ...poamReminders([{ id: 7, system_id: 1, system: "DMA", weakness: "W", control_id: null, severity: "Low", status: "Open", scheduled_completion: "2026-11-01" }], today, P),
    approvalReminder({ system_id: 2, system: "ECS", name: "SSP", role: "AO", submitted_at: today }, today),
  ];
  const roster = [
    { user_id: 1, email: "issm@example.mil", name: "Ivy ISSM", system_id: 1, role: "ISSM" },
    { user_id: 1, email: "issm@example.mil", name: "Ivy ISSM", system_id: 1, role: "SO" },
    { user_id: 2, email: "ao@example.mil", name: "Al AO", system_id: 1, role: "AO" },
    { user_id: 2, email: "ao@example.mil", name: "Al AO", system_id: 2, role: "AO" },
    { user_id: 3, email: "sca@example.mil", name: "Sue SCA", system_id: 1, role: "SCA" },
  ];
  const d = buildDigests(items, roster);
  assert.deepEqual(d.map((x) => [x.name, x.items.length]), [["Al AO", 2], ["Ivy ISSM", 2]], "SCA gets nothing; ISSM+SO not doubled");
  const m = renderDigest(d[1], { org: "Test Org", baseUrl: "https://rmf.example.mil/", today, banner: "CUI" });
  assert.equal(m.subject, "CUI // RAMP: 2 item(s) need attention, 1 overdue");
  assert.match(m.text, /== DMA ==\n {3}https:\/\/rmf\.example\.mil\/systems\/1\n\nAuthorization\n {2}\[Due soon\]/);
  assert.match(m.text, /POA&M\n {2}\[Overdue\] #7 Low: W \(27 days late\)/);
  assert.match(m.text, /https:\/\/rmf\.example\.mil\/account/);
  assert.ok(m.text.trimEnd().endsWith("CUI"));
});

test("schedule", () => {
  const mon9 = new Date(2026, 10, 30, 9, 5), mon6 = new Date(2026, 10, 30, 6, 0), tue9 = new Date(2026, 11, 1, 9, 0);
  assert.equal(runDue("Daily", 7, mon9, null), true);
  assert.equal(runDue("Daily", 7, mon9, "2026-11-30"), false, "already ran today");
  assert.equal(runDue("Daily", 7, mon6, null), false, "before the hour");
  assert.equal(runDue("Weekly", 7, mon9, "2026-11-23"), true);
  assert.equal(runDue("Weekly", 7, tue9, "2026-11-30"), false, "weekly: already ran this Monday");
  assert.equal(runDue("Weekly", 7, tue9, "2026-11-23"), true, "weekly: Monday's run was missed, so it runs Tuesday");
  const sun23 = new Date(2026, 11, 6, 23, 0), nextMon6 = new Date(2026, 11, 7, 6, 0);
  assert.equal(runDue("Weekly", 7, sun23, "2026-12-01"), false, "a catch-up run counts for its week (Sunday ends the week)");
  assert.equal(runDue("Weekly", 7, nextMon6, "2026-12-01"), false, "next Monday waits for the hour");
  assert.equal(runDue("Weekly", 7, new Date(2026, 11, 7, 7, 0), "2026-12-01"), true);
  assert.equal(runDue("Off", 7, mon9, null), false);
});

test("message format and address checks", () => {
  const msg = buildMessage("rmf@example.mil", { to: ["a@example.mil"], subject: "Héllo\r\nBcc: x@evil.test", text: "line1\nline2" });
  assert.match(msg, /^Subject: =\?UTF-8\?B\?/m);
  assert.ok(!/^Bcc:/m.test(msg), "no header injection");
  assert.equal(Buffer.from(msg.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString(), "line1\r\nline2");
  assert.ok(validAddress("first.last.civ@mail.mil"));
  assert.ok(!validAddress("a@b"));
  assert.ok(!validAddress("x@example.mil>\r\nRCPT TO:<y@evil.test"));
});

/** A scripted SMTP server: records commands and the DATA payload. */
function fakeSmtp(opts: { auth?: boolean; rejectRcpt?: boolean } = {}) {
  const log: string[] = [];
  let data = "";
  const srv = net.createServer((s) => {
    let inData = false, buf = "";
    s.write("220 fake ESMTP\r\n");
    s.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) { if (line === ".") { inData = false; s.write("250 queued\r\n"); } else data += line + "\r\n"; continue; }
        log.push(line);
        const c = line.slice(0, 4).toUpperCase();
        if (c === "EHLO") s.write(`250-fake\r\n${opts.auth ? "250-AUTH PLAIN LOGIN\r\n" : ""}250 8BITMIME\r\n`);
        else if (c === "AUTH") s.write(line.endsWith(Buffer.from("\0u\0p").toString("base64")) ? "235 ok\r\n" : "535 bad\r\n");
        else if (c === "MAIL") s.write("250 ok\r\n");
        else if (c === "RCPT") s.write(opts.rejectRcpt ? "550 no such user\r\n" : "250 ok\r\n");
        else if (c === "DATA") { inData = true; s.write("354 go\r\n"); }
        else if (c === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("502 no\r\n");
      }
    });
  });
  return new Promise<{ port: number; log: string[]; data: () => string; close: () => void }>((res) => srv.listen(0, "127.0.0.1", () => res({ port: (srv.address() as net.AddressInfo).port, log, data: () => data, close: () => srv.close() })));
}

test("SMTP conversation", async () => {
  const f = await fakeSmtp({ auth: true });
  try {
    await sendMail({ host: "127.0.0.1", port: f.port, security: "none", from: "rmf@example.mil", user: "u", pass: "p", heloName: "rmf" }, { to: ["a@example.mil", "b@example.mil"], subject: "Test", text: ".dot line\nok" });
    assert.deepEqual(f.log.map((l) => l.split(" ")[0]), ["EHLO", "AUTH", "MAIL", "RCPT", "RCPT", "DATA", "QUIT"]);
    assert.equal(f.log[2], "MAIL FROM:<rmf@example.mil>");
    assert.match(f.data(), /^From: rmf@example.mil\r\nTo: a@example.mil, b@example.mil\r\n/);
  } finally { f.close(); }
  const r = await fakeSmtp({ rejectRcpt: true });
  try {
    await assert.rejects(sendMail({ host: "127.0.0.1", port: r.port, security: "none", from: "rmf@example.mil" }, { to: ["a@example.mil"], subject: "x", text: "y" }), /550 no such user/);
  } finally { r.close(); }
  await assert.rejects(sendMail({ host: "mail.example.mil", port: 25, security: "none", from: "rmf@example.mil", user: "u", pass: "p", timeoutMs: 1 }, { to: ["a@example.mil"], subject: "x", text: "y" }));
});

test("CSSP agreement reminders", () => {
  const base = { system_id: 1, system: "DMA", provider: "DISA Global", expires: "2026-12-20" };
  const soon = csspReminder({ ...base, status: "Expiring" })!;
  assert.equal(soon.urgency, "Due soon");
  assert.match(soon.title, /CSSP agreement with DISA Global expires 2026-12-20/);
  assert.deepEqual(soon.roles, ["ISSM", "SO"]);
  assert.equal(csspReminder({ ...base, status: "Expired" })!.urgency, "Overdue");
  assert.equal(csspReminder({ ...base, status: "Current" }), null);
  assert.equal(csspReminder({ ...base, status: "None" }), null);
});

test("policy review reminders go to administrators", () => {
  const items = policyReminders([
    { id: 1, family: "ac", title: "Access Control Policy", state: "Review overdue", next: "2026-10-01" },
    { id: 2, family: "at", title: "Training Procedures", state: "Review due soon", next: "2026-12-15" },
    { id: 3, family: "au", title: "Audit Policy", state: "Current", next: "2027-06-01" },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].urgency, "Overdue");
  assert.match(items[0].title, /AC-1 Access Control Policy: review was due 2026-10-01/);
  const digests = buildDigests(items, [
    { user_id: 9, email: "admin@example.mil", name: "Admin", system_id: 0, role: "ADMIN" },
    { user_id: 8, email: "isso@example.mil", name: "ISSO", system_id: 1, role: "ISSO" },
  ]);
  assert.equal(digests.length, 1);
  const m = renderDigest(digests[0], { org: "Org", baseUrl: "https://rmf.example.mil", today: "2026-11-28" });
  assert.match(m.text, /== Organization ==\n   https:\/\/rmf\.example\.mil\/organization\n/);
  assert.match(m.text, /Policy \(2\)/);
  assert.match(m.text, /organization records you administer/);
});

test("schedule milestone reminders", () => {
  const r = milestoneReminders([
    { system_id: 1, system: "DMA", title: "Assessment plan approved", planned: "2026-11-01", state: "Late" },
    { system_id: 1, system: "DMA", title: "Package submitted to the AO", planned: "2026-12-05", state: "Due soon" },
    { system_id: 1, system: "DMA", title: "Authorization decision", planned: "2027-03-01", state: "Planned" },
  ]);
  assert.equal(r.length, 2);
  assert.equal(r[0].urgency, "Overdue");
  assert.match(r[0].title, /Assessment plan approved was planned for 2026-11-01/);
  assert.equal(r[1].path, "/systems/1/schedule");
});

test("artifact review reminders", () => {
  const r = artifactReminders([
    { system_id: 1, system: "DMA", title: "Contingency plan v2", category: "Contingency Plan", expires_at: "2026-11-01", state: "Review overdue" },
    { system_id: 1, system: "DMA", title: "Network diagram", category: "Network Diagram", expires_at: "2026-12-10", state: "Review due soon" },
    { system_id: 1, system: "DMA", title: "Scan", category: "Evidence", expires_at: null, state: "No review date" },
  ]);
  assert.equal(r.length, 2);
  assert.match(r[0].title, /Contingency Plan: Contingency plan v2 was due for review 2026-11-01/);
  assert.deepEqual(r[0].roles, ["ISSO", "ISSM"]);
});

test("owner reminders reach only the named owner", () => {
  const items = ownerReminders([
    { id: 7, system_id: 1, system: "DMA", weakness: "Patch web01", scheduled_completion: "2026-11-01", owner_id: 42, state: "Late" },
    { id: 8, system_id: 1, system: "DMA", weakness: "Later", scheduled_completion: "2027-06-01", owner_id: 42, state: "Open" },
  ]);
  assert.equal(items.length, 1);
  assert.ok(items[0].title.includes("Assigned to you: #7 Patch web01 (was due 2026-11-01)"));
  const d = buildDigests(items, [
    { user_id: 42, email: "owner@example.mil", name: "Owner", system_id: 1, role: "ISSO" },
    { user_id: 43, email: "issm@example.mil", name: "ISSM", system_id: 1, role: "ISSM" },
    { user_id: 42, email: "owner@example.mil", name: "Owner", system_id: 2, role: "ISSO" },
  ]);
  assert.deepEqual(d.map((x) => [x.user_id, x.items.length]), [[42, 1]]);
});

test("every kind of reminder is written into the email, not only counted", () => {
  // Directive, IA product and Facility reminders were once counted in the subject but left out of the body.
  const kinds = ["Directive", "IA product", "Facility", "Cryptography", "Authorization"] as const;
  const items = kinds.map((kind, i) => ({ system_id: 1, system: "DMA", kind, urgency: "Due soon" as const, title: `${kind} item ${i}`, due: null, path: "/systems/1", roles: ["ISSO"] }));
  const [d] = buildDigests(items, [{ user_id: 8, email: "isso@example.mil", name: "ISSO", system_id: 1, role: "ISSO" }]);
  const m = renderDigest(d, { org: "Org", baseUrl: "", today: "2026-11-29" });
  for (const k of kinds) assert.ok(m.text.includes(`[Due soon] ${k} item`), k);
  assert.ok(m.text.indexOf("Authorization") < m.text.indexOf("Directive item"), "ordered by KIND_ORDER");
  // A kind missing from the order still appears.
  const odd = renderDigest({ ...d, items: [{ ...items[0], kind: "Unlisted kind" as never, title: "odd one" }] }, { org: "Org", baseUrl: "", today: "2026-11-29" });
  assert.match(odd.text, /\[Due soon\] odd one/);
});

test("CAC/PIV reminders for administrators: CA expiry and lapsing CRLs, only while certificate sign-in is on", async () => {
  const { pkiReminders } = await import("../src/lib/reminder-core.ts");
  const now = new Date("2026-12-01T12:00:00Z");
  const cas = [
    { cn: "DOD ID CA-70", validTo: "2027-06-01T00:00:00Z", crlNextUpdate: "2026-12-01T08:00:00Z" },  // CRL lapsed
    { cn: "DOD ID CA-71", validTo: "2027-01-10T00:00:00Z", crlNextUpdate: "2026-12-02T06:00:00Z" },  // CA within 60 days; CRL within 24 h
    { cn: "DOD Root CA 3", validTo: "2026-11-30T00:00:00Z", crlNextUpdate: null },                  // CA expired
    { cn: "DOD ID CA-72", validTo: "2029-01-01T00:00:00Z", crlNextUpdate: "2026-12-05T00:00:00Z" },  // fine
  ];
  assert.deepEqual(pkiReminders({ enabled: false, revocationRequired: true, cas }, now), []);
  const r = pkiReminders({ enabled: true, revocationRequired: true, cas }, now);
  const want: [string, RegExp][] = [
    ["Overdue", /^The CRL for "DOD ID CA-70" passed its next update \(2026-12-01 08:00 UTC\); sign-in with its certificates fails unless OCSP answers/],
    ["Due soon", /^Trusted CA "DOD ID CA-71" expires 2027-01-10/],
    ["Due soon", /^The CRL for "DOD ID CA-71" reaches its next update 2026-12-02 06:00 UTC/],
    ["Overdue", /^Trusted CA "DOD Root CA 3" expired 2026-11-30/],
  ];
  assert.equal(r.length, want.length);
  want.forEach(([u, re], i) => { assert.equal(r[i].urgency, u); assert.match(r[i].title, re); });
  assert.ok(r.every((x) => x.system_id === 0 && x.kind === "CAC/PIV" && x.roles.join() === "ADMIN" && x.path === "/admin/settings#pki"));
  assert.equal(pkiReminders({ enabled: true, revocationRequired: false, cas }, now).length, 2, "CRLs don't matter when revocation checking is off");
});

test("a digest's tooltip lists at most ten items, then how many more", () => {
  const it = (n: number) => ({ system: "SYS", urgency: n % 2 ? "Overdue" : "Due soon", title: `Item ${n}` }) as const;
  assert.equal(digestTip([it(1), it(2)]), "SYS: [Overdue] Item 1\nSYS: [Due soon] Item 2");
  const many = digestTip(Array.from({ length: 25 }, (_, k) => it(k + 1)));
  assert.equal(many.split("\n").length, 11);
  assert.ok(many.endsWith("…and 15 more") && many.includes("Item 10\n") && !many.includes("Item 11"));
  assert.equal(digestTip([]), "");
});

test("digests are listed with the most overdue items first, then the most items, then by name", () => {
  const d = (name: string, overdue: number, soon: number) => ({ name, items: [...Array(overdue).fill({ urgency: "Overdue" }), ...Array(soon).fill({ urgency: "Due soon" })] });
  const xs = [d("Ann", 0, 5), d("Bob", 2, 0), d("Cy", 2, 1), d("Al", 0, 5), d("Di", 0, 1)];
  assert.deepEqual([...xs].sort(digestOrder).map((x) => x.name), ["Cy", "Bob", "Al", "Ann", "Di"]);
});

test("contingency plan reminders: the CP-4 test overdue or due soon, and never tested only when a plan is linked", () => {
  const s = { id: 7, name: "SYS" };
  const one = (c: Parameters<typeof contingencyReminders>[1]) => contingencyReminders(s, c).map((r) => `${r.urgency}: ${r.title} [${r.roles.join()}] ${r.path}`);
  assert.deepEqual(one({ state: "Overdue", due: "2026-10-01", plan: true }), ["Overdue: Contingency plan test (CP-4) was due 2026-10-01. [ISSM,SO] /systems/7/contingency"]);
  assert.deepEqual(one({ state: "Due soon", due: "2027-01-15", plan: false }), ["Due soon: Contingency plan test (CP-4) due 2027-01-15. Plan the exercise and who takes part. [ISSM,SO] /systems/7/contingency"]);
  assert.deepEqual(one({ state: "Never tested", due: null, plan: true }), ["Overdue: The contingency plan has never been tested (CP-4). [ISSM,SO] /systems/7/contingency"]);
  assert.deepEqual(one({ state: "Never tested", due: null, plan: false }), [], "a system with no plan linked isn't reminded");
  assert.deepEqual(one({ state: "Current", due: "2027-09-01", plan: true }), []);
});

test("supplier reminders: High and Moderate suppliers never assessed, past due or due within 30 days; Low ones never", () => {
  const s = { id: 7, name: "SYS" };
  const rows = [
    { name: "Acme", criticality: "High", due: null }, { name: "Bolt", criticality: "Moderate", due: "2026-11-30" },
    { name: "Cog", criticality: "High", due: "2027-01-07" }, { name: "Dyn", criticality: "High", due: "2027-01-08" },
    { name: "Eel", criticality: "Low", due: null }, { name: "Fox", criticality: "Low", due: "2020-01-01" },
  ];
  assert.deepEqual(supplierReminders(s, rows, "2026-12-08").map((r) => `${r.urgency} ${r.due ?? "-"}: ${r.title} [${r.roles.join()}] ${r.path}`), [
    "Overdue -: Acme (High criticality) has never been assessed (SR-6). [ISSM,SO] /systems/7/supply-chain",
    "Overdue 2026-11-30: Reassessment of Bolt (Moderate criticality, SR-6) was due 2026-11-30. [ISSM,SO] /systems/7/supply-chain",
    "Due soon 2027-01-07: Reassessment of Cog (High criticality, SR-6) due 2027-01-07. Request its current attestation. [ISSM,SO] /systems/7/supply-chain",
  ], "30 days out is due soon, 31 is not");
});

test("scan reminders: one for vulnerabilities past their remediation date and one for hosts not scanned lately", () => {
  const s = { id: 7, name: "SYS" };
  const one = (a: { overdue: number; stale: number }) => scanReminders(s, a, 30).map((r) => `${r.urgency}: ${r.title} [${r.roles.join()}] ${r.path}`);
  assert.deepEqual(one({ overdue: 0, stale: 0 }), []);
  assert.deepEqual(one({ overdue: 1, stale: 3 }), [
    "Overdue: 1 vulnerability is past the remediation date on the current scans (SI-2). Remediate, or open a POA&M item. [ISSO,ISSM] /systems/7/scans",
    "Overdue: 3 hosts have not been scanned in 30 days (RA-5). [ISSO,ISSM] /systems/7/scans",
  ]);
  assert.deepEqual(one({ overdue: 2, stale: 1 }).map((x) => x.split(" (")[0]), ["Overdue: 2 vulnerabilities are past the remediation date on the current scans", "Overdue: 1 host has not been scanned in 30 days"]);
});

test("STIG reminders: one for open CAT I findings and one for rules not reviewed", () => {
  const s = { id: 7, name: "SYS" };
  const one = (a: { cat1: number; notReviewed: number }) => stigReminders(s, a).map((r) => `${r.urgency}: ${r.title} [${r.roles.join()}] ${r.path}`);
  assert.deepEqual(one({ cat1: 0, notReviewed: 0 }), []);
  assert.deepEqual(one({ cat1: 1, notReviewed: 4 }), [
    "Overdue: 1 CAT I finding is open on the current STIG checklists. Fix, or open a POA&M item. [ISSO,ISSM] /systems/7/stigs",
    "Overdue: 4 STIG rules have not been reviewed on the current checklists. [ISSO,ISSM] /systems/7/stigs",
  ]);
  assert.deepEqual(one({ cat1: 2, notReviewed: 1 }).map((x) => x.split(" on ")[0]), ["Overdue: 2 CAT I findings are open", "Overdue: 1 STIG rule has not been reviewed"]);
});

test("PPSM reminders: CAL Red in use and unregistered ports are overdue; entries pending review are waiting", () => {
  const s = { id: 7, name: "SYS" };
  const one = (a: { red: number; undeclared: number; undeclaredHosts: number; pending: number }) => ppsmReminders(s, a).map((r) => `${r.urgency}: ${r.title} [${r.roles.join()}] ${r.path}`);
  assert.deepEqual(one({ red: 0, undeclared: 0, undeclaredHosts: 0, pending: 0 }), []);
  assert.deepEqual(one({ red: 1, undeclared: 3, undeclaredHosts: 2, pending: 1 }), [
    "Overdue: 1 port, protocol or service in use is CAL Red (CM-7). Remove, or record the mitigation and approval. [ISSO,ISSM] /systems/7/ppsm",
    "Overdue: 3 listening ports on 2 hosts not in the PPSM registry (CM-7). Register, or disable the service. [ISSO,ISSM] /systems/7/ppsm",
    "Waiting: 1 PPSM registry entry is pending review. [ISSO,ISSM] /systems/7/ppsm",
  ]);
  assert.deepEqual(one({ red: 2, undeclared: 1, undeclaredHosts: 1, pending: 2 }).map((x) => x.split(" (")[0].split(" pending")[0]),
    ["Overdue: 2 ports, protocols or services in use are CAL Red", "Overdue: 1 listening port on 1 host not in the PPSM registry", "Waiting: 2 PPSM registry entries are"]);
});

test("incident reminders: open incidents with the external report overdue or still due; reported, not required and closed ones left out", () => {
  const s = { id: 7, name: "SYS" };
  const row = (id: number, stage: string, state: string, due: string | null) => ({ id, title: `T${id}`, category: 1, stage, report: { state, due } });
  const got = incidentReminders(s, [
    row(1, "Analyzing", "Overdue", "2026-12-08T09:30:00.000Z"), row(2, "Detected", "Due", "2026-12-08T21:05:00.000Z"),
    row(3, "Contained", "Reported late", "2026-12-01T00:00:00.000Z"), row(4, "Detected", "Not required", null), row(5, "Closed", "Overdue", "2026-12-01T00:00:00.000Z"),
  ]).map((r) => `${r.urgency} ${r.due}: ${r.title} [${r.roles.join()}] ${r.path}`);
  assert.deepEqual(got, [
    'Overdue 2026-12-08: The external report on incident "T1" (CAT 1) was due 2026-12-08 09:30 UTC (IR-6). Make it and record it. [ISSM,ISSO] /systems/7/incidents/1',
    'Due soon 2026-12-08: The external report on incident "T2" (CAT 1) is due 2026-12-08 21:05 UTC (IR-6). [ISSM,ISSO] /systems/7/incidents/2',
  ]);
});

test("reminders added since the email order was set have their place: an overdue incident report comes right after authorization", () => {
  const kinds = ["POA&M", "Supplier", "STIG", "Incident", "Contingency plan", "Authorization"] as const;
  const items = kinds.map((kind) => ({ system_id: 1, system: "DMA", kind, urgency: "Overdue" as const, title: `${kind} item`, due: null, path: "/systems/1", roles: ["ISSM"] }));
  const [d] = buildDigests(items, [{ user_id: 8, email: "issm@example.mil", name: "ISSM", system_id: 1, role: "ISSM" }]);
  const m = renderDigest(d, { org: "Org", baseUrl: "", today: "2026-12-08" });
  const at = (k: string) => m.text.indexOf(`${k} item`);
  assert.deepEqual([...kinds].sort((a, b) => at(a) - at(b)), ["Authorization", "Incident", "STIG", "Supplier", "Contingency plan", "POA&M"]);
});

test("SMTP: data sent after the STARTTLS reply, before TLS, is refused (response injection)", async () => {
  const srv = net.createServer((s) => {
    s.write("220 fake ESMTP\r\n");
    let buf = "";
    s.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const c = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2);
        if (c === "EHLO") s.write("250-fake\r\n250-STARTTLS\r\n250 AUTH PLAIN\r\n");
        else if (c === "STAR") s.write("220 go ahead\r\n250-injected\r\n250 AUTH PLAIN\r\n");
      }
    });
  });
  const port = await new Promise<number>((res) => srv.listen(0, "127.0.0.1", () => res((srv.address() as net.AddressInfo).port)));
  try {
    await assert.rejects(sendMail({ host: "127.0.0.1", port, security: "starttls", from: "rmf@example.mil", user: "u", pass: "p", timeoutMs: 3000 }, { to: ["a@example.mil"], subject: "x", text: "y" }),
      /sent data after its STARTTLS reply/);
  } finally { srv.close(); }
});

test("SMTP: a server that never completes the STARTTLS handshake times out", async () => {
  const srv = net.createServer((s) => {
    s.write("220 fake ESMTP\r\n");
    let buf = "";
    s.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const c = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2);
        if (c === "EHLO") s.write("250-fake\r\n250 STARTTLS\r\n");
        else if (c === "STAR") s.write("220 go ahead\r\n");
      }
    });
  });
  const port = await new Promise<number>((res) => srv.listen(0, "127.0.0.1", () => res((srv.address() as net.AddressInfo).port)));
  try {
    await assert.rejects(sendMail({ host: "127.0.0.1", port, security: "starttls", from: "rmf@example.mil", timeoutMs: 500 }, { to: ["a@example.mil"], subject: "x", text: "y" }),
      /did not complete the TLS handshake/);
  } finally { srv.close(); }
});
