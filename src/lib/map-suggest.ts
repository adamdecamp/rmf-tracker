import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { textSuggestions, carriedSuggestions, mergeSuggestions, referenceSuggestions, pairKey, type Suggestion, type SugReq } from "./map-suggest-core";
import { bundledReferences } from "./profiles";
import { RELATIONS } from "./profiles-core";
export * from "./map-suggest-core";

const MANAGE = (u: User) => { if (!u.is_admin) throw new Error("Only an administrator proposes mappings from suggestions."); };

export type Dismissed = { id: number; control_id: number; control_ref: string; req_ref: string; note: string; dismissed_at: string; by: string | null };

/** Pairs already mapped to this edition (in any review state, rejected included) or dismissed. */
function skipSet(pid: number) {
  return new Set([
    ...all<{ control_id: number; req_ref: string }>("SELECT control_id, req_ref FROM lib_mappings WHERE profile_id = ?", pid),
    ...all<{ control_id: number; req_ref: string }>("SELECT control_id, req_ref FROM lib_suggest_dismissed WHERE profile_id = ?", pid),
  ].map((x) => pairKey(x.control_id, x.req_ref)));
}

const reqsOf = (pid: number) => all<SugReq>("SELECT ref, title, text, kind FROM profile_reqs WHERE profile_id = ? ORDER BY sort", pid);

/** Suggestions for one profile edition, computed on request: carried from earlier editions, then text similarity. */
export function suggestionsFor(pid: number, opts: { min?: number; perReq?: number } = {}): Suggestion[] {
  const p = get<{ family: string; edition: string }>("SELECT family, edition FROM profiles WHERE id = ?", pid);
  if (!p) return [];
  const skip = skipSet(pid), to = reqsOf(pid);
  const carried = all<{ id: number; edition: string }>("SELECT id, edition FROM profiles WHERE family = ? AND id <> ? ORDER BY imported_at DESC, id DESC", p.family, pid)
    .map((e) => carriedSuggestions(e.edition, reqsOf(e.id), to,
      all<{ control_id: number; req_ref: string; relation: "Full"; limitations: string; confidence: "High" }>(
        "SELECT m.control_id, m.req_ref, m.relation, m.limitations, m.confidence FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id WHERE m.profile_id = ? AND m.review = 'Accepted' AND c.status = 'Active'", e.id), skip));
  const controls = all<{ id: number; ref: string; title: string; statement: string }>("SELECT id, ref, title, statement FROM lib_controls WHERE status = 'Active'");
  const refs = bundledReferences().filter((r) => r.intact && r.family === p.family && r.edition === p.edition)
    .map((r) => referenceSuggestions(controls, to, r.pairs, skip, r.label));
  return mergeSuggestions(...carried, ...refs, textSuggestions(controls, to, skip, opts));
}

export const dismissedFor = (pid: number) => all<Dismissed>(`SELECT d.id, d.control_id, c.ref control_ref, d.req_ref, d.note, d.dismissed_at, u.display_name by
  FROM lib_suggest_dismissed d JOIN lib_controls c ON c.id = d.control_id LEFT JOIN users u ON u.id = d.dismissed_by WHERE d.profile_id = ? ORDER BY d.dismissed_at DESC`, pid);

/** The chosen suggestions, recomputed now so only pairs still suggested are acted on. */
function chosen(pid: number, picks: string[]) {
  const want = new Set(picks);
  if (!want.size) throw new Error("Choose at least one suggestion.");
  const found = suggestionsFor(pid, { min: 0, perReq: 1000 }).filter((s) => want.has(pairKey(s.control_id, s.req_ref)));
  return { found, gone: want.size - found.length };
}

/**
 * Propose the chosen suggestions as mappings: origin Suggested, awaiting review, with the suggestion's basis as the
 * rationale. Like every mapping they count toward coverage only after someone other than the proposer accepts them.
 */
export function proposeSuggested(u: User, pid: number, picks: string[], x: { relation: string; note: string }): string {
  MANAGE(u);
  const relation = x.relation ? RELATIONS.find((r) => r === x.relation) : undefined;
  if (x.relation && !relation) throw new Error("Relationship: choose one of the listed values.");
  const { found, gone } = chosen(pid, picks);
  if (!found.length) throw new Error("None of the chosen suggestions is still offered: they were mapped or dismissed meanwhile.");
  const note = x.note.trim().slice(0, 1000);
  tx(() => { for (const s of found) {
    const rel = relation ?? s.relation;
    const lim = rel === s.relation ? s.limitations : rel === "Full" ? "" : s.limitations || "Proposed from a suggestion; the reviewer confirms what is not covered.";
    run(`INSERT INTO lib_mappings(control_id, profile_id, req_ref, relation, rationale, limitations, confidence, origin, created_by) VALUES (?,?,?,?,?,?,?, 'Suggested', ?)`,
      s.control_id, pid, s.req_ref, rel, `${s.basis}${note ? ` ${note}` : ""}`.slice(0, 4000), lim.slice(0, 4000), s.confidence, u.id);
  } });
  audit(u, "Proposed control mappings from suggestions", { entity: "profile", id: pid, details: { proposed: found.length, relation: relation ?? "as suggested",
    carried: found.filter((s) => s.source === "Earlier edition").length, text: found.filter((s) => s.source === "Text similarity").length } });
  return `Proposed ${found.length} mapping(s), all awaiting review: none counts until someone else accepts it.${gone ? ` ${gone} no longer offered and skipped.` : ""}`;
}

/** Dismiss suggestions so they are not offered again. Nothing else changes. */
export function dismissSuggested(u: User, pid: number, picks: string[], note: string): string {
  MANAGE(u);
  const { found, gone } = chosen(pid, picks);
  tx(() => { for (const s of found) run("INSERT OR IGNORE INTO lib_suggest_dismissed(control_id, profile_id, req_ref, note, dismissed_by) VALUES (?,?,?,?,?)", s.control_id, pid, s.req_ref, note.trim().slice(0, 1000), u.id); });
  audit(u, "Dismissed mapping suggestions", { entity: "profile", id: pid, details: { dismissed: found.length } });
  return `Dismissed ${found.length} suggestion(s).${gone ? ` ${gone} no longer offered.` : ""}`;
}

/** Offer a dismissed suggestion again (if it still qualifies). */
export function restoreDismissed(u: User, id: number) {
  MANAGE(u);
  const d = get<{ profile_id: number; control_id: number; req_ref: string }>("SELECT profile_id, control_id, req_ref FROM lib_suggest_dismissed WHERE id = ?", id);
  if (!d) throw new Error("Dismissed suggestion not found.");
  run("DELETE FROM lib_suggest_dismissed WHERE id = ?", id);
  audit(u, "Restored a dismissed mapping suggestion", { entity: "profile", id: d.profile_id, details: d });
  return d.profile_id;
}
