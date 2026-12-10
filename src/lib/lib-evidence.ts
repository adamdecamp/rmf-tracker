import "server-only";
import { isDate } from "./accred-core";
import { all, get, run } from "./db";
import { audit, canView, type User } from "./auth";
import { evidenceProblem, evidenceReviewProblem, evidenceState, fitsPeriod, EVIDENCE_KINDS } from "./lib-evidence-core";
export * from "./lib-evidence-core";

export type LibEvidence = { id: number; control_id: number; control_ref: string; control_title: string; kind: string; title: string; reference: string; source_product: string;
  system_id: number | null; system: string | null; artifact_id: number | null; artifact: string | null; collected_on: string | null; valid_until: string | null;
  review: string; review_note: string; reviewed_by: number | null; reviewer: string | null; reviewed_at: string | null; added_by: number | null; adder: string | null; added_at: string };

const SELECT = `SELECT e.*, c.ref control_ref, c.title control_title, s.name system, a.title artifact, r.display_name reviewer, ad.display_name adder
  FROM lib_evidence e JOIN lib_controls c ON c.id = e.control_id LEFT JOIN systems s ON s.id = e.system_id LEFT JOIN artifacts a ON a.id = e.artifact_id
  LEFT JOIN users r ON r.id = e.reviewed_by LEFT JOIN users ad ON ad.id = e.added_by`;
const today = () => new Date().toISOString().slice(0, 10);

/** Evidence about one system is shown only to those who can see that system (organization isolation). */
const visible = (u: User, e: { system_id: number | null }) => !e.system_id || canView(u, e.system_id);
export const allEvidence = (u: User) => all<LibEvidence>(`${SELECT} ORDER BY e.added_at DESC`).filter((e) => visible(u, e));
export const controlEvidence = (u: User, controlId: number) => all<LibEvidence>(`${SELECT} WHERE e.control_id = ? ORDER BY e.collected_on DESC`, controlId).filter((e) => visible(u, e));
export const stateOf = (e: LibEvidence) => evidenceState(e, today());

/** Who adds evidence to a control: an administrator or the control's owner. */
const mayAdd = (u: User, controlId: number) => u.is_admin || !!get("SELECT 1 AS x FROM lib_controls WHERE id = ? AND owner_id = ?", controlId, u.id);
const date = (v: string, label: string) => { if (!v) return null; if (!isDate(v)) throw new Error(`${label}: enter a date.`); return v; };

export function addEvidence(u: User, controlId: number, x: { kind: string; title: string; reference: string; source_product: string; system_id: number | null; artifact_id: number | null; collected_on: string; valid_until: string }) {
  if (!get("SELECT 1 AS x FROM lib_controls WHERE id = ?", controlId)) throw new Error("Control not found.");
  if (!mayAdd(u, controlId)) throw new Error("Only an administrator or the control's owner adds evidence to it.");
  const d = { collected_on: date(x.collected_on, "Collected"), valid_until: date(x.valid_until, "Valid until") };
  const p = evidenceProblem({ kind: x.kind, title: x.title, ...d, today: today() }); if (p) throw new Error(p);
  if (x.system_id && !canView(u, x.system_id)) throw new Error("System not found.");
  if (x.artifact_id && (!x.system_id || !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", x.artifact_id, x.system_id))) throw new Error("Choose an artifact of the chosen system.");
  const id = Number(run(`INSERT INTO lib_evidence(control_id, kind, title, reference, source_product, system_id, artifact_id, collected_on, valid_until, added_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    controlId, EVIDENCE_KINDS.find((k) => k === x.kind)!, x.title.trim().slice(0, 300), x.reference.trim().slice(0, 500), x.source_product.trim().slice(0, 200), x.system_id, x.artifact_id, d.collected_on, d.valid_until, u.id).lastInsertRowid);
  audit(u, "Added control evidence", { system: x.system_id ?? undefined, entity: "lib_evidence", id, details: { control_id: controlId, kind: x.kind } });
  return id;
}

export function reviewEvidence(u: User, id: number, review: string, note: string) {
  if (!u.is_admin) throw new Error("Only an administrator reviews control evidence.");
  const e = get<{ added_by: number | null; system_id: number | null }>("SELECT added_by, system_id FROM lib_evidence WHERE id = ?", id);
  if (!e) throw new Error("Evidence not found.");
  const p = evidenceReviewProblem({ review, addedBy: e.added_by, reviewer: u.id, note }); if (p) throw new Error(p);
  run("UPDATE lib_evidence SET review = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?", review, note.trim().slice(0, 2000), u.id, id);
  audit(u, "Reviewed control evidence", { system: e.system_id ?? undefined, entity: "lib_evidence", id, details: { review } });
}

export function deleteEvidence(u: User, id: number) {
  const e = get<{ control_id: number; system_id: number | null; title: string }>("SELECT control_id, system_id, title FROM lib_evidence WHERE id = ?", id);
  if (!e) throw new Error("Evidence not found.");
  if (!mayAdd(u, e.control_id)) throw new Error("Only an administrator or the control's owner removes its evidence.");
  run("DELETE FROM lib_evidence WHERE id = ?", id);
  audit(u, "Removed control evidence", { system: e.system_id ?? undefined, entity: "lib_evidence", id, details: { control_id: e.control_id, title: e.title.slice(0, 120) } });
}

/**
 * Evidence an assessor might reuse for one requirement: accepted evidence on controls with an accepted mapping to it,
 * and whether each fits the assessment's window. A suggestion only; the assessor records the result.
 */
export function reusableFor(u: User, profileId: number, reqRef: string, window: { as_of: string | null; period_start: string | null; period_end: string | null }, systemId: number | null) {
  return all<LibEvidence & { relation: string }>(`${SELECT.replace("SELECT e.*", "SELECT e.*, m.relation")} JOIN lib_mappings m ON m.control_id = e.control_id
    WHERE m.profile_id = ? AND m.req_ref = ? AND m.review = 'Accepted' AND e.review = 'Accepted' AND (e.system_id IS NULL OR e.system_id IS ?) ORDER BY e.collected_on DESC`, profileId, reqRef, systemId)
    .filter((e) => visible(u, e)).map((e) => ({ ...e, fit: fitsPeriod(e, window), state: evidenceState(e, today()) }));
}

/**
 * Library reviews waiting on this user: mappings and evidence someone else proposed, which an administrator other
 * than the author accepts or rejects (two-person review). Evidence on systems the user can't see is left out.
 */
export function libraryWaitingOn(u: User) {
  if (!u.is_admin) return { mappings: [], evidence: [] };
  const mappings = all<{ id: number; control_id: number; control_ref: string; profile: string; edition: string; req_ref: string; relation: string; origin: string; creator: string | null; created_at: string }>(
    `SELECT m.id, m.control_id, c.ref control_ref, p.title profile, p.edition, m.req_ref, m.relation, m.origin, cu.display_name creator, m.created_at
     FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id JOIN profiles p ON p.id = m.profile_id LEFT JOIN users cu ON cu.id = m.created_by
     WHERE m.review = 'Awaiting review' AND (m.created_by IS NULL OR m.created_by <> ?) ORDER BY m.created_at LIMIT 500`, u.id);
  const evidence = all<LibEvidence>(`${SELECT} WHERE e.review = 'Awaiting review' AND (e.added_by IS NULL OR e.added_by <> ?) ORDER BY e.added_at LIMIT 500`, u.id).filter((e) => visible(u, e));
  return { mappings, evidence };
}
