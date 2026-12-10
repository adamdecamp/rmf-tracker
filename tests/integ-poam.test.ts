import { test } from "node:test";
import assert from "node:assert/strict";
import { catFor, poamBlocker, poamFields, type PoamFinding } from "../src/lib/integ-poam-core.ts";

const base: PoamFinding = {
  id: 7, type: "vulnerability", title: "Windows Security Update (synthetic)", severity: "critical", asset: "web01.example.test", asset_ip: "10.0.0.5", cves: ["CVE-2026-1111", "CVE-2026-2222"],
  stig_rule: null, kev: true, kev_due: "2026-12-10", sources: ["tenable_sc", "defender_endpoint"], first_seen: "2026-11-01T00:00:00Z", last_seen: "2026-11-20T00:00:00Z", due_date: "2026-12-01",
  risk: 100, risk_why: ["critical severity: 70", "Known exploited (CISA KEV): +20"], corr_why: "Grouped by asset and CVE-2026-1111.", remediation: "Install KB5099999", marking: "CUI", status: "Open",
};

test("DoD categories from normalized severity; unknown is CAT II and says so", () => {
  assert.deepEqual(catFor("critical"), { cat: "CAT I", poam: "High", assumed: false });
  assert.deepEqual(catFor("medium"), { cat: "CAT II", poam: "Moderate", assumed: false });
  assert.deepEqual(catFor("info"), { cat: "CAT III", poam: "Low", assumed: false });
  assert.equal(catFor(null).assumed, true);
});

test("a vulnerability maps to an SI-2 item with its evidence trail", () => {
  const p = poamFields(base);
  assert.equal(p.weakness, "CAT I Windows Security Update (synthetic) (CVE-2026-1111 +1)");
  assert.equal(p.control, "si-2");
  assert.equal(p.severity, "High");
  assert.equal(p.scheduled_completion, "2026-12-01");
  assert.equal(p.remediation_plan, "Install KB5099999");
  for (const s of ["integration finding #7", "web01.example.test (10.0.0.5)", "CVE-2026-1111, CVE-2026-2222", "CISA KEV (BOD 22-01): due 2026-12-10", "Risk score 100", "tenable_sc, defender_endpoint", "Handling: CUI"])
    assert.ok(p.description.includes(s), s);
});

test("a configuration finding maps to a CM-6 item named by its STIG rule", () => {
  const p = poamFields({ ...base, type: "configuration", title: "FIPS mode must be enabled", severity: "medium", cves: [], stig_rule: "SV-900001", kev: false, remediation: null });
  assert.equal(p.weakness, "CAT II STIG SV-900001: FIPS mode must be enabled");
  assert.equal(p.control, "cm-6");
  assert.match(p.remediation_plan, /STIG fix text/);
  assert.ok(!p.description.includes("CVEs"));
});

test("only vulnerabilities and configuration findings on a system can be raised", () => {
  assert.equal(poamBlocker(base, 1), null);
  assert.equal(poamBlocker({ ...base, status: "Exception" }, 1), null, "an exception can be raised; the AO decides any risk acceptance");
  assert.match(poamBlocker({ ...base, type: "alert" }, 1)!, /incident response/);
  assert.match(poamBlocker(base, null)!, /not assigned to a system/);
  assert.match(poamBlocker({ ...base, status: "False positive" }, 1)!, /false positive/);
  assert.match(poamBlocker({ ...base, status: "Closed - verified" }, 1)!, /verified closed/);
});

test("a refresh keeps the higher of the item's and the finding's severity", async () => {
  const { refreshedSeverity } = await import("../src/lib/integ-poam-core.ts");
  assert.equal(refreshedSeverity("High", "Low"), "High");
  assert.equal(refreshedSeverity("Very High", "High"), "Very High");
  assert.equal(refreshedSeverity("Low", "High"), "High");
  assert.equal(refreshedSeverity("Moderate", "Moderate"), "Moderate");
  assert.equal(refreshedSeverity(null, "Low"), "Low");
});
