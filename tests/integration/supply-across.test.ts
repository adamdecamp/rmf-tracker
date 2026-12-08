// Supply chain across systems: the systems the user can see, each with the counts its Supply chain tab shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("supply chain across systems: visibility, disposed systems, and the same counts as each system's tab", async () => {
  const { scrmAcross, scrmPicture } = await import("../../src/lib/scrm.ts");
  const banned = system("TEST sx banned"), vulns = system("TEST sx vulns"), clean = system("TEST sx clean"), empty = system("TEST sx empty"), hidden = system("TEST sx hidden"), gone = system("TEST sx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const comp = (sid: number, name: string, vendor: string, kind = "Software") => Number(run("INSERT INTO components(system_id, name, vendor, kind) VALUES (?,?,?,?)", sid, name, vendor, kind).lastInsertRowid);
  const doc = (sid: number, component: number | null) => Number(run("INSERT INTO sbom_documents(system_id, component_id, filename, sha256, format, subject) VALUES (?, ?, 'b.json', ?, 'CycloneDX', 'TEST app')", sid, component, `x${sid}-${component}`).lastInsertRowid);
  const supplier = (sid: number, name: string, crit: string, last: string | null) => run("INSERT INTO suppliers(system_id, name, criticality, last_assessed) VALUES (?,?,?,?)", sid, name, crit, last);

  // Prohibited: a camera from the inventory, a package supplier in an SBOM, and a supplier in the register.
  comp(banned, "TEST camera", "Hikvision", "Hardware");
  const app = comp(banned, "TEST app", "Acme");
  const d = doc(banned, app);
  run("INSERT INTO sbom_packages(sbom_id, name, version, supplier) VALUES (?, 'TEST lib', '1.0', 'Kaspersky Lab')", d);
  run("INSERT INTO sbom_packages(sbom_id, name, version, supplier) VALUES (?, 'TEST ok', '1.0', 'Acme')", d);
  supplier(banned, "ZTE Corporation", "Low", "2026-01-01");
  supplier(banned, "Acme", "High", "2020-01-01");
  // Vulnerabilities: one critical off the POA&M, one high on it, one closed; software with and without an SBOM.
  const svc = comp(vulns, "TEST service", "Beta"), d2 = doc(vulns, svc);
  comp(vulns, "TEST other", "beta ");
  run("INSERT INTO sbom_vulns(sbom_id, vuln_id, severity, state) VALUES (?, 'CVE-1', 'critical', 'exploitable')", d2);
  const poam = Number(run("INSERT INTO poam_items(system_id, weakness, status) VALUES (?, 'TEST CVE-2', 'Open')", vulns).lastInsertRowid);
  run("INSERT INTO sbom_vulns(sbom_id, vuln_id, severity, state, poam_id) VALUES (?, 'CVE-2', 'high', 'in_triage', ?)", d2, poam);
  run("INSERT INTO sbom_vulns(sbom_id, vuln_id, severity, state) VALUES (?, 'CVE-3', 'high', 'resolved')", d2);
  comp(clean, "TEST tool", "Gamma");
  supplier(clean, "gamma", "Moderate", new Date().toISOString().slice(0, 10));
  comp(gone, "TEST gone", "Huawei");

  const viewer = user({ name: "sx-view" }), admin = user({ name: "sx-admin", admin: true });
  for (const s of [banned, vulns, clean, empty]) role(viewer, s, "ISSO");
  const mine = scrmAcross(viewer).filter((x) => x.s.name.startsWith("TEST sx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST sx banned", "TEST sx vulns", "TEST sx clean", "TEST sx empty"], "prohibited, then untracked severe, then the rest by name; hidden and disposed left out");
  for (const { s, sum } of mine) {
    const p = scrmPicture(s.id);
    assert.deepEqual(sum, {
      prohibited: p.prohibited.length, sboms: p.docs.length, openVulns: p.openVulns, openSevere: p.openSevere, openSevereUntracked: p.openSevereUntracked,
      softwareWithoutSbom: p.softwareWithoutSbom.length, suppliers: p.suppliers.length, suppliersOverdue: p.suppliersOverdue, vendorsNotInRegister: p.vendorsNotInRegister.length,
    }, s.name);
  }
  const by = (id: number) => mine.find((x) => x.s.id === id)!.sum;
  assert.deepEqual([by(banned).prohibited, by(banned).suppliersOverdue], [3, 1]);
  assert.deepEqual([by(vulns).openVulns, by(vulns).openSevere, by(vulns).openSevereUntracked, by(vulns).softwareWithoutSbom], [2, 2, 1, 1]);

  const every = scrmAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
});

test("supplier reminders are gathered for live systems, skip systems with an SR-6 review, and stop while the module is off", async () => {
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const a = system("TEST spr a"), b = system("TEST spr b"), gone = system("TEST spr gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const supplier = (sid: number, name: string, crit: string, last: string | null) => run("INSERT INTO suppliers(system_id, name, criticality, last_assessed) VALUES (?,?,?,?)", sid, name, crit, last);
  supplier(a, "TEST never", "High", null);
  supplier(a, "TEST late", "Moderate", day(-800)); // 24 months for Moderate
  supplier(a, "TEST fresh", "High", day(-30));
  supplier(a, "TEST low", "Low", null);
  supplier(b, "TEST soon", "High", day(-350)); // 12 months for High: due in about two weeks
  supplier(gone, "TEST gone", "High", null);
  const mine = () => gatherReminders().filter((r) => r.kind === "Supplier" && r.system.startsWith("TEST spr")).map((r) => `${r.system}: ${r.urgency} ${r.title.match(/TEST \w+/)?.[0]}`).sort();
  assert.deepEqual(mine(), ["TEST spr a: Overdue TEST late", "TEST spr a: Overdue TEST never", "TEST spr b: Due soon TEST soon"],
    "current and Low suppliers, and the disposed system, aren't reminded");
  run("INSERT INTO recurring_reviews(system_id, template_key, title, control_id, months, owner_role) VALUES (?, 'sr-6', 'Supplier reviews', 'sr-6', 12, 'ISSM')", a);
  assert.deepEqual(mine(), ["TEST spr b: Due soon TEST soon"], "the SR-6 review reminds instead");
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "supply"));
    assert.deepEqual(mine(), []);
  } finally { setModules(null, [...MODULE_IDS]); }
});
