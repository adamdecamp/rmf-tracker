// Timing of the heavy framework computations at a realistic size (not run in CI):
//   node --experimental-strip-types --no-warnings --import ./tests/harness/register.mjs tests/perf/frameworks.perf.ts
import { run } from "../../src/lib/db.ts";
import { loadBundled, saveLibControl, addMapping, reviewMapping } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult, assessmentById, scoreOf, resultsOf } from "../../src/lib/profile-assess.ts";
import { coverageAndGaps, assessmentPackage } from "../../src/lib/profile-package.ts";
import { relatedResults } from "../../src/lib/related-results.ts";
import { suggestionsFor, profileReferences } from "../../src/lib/map-suggest.ts";
import { postureMatrix } from "../../src/lib/posture.ts";
import { reassessRows } from "../../src/lib/applicability.ts";
import { user, system, role } from "../integration/fixtures.ts";

const t = (label: string, f: () => unknown) => { const s = performance.now(); f(); console.log(`${label.padEnd(44)} ${(performance.now() - s).toFixed(0).padStart(6)} ms`); };

const admin = user({ admin: true }), reviewer = user({ admin: true }), sca = user();
const asvs = loadBundled(admin, "owasp-asvs", "5.0.0").id, csf = loadBundled(admin, "nist-csf", "2.0").id;
const systems = Array.from({ length: 60 }, (_, i) => system(`PERF system ${i}`));
for (const s of systems) role(sca, s, "SCA");
// 300 library controls, a third citing SP 800-53 controls, 400 accepted mappings to ASVS.
const fams = ["AC", "AU", "CM", "IA", "SC", "SI", "RA", "PM"];
for (let i = 0; i < 300; i++) saveLibControl(admin, null, { ref: `PERF-${i}`, title: `Perf control ${i} access logging configuration`, statement: i % 3 ? `Statement ${i} about passwords, sessions and tokens.` : `Implements ${fams[i % 8]}-${(i % 12) + 1}.`, owner_id: null, status: "Active" });
const asvsReqs = (await import("../../src/lib/profiles.ts")).profileReqs(asvs).filter((r) => r.kind === "Requirement");
for (let i = 0; i < 400; i++) { const c = (i % 300) + 1; try { addMapping(admin, { control_id: c, profile_id: asvs, req_ref: asvsReqs[i % asvsReqs.length].ref, relation: "Partial", rationale: "PERF", limitations: "PERF", confidence: "Medium" }); } catch { /* dup */ } }
run("UPDATE lib_mappings SET review = 'Accepted', reviewed_by = ?", reviewer.id);
// An ASVS assessment on one system with every requirement recorded; CSF assessments on all systems.
const a = createAssessment(sca, { profile_id: asvs, system_id: systems[0], name: "PERF ASVS", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
for (const r of asvsReqs) saveResult(sca, a.id, r.ref, { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
for (const s of systems) createAssessment(sca, { profile_id: csf, system_id: s, name: "PERF CSF", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
const A = assessmentById(sca, a.id)!;
console.log(`ASVS requirements ${asvsReqs.length}, library controls 300, systems ${systems.length}`);
t("scoreOf (ASVS)", () => scoreOf(A));
t("resultsOf (ASVS)", () => resultsOf(A.id));
t("coverageAndGaps (ASVS, 400 mappings)", () => coverageAndGaps(sca, A));
t("relatedResults (ASVS)", () => relatedResults(sca, A));
t("suggestionsFor (ASVS)", () => suggestionsFor(asvs));
t("suggestionsFor (CSF 2.0, with references)", () => suggestionsFor(csf));
t("profileReferences (CSF 2.0)", () => profileReferences({ id: csf, family: "nist-csf", edition: "2.0" }));
t("postureMatrix (admin, 60 systems)", () => postureMatrix(admin));
t("reassessRows", () => reassessRows());
t("assessmentPackage (ASVS)", () => assessmentPackage(sca, A));
const { reusableFor } = await import("../../src/lib/lib-evidence.ts");
const { findingsForRequirement } = await import("../../src/lib/lib-findings.ts");
t("page rows: reusableFor + findings (345 rows)", () => { for (const r of resultsOf(A.id)) { reusableFor(sca, A.profile_id, r.req_ref, A, A.system_id); findingsForRequirement(sca, A.profile_id, r.req_ref, A.system_id); } });
