/**
 * Threat model worksheets: a system's threats worked out with one of the common methods (STRIDE, LINDDUN, PASTA, attack
 * trees, OCTAVE Allegro, VAST, Trike), optionally scored with DREAD, and carried into the SP 800-30 risk register (RA-3,
 * PM-16, SA-8, SA-11(2)). The methods are described here in our own words; none of their publications is bundled. Pure.
 */
import { LEVELS, type Level } from "./risk-core.ts";

export type Category = { key: string; label: string; question: string };
export type Stage = { key: string; label: string; prompt: string };
export type Method = {
  id: MethodId; name: string; origin: string; summary: string;
  /** What each entry is about (a component, a data flow, an information asset, an actor). */
  element: string;
  categories: Category[];
  /** Steps whose notes are kept on the model (PASTA's stages, OCTAVE Allegro's steps). */
  stages: Stage[];
  /** Entries form a tree with AND/OR gates. */
  tree?: boolean;
};
export type MethodId = "stride" | "linddun" | "pasta" | "attack-tree" | "octave-allegro" | "vast" | "trike";

const STRIDE: Category[] = [
  { key: "S", label: "Spoofing", question: "Can someone pretend to be another user, service or device?" },
  { key: "T", label: "Tampering", question: "Can data, code or configuration be changed without authorization, at rest or in transit?" },
  { key: "R", label: "Repudiation", question: "Can someone deny an action because nothing reliable records it?" },
  { key: "I", label: "Information disclosure", question: "Can information reach someone not authorized to see it?" },
  { key: "D", label: "Denial of service", question: "Can the element be made unavailable or degraded?" },
  { key: "E", label: "Elevation of privilege", question: "Can someone gain rights they were not given?" },
];

export const METHODS: Method[] = [
  { id: "stride", name: "STRIDE", origin: "Microsoft (1999)", element: "Component or data flow",
    summary: "Walk each element of the system (from the boundary diagram: components, interconnections, data flows) through six kinds of threat. Good for a first, systematic pass over a design.",
    categories: STRIDE, stages: [] },
  { id: "linddun", name: "LINDDUN", origin: "KU Leuven DistriNet", element: "Data flow, store or process holding personal data",
    summary: "STRIDE's approach for privacy: walk each element that handles personal data through seven privacy threat types. Pairs with the PTA and PIA on the Privacy tab.",
    categories: [
      { key: "L", label: "Linking", question: "Can items of data or actions be linked to learn more about a person?" },
      { key: "I", label: "Identifying", question: "Can a person be identified from data meant to be anonymous or pseudonymous?" },
      { key: "N", label: "Non-repudiation", question: "Can a person be held to an action or statement they should be able to deny?" },
      { key: "D", label: "Detecting", question: "Can someone infer that a person is involved just from seeing that data exists?" },
      { key: "DD", label: "Data disclosure", question: "Is more personal data collected, kept, processed or shared than needed?" },
      { key: "U", label: "Unawareness", question: "Are people unaware of, or unable to control, what happens to their data?" },
      { key: "NC", label: "Non-compliance", question: "Does processing depart from policy, law, notice or consent?" },
    ], stages: [] },
  { id: "pasta", name: "PASTA", origin: "VerSprite (Process for Attack Simulation and Threat Analysis)", element: "Asset, component or attack surface",
    summary: "A seven-stage, risk-centric process that starts from business objectives and ends with residual risk. Keep notes per stage; record the threats found in stages 4 to 6 as entries.",
    categories: [
      { key: "threat", label: "Threat", question: "Who or what could act against the objective (stage 4)?" },
      { key: "weakness", label: "Weakness", question: "What flaw or exposure could be used (stage 5)?" },
      { key: "attack", label: "Attack scenario", question: "How would an attack proceed (stage 6)?" },
    ],
    stages: [
      { key: "1", label: "1. Define objectives", prompt: "Business and mission objectives, compliance needs, and the impact the categorization records." },
      { key: "2", label: "2. Define the technical scope", prompt: "Components, interconnections, dependencies and the authorization boundary." },
      { key: "3", label: "3. Decompose the application", prompt: "Data flows, trust boundaries, users and roles, entry points." },
      { key: "4", label: "4. Analyze threats", prompt: "Threat sources and scenarios that apply: threat intelligence, incidents, ATT&CK techniques." },
      { key: "5", label: "5. Analyze weaknesses and vulnerabilities", prompt: "Scan and STIG findings, open POA&M items, design weaknesses." },
      { key: "6", label: "6. Model attacks", prompt: "Attack trees or scenarios that join threats to weaknesses." },
      { key: "7", label: "7. Analyze risk and impact", prompt: "Likelihood and impact, residual risk, and the countermeasures to fund." },
    ] },
  { id: "attack-tree", name: "Attack tree", origin: "Bruce Schneier (1999)", element: "Goal or step", tree: true,
    summary: "Start from an attacker's goal and break it into the ways to reach it. An OR node is reached by any child, an AND node needs all of them. The likelihood of a node follows from its children: the highest child under OR, the lowest under AND.",
    categories: [{ key: "goal", label: "Goal", question: "What does the attacker want?" }, { key: "step", label: "Step", question: "What must happen on the way?" }],
    stages: [] },
  { id: "octave-allegro", name: "OCTAVE Allegro", origin: "Carnegie Mellon University SEI (2007)", element: "Information asset",
    summary: "Asset-centric: profile each important information asset, where it lives (its containers) and what could go wrong there. Record each area of concern as an entry; keep notes for the eight steps.",
    categories: [
      { key: "technical", label: "Technical container", question: "What could happen to the asset on the systems that hold it?" },
      { key: "physical", label: "Physical container", question: "What could happen to the asset on paper, media or in a facility?" },
      { key: "people", label: "People", question: "What could happen through the people who know or handle it?" },
    ],
    stages: [
      { key: "1", label: "1. Risk measurement criteria", prompt: "Impact areas and how severe each level is, ranked." },
      { key: "2", label: "2. Information asset profile", prompt: "The asset, its owner, and its confidentiality, integrity and availability needs." },
      { key: "3", label: "3. Containers", prompt: "Where the asset is stored, carried and processed, inside and outside the boundary." },
      { key: "4", label: "4. Areas of concern", prompt: "Situations that could affect the asset (record each as an entry)." },
      { key: "5", label: "5. Threat scenarios", prompt: "Who, how, why, the outcome and the security requirement affected." },
      { key: "6", label: "6. Risks", prompt: "The consequences for the organization." },
      { key: "7", label: "7. Analyze risks", prompt: "Score each consequence against the criteria from step 1." },
      { key: "8", label: "8. Mitigation approach", prompt: "Accept, defer, mitigate or transfer, with the controls." },
    ] },
  { id: "vast", name: "VAST", origin: "ThreatModeler (Visual, Agile and Simple Threat modeling)", element: "Feature, process or infrastructure component",
    summary: "Two kinds of model kept side by side: application threat models drawn from process flows of features, and operational threat models of the infrastructure. Meant to scale across agile teams.",
    categories: [
      { key: "application", label: "Application", question: "What could go wrong in this feature's process flow?" },
      { key: "operational", label: "Operational", question: "What could go wrong in the infrastructure that runs it?" },
    ], stages: [] },
  { id: "trike", name: "Trike", origin: "Saitta, Larcom and Eddington (2005)", element: "Actor, asset and action",
    summary: "Start from a requirements model: which actor may create, read, update or delete which asset. Threats are the ways an action can be taken without permission (elevation of privilege) or a permitted one prevented (denial of service).",
    categories: [
      { key: "eop", label: "Elevation of privilege", question: "Can an actor take an action on the asset they are not allowed to?" },
      { key: "dos", label: "Denial of service", question: "Can an allowed actor be stopped from an action they are entitled to?" },
    ], stages: [] },
];
export const methodById = (id: string) => METHODS.find((m) => m.id === id) ?? null;
export const categoryLabel = (m: Method, key: string) => m.categories.find((c) => c.key === key)?.label ?? key;

export const ENTRY_STATUSES = ["Open", "Mitigated", "Accepted", "Not applicable"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export const MODEL_STATUSES = ["Draft", "Reviewed"] as const;

/* ---------- DREAD ---------- */

export const DREAD = [
  { key: "damage", label: "Damage", question: "How bad would it be?" },
  { key: "reproducibility", label: "Reproducibility", question: "How reliably can it be repeated?" },
  { key: "exploitability", label: "Exploitability", question: "How little skill or effort does it take?" },
  { key: "affected", label: "Affected users", question: "How many people or systems would it reach?" },
  { key: "discoverability", label: "Discoverability", question: "How easily would an attacker find it?" },
] as const;
export type DreadKey = (typeof DREAD)[number]["key"];
export type Dread = Record<DreadKey, number>;

/** Reads a DREAD score: five whole numbers 0 to 10, or null when any is missing or out of range. */
export function parseDread(raw: Partial<Record<DreadKey, unknown>>): Dread | null {
  const out = {} as Dread;
  for (const d of DREAD) {
    const v = raw[d.key];
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > 10) return null;
    out[d.key] = n;
  }
  return out;
}

/** 0–10 to SP 800-30's five levels: below 2 Very Low, below 4 Low, below 6 Moderate, below 8 High, 8 and up Very High. */
export const levelOf = (score: number): Level => LEVELS[score >= 8 ? 4 : score >= 6 ? 3 : score >= 4 ? 2 : score >= 2 ? 1 : 0];

/**
 * DREAD's average, and the SP 800-30 likelihood and impact it suggests: likelihood from reproducibility, exploitability
 * and discoverability; impact from damage and affected users. A suggestion for the person to confirm, not a rating.
 */
export function dreadSuggestion(d: Dread): { score: number; likelihood: Level; impact: Level } {
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const score = Math.round(avg(DREAD.map((x) => d[x.key])) * 10) / 10;
  return { score, likelihood: levelOf(avg([d.reproducibility, d.exploitability, d.discoverability])), impact: levelOf(avg([d.damage, d.affected])) };
}

/* ---------- attack trees ---------- */

export type TreeEntry = { id: number; parent_id: number | null; gate: "AND" | "OR"; likelihood: string };
export type TreeNode<T extends TreeEntry> = { entry: T; children: TreeNode<T>[]; derived: Level | null };

const rank = (l: string | null | undefined) => (l ? (LEVELS as readonly string[]).indexOf(l) : -1);

/**
 * Entries as trees, roots first in the order given. A node with children takes its likelihood from them (OR: the
 * highest, AND: the lowest of those rated); a leaf keeps its own. A parent that is missing, or a loop, makes the entry
 * a root, so every entry appears once.
 */
export function buildTrees<T extends TreeEntry>(entries: T[]): TreeNode<T>[] {
  const ids = new Set(entries.map((e) => e.id));
  const kids = new Map<number, T[]>();
  const roots: T[] = [];
  const parentOf = new Map(entries.map((e) => [e.id, e.parent_id]));
  const loops = (e: T) => { const seen = new Set<number>([e.id]); let p = e.parent_id; while (p != null) { if (seen.has(p)) return true; seen.add(p); p = parentOf.get(p) ?? null; } return false; };
  for (const e of entries) {
    if (e.parent_id == null || !ids.has(e.parent_id) || loops(e)) roots.push(e);
    else { if (!kids.has(e.parent_id)) kids.set(e.parent_id, []); kids.get(e.parent_id)!.push(e); }
  }
  const build = (e: T, depth: number): TreeNode<T> => {
    const children = depth > 50 ? [] : (kids.get(e.id) ?? []).map((c) => build(c, depth + 1));
    let derived: Level | null = rank(e.likelihood) >= 0 ? (e.likelihood as Level) : null;
    if (children.length) {
      const rated = children.map((c) => rank(c.derived)).filter((r) => r >= 0);
      derived = rated.length ? LEVELS[e.gate === "AND" ? Math.min(...rated) : Math.max(...rated)] : derived;
    }
    return { entry: e, children, derived };
  };
  return roots.map((r) => build(r, 0));
}

/* ---------- checks ---------- */

export const TITLE_MAX = 200;
export const TEXT_MAX = 4000;

export function modelProblem(x: { method: string; title: string; scope: string }): string | null {
  if (!methodById(x.method)) return "Choose a method.";
  if (!x.title.trim()) return "Give the threat model a title.";
  if (x.title.length > TITLE_MAX) return `Keep the title to ${TITLE_MAX} characters.`;
  if (x.scope.length > TEXT_MAX) return `Keep the scope to ${TEXT_MAX} characters.`;
  return null;
}

export type EntryInput = {
  element: string; category: string; threat: string; attack_id: string; likelihood: string; impact: string;
  mitigation: string; controls: string; status: string; parent_id: number | null; gate: string;
};
export function entryProblem(m: Method, x: EntryInput, attackIds: Set<string>): string | null {
  if (!x.threat.trim()) return "Describe the threat.";
  if (x.threat.length > TEXT_MAX || x.mitigation.length > TEXT_MAX) return `Keep each text to ${TEXT_MAX} characters.`;
  if (x.element.length > TITLE_MAX) return `Keep the element to ${TITLE_MAX} characters.`;
  if (!m.categories.some((c) => c.key === x.category)) return `Choose a ${m.name} category.`;
  if (x.attack_id && !attackIds.has(x.attack_id)) return `${x.attack_id} is not an ATT&CK Enterprise technique ID.`;
  for (const [k, v] of [["Likelihood", x.likelihood], ["Impact", x.impact]] as const) if (v && rank(v) < 0) return `${k} must be one of ${LEVELS.join(", ")}.`;
  if (!(ENTRY_STATUSES as readonly string[]).includes(x.status)) return "Choose a status.";
  if (m.tree && !["AND", "OR"].includes(x.gate)) return "Choose AND or OR.";
  if (!m.tree && x.parent_id != null) return "Only attack trees nest entries.";
  return null;
}

/** The risk register entry a threat becomes: the person reviews it there. */
export function riskFromEntry(m: Method, e: { element: string; category: string; threat: string; attack_id: string; likelihood: string; impact: string; mitigation: string; controls: string }, modelTitle: string) {
  const what = `${categoryLabel(m, e.category)}${e.element ? `: ${e.element}` : ""}`;
  return {
    title: `${what} (${m.name})`.slice(0, 300),
    threat: [e.threat, e.attack_id ? `ATT&CK ${e.attack_id}` : ""].filter(Boolean).join("\n").slice(0, 2000),
    threat_type: "Adversarial",
    vulnerability: "",
    likelihood: e.likelihood || "Moderate",
    impact: e.impact || "Moderate",
    response: "Mitigate",
    response_plan: e.mitigation.slice(0, 4000),
    controls: e.controls.slice(0, 500),
    notes: `From the threat model "${modelTitle}".`.slice(0, 4000),
  };
}

/** Control identifiers typed in a list ("AC-2, sc-7(3)"), tidied to upper case, unknown text left out. */
export function parseControls(raw: string): string[] {
  const out: string[] = [];
  for (const m of raw.toUpperCase().matchAll(/\b([A-Z]{2})-(\d{1,2})(\(\d{1,2}\))?/g)) { const id = `${m[1]}-${Number(m[2])}${m[3] ?? ""}`; if (!out.includes(id)) out.push(id); }
  return out;
}
