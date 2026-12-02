// FedRAMP vulnerability records: opened from a scan plugin across hosts, a connector finding or by hand, evaluated against
// the class's timeframes, reduced, accepted and closed, and reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, all } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("vulnerability records: candidates, evaluation, reduction, acceptance, disposition and reports", async () => {
  const { frVulnCandidates, openFrVuln, openAllFrVulns, saveFrVuln, frVuln, frVulns, verReports, verPicture } = await import("../../src/lib/fedramp-ver.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST fedramp ver"), u = user(), other = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
  // One scan plugin on two hosts, and one open connector vulnerability.
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 2)", sid, `sha-${sid}`).lastInsertRowid);
  for (const h of ["web1", "web2"]) {
    const hid = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name) VALUES (?,?,?,?)", imp, sid, h, h).lastInsertRowid);
    run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, cves, first_seen) VALUES (?, 99001, 'Outdated TLS library', 3, 'high', '[\"CVE-2026-11111\"]', '2026-11-01')", hid);
  }
  run("INSERT INTO integ_findings(type, fkey, title, system_id, cves, status, first_seen) VALUES ('vulnerability', ?, 'Container image CVE', ?, '[]', 'Open', '2026-11-02 08:00:00')", `k-${sid}`, sid);
  const cands = frVulnCandidates(sid);
  assert.deepEqual(cands.map((c) => [c.source, c.title, c.hosts]), [["scan", "Outdated TLS library", 2], ["finding", "Container image CVE", 1]]);
  assert.throws(() => openFrVuln(other, sid, { source: "scan", ref: "99001" }), /role/);
  const a = openFrVuln(u, sid, { source: "scan", ref: "99001" });
  assert.throws(() => openFrVuln(u, sid, { source: "scan", ref: "99001" }), /already under a record/);
  assert.equal(openAllFrVulns(u, sid), 1);
  assert.equal(frVulnCandidates(sid).length, 0);
  const m = openFrVuln(u, sid, { source: "manual", title: "Pen test: weak session timeout", detected_at: "2026-11-10T00:00:00.000Z", detection_source: "Penetration test" });
  const va = frVuln(sid, a)!;
  assert.deepEqual([va.v.detected_at, va.v.cves, va.v.detection_source], ["2026-11-01", ["CVE-2026-11111"], "Vulnerability scan"]);
  // Evaluate: internet-reachable, likely exploitable, N4; then reduce to N2; accept the manual one; close the connector one.
  const ev = { title: "Outdated TLS library on web tier", detection_source: "Vulnerability scan", evaluated_at: "2026-11-03T10:00:00.000Z", irv: 1, lev: 1, pain: 4, next_at: null, next_rating: null,
    accepted: 0, acceptance: "", disposition: "", disposed_at: null, impact: "Disruptive to several agencies", supplementary: "" };
  assert.throws(() => saveFrVuln(u, sid, a, { ...ev, irv: null }), /internet reachability/);
  saveFrVuln(u, sid, a, ev, "2026-11-04T00:00:00.000Z");
  assert.equal(frVuln(sid, a)!.st.mitigationDue, "2026-11-07T10:00:00.000Z");
  saveFrVuln(u, sid, a, { ...ev, pain: 2, next_at: "2026-12-20T00:00:00.000Z", next_rating: 1 }, "2026-11-06T00:00:00.000Z");
  const after = frVuln(sid, a)!.v;
  assert.deepEqual([after.pain, after.reductions, after.next_rating], [2, [{ at: "2026-11-06T00:00:00.000Z", rating: 2 }], 1]);
  saveFrVuln(u, sid, m, { ...ev, title: "Pen test: weak session timeout", detection_source: "Penetration test", evaluated_at: "2026-11-11T00:00:00.000Z", pain: 2, irv: 0, accepted: 1, acceptance: "Vendor limitation; compensating re-authentication." });
  const f = frVulns(sid).find(({ v }) => v.source === "finding")!.v.id;
  saveFrVuln(u, sid, f, { ...ev, title: "Container image CVE", evaluated_at: "2026-11-02T09:00:00.000Z", pain: 1, disposition: "Remediated", disposed_at: "2026-11-05T00:00:00.000Z" });
  const p = verPicture(sid);
  assert.deepEqual([p.total, p.open, p.accepted], [3, 1, 1]);
  const r = verReports(sid, "2026-11-01T00:00:00.000Z", "2026-11-30T23:59:59.999Z", "2026-12-01T00:00:00.000Z");
  assert.deepEqual(r.vdt.vulnerabilities.map((x) => x.providerTrackingId).sort(), [`VULN-${a}`, `VULN-${f}`].sort());
  assert.deepEqual(r.avi.acceptedVulnerabilities.map((x) => x.vulnerabilityDetail.providerTrackingId), [`VULN-${m}`]);
  assert.equal(r.vdt.vulnerabilities.find((x) => x.providerTrackingId === `VULN-${f}`)!.finalDisposition, "Remediated");
  assert.ok(all<{ action: string }>("SELECT action FROM audit_log WHERE system_id = ?", sid).some((x) => x.action === "Recorded a FedRAMP vulnerability evaluation"));
});

test("readiness carries FedRAMP operations for a system with a profile, and none without", async () => {
  const { readiness } = await import("../../src/lib/readiness.ts");
  const { openFrVuln } = await import("../../src/lib/fedramp-ver.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const plain = system("TEST readiness no fedramp");
  assert.equal(readiness(plain).checks.find((c: { id: string }) => c.id === "fedramp-ver")!.status, "na");
  const sid = system("TEST readiness fedramp"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "D" });
  openFrVuln(u, sid, { source: "manual", title: "Old finding", detected_at: "2026-01-05T00:00:00.000Z", detection_source: "Pen test" });
  const c = Object.fromEntries(readiness(sid).checks.map((x: { id: string; status: string; detail: string }) => [x.id, x]));
  assert.equal(c["fedramp-ver"].status, "warn", "not evaluated within 2 days at class D");
  assert.match(c["fedramp-ver"].detail, /VULN-/);
  assert.equal(c["fedramp-ocr"].status, "warn");
  assert.match(c["fedramp-cpo"].detail, /provider's name/);
});

test("FedRAMP deadlines reach the reminder digest for a system with a profile", async () => {
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { openFrVuln } = await import("../../src/lib/fedramp-ver.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST fedramp reminders"), u = user(); role(u, sid, "ISSO");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "D" });
  const vid = openFrVuln(u, sid, { source: "manual", title: "Unevaluated finding", detected_at: "2026-01-05T00:00:00.000Z", detection_source: "Pen test" });
  const mine = gatherReminders().filter((r) => r.system_id === sid && r.kind === "FedRAMP");
  assert.ok(mine.some((r) => r.urgency === "Overdue" && r.path.endsWith(`/fedramp/vulns/${vid}`) && /VER-TFR-EVU/.test(r.title)));
  assert.ok(mine.some((r) => /No Ongoing Certification Report has been sent/.test(r.title)));
  const plain = system("TEST fedramp reminders none");
  assert.equal(gatherReminders().filter((r) => r.system_id === plain && r.kind === "FedRAMP").length, 0);
});

test("vulnerability records find their POA&M item: the scan item for the plugin, the tool finding's, or an explicit link; or raise one", async () => {
  const { openFrVuln, frVulns, linkedPoam, linkFrVulnPoam, raiseFrVulnPoam, frVulnsForPoam, saveFrVuln } = await import("../../src/lib/fedramp-ver.ts");
  const { SCAN_POAM_SOURCE } = await import("../../src/lib/scan-core.ts");
  const sid = system("TEST ver poam links"), u = user(); role(u, sid, "ISSO");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Agency", fr_class: "C" });
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'b.nessus', ?, 1)", sid, `sha-poam-${sid}`).lastInsertRowid);
  const hid = Number(run("INSERT INTO scan_hosts(import_id, system_id, host_key, name) VALUES (?,?,?,?)", imp, sid, "app1", "app1").lastInsertRowid);
  run("INSERT INTO scan_findings(host_id, plugin_id, plugin_name, severity, cat, first_seen) VALUES (?, 99002, 'Weak cipher', 2, 'medium', '2026-11-01')", hid);
  const scanPoam = Number(run("INSERT INTO poam_items(system_id, weakness, source, status) VALUES (?, 'CAT II Plugin 99002: Weak cipher', ?, 'Open')", sid, SCAN_POAM_SOURCE).lastInsertRowid);
  const toolPoam = Number(run("INSERT INTO poam_items(system_id, weakness, source, status) VALUES (?, 'Tool item', 'Security tool integration', 'Risk Accepted')", sid).lastInsertRowid);
  run("INSERT INTO integ_findings(type, fkey, title, system_id, cves, status, first_seen, poam_id) VALUES ('vulnerability', ?, 'Library CVE', ?, '[]', 'Open', '2026-11-02', ?)", `k2-${sid}`, sid, toolPoam);
  const a = openFrVuln(u, sid, { source: "scan", ref: "99002" });
  const f = openFrVuln(u, sid, { source: "finding", ref: String(frVulns(sid).length ? (await import("../../src/lib/db.ts")).get<{ id: number }>("SELECT id FROM integ_findings WHERE fkey = ?", `k2-${sid}`)!.id : 0) });
  const m = openFrVuln(u, sid, { source: "manual", title: "Pen test finding", detected_at: "2026-11-10T00:00:00.000Z", detection_source: "Pen test" });
  const rec = (id: number) => frVulns(sid).find(({ v }) => v.id === id)!.v;
  assert.deepEqual([linkedPoam(sid, rec(a))?.id, linkedPoam(sid, rec(a))?.how], [scanPoam, "scan"]);
  assert.deepEqual([linkedPoam(sid, rec(f))?.id, linkedPoam(sid, rec(f))?.how], [toolPoam, "finding"]);
  assert.equal(linkedPoam(sid, rec(m)), null);
  // Raise one for the manual record: severity from its rating, due by its next deadline.
  saveFrVuln(u, sid, m, { title: "Pen test finding", detection_source: "Pen test", evaluated_at: "2026-11-11T00:00:00.000Z", irv: 1, lev: 1, pain: 4, next_at: null, next_rating: null,
    accepted: 0, acceptance: "", disposition: "", disposed_at: null, impact: "", supplementary: "" });
  const pid = raiseFrVulnPoam(u, sid, m);
  const p = (await import("../../src/lib/db.ts")).get<{ weakness: string; severity: string; scheduled_completion: string; source: string }>("SELECT weakness, severity, scheduled_completion, source FROM poam_items WHERE id = ?", pid)!;
  assert.deepEqual([p.weakness, p.severity, p.source], [`VULN-${m}: Pen test finding`, "High", "FedRAMP vulnerability record"]);
  assert.equal(p.scheduled_completion, "2026-11-15", "N4, internet-reachable and likely exploitable at class C: 4 days from evaluation");
  assert.throws(() => raiseFrVulnPoam(u, sid, m), /already has a POA&M item/);
  assert.deepEqual(frVulnsForPoam(sid, pid).map(({ v }) => v.id), [m]);
  // An explicit link wins over the scan item; a POA&M item on another system is refused; clearing falls back.
  linkFrVulnPoam(u, sid, a, toolPoam);
  assert.deepEqual([linkedPoam(sid, rec(a))?.id, linkedPoam(sid, rec(a))?.how], [toolPoam, "linked"]);
  const elsewhere = Number(run("INSERT INTO poam_items(system_id, weakness, status) VALUES (?, 'Other', 'Open')", system("TEST other system")).lastInsertRowid);
  assert.throws(() => linkFrVulnPoam(u, sid, a, elsewhere), /isn't on this system/);
  linkFrVulnPoam(u, sid, a, null);
  assert.equal(linkedPoam(sid, rec(a))?.id, scanPoam);
});
