import "server-only";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { families } from "./catalog";
import { coverage, docState, docProblem, familyOfDashOne, type Doc } from "./policy-core";
export * from "./policy-core";

export type PolicyDoc = Doc & {
  owner: string; version: string; approved_by: string; location: string; notes: string;
  filename: string | null; stored_name: string | null; sha256: string | null; size: number | null;
  updated_at: string; updater: string | null;
};
const SELECT = "SELECT d.*, u.display_name AS updater FROM policy_docs d LEFT JOIN users u ON u.id = d.updated_by";
const today = () => new Date().toISOString().slice(0, 10);

export const policyDocs = () => all<PolicyDoc>(`${SELECT} ORDER BY d.family, d.kind, d.title`);
export const policyDoc = (id: number) => get<PolicyDoc>(`${SELECT} WHERE d.id = ?`, id) ?? null;
export const policyReviews = (docId: number) => all<{ id: number; reviewed_on: string; outcome: string; note: string; version: string; reviewer: string | null }>(
  "SELECT r.*, u.display_name AS reviewer FROM policy_reviews r LEFT JOIN users u ON u.id = r.reviewed_by WHERE r.doc_id = ? ORDER BY r.reviewed_on DESC, r.id DESC", docId);

/** Coverage of every control family, in catalog order. */
export function familyCoverage() {
  const docs = policyDocs(), day = today();
  return families().map((f) => ({ ...coverage(f.id, docs, day), title: f.title, docs: docs.filter((d) => d.family === f.id) }));
}

/** For a family's -1 control: its coverage and documents; null for any other control. */
export function coverageForControl(controlId: string) {
  const fam = familyOfDashOne(controlId);
  if (!fam) return null;
  const docs = policyDocs();
  return { ...coverage(fam, docs, today()), docs: docs.filter((d) => d.family === fam && d.status !== "Retired") };
}

export const stateOf = (d: Doc) => docState(d, today());

function requireOrgAdmin(u: User) {
  if (!u.is_admin) throw new Error("Only an administrator can manage organization policies.");
}

export type DocInput = { family: string; kind: string; title: string; status: string; owner: string; version: string; approved_by: string; approved_date: string | null; last_review: string | null; review_months: number; location: string; notes: string };
export type FileMeta = { filename: string; stored_name: string; sha256: string; size: number };

/** Save a document; with a new file, returns the stored name of the file it replaced, for the caller to remove. */
export function saveDoc(u: User, id: number | null, x: DocInput, file: FileMeta | null): { id: number; replaced: string | null } {
  requireOrgAdmin(u);
  const p = docProblem(x, families().map((f) => f.id), today());
  if (p) throw new Error(p);
  const t = (v: string, n = 200) => v.trim().slice(0, n);
  const vals = [x.family, x.kind, t(x.title, 300), x.status, t(x.owner), t(x.version, 40), t(x.approved_by), x.approved_date, x.last_review, x.review_months, t(x.location, 500), x.notes.slice(0, 4000), u.id] as const;
  let replaced: string | null = null;
  if (id) {
    const before = policyDoc(id);
    if (!before) throw new Error("Document not found.");
    // Approval is part of the record: a document past Draft doesn't go back to it (where it could then be deleted).
    if (before.status !== "Draft" && x.status === "Draft") throw new Error("An approved document can't go back to Draft: record a review with its new version, or retire it.");
    if (file && before.stored_name && before.stored_name !== file.stored_name) replaced = before.stored_name;
    run(`UPDATE policy_docs SET family = ?, kind = ?, title = ?, status = ?, owner = ?, version = ?, approved_by = ?, approved_date = ?, last_review = ?, review_months = ?, location = ?, notes = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  } else {
    id = Number(run("INSERT INTO policy_docs(family, kind, title, status, owner, version, approved_by, approved_date, last_review, review_months, location, notes, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", ...vals).lastInsertRowid);
  }
  if (file) run("UPDATE policy_docs SET filename = ?, stored_name = ?, sha256 = ?, size = ? WHERE id = ?", file.filename, file.stored_name, file.sha256, file.size, id);
  audit(u, "Saved policy document", { entity: "policy_doc", id, details: { family: x.family.toUpperCase(), kind: x.kind, title: x.title, status: x.status, version: x.version || undefined, approved: x.approved_date ?? undefined, file: file ? { name: file.filename, sha256: file.sha256 } : undefined } });
  return { id, replaced };
}

/** Record a periodic review (the "-1" controls' review-and-update requirement). */
export function recordReview(u: User, id: number, x: { reviewed_on: string; outcome: string; version: string; note: string }) {
  requireOrgAdmin(u);
  const d = policyDoc(id);
  if (!d) throw new Error("Document not found.");
  if (d.status !== "Approved") throw new Error("Only an approved document is reviewed; approve it first.");
  if (!["No changes", "Updated"].includes(x.outcome)) throw new Error("Choose the review outcome.");
  if (x.reviewed_on > today()) throw new Error("The review date is in the future.");
  if (d.approved_date && x.reviewed_on < d.approved_date) throw new Error("The review is before the approval date.");
  if (x.outcome === "Updated" && !x.version.trim()) throw new Error("Give the new version number.");
  run("INSERT INTO policy_reviews(doc_id, reviewed_on, outcome, version, note, reviewed_by) VALUES (?,?,?,?,?,?)", id, x.reviewed_on, x.outcome, x.version.trim().slice(0, 40), x.note.trim().slice(0, 2000), u.id);
  run("UPDATE policy_docs SET last_review = CASE WHEN last_review IS NULL OR last_review < ? THEN ? ELSE last_review END, version = CASE WHEN ? <> '' THEN ? ELSE version END, updated_by = ?, updated_at = datetime('now') WHERE id = ?",
    x.reviewed_on, x.reviewed_on, x.version.trim(), x.version.trim(), u.id, id);
  audit(u, "Reviewed policy document", { entity: "policy_doc", id, details: { title: d.title, on: x.reviewed_on, outcome: x.outcome, version: x.version.trim() || undefined } });
}

/**
 * Drafts never approved can be deleted; approved documents are retired instead so the record stays. A draft that carries
 * an approval date or a recorded review (as one set back to Draft before that was refused could) can't be deleted either.
 */
export function deleteDoc(u: User, id: number) {
  requireOrgAdmin(u);
  const d = policyDoc(id);
  if (!d) throw new Error("Document not found.");
  if (d.status !== "Draft") throw new Error("Only drafts can be deleted; retire an approved document instead.");
  if (d.approved_date || get("SELECT 1 AS x FROM policy_reviews WHERE doc_id = ?", id))
    throw new Error("This document was approved before, so its record stays: retire it instead of deleting it.");
  run("DELETE FROM policy_docs WHERE id = ?", id);
  audit(u, "Deleted policy document", { entity: "policy_doc", id, details: { title: d.title } });
  return d.stored_name;
}
