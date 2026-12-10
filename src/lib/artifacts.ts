import "server-only";
import { all, get, run } from "./db";
import { systemRows } from "./org-batch";
import { audit, assertRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { editProblem, nextAfterReview, summary, stateOf, pickerChoices } from "./artifact-core";
export * from "./artifact-core";

export type ArtifactRow = {
  id: number; system_id: number; title: string; category: string; filename: string; size: number; sha256: string; uploaded_at: string; expires_at: string | null;
  control_id: string | null; poam_id: number | null; assessment_id: number | null; who: string | null;
  supersedes_id: number | null; superseded_at: string | null; reviewed_at: string | null; reviewer: string | null;
};
const SELECT = "SELECT a.*, u.display_name AS who, r.display_name AS reviewer FROM artifacts a LEFT JOIN users u ON u.id = a.uploaded_by LEFT JOIN users r ON r.id = a.reviewed_by";
const today = () => new Date().toISOString().slice(0, 10);

export const artifactsFor = (systemId: number, history = false) =>
  systemRows<ArtifactRow>(`artifactsFor ${history}`, systemId, "a.system_id", (where, by) => `${SELECT} WHERE ${where}${history ? "" : " AND a.superseded_at IS NULL"} ORDER BY ${by}a.category, a.id DESC`);
export const artifactById = (systemId: number, id: number) => get<ArtifactRow>(`${SELECT} WHERE a.system_id = ? AND a.id = ?`, systemId, id) ?? null;

/** Every version of an artifact, newest first (following the supersedes chain both ways). */
export function versions(systemId: number, id: number): ArtifactRow[] {
  let head = artifactById(systemId, id);
  for (let i = 0; head && head.superseded_at && i < 500; i++) {
    const next = get<{ id: number }>("SELECT id FROM artifacts WHERE supersedes_id = ? AND system_id = ?", head.id, systemId);
    if (!next) break;
    head = artifactById(systemId, next.id);
  }
  const out: ArtifactRow[] = [];
  for (let cur = head; cur && out.length < 500; cur = cur.supersedes_id ? artifactById(systemId, cur.supersedes_id) : null) out.push(cur);
  return out;
}

export function artifactPicture(systemId: number) {
  const list = all<{ expires_at: string | null; superseded_at: string | null }>("SELECT expires_at, superseded_at FROM artifacts WHERE system_id = ?", systemId);
  return summary(list, today());
}
export const overdueArtifacts = (systemId: number) =>
  artifactsFor(systemId).filter((a) => stateOf(a, today()) === "Review overdue" || stateOf(a, today()) === "Review due soon");

const EDIT = [...EDITOR_ROLES, "SCA"] as const;

export function updateArtifact(u: User, systemId: number, id: number, x: { title: string; category: string; control_id: string | null; expires_at: string | null }) {
  assertRole(u, systemId, [...EDIT], "edit artifacts");
  const a = artifactById(systemId, id);
  if (!a) throw new Error("Artifact not found.");
  if (a.superseded_at) throw new Error("This version has been superseded; edit the current version.");
  if (x.control_id && !get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ?", systemId, x.control_id)) throw new Error("That control is not selected for this system.");
  const p = editProblem(x, today());
  if (p) throw new Error(p);
  run("UPDATE artifacts SET title = ?, category = ?, control_id = ?, expires_at = ? WHERE id = ?", x.title.trim().slice(0, 300), x.category, x.control_id, x.expires_at, id);
  audit(u, "Updated artifact details", { system: systemId, entity: "artifact", id, details: { title: x.title, category: x.category, control: x.control_id, review_by: x.expires_at } });
}

/** Record that the artifact was reviewed and is still accurate; the next review moves on a cycle. */
export function reviewArtifact(u: User, systemId: number, id: number, months: number | null) {
  assertRole(u, systemId, [...EDIT], "review artifacts");
  const a = artifactById(systemId, id);
  if (!a) throw new Error("Artifact not found.");
  if (a.superseded_at) throw new Error("This version has been superseded; review the current version.");
  if (months != null && (!Number.isInteger(months) || months < 1 || months > 60)) throw new Error("Review again in 1 to 60 months.");
  const next = nextAfterReview(a.category, today(), months ?? undefined);
  run("UPDATE artifacts SET reviewed_at = datetime('now'), reviewed_by = ?, expires_at = ? WHERE id = ?", u.id, next, id);
  audit(u, "Reviewed artifact", { system: systemId, entity: "artifact", id, details: { title: a.title, next_review: next } });
  return next;
}

/** After a new file is stored, make it the current version of `oldId`, carrying the old version's links. */
export function supersede(u: User, systemId: number, oldId: number, newId: number) {
  const old = artifactById(systemId, oldId);
  if (!old) throw new Error("Artifact not found.");
  run("UPDATE artifacts SET supersedes_id = ?, control_id = COALESCE(control_id, ?), poam_id = COALESCE(poam_id, ?), assessment_id = COALESCE(assessment_id, ?) WHERE id = ?", oldId, old.control_id, old.poam_id, old.assessment_id, newId);
  run("UPDATE artifacts SET superseded_at = datetime('now'), superseded_by = ? WHERE id = ?", u.id, oldId);
  audit(u, "Uploaded new artifact version", { system: systemId, entity: "artifact", id: newId, details: { replaces: oldId, title: old.title } });
}

/** Documents for a form's picker on the system: the 200 newest current ones (category `first` listed first), plus the ones the record(s) already link. */
export function artifactChoices(systemId: number, linked: (number | null | undefined)[] = [], first?: string) {
  const ids = [...new Set(linked.filter((x): x is number => typeof x === "number" && x > 0))];
  const current = all<{ id: number; title: string; category: string; superseded_at: string | null }>(`SELECT id, title, category, superseded_at FROM artifacts WHERE system_id = ? AND superseded_at IS NULL ORDER BY ${first ? "category <> ?, " : ""}uploaded_at DESC LIMIT 200`, systemId, ...(first ? [first] : []));
  const kept = ids.length ? all<{ id: number; title: string; category: string; superseded_at: string | null }>(`SELECT id, title, category, superseded_at FROM artifacts WHERE system_id = ? AND id IN (${ids.map(() => "?").join(",")})`, systemId, ...ids) : [];
  return pickerChoices(current, kept);
}
