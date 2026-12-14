// The bundled MITRE D3FEND, ATLAS, CAPEC and CWE catalogs (data/threats, built by scripts/convert-threat-catalogs.py),
// and the cross-references between them and ATT&CK.

export type Source = { name: string; url: string; file: string; sha256: string };
type Catalog = { format: string; version: string; notice: string; sources: Source[] };

export type D3Technique = { id: string; name: string; tactic: string; parent: string | null; summary: string };
export type D3fend = Catalog & { tactics: string[]; techniques: D3Technique[]; countersAttack: Record<string, string[]> };

export type AtlasTactic = { id: string; name: string; summary: string };
export type AtlasTechnique = { id: string; name: string; tactics: string[]; parent: string | null; maturity: string; attack: string | null; summary: string };
export type AtlasMitigation = { id: string; name: string; categories: string[]; summary: string; mitigates: string[] };
export type Atlas = Catalog & { tactics: AtlasTactic[]; techniques: AtlasTechnique[]; mitigations: AtlasMitigation[] };

export type CapecPattern = { id: string; name: string; abstraction: string; likelihood: string; severity: string; parents: string[]; attack: string[]; cwe: string[]; summary: string };
export type Capec = Catalog & { patterns: CapecPattern[] };

export type CweWeakness = { id: string; name: string; abstraction: string; parents: string[]; summary: string };
export type Cwe = Catalog & { weaknesses: CweWeakness[] };

export type EngageGoal = { id: string; name: string; kind: string; summary: string; approaches: string[] };
export type EngageApproach = { id: string; name: string; kind: string; summary: string; activities: string[] };
export type EngageActivity = { id: string; name: string; kind: string; approaches: string[]; summary: string; detail: string; vulnerabilities: string[]; attack: string[] };
export type Engage = Catalog & { commit: string; goals: EngageGoal[]; approaches: EngageApproach[]; activities: EngageActivity[];
  vulnerabilities: Record<string, string>; byAttack: Record<string, { activity: string; vulnerability: string }[]> };

export type Catalogs = { d3fend: D3fend; atlas: Atlas; capec: Capec; cwe: Cwe; engage: Engage };

export const D3FEND_ID = /^D3-[A-Z0-9]+$/;
export const ATLAS_ID = /^AML\.(T\d{4}(\.\d{3})?|M\d{4}|TA\d{4})$/;
export const CAPEC_ID = /^CAPEC-\d+$/;
export const CWE_ID = /^CWE-\d+$/;
export const ENGAGE_ID = /^[ES](GO|AP|AC)\d{4}$/;

/** What each D3FEND tactic is for, in our words, for the catalog page. */
export const D3FEND_TACTICS: Record<string, string> = {
  Model: "Know what you are defending: assets, networks, users and operations.",
  Harden: "Make attacks harder or costlier before they happen.",
  Detect: "Notice adversary activity as it happens.",
  Isolate: "Contain an adversary by cutting off access and movement.",
  Deceive: "Mislead an adversary with decoys and false information.",
  Evict: "Remove the adversary's access and footholds.",
  Restore: "Return systems and data to a known good state.",
};

/** Records whose id, name or summary hold every word of the query (case ignored). An exact id goes first. */
export function search<T extends { id: string; name: string; summary: string }>(list: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const hits = list.filter((t) => { const hay = `${t.id} ${t.name} ${t.summary}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
  const exact = query.trim().toLowerCase();
  return [...hits.filter((t) => t.id.toLowerCase() === exact), ...hits.filter((t) => t.id.toLowerCase() !== exact)];
}

/** Records keyed by id. */
export const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));

/** The children of each record, from its parent field(s), in list order. */
export function childrenOf<T extends { id: string; parent?: string | null; parents?: string[] }>(list: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) for (const p of x.parents ?? (x.parent ? [x.parent] : [])) { const a = m.get(p) ?? []; a.push(x); m.set(p, a); }
  return m;
}

/** The ATT&CK techniques each D3FEND technique counters (the inverse of countersAttack), sorted by id. */
export function attackCounteredBy(d: D3fend): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const [t, ds] of Object.entries(d.countersAttack)) for (const x of ds) { const a = m.get(x) ?? []; a.push(t); m.set(x, a); }
  for (const a of m.values()) a.sort(compareAttack);
  return m;
}

/** "T1003" before "T1003.001" before "T1005". */
export function compareAttack(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The CAPEC patterns that name each ATT&CK technique, and those that name each CWE. */
export function capecIndex(c: Capec): { byAttack: Map<string, CapecPattern[]>; byCwe: Map<string, CapecPattern[]> } {
  const byAttack = new Map<string, CapecPattern[]>(), byCwe = new Map<string, CapecPattern[]>();
  const add = (m: Map<string, CapecPattern[]>, k: string, p: CapecPattern) => { const a = m.get(k) ?? []; a.push(p); m.set(k, a); };
  for (const p of c.patterns) { for (const t of p.attack) add(byAttack, t, p); for (const w of p.cwe) add(byCwe, w, p); }
  return { byAttack, byCwe };
}

/** The ATLAS techniques adapted from each ATT&CK technique, and the ATLAS mitigations of each ATLAS technique. */
export function atlasIndex(a: Atlas): { byAttack: Map<string, AtlasTechnique[]>; mitigationsOf: Map<string, AtlasMitigation[]> } {
  const byAttack = new Map<string, AtlasTechnique[]>(), mitigationsOf = new Map<string, AtlasMitigation[]>();
  for (const t of a.techniques) if (t.attack) byAttack.set(t.attack, [...(byAttack.get(t.attack) ?? []), t]);
  for (const m of a.mitigations) for (const t of m.mitigates) mitigationsOf.set(t, [...(mitigationsOf.get(t) ?? []), m]);
  return { byAttack, mitigationsOf };
}

/** For each Engage activity, the ATT&CK techniques it engages, each with the adversary vulnerabilities it exploits. */
export function engageByActivity(e: Engage): Map<string, { attack: string; vulnerabilities: string[] }[]> {
  const m = new Map<string, Map<string, string[]>>();
  for (const [t, pairs] of Object.entries(e.byAttack)) for (const p of pairs) {
    const a = m.get(p.activity) ?? new Map<string, string[]>();
    a.set(t, [...(a.get(t) ?? []), p.vulnerability]);
    m.set(p.activity, a);
  }
  return new Map([...m].map(([k, v]) => [k, [...v].sort(([a], [b]) => compareAttack(a, b)).map(([attack, vulnerabilities]) => ({ attack, vulnerabilities }))]));
}

/** Web pages of the full entries, shown as text (the app makes no outbound requests). */
export const d3fendUrl = (id: string) => `https://d3fend.mitre.org/technique/${encodeURIComponent(id)}/`;
export const atlasUrl = (id: string) => `https://atlas.mitre.org/${id.startsWith("AML.M") ? "mitigations" : id.startsWith("AML.TA") ? "tactics" : "techniques"}/${id}`;
export const capecUrl = (id: string) => `https://capec.mitre.org/data/definitions/${id.slice(6)}.html`;
export const cweUrl = (id: string) => `https://cwe.mitre.org/data/definitions/${id.slice(4)}.html`;

/** The catalog an id belongs to, for links from free text such as a threat model entry. */
export function catalogOf(id: string): "attack" | "d3fend" | "atlas" | "capec" | "cwe" | null {
  if (/^T\d{4}(\.\d{3})?$/.test(id)) return "attack";
  if (D3FEND_ID.test(id)) return "d3fend";
  if (ATLAS_ID.test(id)) return "atlas";
  if (CAPEC_ID.test(id)) return "capec";
  if (CWE_ID.test(id)) return "cwe";
  return null;
}
