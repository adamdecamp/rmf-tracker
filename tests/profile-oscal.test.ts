import { test } from "node:test";
import assert from "node:assert/strict";
import { oscalToken, tokensFor, profileCatalog, profileAssessmentResults, OSCAL_VERSION } from "../src/lib/profile-oscal-core.ts";

const uuid = (...p: (string | number)[]) => `u-${p.join("-")}`;
const reqs = [
  { ref: "GV", parent_ref: "", title: "Govern", text: "Govern text", kind: "Domain" },
  { ref: "GV.OC", parent_ref: "GV", title: "Context", text: "", kind: "Domain" },
  { ref: "GV.OC-01", parent_ref: "GV.OC", title: "", text: "Mission is understood", kind: "Requirement" },
  { ref: "4.1", parent_ref: "", title: "Context of the organization", text: "Licensed text", kind: "Requirement" },
  { ref: "4.1(a)", parent_ref: "4.1", title: "Sub", text: "", kind: "Requirement" },
];

test("OSCAL tokens: identifiers kept where valid, prefixed when they start with a digit, unique", () => {
  assert.equal(oscalToken("GV.OC-01"), "GV.OC-01"); assert.equal(oscalToken("12.1.1"), "req-12.1.1"); assert.equal(oscalToken("A 5/15"), "A_5_15");
  const t = tokensFor([{ ...reqs[0], ref: "A/1" }, { ...reqs[0], ref: "A 1" }]);
  assert.deepEqual([...t.values()], ["A_1", "A_1_2"]);
});

test("profile catalog: headings as groups, requirements as controls with labels and statement parts; text only when openly licensed", () => {
  const open = profileCatalog({ id: 1, title: "CSF", edition: "2.0", publisher: "NIST", source: "", license_note: "", content: "Openly licensed" }, reqs, uuid, "2026-11-30T00:00:00Z").catalog as any;
  assert.equal(open.metadata["oscal-version"], OSCAL_VERSION);
  assert.equal(open.groups[0].id, "GV"); assert.equal(open.groups[0].groups[0].controls[0].id, "GV.OC-01");
  assert.equal(open.groups[0].groups[0].controls[0].title, "GV.OC-01", "a requirement without a title is titled by its identifier");
  assert.equal(open.groups[0].groups[0].controls[0].parts[0].prose, "Mission is understood");
  assert.deepEqual(open.controls[0].props, [{ name: "label", value: "4.1" }]); assert.equal(open.controls[0].id, "req-4.1");
  assert.equal(open.controls[0].controls[0].id, "req-4.1_a_", "nested requirements become nested controls");
  const lic = profileCatalog({ id: 2, title: "ISO", edition: "2022", publisher: "", source: "", license_note: "", content: "Customer-provided" }, reqs, uuid, "2026-11-30T00:00:00Z").catalog as any;
  assert.equal(lic.controls[0].parts[0].prose, undefined, "licensed text left out, the statement part kept for findings to point at");
  assert.equal(lic.controls[0].parts[0].id, "req-4.1_smt");
  assert.match(lic.metadata.remarks, /Requirement text is left out/);
});

test("profile assessment results: findings only for recorded results, pointing at the catalog's statements; recorded result kept", () => {
  const a = { id: 7, name: "TEST", status: "Completed", type: "Internal readiness", system: "Sys", as_of: null, period_start: "2026-01-01", period_end: "2026-06-30", created_at: "2026-01-02 00:00:00", completed_at: "2026-07-01 10:00:00", formal_ref: "" };
  const r = (req_ref: string, result: string) => ({ req_ref, result, note: "n", justification: "j", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", assessed_at: "2026-03-01 09:00:00" });
  const doc = profileAssessmentResults(a, { id: 1, title: "CSF", edition: "2.0" }, reqs, [r("GV.OC-01", "Satisfied"), r("4.1", "Partially satisfied"), r("4.1(a)", "Not assessed")], ["Completed"], uuid, "2026-11-30T00:00:00Z", "profile-catalog.json")["assessment-results"] as any;
  assert.ok(doc["import-ap"].href);
  const res = doc.results[0];
  assert.equal(res.start, "2026-01-01T00:00:00Z"); assert.equal(res.end, "2026-06-30T23:59:59Z");
  assert.equal(res.findings.length, 2, "not assessed is not a finding");
  assert.deepEqual(res.findings.map((f: any) => [f.target["target-id"], f.target.status.state, f.props[0].value]), [["GV.OC-01_smt", "satisfied", "Satisfied"], ["req-4.1_smt", "not-satisfied", "Partially satisfied"]]);
  assert.deepEqual(res.observations[0].methods, ["UNKNOWN"]); assert.equal(res.observations[0].collected, "2026-03-01T09:00:00Z");
  assert.equal(res["reviewed-controls"]["control-selections"][0]["include-controls"].length, 3);
  assert.equal(doc["back-matter"].resources[0].rlinks[0].href, "profile-catalog.json");
  assert.ok(doc.metadata.props.every((p: any) => p.ns === "https://ramp.invalid/ns/oscal"));
});
