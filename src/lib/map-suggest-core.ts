// Mapping suggestions between library controls and profile requirements. Pure and deterministic: no model, no
// network, nothing learned from other installations. A suggestion is never a mapping: a person proposes it (origin
// Suggested, awaiting review) and someone else accepts it before it counts toward coverage.
//
// Three sources:
//  - Carried from an earlier edition of the same profile family: an accepted mapping to a requirement whose
//    identifier is also in the new edition. Strong when the requirement text is unchanged, weaker when it changed.
//  - Text similarity: shared distinctive words (TF-IDF cosine) between a control's title and statement and a
//    requirement's title and text, plus shared cited identifiers such as AC-2 or 3.1.1. Always low or medium
//    confidence, and the basis (the words and identifiers in common) is shown so a reviewer can judge it.
//  - A published reference mapping (NIST's CSF 2.0 informative references to SP 800-53 Rev. 5.2.0): a control that
//    cites an SP 800-53 control the publisher lists for a requirement. Medium confidence (Low when the reference is a
//    whole control family): the reference relates the two, it doesn't say the control meets the requirement.

const STOP = new Set(("the and for are but not you all any can had her was one our out has have from this that with which their there they " +
  "will shall must should may such each other into than then them these those within where when what who whom whose been being also only " +
  "more most some its it's per via upon under over about after before between through during including include includes based ensure " +
  "ensures ensuring organization organizations organizational defined appropriate applicable required requirement requirements control " +
  "controls policy policies procedure procedures process processes implement implements implemented implementation establish established " +
  "maintain maintains maintained documented document documents use used using system systems information").split(/\s+/));

/** Lower-case words of three letters or more, without common and framework-boilerplate words, lightly stemmed. */
export function tokens(s: string): string[] {
  const out: string[] = [];
  for (const w of s.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/)) {
    if (w.length < 3 || /^\d+$/.test(w) || STOP.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  for (const suf of ["ations", "ation", "ments", "ment", "ings", "ing", "ed", "es", "s"]) {
    if (w.length - suf.length >= 4 && w.endsWith(suf)) return w.slice(0, -suf.length);
  }
  return w;
}

/** Identifiers a text cites: NIST SP 800-53 controls (AC-2, AC-2(1)), dotted requirement numbers (3.1.1, A.5.15). */
export function citedRefs(s: string): string[] {
  const out = new Set<string>();
  for (const m of s.matchAll(/\b([A-Z]{2})-(\d{1,2})(\(\d{1,2}\))?(?![\d-])/g)) out.add(`${m[1]}-${Number(m[2])}${m[3] ?? ""}`);
  for (const m of s.matchAll(/(?<![\w.])([A-Z]\.\d{1,2}(?:\.\d{1,3}){1,2}|\d{1,2}(?:\.\d{1,3}){2,3})(?!\w|\.\w)/g)) out.add(m[1] ?? "");
  return [...out];
}

export type SugControl = { id: number; ref: string; title: string; statement: string };
export type SugReq = { ref: string; title: string; text: string; kind: string };
export type Suggestion = {
  control_id: number; req_ref: string; source: "Earlier edition" | "Reference mapping" | "Text similarity";
  score: number;                 // 0 to 1, for ordering only
  confidence: "Low" | "Medium" | "High";
  relation: "Full" | "Partial" | "Supporting";
  basis: string;                 // what the suggestion rests on, shown to the reviewer and kept in the rationale
  limitations: string;
  terms: string[]; refs: string[];
};

const key = (cid: number, ref: string) => `${cid}|${ref}`;

/**
 * Suggestions by text similarity. `skip` holds "controlId|reqRef" pairs that are already mapped (in any review
 * state) or were dismissed. At most `perReq` per requirement, each at least `min` similar.
 */
export function textSuggestions(controls: SugControl[], reqs: SugReq[], skip: Set<string>, opts: { perReq?: number; min?: number } = {}): Suggestion[] {
  const perReq = opts.perReq ?? 3, min = opts.min ?? 0.12;
  const docs = [...controls.map((c) => tokens(`${c.title} ${c.title} ${c.statement}`)), ...reqs.map((r) => tokens(`${r.title} ${r.text}`))];
  if (!controls.length || !reqs.length) return [];
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const vec = (d: string[]) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v = new Map<string, number>(); let norm = 0;
    for (const [t, f] of tf) { const w = (1 + Math.log(f)) * Math.log((N + 1) / ((df.get(t) ?? 0) + 1)); if (w > 0) { v.set(t, w); norm += w * w; } }
    return { v, norm: Math.sqrt(norm) };
  };
  const cv = controls.map((c, i) => ({ c, ...vec(docs[i] ?? []), refs: new Set(citedRefs(`${c.title} ${c.statement}`)) }));
  const out: Suggestion[] = [];
  for (const [j, r] of reqs.entries()) {
    if (r.kind === "Domain") continue;
    const rv = vec(docs[controls.length + j] ?? []), rrefs = new Set([...citedRefs(`${r.title} ${r.text}`), r.ref]);
    const cands: Suggestion[] = [];
    for (const c of cv) {
      if (skip.has(key(c.c.id, r.ref))) continue;
      let dot = 0; const shared: [string, number][] = [];
      const [a, b] = c.v.size < rv.v.size ? [c.v, rv.v] : [rv.v, c.v];
      for (const [t, w] of a) { const w2 = b.get(t); if (w2) { dot += w * w2; shared.push([t, w * w2]); } }
      const cos = c.norm && rv.norm ? dot / (c.norm * rv.norm) : 0;
      const refs = [...c.refs].filter((x) => rrefs.has(x));
      const score = Math.min(1, cos + (refs.length ? 0.25 : 0));
      if (score < min) continue;
      const terms = shared.sort((x, y) => y[1] - x[1]).slice(0, 6).map(([t]) => t);
      if (!refs.length && terms.length < 2) continue; // one shared word is not a basis
      cands.push({
        control_id: c.c.id, req_ref: r.ref, source: "Text similarity", score: Math.round(score * 1000) / 1000,
        confidence: refs.length && cos >= 0.25 ? "Medium" : "Low", relation: "Supporting",
        basis: `Suggested by text similarity (score ${score.toFixed(2)}): ${[refs.length ? `both cite ${refs.join(", ")}` : "", terms.length ? `shared terms ${terms.join(", ")}` : ""].filter(Boolean).join("; ")}.`,
        limitations: "Suggested from wording alone; the reviewer confirms how much of the requirement the control meets.",
        terms, refs,
      });
    }
    out.push(...cands.sort((x, y) => y.score - x.score).slice(0, perReq));
  }
  return out.sort((x, y) => y.score - x.score || x.req_ref.localeCompare(y.req_ref));
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Suggestions carried from an earlier edition: each accepted mapping whose requirement identifier is also in the
 * new edition. The relationship and limitations come with it; unchanged text keeps the original confidence (at
 * most High), changed text is Low and says so.
 */
export function carriedSuggestions(fromEdition: string, fromReqs: SugReq[], toReqs: SugReq[],
  accepted: { control_id: number; req_ref: string; relation: "Full" | "Partial" | "Supporting"; limitations: string; confidence: "Low" | "Medium" | "High" }[], skip: Set<string>): Suggestion[] {
  const from = new Map(fromReqs.map((r) => [r.ref, r])), to = new Map(toReqs.map((r) => [r.ref, r]));
  const out: Suggestion[] = [];
  for (const m of accepted) {
    const a = from.get(m.req_ref), b = to.get(m.req_ref);
    if (!a || !b || b.kind === "Domain" || skip.has(key(m.control_id, m.req_ref))) continue;
    const same = norm(`${a.title} ${a.text}`) === norm(`${b.title} ${b.text}`);
    out.push({
      control_id: m.control_id, req_ref: m.req_ref, source: "Earlier edition", score: same ? 1 : 0.6,
      confidence: same ? m.confidence : "Low", relation: m.relation,
      basis: `Carried from edition ${fromEdition}, where this mapping was accepted as ${m.relation}. ${same ? "The requirement text is unchanged." : "The requirement text changed in this edition; check it against the control again."}`,
      limitations: m.limitations || (m.relation === "Full" ? "" : "Carried from the earlier edition; the reviewer confirms what is not covered."),
      terms: [], refs: [],
    });
  }
  return out;
}

/** An SP 800-53 identifier as the library writes it: "AC-02" is AC-2, "CP-02(08)" is CP-2(8), a bare "PT" a family. */
export function norm80053(v: string): string | null {
  const m = /^([A-Z]{2})(?:-0*(\d{1,2})(?:\(0*(\d{1,2})\))?)?$/.exec(v.trim().toUpperCase());
  if (!m) return null;
  return m[2] ? `${m[1]}-${Number(m[2])}${m[3] ? `(${Number(m[3])})` : ""}` : (m[1] ?? null);
}

export type RefPair = { req_ref: string; ref: string };

/**
 * Suggestions from a published reference mapping (requirement to SP 800-53 control): a library control citing a
 * listed control, or its base control for a listed enhancement, or any control of a listed family.
 */
export function referenceSuggestions(controls: SugControl[], reqs: SugReq[], pairs: RefPair[], skip: Set<string>, source: string): Suggestion[] {
  const live = new Set(reqs.filter((r) => r.kind !== "Domain").map((r) => r.ref));
  const byReq = new Map<string, Set<string>>();
  for (const p of pairs) { const n = norm80053(p.ref); if (!n || !live.has(p.req_ref)) continue; (byReq.get(p.req_ref) ?? byReq.set(p.req_ref, new Set()).get(p.req_ref)!).add(n); }
  const out: Suggestion[] = [];
  for (const c of controls) {
    const cited = citedRefs(`${c.title} ${c.statement}`).filter((x) => /^[A-Z]{2}-\d/.test(x));
    if (!cited.length) continue;
    for (const [req, listed] of byReq) {
      if (skip.has(key(c.id, req))) continue;
      const exact = cited.filter((x) => listed.has(x) || listed.has(x.replace(/\(\d+\)$/, "")));
      const fam = exact.length ? [] : cited.filter((x) => listed.has(x.slice(0, 2)));
      if (!exact.length && !fam.length) continue;
      const via = exact.length ? exact : fam;
      out.push({
        control_id: c.id, req_ref: req, source: "Reference mapping", score: exact.length ? 0.8 : 0.4,
        confidence: exact.length ? "Medium" : "Low", relation: "Supporting",
        basis: `${source} lists SP 800-53 ${exact.length ? via.join(", ") : `the ${[...new Set(via.map((x) => x.slice(0, 2)))].join(", ")} family`} for ${req}; this control cites ${via.join(", ")}.`,
        limitations: "A reference mapping relates the two documents; it doesn't say this control meets the requirement. The reviewer confirms how much it covers.",
        terms: [], refs: via,
      });
    }
  }
  return out;
}

const RANK_SRC: Record<Suggestion["source"], number> = { "Earlier edition": 0, "Reference mapping": 1, "Text similarity": 2 };

/** Merge, preferring a carried suggestion over a reference one over a text one for the same pair. */
export function mergeSuggestions(...lists: Suggestion[][]): Suggestion[] {
  const by = new Map<string, Suggestion>();
  for (const s of lists.flat()) { const k = key(s.control_id, s.req_ref), prev = by.get(k); if (!prev || RANK_SRC[s.source] < RANK_SRC[prev.source]) by.set(k, s); }
  return [...by.values()].sort((x, y) => RANK_SRC[x.source] - RANK_SRC[y.source] || y.score - x.score || x.req_ref.localeCompare(y.req_ref));
}

export const pairKey = key;
