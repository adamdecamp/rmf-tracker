// CVSS calculators: version 3.1 (base and temporal, from the formulas in FIRST's specification) and version 4.0 (base,
// threat and environmental, scored like FIRST's reference calculator with the tables in cvss4-tables.ts).
// Metric names and values follow the specifications; the help text is our own.
import { MACRO_SCORES, MAX_COMPOSED, MAX_SEVERITY } from "./cvss4-tables.ts";

export type Version = "3.1" | "4.0";
export type Metric = { key: string; name: string; group: string; values: [string, string][]; required: boolean; help: string };
export type Vector = Record<string, string>;
export type Score = { version: Version; vector: string; score: number; rating: Rating; base?: number; problems: string[] };
export type Rating = "None" | "Low" | "Medium" | "High" | "Critical";

const V = (...pairs: string[]): [string, string][] => pairs.map((p) => p.split("=") as [string, string]);

export const METRICS_31: Metric[] = [
  { key: "AV", name: "Attack Vector", group: "Base", values: V("N=Network", "A=Adjacent", "L=Local", "P=Physical"), required: true, help: "How far away the attacker can be." },
  { key: "AC", name: "Attack Complexity", group: "Base", values: V("L=Low", "H=High"), required: true, help: "Conditions outside the attacker's control that must hold." },
  { key: "PR", name: "Privileges Required", group: "Base", values: V("N=None", "L=Low", "H=High"), required: true, help: "Access the attacker needs before the attack." },
  { key: "UI", name: "User Interaction", group: "Base", values: V("N=None", "R=Required"), required: true, help: "Whether someone other than the attacker must take part." },
  { key: "S", name: "Scope", group: "Base", values: V("U=Unchanged", "C=Changed"), required: true, help: "Whether the impact reaches beyond the vulnerable component's security authority." },
  { key: "C", name: "Confidentiality", group: "Base", values: V("H=High", "L=Low", "N=None"), required: true, help: "Loss of confidentiality." },
  { key: "I", name: "Integrity", group: "Base", values: V("H=High", "L=Low", "N=None"), required: true, help: "Loss of integrity." },
  { key: "A", name: "Availability", group: "Base", values: V("H=High", "L=Low", "N=None"), required: true, help: "Loss of availability." },
  { key: "E", name: "Exploit Code Maturity", group: "Temporal", values: V("X=Not Defined", "H=High", "F=Functional", "P=Proof-of-Concept", "U=Unproven"), required: false, help: "How far working exploit code has come." },
  { key: "RL", name: "Remediation Level", group: "Temporal", values: V("X=Not Defined", "U=Unavailable", "W=Workaround", "T=Temporary Fix", "O=Official Fix"), required: false, help: "What fix exists." },
  { key: "RC", name: "Report Confidence", group: "Temporal", values: V("X=Not Defined", "C=Confirmed", "R=Reasonable", "U=Unknown"), required: false, help: "How sure the report of the vulnerability is." },
];

export const METRICS_40: Metric[] = [
  { key: "AV", name: "Attack Vector", group: "Base: exploitability", values: V("N=Network", "A=Adjacent", "L=Local", "P=Physical"), required: true, help: "How far away the attacker can be." },
  { key: "AC", name: "Attack Complexity", group: "Base: exploitability", values: V("L=Low", "H=High"), required: true, help: "Security measures the attacker must get around." },
  { key: "AT", name: "Attack Requirements", group: "Base: exploitability", values: V("N=None", "P=Present"), required: true, help: "Conditions of the deployment that must hold, such as a race condition." },
  { key: "PR", name: "Privileges Required", group: "Base: exploitability", values: V("N=None", "L=Low", "H=High"), required: true, help: "Access the attacker needs before the attack." },
  { key: "UI", name: "User Interaction", group: "Base: exploitability", values: V("N=None", "P=Passive", "A=Active"), required: true, help: "Whether, and how deliberately, someone else must take part." },
  { key: "VC", name: "Confidentiality (vulnerable system)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "" },
  { key: "VI", name: "Integrity (vulnerable system)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "" },
  { key: "VA", name: "Availability (vulnerable system)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "" },
  { key: "SC", name: "Confidentiality (subsequent systems)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "Impact on systems beyond the vulnerable one." },
  { key: "SI", name: "Integrity (subsequent systems)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "" },
  { key: "SA", name: "Availability (subsequent systems)", group: "Base: impact", values: V("H=High", "L=Low", "N=None"), required: true, help: "" },
  { key: "E", name: "Exploit Maturity", group: "Threat", values: V("X=Not Defined", "A=Attacked", "P=POC", "U=Unreported"), required: false, help: "Not Defined scores as Attacked, the worst case." },
  { key: "CR", name: "Confidentiality Requirement", group: "Environmental", values: V("X=Not Defined", "H=High", "M=Medium", "L=Low"), required: false, help: "How much confidentiality matters to this system (its FIPS 199 category is a guide). Not Defined scores as High." },
  { key: "IR", name: "Integrity Requirement", group: "Environmental", values: V("X=Not Defined", "H=High", "M=Medium", "L=Low"), required: false, help: "Not Defined scores as High." },
  { key: "AR", name: "Availability Requirement", group: "Environmental", values: V("X=Not Defined", "H=High", "M=Medium", "L=Low"), required: false, help: "Not Defined scores as High." },
  { key: "MAV", name: "Modified Attack Vector", group: "Environmental (modified base)", values: V("X=Not Defined", "N=Network", "A=Adjacent", "L=Local", "P=Physical"), required: false, help: "Overrides the base value for this deployment." },
  { key: "MAC", name: "Modified Attack Complexity", group: "Environmental (modified base)", values: V("X=Not Defined", "L=Low", "H=High"), required: false, help: "" },
  { key: "MAT", name: "Modified Attack Requirements", group: "Environmental (modified base)", values: V("X=Not Defined", "N=None", "P=Present"), required: false, help: "" },
  { key: "MPR", name: "Modified Privileges Required", group: "Environmental (modified base)", values: V("X=Not Defined", "N=None", "L=Low", "H=High"), required: false, help: "" },
  { key: "MUI", name: "Modified User Interaction", group: "Environmental (modified base)", values: V("X=Not Defined", "N=None", "P=Passive", "A=Active"), required: false, help: "" },
  { key: "MVC", name: "Modified Confidentiality (vulnerable)", group: "Environmental (modified base)", values: V("X=Not Defined", "H=High", "L=Low", "N=None"), required: false, help: "" },
  { key: "MVI", name: "Modified Integrity (vulnerable)", group: "Environmental (modified base)", values: V("X=Not Defined", "H=High", "L=Low", "N=None"), required: false, help: "" },
  { key: "MVA", name: "Modified Availability (vulnerable)", group: "Environmental (modified base)", values: V("X=Not Defined", "H=High", "L=Low", "N=None"), required: false, help: "" },
  { key: "MSC", name: "Modified Confidentiality (subsequent)", group: "Environmental (modified base)", values: V("X=Not Defined", "H=High", "L=Low", "N=None"), required: false, help: "" },
  { key: "MSI", name: "Modified Integrity (subsequent)", group: "Environmental (modified base)", values: V("X=Not Defined", "S=Safety", "H=High", "L=Low", "N=None"), required: false, help: "Safety: the impact could injure people." },
  { key: "MSA", name: "Modified Availability (subsequent)", group: "Environmental (modified base)", values: V("X=Not Defined", "S=Safety", "H=High", "L=Low", "N=None"), required: false, help: "Safety: the impact could injure people." },
];

export const metricsOf = (v: Version) => (v === "3.1" ? METRICS_31 : METRICS_40);

/** The qualitative rating FIRST gives a score. */
export function ratingOf(score: number): Rating {
  return score === 0 ? "None" : score < 4 ? "Low" : score < 7 ? "Medium" : score < 9 ? "High" : "Critical";
}

/** A vector string's metrics, and what is wrong with it. Unknown and repeated metrics and bad values are problems. */
export function parseVector(text: string): { version: Version | null; metrics: Vector; problems: string[] } {
  const problems: string[] = [];
  const parts = text.trim().replace(/^\(|\)$/g, "").split("/").filter(Boolean);
  const head = parts[0] ?? "";
  const version: Version | null = head === "CVSS:3.1" || head === "CVSS:3.0" ? "3.1" : head === "CVSS:4.0" ? "4.0" : null;
  if (!version) return { version: null, metrics: {}, problems: ["A vector starts with CVSS:3.1 or CVSS:4.0."] };
  if (head === "CVSS:3.0") problems.push("Scored with the 3.1 formulas, which differ from 3.0 only in rounding.");
  const defs = new Map(metricsOf(version).map((m) => [m.key, m]));
  const metrics: Vector = {};
  for (const p of parts.slice(1)) {
    const [k = "", val, extra] = p.split(":");
    const def = defs.get(k);
    if (!def || extra !== undefined) { problems.push(`${p} is not a CVSS ${version} metric this calculator scores.`); continue; }
    if (metrics[k] !== undefined) { problems.push(`${k} appears twice.`); continue; }
    if (val === undefined || !def.values.some(([x]) => x === val)) { problems.push(`${val} is not a value of ${def.name} (${k}).`); continue; }
    metrics[k] = val;
  }
  for (const m of metricsOf(version)) if (m.required && metrics[m.key] === undefined) problems.push(`${m.name} (${m.key}) is missing.`);
  return { version, metrics, problems };
}

/** The vector string, metrics in the specification's order, Not Defined left out. */
export function vectorString(version: Version, metrics: Vector): string {
  return [`CVSS:${version}`, ...metricsOf(version).filter((m) => metrics[m.key] && (m.required || metrics[m.key] !== "X")).map((m) => `${m.key}:${metrics[m.key]}`)].join("/");
}

// ---------- 3.1 ----------

/** Rounds up to one decimal as the 3.1 specification's Roundup does, avoiding floating-point error. */
export function roundup(x: number): number {
  const i = Math.round(x * 100000);
  return i % 10000 === 0 ? i / 100000 : (Math.floor(i / 10000) + 1) / 10;
}

const W31: Record<string, Record<string, number>> = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }, AC: { L: 0.77, H: 0.44 }, UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
  E: { X: 1, H: 1, F: 0.97, P: 0.94, U: 0.91 }, RL: { X: 1, U: 1, W: 0.97, T: 0.96, O: 0.95 }, RC: { X: 1, C: 1, R: 0.96, U: 0.92 },
};

// A metric value the table doesn't have scores NaN, as the plain lookup did before (undefined in the arithmetic).
const w31 = (metric: string, v: string | undefined) => W31[metric]?.[v ?? ""] ?? NaN;

export function score31(m: Vector): { base: number; temporal: number } {
  const changed = m.S === "C";
  const pr = { N: 0.85, L: changed ? 0.68 : 0.62, H: changed ? 0.5 : 0.27 }[m.PR as "N" | "L" | "H"];
  const iss = 1 - (1 - w31("CIA", m.C)) * (1 - w31("CIA", m.I)) * (1 - w31("CIA", m.A));
  const impact = changed ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  const exploitability = 8.22 * w31("AV", m.AV) * w31("AC", m.AC) * pr * w31("UI", m.UI);
  const base = impact <= 0 ? 0 : changed ? roundup(Math.min(1.08 * (impact + exploitability), 10)) : roundup(Math.min(impact + exploitability, 10));
  const temporal = roundup(base * w31("E", m.E ?? "X") * w31("RL", m.RL ?? "X") * w31("RC", m.RC ?? "X"));
  return { base, temporal };
}

// ---------- 4.0 ----------

/** A metric's effective value: a modified metric overrides its base metric, and an undefined E, CR, IR or AR takes the worst case. */
function eff(m: Vector, k: string): string {
  const v = m[k] ?? "X";
  if (k === "E" && v === "X") return "A";
  if ((k === "CR" || k === "IR" || k === "AR") && v === "X") return "H";
  const mod = m["M" + k];
  if (mod && mod !== "X") return mod;
  return v;
}

/** The six-digit MacroVector (EQ1 to EQ6) of a 4.0 vector. */
export function macroVector(m: Vector): string {
  const e = (k: string) => eff(m, k);
  const eq1 = e("AV") === "N" && e("PR") === "N" && e("UI") === "N" ? 0
    : (e("AV") === "N" || e("PR") === "N" || e("UI") === "N") && e("AV") !== "P" ? 1 : 2;
  const eq2 = e("AC") === "L" && e("AT") === "N" ? 0 : 1;
  const eq3 = e("VC") === "H" && e("VI") === "H" ? 0 : e("VC") === "H" || e("VI") === "H" || e("VA") === "H" ? 1 : 2;
  const eq4 = e("MSI") === "S" || e("MSA") === "S" ? 0 : e("SC") === "H" || e("SI") === "H" || e("SA") === "H" ? 1 : 2;
  const eq5 = e("E") === "A" ? 0 : e("E") === "P" ? 1 : 2;
  const eq6 = (e("CR") === "H" && e("VC") === "H") || (e("IR") === "H" && e("VI") === "H") || (e("AR") === "H" && e("VA") === "H") ? 0 : 1;
  return `${eq1}${eq2}${eq3}${eq4}${eq5}${eq6}`;
}

const LEVELS: Record<string, Record<string, number>> = {
  AV: { N: 0, A: 0.1, L: 0.2, P: 0.3 }, PR: { N: 0, L: 0.1, H: 0.2 }, UI: { N: 0, P: 0.1, A: 0.2 },
  AC: { L: 0, H: 0.1 }, AT: { N: 0, P: 0.1 },
  VC: { H: 0, L: 0.1, N: 0.2 }, VI: { H: 0, L: 0.1, N: 0.2 }, VA: { H: 0, L: 0.1, N: 0.2 },
  SC: { H: 0.1, L: 0.2, N: 0.3 }, SI: { S: 0, H: 0.1, L: 0.2, N: 0.3 }, SA: { S: 0, H: 0.1, L: 0.2, N: 0.3 },
  CR: { H: 0, M: 0.1, L: 0.2 }, IR: { H: 0, M: 0.1, L: 0.2 }, AR: { H: 0, M: 0.1, L: 0.2 },
};

const valueIn = (k: string, vec: string) => { const m = vec.match(new RegExp(`(?:^|/)${k}:([A-Z])`)); return m?.[1] ?? ""; };

export function score40(m: Vector): number {
  if (["VC", "VI", "VA", "SC", "SI", "SA"].every((k) => eff(m, k) === "N")) return 0;
  const mv = macroVector(m);
  // NaN stands in for a missing table entry, as undefined did in the arithmetic; mv always has six digits.
  const value = MACRO_SCORES[mv] ?? NaN;
  const [eq1 = NaN, eq2 = NaN, eq3 = NaN, eq4 = NaN, eq5 = NaN, eq6 = NaN] = [...mv].map(Number);
  const at = (a: number, b: number, c: number, d: number, e: number, f: number) => MACRO_SCORES[`${a}${b}${c}${d}${e}${f}`];
  const lower1 = at(eq1 + 1, eq2, eq3, eq4, eq5, eq6);
  const lower2 = at(eq1, eq2 + 1, eq3, eq4, eq5, eq6);
  let lower36: number | undefined;
  if (eq3 === 0 && eq6 === 0) {
    const l = at(eq1, eq2, eq3, eq4, eq5, eq6 + 1), r = at(eq1, eq2, eq3 + 1, eq4, eq5, eq6);
    lower36 = (l ?? NaN) > (r ?? NaN) ? l : r;
  } else if (eq3 === 1 && eq6 === 0) lower36 = at(eq1, eq2, eq3, eq4, eq5, eq6 + 1);
  else lower36 = at(eq1, eq2, eq3 + 1, eq4, eq5, eq3 === 2 ? eq6 + 1 : eq6);
  const lower4 = at(eq1, eq2, eq3, eq4 + 1, eq5, eq6);
  const lower5 = at(eq1, eq2, eq3, eq4, eq5 + 1, eq6);

  // The highest-severity vectors of this MacroVector; the first one the vector does not exceed in any metric.
  const maxes: string[] = [];
  for (const a of MAX_COMPOSED.eq1[eq1] ?? []) for (const b of MAX_COMPOSED.eq2[eq2] ?? []) for (const c of MAX_COMPOSED.eq3[eq3]?.[eq6] ?? [])
    for (const d of MAX_COMPOSED.eq4[eq4] ?? []) for (const e of MAX_COMPOSED.eq5[eq5] ?? []) maxes.push(a + b + c + d + e);
  const keys = ["AV", "PR", "UI", "AC", "AT", "VC", "VI", "VA", "SC", "SI", "SA", "CR", "IR", "AR"];
  let dist: Record<string, number> = {};
  for (const max of maxes) {
    dist = Object.fromEntries(keys.map((k) => [k, (LEVELS[k]?.[eff(m, k)] ?? NaN) - (LEVELS[k]?.[valueIn(k, max)] ?? NaN)]));
    if (!Object.values(dist).some((d) => d < 0)) break;
  }
  const dk = (...ks: string[]) => ks.reduce((sum, k) => sum + (dist[k] ?? NaN), 0);
  const d1 = dk("AV", "PR", "UI"), d2 = dk("AC", "AT");
  const d36 = dk("VC", "VI", "VA", "CR", "IR", "AR"), d4 = dk("SC", "SI", "SA");
  const step = 0.1;
  const parts: number[] = [];
  const add = (lower: number | undefined, d: number, depth: number) => { if (lower !== undefined) parts.push((value - lower) * (d / (depth * step))); };
  add(lower1, d1, MAX_SEVERITY.eq1[eq1] ?? NaN);
  add(lower2, d2, MAX_SEVERITY.eq2[eq2] ?? NaN);
  add(lower36, d36, MAX_SEVERITY.eq3eq6[eq3]?.[eq6] ?? NaN);
  add(lower4, d4, MAX_SEVERITY.eq4[eq4] ?? NaN);
  if (lower5 !== undefined) parts.push(0);
  const mean = parts.length ? parts.reduce((s, x) => s + x, 0) / parts.length : 0;
  return Math.round(Math.min(10, Math.max(0, value - mean)) * 10) / 10;
}

/** Scores a vector string of either version. */
export function scoreVector(text: string): Score | { problems: string[] } {
  const { version, metrics, problems } = parseVector(text);
  if (!version || problems.some((p) => !p.startsWith("Scored with"))) return { problems };
  const vector = vectorString(version, metrics);
  if (version === "3.1") {
    const { base, temporal } = score31(metrics);
    return { version, vector, score: temporal, base, rating: ratingOf(temporal), problems };
  }
  const score = score40(metrics);
  return { version, vector, score, rating: ratingOf(score), problems };
}

/** What the rating suggests on SP 800-30's five-level scale, as a starting point for the analyst. */
export const RATING_TO_LEVEL: Record<Rating, string> = { None: "Very Low", Low: "Low", Medium: "Moderate", High: "High", Critical: "Very High" };
