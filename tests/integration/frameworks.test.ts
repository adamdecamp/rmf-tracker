// Framework profiles end to end against a database: two-person review, suggestions carried across editions,
// the evidence package, gap analysis and reminders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { importProfile, saveLibControl, addMapping, reviewMapping, bulkReview, profileMappings } from "../../src/lib/profiles.ts";
import { suggestionsFor, proposeSuggested, dismissSuggested, restoreDismissed, dismissedFor } from "../../src/lib/map-suggest.ts";
import { createAssessment, saveResult, assessmentById, deleteAssessment } from "../../src/lib/profile-assess.ts";
import { addEvidence, reviewEvidence, libraryWaitingOn } from "../../src/lib/lib-evidence.ts";
import { assessmentPackage, coverageAndGaps } from "../../src/lib/profile-package.ts";
import { unzipAll } from "../../src/lib/backup-crypto-core.ts";
import { sha256 } from "../../src/lib/package-core.ts";
import { user, system, role } from "./fixtures.ts";

const meta = (edition: string) => ({ family: "test-iso", title: "TEST ISO-like profile", publisher: "TEST", edition, kind: "Management system standard", content: "Customer-provided", source: "hand-written", license_note: "test only", effective_from: "", effective_to: "" });
const csv = (rows: string[]) => Buffer.from(["ID,Title,Text,Type", ...rows].join("\n"));

test("profiles: two-person review, carried suggestions, dismissals, evidence package and gaps", () => {
  const a1 = user({ admin: true, name: "author" }), a2 = user({ admin: true, name: "reviewer" });
  const e1 = importProfile(a1, meta("2013"), { name: "p1.csv", data: csv(["A.1,Access control,Review user access to systems (AC-2).,Requirement", "A.2,Logging,Keep logs of user activity.,Requirement", "A.3,Backups,Test restores of backups.,Requirement"]) });
  const ctl = saveLibControl(a1, null, { ref: "TEST-AC-1", title: "Quarterly access review", statement: "User access to systems is reviewed every quarter. Implements AC-2.", owner_id: null, status: "Active" });
  const ctl2 = saveLibControl(a1, null, { ref: "TEST-LG-1", title: "Central logging", statement: "Logs of user activity are kept centrally for a year.", owner_id: null, status: "Active" });

  // Two-person review: the author can't accept; someone else can.
  const m = addMapping(a1, { control_id: ctl, profile_id: e1.id, req_ref: "A.1", relation: "Full", rationale: "TEST", limitations: "", confidence: "High" });
  assert.throws(() => reviewMapping(a1, m, "Accepted", ""), /someone other|own/i);
  reviewMapping(a2, m, "Accepted", "");
  assert.throws(() => addMapping(a1, { control_id: ctl, profile_id: e1.id, req_ref: "A.9", relation: "Full", rationale: "x", limitations: "", confidence: "High" }), /not in this profile edition/);
  assert.throws(() => addMapping(a1, { control_id: ctl, profile_id: e1.id, req_ref: "A.2", relation: "Partial", rationale: "x", limitations: "", confidence: "High" }), /limitations/);

  // A new edition: the accepted mapping is offered again (unchanged text keeps confidence), wording suggests the logging control.
  const e2 = importProfile(a1, meta("2022"), { name: "p2.csv", data: csv(["A.1,Access control,Review user access to systems (AC-2).,Requirement", "A.2,Logging,Keep logs of user activity for a year.,Requirement", "A.4,New,Something new.,Requirement"]) });
  const sugg = suggestionsFor(e2.id);
  const carried = sugg.find((s) => s.source === "Earlier edition" && s.req_ref === "A.1");
  assert.ok(carried); assert.equal(carried!.confidence, "High"); assert.equal(carried!.relation, "Full");
  const text = sugg.find((s) => s.source === "Text similarity" && s.req_ref === "A.2" && s.control_id === ctl2);
  assert.ok(text, "shared wording suggests the logging control"); assert.equal(text!.relation, "Supporting");
  assert.match(proposeSuggested(a1, e2.id, [`${ctl}|A.1`], { relation: "", note: "" }), /Proposed 1 mapping/);
  assert.equal(profileMappings(e2.id).find((x) => x.req_ref === "A.1")!.origin, "Suggested");
  assert.equal(profileMappings(e2.id).find((x) => x.req_ref === "A.1")!.review, "Awaiting review", "a suggestion is never coverage until reviewed");
  assert.throws(() => proposeSuggested(a1, e2.id, [`${ctl}|A.1`], { relation: "", note: "" }), /None of the chosen suggestions is still offered/);
  dismissSuggested(a1, e2.id, [`${ctl2}|A.2`], "TEST not now");
  assert.ok(!suggestionsFor(e2.id).some((s) => s.control_id === ctl2 && s.req_ref === "A.2"));
  restoreDismissed(a1, dismissedFor(e2.id)[0].id);
  assert.ok(suggestionsFor(e2.id).some((s) => s.control_id === ctl2 && s.req_ref === "A.2"));

  // The waiting list shows a reviewer what others proposed, never their own.
  assert.ok(libraryWaitingOn(a2).mappings.some((x) => x.req_ref === "A.1" && x.profile.includes("TEST")));
  assert.ok(!libraryWaitingOn(a1).mappings.some((x) => x.req_ref === "A.1" && x.edition === "2022"));
  assert.match(bulkReview(a1, profileMappings(e2.id).map((x) => x.id), "Accepted", ""), /1 of your own skipped/);
  bulkReview(a2, profileMappings(e2.id).map((x) => x.id), "Accepted", "");

  // Evidence on the control, accepted by someone else, then an assessment with a shortfall.
  const ev = addEvidence(a1, ctl, { kind: "Access review", title: "TEST Q3 access review", reference: "TEST-1", source_product: "", system_id: null, artifact_id: null, collected_on: "2026-10-01", valid_until: "2027-01-01" });
  reviewEvidence(a2, ev, "Accepted", "");
  const as = createAssessment(a1, { profile_id: e2.id, system_id: null, name: "TEST readiness", type: "Internal readiness", as_of: "2026-11-30", period_start: "", period_end: "", assessor: "TEST", formal_ref: "", carry_from: null });
  const blank = { implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" };
  saveResult(a1, as.id, "A.1", { ...blank, result: "Satisfied" });
  saveResult(a1, as.id, "A.2", { ...blank, result: "Not satisfied", note: "TEST logs kept only 90 days", remediation: "Open" });
  assert.throws(() => deleteAssessment(a1, as.id), /Results are recorded/);
  const a = assessmentById(a1, as.id)!;
  const { coverage, gaps } = coverageAndGaps(a1, a);
  assert.equal(coverage.assessed, 2); assert.equal(coverage.total, 3);
  assert.deepEqual(gaps.map((g) => g.ref), ["A.2", "A.4"], "the shortfall first, then the unmapped, unassessed requirement");

  // The package: the expected files, every hash right, the standing stated, requirement text left out.
  const pkg = assessmentPackage(a1, a);
  const files = new Map(unzipAll(pkg.body).map((f) => [f.name, f.data]));
  for (const f of ["README.txt", "results.csv", "mappings.csv", "evidence.csv", "tool-findings.csv", "gaps.csv", "requirements.csv", "manifest.json", "SHA256SUMS.txt"]) assert.ok(files.has(f), f);
  for (const line of files.get("SHA256SUMS.txt")!.toString().trim().split("\n")) { const [h, name] = line.split("  "); assert.equal(sha256(files.get(name)!), h, name); }
  const readme = files.get("README.txt")!.toString();
  assert.match(readme, /NOT FINAL/); assert.match(readme, /not an audit opinion, attestation, certification or authorization/);
  assert.ok(!files.get("requirements.csv")!.toString().includes("Review user access to systems"), "requirement text is not in the package");
  const ar = JSON.parse(files.get("oscal/assessment-results.json")!.toString())["assessment-results"], cat = JSON.parse(files.get("oscal/profile-catalog.json")!.toString()).catalog;
  assert.equal(ar.metadata["oscal-version"], "1.1.2"); assert.ok(ar.results[0].findings.length >= 1);
  assert.ok(!JSON.stringify(cat).includes("Review user access to systems"), "nor in the OSCAL catalog of a licensed profile");
  assert.match(files.get("evidence.csv")!.toString(), /TEST Q3 access review/);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM audit_log WHERE action = 'Exported profile assessment package'")!.n, 1);

  // A non-administrator on no system can still read an organization assessment but can't record results in it.
  const viewer = user(); role(viewer, system("TEST other"), "VIEW");
  assert.ok(assessmentById(viewer, as.id));
  assert.throws(() => saveResult(viewer, as.id, "A.4", { ...blank, result: "Satisfied" }), /Only an administrator/);
});
