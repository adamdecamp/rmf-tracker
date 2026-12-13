import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { textSuggestions, carriedSuggestions, mergeSuggestions, referenceSuggestions, pairKey, citedRefs, norm80053, type Suggestion, type SugReq } from "./map-suggest-core";
import { bundledReferences } from "./profiles";
import { crosswalkSuggestions, resolve, CROSSWALK, type CwProfile } from "./crosswalk-core";
import { pairsFor, pairSuggestions } from "./crosswalks";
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
  const bundled = bundledReferences().filter((r) => r.intact);
  const refs = bundled.filter((r) => r.family === p.family && r.edition === p.edition).map((r) => referenceSuggestions(controls, to, r.pairs, skip, r.label));
  // Through NIST's CSF 2.0 informative references: accepted mappings on one side suggest the same control on the other.
  const cw = bundled.filter((r) => r.family === "nist-csf" && r.edition === "2.0").flatMap((r) => {
    const loaded = all<{ id: number; family: string; edition: string; title: string }>("SELECT id, family, edition, title FROM profiles WHERE status = 'Active'");
    const asCw = (x: { id: number; family: string; edition: string; title: string }): CwProfile => {
      const accepted = new Map<string, number[]>();
      for (const m of all<{ req_ref: string; control_id: number }>("SELECT m.req_ref, m.control_id FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id WHERE m.profile_id = ? AND m.review = 'Accepted' AND c.status = 'Active'", x.id))
        (accepted.get(m.req_ref) ?? accepted.set(m.req_ref, []).get(m.req_ref)!).push(m.control_id);
      return { family: x.family, edition: x.edition, title: x.title, reqs: x.id === pid ? to : reqsOf(x.id), accepted };
    };
    const me = loaded.find((x) => x.id === pid); if (!me) return [];
    const csf = loaded.find((x) => x.family === "nist-csf" && x.edition === "2.0" && x.id !== pid);
    return [crosswalkSuggestions(asCw(me), r.rows, csf ? asCw(csf) : null, loaded.filter((x) => x.id !== pid).map(asCw), skip, r.label)];
  });
  // Through crosswalks the customer imported: accepted mappings on the other profile suggest the same control here.
  const accepted = (other: number) => { const m = new Map<string, number[]>();
    for (const x of all<{ req_ref: string; control_id: number }>("SELECT m.req_ref, m.control_id FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id WHERE m.profile_id = ? AND m.review = 'Accepted' AND c.status = 'Active'", other))
      (m.get(x.req_ref) ?? m.set(x.req_ref, []).get(x.req_ref)!).push(x.control_id); return m; };
  const user = pairsFor(pid).map((x) => { const o = get<{ title: string; edition: string }>("SELECT title, edition FROM profiles WHERE id = ?", x.other)!;
    return pairSuggestions(to, x.pairs, accepted(x.other), skip, x.title, `${o.title} ${o.edition}`); });
  return mergeSuggestions(...carried, ...refs, ...cw, ...user, textSuggestions(controls, to, skip, opts));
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
  tx(() => { for (const s of found) run("INSERT INTO lib_suggest_dismissed(control_id, profile_id, req_ref, note, dismissed_by) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING", s.control_id, pid, s.req_ref, note.trim().slice(0, 1000), u.id); });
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

/**
 * NIST's CSF 2.0 informative references beside a profile's requirements: for CSF 2.0, each Subcategory's references
 * grouped by source; for a profile a reference source names (matching edition), the CSF 2.0 Subcategories that list
 * each requirement. Null when the profile has none.
 */
export function profileReferences(p: { id: number; family: string; edition: string }) {
  const r = bundledReferences().find((x) => x.intact && x.family === "nist-csf" && x.edition === "2.0");
  if (!r) return null;
  if (p.family === "nist-csf" && p.edition === "2.0") {
    const by = new Map<string, Map<string, string[]>>();
    for (const x of r.rows) { const m = by.get(x.sub) ?? by.set(x.sub, new Map()).get(x.sub)!; (m.get(x.source) ?? m.set(x.source, []).get(x.source)!).push(x.ref); }
    return { kind: "listed" as const, label: r.label, caveat: r.caveat, by: new Map([...by].map(([k, m]) => [k, [...m].map(([source, refs]) => ({ source, refs }))])) };
  }
  const srcs = CROSSWALK.filter((s) => s.family === p.family && (!s.edition || s.edition(p.edition)));
  if (!srcs.length) return null;
  const refs = reqsOf(p.id).filter((x) => x.kind !== "Domain").map((x) => x.ref), by = new Map<string, { source: string; refs: string[] }[]>();
  for (const s of srcs) {
    const rows: { sub: string; source: string; ref: string }[] = r.rows.filter((y) => y.source === s.source);
    for (const x of rows) {
      const hits: string[] = resolve(s.items(x.ref), refs);
      for (const req of hits) {
        const l: { source: string; refs: string[] }[] = by.get(req) ?? [];
        if (!l.length) { l.push({ source: "NIST CSF 2.0", refs: [] }); by.set(req, l); }
        if (!l[0].refs.includes(x.sub)) l[0].refs.push(x.sub);
      }
    }
  }
  return by.size ? { kind: "listing" as const, label: r.label, caveat: r.caveat, by } : null;
}

/** CSF 2.0 Subcategories whose SP 800-53 Rev. 5.2.0 references include a control the text cites (or its base control, or its family when NIST lists a whole family). */
export function csfForCited(text: string): { sub: string; via: string[] }[] {
  const r = bundledReferences().find((x) => x.intact && x.family === "nist-csf" && x.edition === "2.0");
  if (!r) return [];
  const cited = citedRefs(text).filter((x) => /^[A-Z]{2}-\d/.test(x));
  if (!cited.length) return [];
  const by = new Map<string, string[]>();
  for (const p of r.pairs) {
    const n = norm80053(p.ref); if (!n) continue;
    for (const c of cited) if (n === c || n === c.replace(/\(\d+\)$/, "") || n === c.slice(0, 2)) { const l = by.get(p.req_ref) ?? by.set(p.req_ref, []).get(p.req_ref)!; if (!l.includes(c)) l.push(c); }
  }
  return [...by].map(([sub, via]) => ({ sub, via })).sort((a, b) => a.sub.localeCompare(b.sub));
}
