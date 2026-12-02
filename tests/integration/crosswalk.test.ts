// Using NIST's CSF 2.0 informative references across profiles: related results on assessments, CSF 1.1 results
// carried into a CSF 2.0 assessment as "previously" notes, the API and the library control hints.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, setSetting } from "../../src/lib/db.ts";
import { importProfile, loadBundled, bundledReferences } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, submitAssessment, completeAssessment, assessmentById } from "../../src/lib/profile-assess.ts";
import { relatedResults } from "../../src/lib/related-results.ts";
import { csfForCited } from "../../src/lib/map-suggest.ts";
import { createToken } from "../../src/lib/api.ts";
import * as profileRoute from "../../src/app/api/v1/profiles/[id]/route.ts";
import { user, system, role } from "./fixtures.ts";

const r = (result: string) => ({ result, implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "TEST note" });
const meta = (family: string, title: string, edition: string) => ({ family, title, publisher: "TEST", edition, kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" });
const csfId = (admin: ReturnType<typeof user>) => get<{ id: number }>("SELECT id FROM profiles WHERE family = 'nist-csf' AND edition = '2.0'")?.id ?? loadBundled(admin, "nist-csf", "2.0").id;
const blank = { as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null };

test("related results: an ISO/IEC 27001:2022 result on the same system shows beside the CSF 2.0 Subcategories that list it, and back", () => {
  const admin = user({ admin: true }), issm = user(), sca = user(), outsider = user();
  const sys = system("TEST crosswalk sys"), other = system("TEST crosswalk other");
  role(issm, sys, "ISSM"); role(sca, sys, "SCA"); role(outsider, other, "ISSO");
  const csf = csfId(admin);
  const iso = importProfile(admin, meta("iso-27001", "TEST ISO rel", "2022"), { name: "iso.csv", data: Buffer.from("ID,Title,Text\nA.5.15,TEST access control,TEST\nA.5.1,TEST policies,TEST\n") });
  const ia = createAssessment(issm, { profile_id: iso.id, system_id: sys, name: "TEST ISO on sys", type: "Internal readiness", ...blank });
  saveResult(issm, ia.id, "A.5.15", r("Not satisfied"));
  const ca = createAssessment(issm, { profile_id: csf, system_id: sys, name: "TEST CSF on sys", type: "Internal readiness", ...blank });
  const listing = [...new Set(bundledReferences()[0].rows.filter((x) => x.source === "ISO/IEC 27001:2022" && /\b5\.15\b/.test(x.ref)).map((x) => x.sub))];
  const rel = relatedResults(issm, assessmentById(issm, ca.id)!);
  for (const sub of listing) assert.ok(rel.get(sub)?.some((x) => x.req_ref === "A.5.15" && x.result === "Not satisfied" && x.assessment_id === ia.id), sub);
  // Other systems' assessments never show; the organization scope is separate too.
  const oa = createAssessment(admin, { profile_id: csf, system_id: other, name: "TEST CSF on other", type: "Internal readiness", ...blank });
  assert.equal(relatedResults(admin, assessmentById(admin, oa.id)!).size, 0);
  // Back: a CSF 2.0 result shows beside the ISO requirement.
  saveResult(issm, ca.id, listing[0], r("Satisfied"));
  assert.ok(relatedResults(issm, assessmentById(issm, ia.id)!).get("A.5.15")?.some((x) => x.req_ref === listing[0] && x.result === "Satisfied"));
});

test("a CSF 2.0 assessment started from a completed CSF 1.1 one notes the 1.1 results NIST lists for each Subcategory", () => {
  const admin = user({ admin: true }), sca = user();
  const sys = system("TEST csf11 carry"); role(sca, sys, "SCA");
  const csf = csfId(admin);
  const v11 = importProfile(admin, meta("nist-csf", "TEST CSF 1.1", "1.1"), { name: "csf11.csv", data: Buffer.from("ID,Title,Text\nID.BE-2,TEST,TEST\nID.GV-2,TEST,TEST\n") });
  const old = createAssessment(admin, { profile_id: v11.id, system_id: sys, name: "TEST CSF 1.1", type: "Internal readiness", ...blank });
  saveResult(admin, old.id, "ID.BE-2", r("Satisfied")); saveResult(admin, old.id, "ID.GV-2", r("Partially satisfied"));
  submitAssessment(admin, old.id, ""); completeAssessment(sca, old.id);
  const subs = bundledReferences()[0].rows.filter((x) => x.source === "CSF v1.1" && x.ref === "ID.BE-2").map((x) => x.sub);
  assert.ok(subs.length > 0);
  const n = createAssessment(admin, { profile_id: csf, system_id: sys, name: "TEST CSF 2.0 from 1.1", type: "Internal readiness", ...blank, carry_from: old.id });
  assert.ok((n.carried?.carried.length ?? 0) > 0);
  const prev = get<{ previously: string }>("SELECT previously FROM profile_results WHERE assessment_id = ? AND req_ref = ?", n.id, subs[0])!.previously;
  assert.match(prev, /^CSF 1\.1 .*ID\.BE-2: Satisfied/);
  assert.equal(get<{ result: string }>("SELECT result FROM profile_results WHERE assessment_id = ? AND req_ref = ?", n.id, subs[0])!.result, "Not assessed", "nothing is copied as a result");
});

test("the API and the library control show the references; the hints follow the 800-53 controls a control cites", async () => {
  setSetting("api_enabled", "1");
  const admin = user({ admin: true }), csf = csfId(admin);
  const t = createToken(admin, "TEST refs", "read", 30);
  const res = await profileRoute.GET(new Request(`https://ramp.example.test/api/v1/profiles/${csf}`, { headers: { authorization: `Bearer ${t}` } }), { params: Promise.resolve({ id: String(csf) }) });
  const body = await res.json() as any;
  const gv = body.requirements.find((x: any) => x.ref === "GV.OC-01");
  assert.ok(gv.informative_references.some((g: any) => g.source === "SP 800-53 Rev 5.2.0" && g.refs.includes("PM-11")));
  assert.match(body.references_note, /not an official NIST publication/);
  assert.ok(csfForCited("TEST implements PM-11").some((x) => x.sub === "GV.OC-01" && x.via.includes("PM-11")));
  assert.deepEqual(csfForCited("No citations here"), []);
});
