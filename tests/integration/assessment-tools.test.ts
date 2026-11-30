// Results imported from a sheet, the posture matrix, and reassessment reminders, against the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, submitAssessment, completeAssessment, importResults, resultsOf } from "../../src/lib/profile-assess.ts";
import { setApplicability, reassessRows } from "../../src/lib/applicability.ts";
import { postureMatrix } from "../../src/lib/posture.ts";
import { resultsCsv } from "../../src/lib/profile-package.ts";
import { assessmentById } from "../../src/lib/profile-assess.ts";
import { parseCsv } from "../../src/lib/table-core.ts";
import { user, system, role } from "./fixtures.ts";

const meta = (family: string) => ({ family, title: `TEST ${family}`, publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" });
const blank = { type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null };

test("results round-trip: export the CSV, edit it, import it; all-or-nothing; check only applies nothing", () => {
  const admin = user({ admin: true }), issm = user(), viewer = user();
  const sys = system("TEST import results"); role(issm, sys, "ISSM"); role(viewer, sys, "VIEW");
  const p = importProfile(admin, meta("test-import"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST\nR2,TEST two,TEST\nR3,TEST three,TEST\n") });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST import", ...blank });
  saveResult(issm, a.id, "R3", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "TEST-KEEP", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
  const sheet = parseCsv(resultsCsv(issm, assessmentById(issm, a.id)!).text);
  const h = sheet.findIndex((r) => r[0] === "Requirement"), col = (n: string) => sheet[h].indexOf(n);
  const row = (ref: string) => sheet.find((r) => r[0] === ref)!;
  row("R1")[col("Result")] = "Partially satisfied"; row("R1")[col("Note")] = "TEST gap";
  row("R2")[col("Result")] = "Not applicable"; // no justification: the whole sheet is refused
  assert.throws(() => importResults(issm, a.id, sheet, false), /Nothing was applied\. 1 problem/);
  assert.equal(resultsOf(a.id).find((r) => r.req_ref === "R1")!.result, "Not assessed");
  row("R2")[col("Not Applicable Because")] = "TEST out of scope";
  assert.match(importResults(issm, a.id, sheet, true), /Check only: 2 result change\(s\) would be applied; 1 with unchanged results/);
  assert.equal(resultsOf(a.id).find((r) => r.req_ref === "R1")!.result, "Not assessed");
  assert.throws(() => importResults(viewer, a.id, sheet, false), /Only an administrator, or the system's ISSM or SCA/);
  assert.match(importResults(issm, a.id, sheet, false), /Applied 2 result change\(s\); 1 with unchanged results/);
  const after = new Map(resultsOf(a.id).map((r) => [r.req_ref, r]));
  assert.deepEqual([after.get("R1")!.result, after.get("R1")!.note, after.get("R2")!.result, after.get("R3")!.evidence_ref], ["Partially satisfied", "TEST gap", "Not applicable", "TEST-KEEP"]);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Imported profile assessment results'"));
});

test("posture and reassessment: the decision in force, the latest assessment, and reminders when the interval passes", () => {
  const admin = user({ admin: true }), issm = user(), sca = user(), other = user();
  const sys = system("TEST posture sys"), hidden = system("TEST posture hidden");
  role(issm, sys, "ISSM"); role(sca, sys, "SCA"); role(other, hidden, "ISSO");
  const p = importProfile(admin, meta("test-posture"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  assert.throws(() => setApplicability(admin, { family: "test-posture", system_id: sys, unit_id: null, decision: "Does not apply", rationale: "TEST", source: "", review_by: "", reassess_months: "12" }), /for a profile that applies/);
  setApplicability(admin, { family: "test-posture", system_id: sys, unit_id: null, decision: "Applies", rationale: "TEST contract", source: "", review_by: "", reassess_months: "12" });
  assert.ok(reassessRows().some((r) => r.system_id === sys && r.state === "Never assessed"));
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST posture", ...blank });
  saveResult(issm, a.id, "R1", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
  submitAssessment(issm, a.id, ""); completeAssessment(sca, a.id);
  assert.equal(reassessRows().some((r) => r.system_id === sys && r.family === "test-posture"), false, "just completed");
  run("UPDATE profile_assessments SET completed_at = datetime('now', '-13 months') WHERE id = ?", a.id);
  assert.equal(reassessRows().find((r) => r.system_id === sys && r.family === "test-posture")!.state, "Overdue");
  const m = postureMatrix(issm, { family: "test-posture" });
  const cell = m.rows.find((r) => r.scope.id === sys)!.cells.get("test-posture")!;
  assert.deepEqual([cell.state, cell.decision, cell.latest?.pct, cell.reassess?.state], ["Assessed", "Applies", 100, "Overdue"]);
  assert.equal(m.rows.some((r) => r.scope.id === hidden), false, "only systems the user can see");
});

test("assessment discussion, readiness trend and the posture API", async () => {
  const { addComment, threadsFor, linkFor, labelFor } = await import("../../src/lib/comments.ts");
  const { setSetting } = await import("../../src/lib/db.ts");
  const { createToken } = await import("../../src/lib/api.ts");
  const route = await import("../../src/app/api/v1/profiles/posture/route.ts");
  const admin = user({ admin: true }), issm = user(), sca = user(), outsider = user();
  const sys = system("TEST trend sys"), other = system("TEST trend other");
  role(issm, sys, "ISSM"); role(sca, sys, "SCA"); role(outsider, other, "ISSO");
  const p = importProfile(admin, meta("test-trend"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\n") });
  const sat = { implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "TEST" };
  for (const [name, n] of [["TEST trend 1", 1], ["TEST trend 2", 2]] as const) {
    const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name, ...blank });
    saveResult(issm, a.id, "R1", { result: "Satisfied", ...sat });
    if (n === 2) saveResult(issm, a.id, "R2", { result: "Satisfied", ...sat });
    submitAssessment(issm, a.id, ""); completeAssessment(sca, a.id);
    run("UPDATE profile_assessments SET completed_at = datetime('now', ?) WHERE id = ?", `-${3 - n} days`, a.id);
  }
  const cell = postureMatrix(issm, { family: "test-trend" }).rows.find((r) => r.scope.id === sys)!.cells.get("test-trend")!;
  assert.deepEqual(cell.history.map((h) => h.pct), [50, 100], "oldest first");
  // Discussion on a system's assessment: only people who can see the system.
  const aid = cell.latest!.id;
  addComment(issm, sys, { entity: "assessment", ref: String(aid), body: "TEST please check R2 @" + (get<{ username: string }>("SELECT username FROM users WHERE id = ?", sca.id)!.username), parent_id: null });
  assert.equal(threadsFor(sys, "assessment", String(aid)).length, 1);
  assert.throws(() => addComment(outsider, sys, { entity: "assessment", ref: String(aid), body: "TEST", parent_id: null }), /don't have access/);
  assert.throws(() => addComment(issm, other, { entity: "assessment", ref: String(aid), body: "TEST", parent_id: null }), /not part of this system|don't have access/);
  assert.equal(linkFor(sys, "assessment", String(aid)), `/frameworks/profiles/assessments/${aid}#discussion`);
  assert.match(labelFor("assessment", String(aid)), /TEST trend 2/);
  setSetting("api_enabled", "1");
  const t = createToken(issm, "TEST posture", "read", 30);
  const res = await route.GET(new Request("https://ramp.example.test/api/v1/profiles/posture?family=test-trend", { headers: { authorization: `Bearer ${t}` } }));
  const body = await res.json() as any;
  const mine = body.scopes.find((s: any) => s.system_id === sys).profiles[0];
  assert.deepEqual([mine.state, mine.latest.pct, mine.trend.length], ["Assessed", 100, 2]);
  assert.equal(body.scopes.some((s: any) => s.system_id === other), false);
});

test("owners from the sheet, and evidence requests raised for a requirement", async () => {
  const { createRequest, requestsForProfileAssessment, requestById } = await import("../../src/lib/evidence.ts");
  const admin = user({ admin: true }), issm = user(), so = user(), outsider = user();
  const sys = system("TEST owners sys"), other = system("TEST owners other");
  role(issm, sys, "ISSM"); role(so, sys, "SO"); role(outsider, other, "SO");
  const p = importProfile(admin, meta("test-owners"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\n") });
  const a = createAssessment(issm, { profile_id: p.id, system_id: sys, name: "TEST owners", ...blank });
  const soName = get<{ username: string }>("SELECT username FROM users WHERE id = ?", so.id)!.username, outName = get<{ username: string }>("SELECT username FROM users WHERE id = ?", outsider.id)!.username;
  const sheet = [["Requirement", "Result", "Owner", "Due"], ["R1", "Not assessed", soName, "2099-01-31"], ["R2", "Not assessed", outName, ""]];
  assert.throws(() => importResults(issm, a.id, sheet, false), /is not someone who can own work here/, "an owner needs a role on the system");
  sheet[2][2] = "";
  assert.match(importResults(issm, a.id, sheet, false), /1 owner or due date change/);
  const r1 = resultsOf(a.id).find((r) => r.req_ref === "R1")!;
  assert.deepEqual([r1.owner_id, r1.due_date], [so.id, "2099-01-31"]);
  // Evidence requested for R1 from the system owner, linked both ways.
  const rid = createRequest(issm, sys, { title: "TEST access review", detail: "", assessment_id: null, control_id: null, assignee_id: so.id, due_date: null, profile: { assessment_id: a.id, req_ref: "R1" } });
  assert.deepEqual(requestsForProfileAssessment(sys, a.id).get("R1")!.map((x) => x.id), [rid]);
  assert.equal(requestById(sys, rid)!.profile_assessment, "TEST owners");
  assert.throws(() => createRequest(issm, sys, { title: "TEST", detail: "", assessment_id: null, control_id: null, assignee_id: so.id, due_date: null, profile: { assessment_id: a.id, req_ref: "NOPE" } }), /not in a framework assessment of this system/);
  assert.throws(() => createRequest(issm, other, { title: "TEST", detail: "", assessment_id: null, control_id: null, assignee_id: outsider.id, due_date: null, profile: { assessment_id: a.id, req_ref: "R1" } }), /Only an SCA or the ISSM|not in a framework assessment/);
});

test("accepted evidence is recorded on the requirement on request; the result stays the assessor's; the API lists requests", async () => {
  const { createRequest, respondRequest, reviewRequest } = await import("../../src/lib/evidence.ts");
  const { useRequestEvidence } = await import("../../src/lib/profile-assess.ts");
  const { setSetting } = await import("../../src/lib/db.ts");
  const { createToken } = await import("../../src/lib/api.ts");
  const route = await import("../../src/app/api/v1/systems/[id]/evidence-requests/route.ts");
  const admin = user({ admin: true }), sca = user(), so = user();
  const sys = system("TEST use evidence"); role(sca, sys, "SCA"); role(so, sys, "SO");
  const p = importProfile(admin, meta("test-use-ev"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a = createAssessment(sca, { profile_id: p.id, system_id: sys, name: "TEST use evidence", ...blank });
  const rid = createRequest(sca, sys, { title: "TEST review", detail: "", assessment_id: null, control_id: null, assignee_id: so.id, due_date: null, profile: { assessment_id: a.id, req_ref: "R1" } });
  assert.throws(() => useRequestEvidence(sca, a.id, rid), /Only accepted evidence is used/);
  respondRequest(so, sys, rid, "TEST here is the review", 0);
  reviewRequest(sca, sys, rid, true, "");
  assert.equal(useRequestEvidence(sca, a.id, rid), "R1");
  const r1 = resultsOf(a.id)[0];
  assert.deepEqual([r1.result, r1.evidence, r1.evidence_ref, r1.evidence_on?.length], ["Not assessed", "Reviewed", `Evidence request #${rid}`, 10]);
  useRequestEvidence(sca, a.id, rid);
  assert.equal(resultsOf(a.id)[0].evidence_ref, `Evidence request #${rid}`, "using it twice doesn't repeat the reference");
  setSetting("api_enabled", "1");
  const t = createToken(sca, "TEST ev", "read", 30);
  const res = await route.GET(new Request(`https://ramp.example.test/api/v1/systems/${sys}/evidence-requests?status=accepted`, { headers: { authorization: `Bearer ${t}` } }), { params: Promise.resolve({ id: String(sys) }) });
  const body = await res.json() as any;
  assert.deepEqual(body.requests.map((x: any) => [x.id, x.status, x.framework_requirement?.requirement]), [[rid, "Accepted", "R1"]]);
});

test("organization-wide results are inherited by choice, from the same edition; evidence requested for several requirements at once", async () => {
  const { inheritResults, requestEvidenceFor, orgSource } = await import("../../src/lib/profile-assess.ts");
  const { requestsForProfileAssessment } = await import("../../src/lib/evidence.ts");
  const admin = user({ admin: true }), sca = user(), so = user(), viewer = user();
  const sys = system("TEST inherit sys"); role(sca, sys, "SCA"); role(so, sys, "SO"); role(viewer, sys, "VIEW");
  const p = importProfile(admin, meta("test-inherit"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\nR3,TEST,TEST\n") });
  const org = createAssessment(admin, { profile_id: p.id, system_id: null, name: "TEST org-wide", ...blank });
  saveResult(admin, org.id, "R1", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "POL-1", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "TEST policy" });
  saveResult(admin, org.id, "R2", { result: "Not applicable", implementation: "Not recorded", evidence: "Not collected", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "TEST no such data", note: "" });
  const a = createAssessment(sca, { profile_id: p.id, system_id: sys, name: "TEST sys", ...blank });
  assert.equal(orgSource({ system_id: sys, profile_id: p.id })!.id, org.id);
  assert.throws(() => inheritResults(viewer, a.id, ["R1"]), /Only an administrator, or the system's ISSM or SCA/);
  assert.match(inheritResults(sca, a.id, ["R1", "R2", "R3"]), /Inherited 2 result\(s\) from "TEST org-wide"\. 1 had no organization result/);
  const rs = new Map(resultsOf(a.id).map((r) => [r.req_ref, r]));
  assert.deepEqual([rs.get("R1")!.result, rs.get("R1")!.evidence_ref, rs.get("R2")!.result, rs.get("R2")!.justification, rs.get("R3")!.result], ["Satisfied", `Organization assessment #${org.id}: POL-1`, "Not applicable", "TEST no such data", "Not assessed"]);
  assert.match(rs.get("R1")!.note, /^Inherited from the organization-wide assessment "TEST org-wide"/);
  // Another edition's organization assessment is not a source.
  const p2 = importProfile(admin, { ...meta("test-inherit"), edition: "2" }, { name: "p2.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a2 = createAssessment(sca, { profile_id: p2.id, system_id: sys, name: "TEST sys e2", ...blank });
  assert.throws(() => inheritResults(sca, a2.id, ["R1"]), /no organization-wide assessment of this profile edition/);
  // Several requests at once, one per requirement.
  const ids = requestEvidenceFor(sca, a.id, ["R1", "R3"], { assignee_id: so.id, title: "TEST latest review", due_date: null });
  assert.equal(ids.length, 2);
  const by = requestsForProfileAssessment(sys, a.id);
  assert.deepEqual([by.get("R1")![0].title, by.get("R3")![0].title], ["R1: TEST latest review", "R3: TEST latest review"]);
  assert.throws(() => requestEvidenceFor(sca, a.id, ["R1"], { assignee_id: so.id, title: " ", due_date: null }), /Say what evidence is needed/);
  assert.throws(() => requestEvidenceFor(admin, org.id, ["R1"], { assignee_id: so.id, title: "x", due_date: null }), /organization-wide assessment/);
});

test("inheriting never replaces a result recorded on the system's assessment", async () => {
  const { inheritResults } = await import("../../src/lib/profile-assess.ts");
  const admin = user({ admin: true }), sca = user();
  const sys = system("TEST inherit keep"); role(sca, sys, "SCA");
  const p = importProfile(admin, meta("test-inherit-keep"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\n") });
  const sat = { implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "TEST" };
  const org = createAssessment(admin, { profile_id: p.id, system_id: null, name: "TEST org keep", ...blank });
  saveResult(admin, org.id, "R1", { result: "Satisfied", ...sat }); saveResult(admin, org.id, "R2", { result: "Satisfied", ...sat });
  const a = createAssessment(sca, { profile_id: p.id, system_id: sys, name: "TEST keep", ...blank });
  saveResult(sca, a.id, "R1", { result: "Not satisfied", ...sat, note: "TEST local gap" });
  assert.match(inheritResults(sca, a.id, ["R1", "R2"]), /Inherited 1 result\(s\).* 1 already had a result here, which was kept/);
  const rs = new Map(resultsOf(a.id).map((r) => [r.req_ref, r]));
  assert.deepEqual([rs.get("R1")!.result, rs.get("R1")!.note, rs.get("R2")!.result], ["Not satisfied", "TEST local gap", "Satisfied"]);
  assert.throws(() => inheritResults(sca, a.id, ["R1"]), /inheriting never replaces a recorded result/);
});

test("one assessment across several systems; one result for many requirements; open past the period reminds", async () => {
  const { createForSystems, setResults, pastPeriodRows } = await import("../../src/lib/profile-assess.ts");
  const admin = user({ admin: true }), sca = user();
  const s1 = system("TEST many one"), s2 = system("TEST many two"), s3 = system("TEST many three");
  for (const s of [s1, s2, s3]) role(sca, s, "SCA");
  const p = importProfile(admin, meta("test-many"), { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\nR2,TEST,TEST\nR3,TEST,TEST\n") });
  setApplicability(admin, { family: "test-many", system_id: s3, unit_id: null, decision: "Does not apply", rationale: "TEST no", source: "", review_by: "" });
  // s1 has a completed assessment to start from.
  const old = createAssessment(sca, { profile_id: p.id, system_id: s1, name: "TEST old", ...blank });
  saveResult(sca, old.id, "R1", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
  submitAssessment(sca, old.id, ""); completeAssessment(admin, old.id);
  const r = createForSystems(sca, { profile_id: p.id, name: "TEST 2027: {system}", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "" }, [s1, s2, s3], true);
  assert.deepEqual(r.made.map((m) => [m.system_id, m.carried]), [[s1, true], [s2, false]]);
  assert.equal(r.refused.length, 1); assert.match(r.refused[0].why, /not applying/);
  assert.equal(get<{ name: string }>("SELECT name FROM profile_assessments WHERE id = ?", r.made[1].id)!.name, "TEST 2027: TEST many two");
  assert.equal(get<{ previously: string }>("SELECT previously FROM profile_results WHERE assessment_id = ? AND req_ref = 'R1'", r.made[0].id)!.previously, "Satisfied");
  // One result for several requirements, all or nothing.
  const a = r.made[1].id;
  assert.throws(() => setResults(sca, a, ["R1", "R2"], { result: "Not applicable", note: "", justification: "" }), /justification/);
  assert.equal(resultsOf(a).filter((x) => x.result !== "Not assessed").length, 0, "nothing applied");
  assert.equal(setResults(sca, a, ["R1", "R2"], { result: "Not applicable", note: "TEST out of scope", justification: "TEST out of scope" }), 2);
  assert.deepEqual(resultsOf(a).map((x) => x.result), ["Not applicable", "Not applicable", "Not assessed"]);
  // Open past its period.
  run("UPDATE profile_assessments SET period_end = date('now', '-30 days') WHERE id = ?", a);
  assert.ok(pastPeriodRows().some((x) => x.id === a));
  run("UPDATE profile_assessments SET period_end = date('now', '-3 days') WHERE id = ?", a);
  assert.equal(pastPeriodRows().some((x) => x.id === a), false, "two weeks' grace");
});

test("the results workbook keeps identifiers like 1.10 exact and imports back", async () => {
  const { resultsXlsx } = await import("../../src/lib/profile-package.ts");
  const { readTable } = await import("../../src/lib/table-core.ts");
  const admin = user({ admin: true }), sca = user();
  const sys = system("TEST xlsx"); role(sca, sys, "SCA");
  const p = importProfile(admin, meta("test-xlsx"), { name: "p.csv", data: Buffer.from("ID,Title,Text\n1.1,TEST one,TEST\n1.10,TEST ten,TEST\n") });
  const a = createAssessment(sca, { profile_id: p.id, system_id: sys, name: "TEST xlsx", ...blank });
  const book = resultsXlsx(sca, assessmentById(sca, a.id)!).body;
  const { rows } = readTable("r.xlsx", book, (row) => row.some((c) => /^requirement$/i.test((c ?? "").trim())));
  assert.deepEqual(rows.filter((r) => /^1\.1/.test(r[0] ?? "")).map((r) => r[0]), ["1.1", "1.10"]);
  const h = rows.findIndex((r) => r[0] === "Requirement"), ten = rows.find((r) => r[0] === "1.10")!;
  ten[rows[h].indexOf("Result")] = "Satisfied";
  assert.match(importResults(sca, a.id, rows, false), /Applied 1 result change/);
  assert.equal(resultsOf(a.id).find((r) => r.req_ref === "1.10")!.result, "Satisfied");
  assert.equal(resultsOf(a.id).find((r) => r.req_ref === "1.1")!.result, "Not assessed");
});
