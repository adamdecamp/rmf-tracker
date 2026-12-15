import { test } from "node:test";
import assert from "node:assert/strict";
import { unixDate, chunk, hash, poamPostBody, poamPutBody, poamProblems, planPoams, responseItems, errorText, planTests, apMapFromRows, milestoneBody, readSystems, readRemotePoams, readMilestones, type LocalPoam } from "../src/lib/emass-api-core.ts";

const ms = (o: Partial<LocalPoam["milestones"][number]> = {}) => ({ id: 1, description: "Patch hosts", due_date: "2027-01-15", status: "Pending", completed_at: null, emass_milestone_id: null, emass_hash: null, ...o });
const poam = (o: Partial<LocalPoam> = {}): LocalPoam => ({
  id: 7, weakness: "CAT II Plugin 990003: TLS 1.0 enabled", description: "Affected hosts (2): web01, web02", control: "sc-8", source: "ACAS / Nessus", assessment: null,
  severity: "Moderate", likelihood: "Moderate", impact: "High", status: "Open", poc: "ISSO", resources: "2 admin hours",
  scheduled_completion: "2027-02-01", remediation_plan: "Disable TLS 1.0", risk_acceptance: "", completed_at: null,
  milestones: [ms()], emass_poam_id: null, emass_display_id: null, emass_hash: null, ...o,
});
const ctx = { org: "Test PMO", tag: "DMA", systemId: 33 };

test("dates and batches", () => {
  assert.equal(unixDate("2027-01-15"), Date.UTC(2027, 0, 15, 12) / 1000);
  assert.equal(new Date(unixDate("2027-01-15")! * 1000 - 10 * 3600_000).toISOString().slice(0, 10), "2027-01-15", "same date in Hawaii");
  assert.equal(unixDate(null), undefined);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(hash({ a: 1 }), hash({ a: 1 }));
});

test("POA&M bodies follow the eMASS fields", () => {
  const b = poamPostBody(poam(), { org: "Test PMO", uid: "DMA-7" });
  assert.deepEqual(Object.keys(b).sort(), ["comments", "controlAcronym", "externalUid", "impact", "likelihood", "milestones", "pocOrganization", "rawSeverity", "recommendations", "residualRiskLevel", "resources", "scheduledCompletionDate", "securityChecks", "severity", "sourceIdentifyingVulnerability", "status", "vulnerabilityDescription"]);
  assert.equal(b.status, "Ongoing");
  assert.equal(b.controlAcronym, "SC-8");
  assert.equal(b.securityChecks, "990003");
  assert.equal(b.pocOrganization, "Test PMO / ISSO");
  assert.equal(b.residualRiskLevel, "Moderate");
  assert.deepEqual(b.milestones, [{ description: "Patch hosts", scheduledCompletionDate: unixDate("2027-01-15") }]);
  const ra = poamPostBody(poam({ status: "Risk Accepted", risk_acceptance: "AO accepted 2026-11-01" }), { org: "Test PMO", uid: "DMA-7" });
  assert.equal(ra.status, "Risk Accepted");
  assert.equal(ra.scheduledCompletionDate, undefined);
  assert.equal(ra.milestones, undefined);
  assert.match(String(ra.comments), /AO accepted/);
  const done = poamPostBody(poam({ status: "Closed", completed_at: "2026-11-20" }), { org: "", uid: "DMA-7" });
  assert.equal(done.status, "Completed");
  assert.equal(done.completionDate, unixDate("2026-11-20"));
  const put = poamPutBody(poam(), { org: "Test PMO", uid: "DMA-7", systemId: 33, poamId: 900, displayPoamId: 12345 });
  assert.deepEqual([put.systemId, put.poamId, put.displayPoamId, put.scheduledCompletionDate, put.milestones], [33, 900, 12345, undefined, undefined], "PUT leaves the date and milestones alone");
  assert.equal(poamPostBody(poam({ resources: "x".repeat(300) }), { org: "o", uid: "u" }).resources!.toString().length, 250);
});

test("problems eMASS would reject", () => {
  const errs = (p: LocalPoam, existing = false) => poamProblems(p, "Test PMO", existing).filter((x) => x.level === "Error").map((x) => x.message);
  assert.deepEqual(errs(poam()), []);
  assert.match(errs(poam({ resources: " " }))[0], /Resources/);
  assert.match(errs(poam({ milestones: [] }))[0], /milestone/);
  assert.deepEqual(errs(poam({ milestones: [] }), true), [], "existing items keep their eMASS milestones");
  assert.match(errs(poam({ status: "Completed", completed_at: null }))[0], /completion date/);
  assert.match(errs(poam({ status: "Risk Accepted" }))[0], /risk acceptance/);
  assert.match(poamProblems(poam({ poc: "" }), "", false)[0].message, /Office\/Org/);
});

test("sync plan: create, adopt by externalUid, update, unchanged, blocked", () => {
  const a = planPoams([poam()], [], ctx)[0];
  assert.equal(a.action, "Create");
  assert.equal(a.uid, "DMA-7");
  const adopted = planPoams([poam()], [{ poamId: 900, displayPoamId: 12345, externalUid: "DMA-7", status: "Ongoing" }], ctx)[0];
  assert.equal(adopted.action, "Update", "item imported earlier from the workbook is updated, not duplicated");
  assert.equal(adopted.body!.poamId, 900);
  assert.equal(adopted.milestones.create.length, 1, "local milestone not yet in eMASS");
  const synced = poam({ emass_poam_id: 900, emass_hash: adopted.bodyHash!, milestones: [ms({ emass_milestone_id: 5, emass_hash: hash(milestoneBody(ms())) })] });
  assert.equal(planPoams([synced], [{ poamId: 900, displayPoamId: 12345, status: "Ongoing" }], ctx)[0].action, "Unchanged");
  const edited = { ...synced, remediation_plan: "Disable TLS 1.0 and 1.1" };
  assert.equal(planPoams([edited], [{ poamId: 900, displayPoamId: 12345, status: "Ongoing" }], ctx)[0].action, "Update");
  const msEdited = { ...synced, milestones: [ms({ emass_milestone_id: 5, emass_hash: hash(milestoneBody(ms())), due_date: "2027-01-20" })] };
  assert.equal(planPoams([msEdited], [{ poamId: 900, displayPoamId: 12345, status: "Ongoing" }], ctx)[0].milestones.update.length, 1);
  assert.equal(planPoams([poam({ resources: "" })], [], ctx)[0].action, "Blocked");
  assert.equal(planPoams([synced], [{ poamId: 900, displayPoamId: 1, status: "Archived" }], ctx)[0].action, "Blocked");
});

test("responses and errors", () => {
  assert.deepEqual(responseItems(200, { meta: { code: 200 }, data: [{ poamId: 1, success: true }] }), [{ poamId: 1, success: true }]);
  assert.throws(() => responseItems(401, { meta: { code: 401, errorMessage: "Unauthorized" } }), /HTTP 401: Unauthorized\. Check the API key/);
  assert.throws(() => responseItems(404, { code: 404, errorMessage: "System not found" }), /System not found/);
  assert.throws(() => responseItems(490, { meta: { code: 490, errorMessage: "API Rule Failed" } }), /too large/);
  assert.equal(errorText(["Milestone date after POA&M date", { field: "resources", message: "required" }]), "Milestone date after POA&M date; resources required");
});

test("test results by assessment procedure", () => {
  const tests = [{ control: "ac-2", ccis: ["CCI-000015", "CCI-000016"], result: "Other Than Satisfied", date: "2026-11-20", testedBy: "Sue Assessor", methods: "Test", evidence: "Reviewed accounts", finding: "2 stale accounts" }];
  const plan = planTests(tests, new Map([["CCI-000015", "AC-2.1"]]), new Map());
  assert.deepEqual(plan.map((r) => [r.cci, r.ap, r.action]), [["CCI-000015", "AC-2.1", "Send"], ["CCI-000016", null, "No AP"]]);
  assert.deepEqual(plan[0].body, { assessmentProcedure: "AC-2.1", testedBy: "Assessor, Sue", testDate: unixDate("2026-11-20"), description: "Method: Test.\nReviewed accounts\nFinding: 2 stale accounts", complianceStatus: "Non-Compliant" });
  assert.equal(planTests(tests, new Map([["CCI-000015", "AC-2.1"]]), new Map([["AC-2.1", plan[0].hash!]]))[0].action, "Unchanged");
  assert.equal(planTests([{ ...tests[0], testedBy: "" }], new Map([["CCI-000015", "AC-2.1"]]), new Map())[0].action, "Blocked");
});

test("AP map from an eMASS export", () => {
  const r = apMapFromRows([["Control Acronym", "AP Acronym", "CCI", "Compliance Status"], ["AC-2", "AC-2.1", "15", ""], ["AC-2", "AC-2.2", "CCI-000016", ""], ["AC-2", "", "17", ""], ["AC-2", "bad ap", "18", ""]]);
  assert.deepEqual(r.pairs, [["CCI-000015", "AC-2.1"], ["CCI-000016", "AC-2.2"]]);
  assert.match(apMapFromRows([["Control", "Status"]]).error!, /CCI/);
});

test("control implementation plan", async () => {
  const { planControls, emassImplStatus } = await import("../src/lib/emass-api-core.ts");
  const slcm = { responsible: "ISSO", criticality: "Moderate", frequency: "Annually", method: "Manual", reporting: "ConMon report to ISSM", tracking: "RAMP", comments: "Per ConMon strategy" };
  const row = (o: object = {}) => ({ control_id: "ac-2.1", included: 1, control_type: "System-Specific", inherited_from: null, impl_status: "Implemented", impl_statement: "Accounts managed in AD.", responsible_role: "", planned_date: null, tailoring_justification: "", updated_at: "2026-11-01 10:00:00", ...o });
  const [a] = planControls([row()], slcm, new Map());
  assert.equal(a.action, "Send");
  assert.deepEqual(a.body, { acronym: "AC-2(1)", responsibleEntities: "ISSO", controlDesignation: "System-Specific", estimatedCompletionDate: unixDate("2026-11-01"), implementationNarrative: "Accounts managed in AD.", implementationStatus: "Implemented", slcmCriticality: "Moderate", slcmFrequency: "Annually", slcmMethod: "Manual", slcmReporting: "ConMon report to ISSM", slcmTracking: "RAMP", slcmComments: "Per ConMon strategy" });
  assert.equal(planControls([row()], slcm, new Map([["ac-2.1", a.hash!]]))[0].action, "Unchanged");
  const na = planControls([row({ impl_status: "Not Applicable", impl_statement: "", tailoring_justification: "No wireless", responsible_role: "ISSO" })], null, new Map())[0];
  assert.equal(na.action, "Send", "N/A needs no SLCM fields");
  assert.equal(na.body!.naJustification, "No wireless");
  assert.equal(na.body!.slcmFrequency, undefined);
  assert.match(planControls([row({ impl_status: "Planned" })], slcm, new Map())[0].reason!, /planned completion date/);
  assert.match(planControls([row()], null, new Map())[0].reason!, /responsible.*SLCM/s);
  assert.equal(planControls([row({ control_type: "Common", inherited_from: 2 })], slcm, new Map())[0].action, "Skipped");
  assert.equal(planControls([row({ included: 0 })], slcm, new Map())[0].action, "Skipped");
  assert.deepEqual(["Partially Implemented", "Not Implemented", "Alternative Implementation"].map(emassImplStatus), ["Planned", "Planned", "Implemented"]);
});

test("a risk acceptance's expiry is sent in the comments", () => {
  const ra = poamPostBody(poam({ status: "Risk Accepted", risk_acceptance: "AO accepted", acceptance_expires: "2027-06-30" }), { org: "Test PMO", uid: "DMA-7" });
  assert.match(String(ra.comments), /AO accepted\nRisk acceptance expires 2027-06-30\./);
  assert.doesNotMatch(String(poamPostBody(poam({ acceptance_expires: "2027-06-30" }), { org: "o", uid: "u" }).comments), /expires/, "only when risk accepted");
});

test("eMASS list readers drop items without a numeric ID and fields of the wrong type", () => {
  assert.deepEqual(readSystems([{ systemId: 5, name: "Sys", acronym: null, policy: "RMF" }, { systemId: "6", name: "x" }]), [{ systemId: 5, name: "Sys", acronym: null }]);
  assert.deepEqual(readRemotePoams([{ poamId: 1, displayPoamId: 10, externalUid: "u", status: "Ongoing" }, { displayPoamId: 2 }, { poamId: 3, externalUid: 9 }]),
    [{ poamId: 1, displayPoamId: 10, externalUid: "u", status: "Ongoing" }, { poamId: 3 }]);
  assert.deepEqual(readMilestones([{ milestoneId: 7, description: "Patch", scheduledCompletionDate: 1767225600 }, { milestoneId: 8, description: null }, { milestoneId: 9, description: "d", scheduledCompletionDate: null }]),
    [{ milestoneId: 7, description: "Patch", scheduledCompletionDate: 1767225600 }, { milestoneId: 9, description: "d", scheduledCompletionDate: null }]);
});
