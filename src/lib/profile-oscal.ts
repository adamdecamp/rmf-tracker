import "server-only";
import { getSetting } from "./db";
import { profile, profileReqs } from "./profiles";
import { resultsOf, packageStanding, type PAssessment } from "./profile-assess";
import { uuidFor } from "./oscal";
import { profileCatalog, profileAssessmentResults, RAMP_NS } from "./profile-oscal-core";

const marking = () => (getSetting("classification_banner") || "").trim();
const withMarking = <T extends Record<string, any>>(doc: T, key: string): T => {
  const m = marking(); if (!m) return doc;
  const md = doc[key].metadata; md.props = [...(md.props ?? []), { name: "marking", ns: RAMP_NS, value: m }];
  return doc;
};

/** The profile edition of an assessment as an OSCAL catalog. */
export function oscalProfileCatalog(profileId: number) {
  const p = profile(profileId);
  if (!p) throw new Error("Profile not found.");
  return withMarking(profileCatalog(p, profileReqs(p.id), uuidFor, new Date().toISOString()), "catalog");
}

/** One profile assessment as OSCAL assessment results, pointing at its catalog file. */
export function oscalProfileResults(a: PAssessment, catalogHref = "profile-catalog.json") {
  const p = profile(a.profile_id);
  if (!p) throw new Error("Profile not found.");
  const rows = resultsOf(a.id).map((r) => ({ req_ref: r.req_ref, result: r.result, note: r.note, justification: r.justification, implementation: r.implementation, evidence: r.evidence, evidence_ref: [r.artifact, r.evidence_ref].filter(Boolean).join(" · "), assessed_at: r.assessed_at }));
  return withMarking(profileAssessmentResults(a, p, profileReqs(p.id), rows, packageStanding(a), uuidFor, new Date().toISOString(), catalogHref), "assessment-results");
}
