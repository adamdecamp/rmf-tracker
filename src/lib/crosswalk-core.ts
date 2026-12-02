// Crosswalk suggestions through NIST's CSF 2.0 informative references. Pure.
//
// NIST's download lists, for each CSF 2.0 Subcategory, identifiers in other documents (ISO/IEC 27001:2022, PCI DSS,
// CIS Controls, CSA CCM, CSF 1.1 and others). Where a profile of one of those documents is loaded, an accepted
// mapping of a library control on one side suggests the same control on the other:
//   - for a CSF 2.0 Subcategory, a control whose mapping to a listed requirement of the other profile was accepted;
//   - for a requirement of the other profile, a control whose mapping to a CSF 2.0 Subcategory listing it was accepted.
// Only sources RAMP can match to a profile family are used, and only when the edition matches (PCI DSS names no
// version, so any edition matches it, at Low confidence). Nothing is mapped: a person proposes, someone else accepts.

import type { Suggestion } from "./map-suggest-core.ts";

export type RefRow = { sub: string; source: string; ref: string };
type Item = { id: string; kind: "annex" | "clause" | "plain" };

/** ISO/IEC 27001:2022 references: "Annex A Controls: 5.2", "Control 5.11", "Mandatory Clause: 7.1, 7.2", "... None". */
function isoItems(ref: string): Item[] {
  if (/\bNone\b/i.test(ref)) return [];
  const kind = /Clause/i.test(ref) ? "clause" : "annex";
  return [...ref.matchAll(/\d+(?:\.\d+)*(?:\([a-z]\))?/g)].map((m) => ({ id: m[0], kind }));
}
const plain = (ref: string): Item[] => (ref.trim() && !/^None$/i.test(ref.trim()) ? [{ id: ref.trim(), kind: "plain" }] : []);

export type CrosswalkSource = { source: string; family: string; title: string; edition: ((e: string) => boolean) | null; items: (ref: string) => Item[] };

/** The reference sources RAMP matches to a profile family. The rest of NIST's references are kept but not matched. */
export const CROSSWALK: CrosswalkSource[] = [
  { source: "ISO/IEC 27001:2022", family: "iso-27001", title: "ISO/IEC 27001:2022", edition: (e) => /2022/.test(e), items: isoItems },
  { source: "PCI DSS", family: "pci-dss", title: "PCI DSS (version not stated by NIST)", edition: null, items: plain },
  { source: "CIS Controls v8.1", family: "cis-controls", title: "CIS Controls v8.1", edition: (e) => /^v?8\.1(\.|$)/i.test(e.trim()), items: plain },
  { source: "CIS Controls v8.0", family: "cis-controls", title: "CIS Controls v8.0", edition: (e) => /^v?8(\.0)?(\.0)?$/i.test(e.trim()), items: plain },
  { source: "CCMv4.0", family: "csa-ccm", title: "CSA CCM v4.0", edition: (e) => /^v?4(\.0)?(\.|$)/i.test(e.trim()), items: plain },
  { source: "CSF v1.1", family: "nist-csf", title: "NIST CSF 1.1", edition: (e) => /^v?1\.1$/i.test(e.trim()), items: plain },
];

const nk = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/^clause/, "");

/**
 * A reference's requirement in a loaded profile. Annex A numbers overlap clause numbers (5.1 is both), so an Annex A
 * control matches "A.5.1" when the profile uses that prefix, else the bare number; a clause matches the bare number
 * only when the profile marks Annex A with "A.", so the two can't be confused.
 */
export function resolve(items: Item[], refs: string[]): string[] {
  const by = new Map(refs.map((r) => [nk(r), r])), hasA = refs.some((r) => /^a\./i.test(r.trim()));
  const out: string[] = [];
  for (const it of items) {
    const want = it.kind === "annex" ? (hasA ? `a.${it.id}` : it.id) : it.kind === "clause" ? (hasA ? it.id : null) : it.id;
    const hit = want ? by.get(nk(want)) ?? (it.kind === "clause" ? by.get(nk(it.id.replace(/\([a-z]\)$/, ""))) : undefined) : undefined;
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

export type CwProfile = { family: string; edition: string; title: string; reqs: { ref: string; kind: string }[]; accepted: Map<string, number[]> };

/**
 * Suggestions for `target` through the references: when it is CSF 2.0, from the other loaded profiles' accepted
 * mappings; when it is a profile a source names, from CSF 2.0's accepted mappings. `skip` holds "control|requirement".
 */
export function crosswalkSuggestions(target: CwProfile, rows: RefRow[], csf: CwProfile | null, others: CwProfile[], skip: Set<string>, label: string): Suggestion[] {
  const live = new Set(target.reqs.filter((r) => r.kind !== "Domain").map((r) => r.ref));
  const found = new Map<string, { control_id: number; req_ref: string; via: string[]; low: boolean }>();
  const add = (control_id: number, req_ref: string, via: string, low: boolean) => {
    if (!live.has(req_ref) || skip.has(`${control_id}|${req_ref}`)) return;
    const k = `${control_id}|${req_ref}`, f = found.get(k) ?? { control_id, req_ref, via: [], low: true };
    if (!f.via.includes(via)) f.via.push(via);
    f.low = f.low && low; found.set(k, f);
  };
  const sources = new Map(CROSSWALK.map((s) => [s.source, s]));
  const reqRefs = (p: CwProfile) => p.reqs.filter((r) => r.kind !== "Domain").map((r) => r.ref);
  if (target.family === "nist-csf" && target.edition === "2.0") {
    for (const row of rows) {
      const src = sources.get(row.source); if (!src) continue;
      for (const o of others.filter((o) => o.family === src.family && (!src.edition || src.edition(o.edition)))) {
        for (const r of resolve(src.items(row.ref), reqRefs(o))) for (const c of o.accepted.get(r) ?? [])
          add(c, row.sub, `${o.title} ${o.edition} ${r} (listed as ${src.source} ${row.ref})`, !src.edition);
      }
    }
  } else if (csf) {
    for (const src of CROSSWALK.filter((s) => s.family === target.family && (!s.edition || s.edition(target.edition)))) {
      const refs = reqRefs(target);
      for (const row of rows.filter((x) => x.source === src.source)) {
        const controls = csf.accepted.get(row.sub) ?? []; if (!controls.length) continue;
        for (const r of resolve(src.items(row.ref), refs)) for (const c of controls) add(c, r, `CSF 2.0 ${row.sub} (which lists ${src.source} ${row.ref})`, !src.edition);
      }
    }
  }
  return [...found.values()].map((f) => ({
    control_id: f.control_id, req_ref: f.req_ref, source: "Reference mapping" as const, score: f.low ? 0.35 : 0.6, confidence: f.low ? "Low" as const : "Medium" as const, relation: "Supporting" as const,
    basis: `Through ${label}: this control's accepted mapping to ${f.via.slice(0, 3).join("; ")}${f.via.length > 3 ? ` and ${f.via.length - 3} more` : ""}.`,
    limitations: "Carried across two mappings (the accepted one, and NIST's informative reference); the reviewer confirms how much of this requirement the control covers.",
    terms: [], refs: [],
  }));
}
