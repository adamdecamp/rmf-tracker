import { test } from "node:test";
import assert from "node:assert/strict";
import { acronymToId, decisionFromEmass, fromUnix, profilePlan, controlImportPlan, poamDraft, poamImportPlan, readControls, readPoamsFull, type LocalControlRow } from "../src/lib/emass-import-core.ts";

const ts = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 12) / 1000;

test("conversions", () => {
  assert.equal(acronymToId("AC-2(1)"), "ac-2.1");
  assert.equal(acronymToId("ac-02"), "ac-2");
  assert.equal(acronymToId("SI-4 (12)"), "si-4.12");
  assert.equal(acronymToId("AC-2.1"), "", "AP acronyms are not controls");
  assert.equal(fromUnix(ts("2027-03-31")), "2027-03-31");
  assert.equal(fromUnix(null), null);
  assert.deepEqual(["Authorization to Operate (ATO)", "ATO with Conditions", "Interim Authorization to Test (IATT)", "Denial of Authorization to Operate (DATO)", "Not Yet Authorized", "Decommissioned", ""].map(decisionFromEmass),
    ["ATO", "ATO with Conditions", "IATT", "DATO", null, null, null]);
});

test("profile plan fills blanks and records an imported authorization", () => {
  const local = { acronym: null, description: "", conf: null, integ: null, avail: null, ato_status: "Not Authorized", ato_date: null, ato_expiration: null };
  const remote = { systemId: 33, acronym: "DMA", description: "Mission app", confidentiality: "Moderate", integrity: "Moderate", availability: "Low", authorizationStatus: "Authorization to Operate (ATO)", authorizationDate: ts("2025-12-01"), authorizationTerminationDate: ts("2028-12-01") };
  assert.deepEqual(profilePlan(local, remote).map((c) => [c.field, c.remote]), [["acronym", "DMA"], ["description", "Mission app"], ["cia", "Moderate / Moderate / Low"], ["ato", "ATO 2025-12-01 to 2028-12-01"]]);
  const done = { acronym: "DMA", description: "Ours", conf: "High", integ: "High", avail: "High", ato_status: "ATO", ato_date: "2025-12-01", ato_expiration: "2028-12-01" };
  assert.deepEqual(profilePlan(done, remote), [], "nothing local is overwritten, and a matching ATO is not repeated");
});

test("control import: fill blanks or overwrite", () => {
  const l = (o: Partial<LocalControlRow> = {}): LocalControlRow => ({ control_id: "ac-2", impl_status: "Planned", impl_statement: "", responsible_role: "", control_type: "System-Specific", inherited_from: null, planned_date: null, ...o });
  const r = { acronym: "AC-2", implementationStatus: "Implemented", implementationNarrative: "AD accounts with SAAR.", responsibleEntities: "ISSO", controlDesignation: "Hybrid", estimatedCompletionDate: ts("2026-01-10") };
  const [a] = controlImportPlan([l()], [r], "fill");
  assert.equal(a.action, "Update");
  assert.deepEqual(a.changes, { impl_status: ["Planned", "Implemented"], impl_statement: ["", "AD accounts with SAAR."], responsible_role: ["", "ISSO"], control_type: ["System-Specific", "Hybrid"], planned_date: ["", "2026-01-10"] });
  const mine = l({ impl_status: "Partially Implemented", impl_statement: "Our text", responsible_role: "SA", planned_date: "2026-05-01" });
  assert.deepEqual(Object.keys(controlImportPlan([mine], [r], "fill")[0].changes), ["control_type"], "fill keeps what was entered here");
  assert.deepEqual(Object.keys(controlImportPlan([mine], [r], "overwrite")[0].changes).sort(), ["control_type", "impl_statement", "impl_status", "planned_date", "responsible_role"]);
  assert.equal(controlImportPlan([l()], [{ acronym: "PE-3", implementationStatus: "Implemented" }], "fill")[0].action, "Not selected here");
  assert.equal(controlImportPlan([l({ control_type: "Common", inherited_from: 2 })], [r], "overwrite")[0].action, "Skipped");
  const na = controlImportPlan([l()], [{ acronym: "AC-2", implementationStatus: "Not Applicable", naJustification: "No accounts" }], "fill")[0];
  assert.deepEqual(na.changes.impl_statement, ["", "No accounts"]);
  assert.deepEqual(controlImportPlan([l()], [{ acronym: "AC-2", implementationStatus: "Inherited" }], "fill")[0].changes.control_type, ["System-Specific", "Common"]);
  assert.equal(controlImportPlan([l({ impl_status: "Implemented", impl_statement: "x", responsible_role: "y", control_type: "Hybrid", planned_date: "2026-01-10" })], [{ ...r, implementationNarrative: "x", responsibleEntities: "y" }], "overwrite")[0].action, "Same");
});

test("POA&M import", () => {
  const remote = [
    { poamId: 900, displayPoamId: 50000, externalUid: "DMA-11", status: "Ongoing" },
    { poamId: 901, displayPoamId: 50001, externalUid: "DMA-7", status: "Ongoing" },
    { poamId: 902, displayPoamId: 50002, status: "Risk Accepted", vulnerabilityDescription: "Legacy TLS on printer\nAffected: prn01", sourceIdentifyingVulnerability: "ACAS", pocFirstName: "Pat", pocLastName: "Ng", resources: "None", controlAcronym: "SC-8(1)", severity: "Low", comments: "AO accepted until refresh", scheduledCompletionDate: null },
    { poamId: 903, displayPoamId: 50003, status: "Completed", vulnerabilityDescription: "Patch backlog", severity: "Critical", completionDate: ts("2026-10-01"), scheduledCompletionDate: ts("2026-09-30") },
  ];
  const plan = poamImportPlan([{ id: 11, emass_poam_id: 900 }, { id: 7, emass_poam_id: null }], remote, "DMA");
  assert.deepEqual(plan.map((p) => [p.action, p.localId ?? null]), [["Linked", null], ["Link", 7], ["Import", null], ["Import", null]]);
  assert.deepEqual(plan[2].draft, { weakness: "Legacy TLS on printer", description: "Affected: prn01", control: "sc-8.1", source: "ACAS", severity: "Low", likelihood: null, impact: null, status: "Risk Accepted", poc: "Pat Ng", resources: "None", scheduled_completion: null, remediation_plan: "", risk_acceptance: "AO accepted until refresh", completed_at: null });
  // A local item already linked to another eMASS item isn't relinked, and one item is linked once per import; the
  // copies count as tracked rather than becoming second local items.
  const dup = [
    { poamId: 910, externalUid: "DMA-11", status: "Ongoing", vulnerabilityDescription: "Copy of 11" },
    { poamId: 911, externalUid: "DMA-7", status: "Ongoing", vulnerabilityDescription: "Seven" },
    { poamId: 912, externalUid: "DMA-7", status: "Ongoing", vulnerabilityDescription: "Seven again" },
  ];
  assert.deepEqual(poamImportPlan([{ id: 11, emass_poam_id: 900 }, { id: 7, emass_poam_id: null }], dup, "DMA").map((p) => [p.action, p.localId ?? null]),
    [["Linked", 11], ["Link", 7], ["Linked", 7]]);
  const done = poamDraft(remote[3]);
  assert.deepEqual([done.status, done.severity, done.completed_at, done.scheduled_completion], ["Completed", "Moderate", "2026-10-01", "2026-09-30"], "unknown severity falls back to Moderate");
});

test("readControls and readPoamsFull keep well-typed fields only", () => {
  assert.deepEqual(readControls([{ acronym: "AC-1", implementationStatus: null, estimatedCompletionDate: "soon" }, "x"]), [{ acronym: "AC-1", implementationStatus: null }]);
  assert.deepEqual(readPoamsFull([{ poamId: 4, severity: "High", completionDate: null, milestones: [] }, { poamId: null }]), [{ poamId: 4, severity: "High", completionDate: null }]);
});
