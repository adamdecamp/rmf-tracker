// NIST SP 800-171 and CMMC assessments: the requirement sets, scoring (32 CFR 170.24), CMMC status (32 CFR 170.15-170.18
// and 170.21), and the dates that follow from it (POA&M closeout, affirmation, reassessment). Pure: the server module
// loads the bundled catalog and the stored results.
import type { Bundle, StmtItem } from "./frameworks-build-core.ts";
import type { Reminder } from "./reminder-core.ts";

export type Result = "MET" | "NOT MET" | "N/A";
export const RESULTS: Result[] = ["MET", "NOT MET", "N/A"];
export const isResult = (v: unknown): v is Result => RESULTS.includes(v as Result);
export type SetId = "l1" | "l2" | "l3" | "r2" | "r3";

export type Target = { id: string; set: SetId; label: string; short: string; status: string | null; level: 1 | 2 | 3 | null; who: "Self" | "C3PAO" | "DIBCAC" | null; years: number | null; cite: string };
export const TARGETS: Target[] = [
  { id: "cmmc-l1", set: "l1", label: "CMMC Level 1 (Self)", short: "CMMC L1", status: "Level 1 (Self)", level: 1, who: "Self", years: 1, cite: "32 CFR 170.15" },
  { id: "cmmc-l2-self", set: "l2", label: "CMMC Level 2 (Self)", short: "CMMC L2 Self", status: "Level 2 (Self)", level: 2, who: "Self", years: 3, cite: "32 CFR 170.16" },
  { id: "cmmc-l2-c3pao", set: "l2", label: "CMMC Level 2 (C3PAO)", short: "CMMC L2 C3PAO", status: "Level 2 (C3PAO)", level: 2, who: "C3PAO", years: 3, cite: "32 CFR 170.17" },
  { id: "cmmc-l3", set: "l3", label: "CMMC Level 3 (DIBCAC)", short: "CMMC L3", status: "Level 3 (DIBCAC)", level: 3, who: "DIBCAC", years: 3, cite: "32 CFR 170.18" },
  { id: "nist-171r2", set: "r2", label: "NIST SP 800-171 Rev 2", short: "800-171 R2", status: null, level: null, who: null, years: null, cite: "NIST SP 800-171 Rev 2, SP 800-171A" },
  { id: "nist-171r3", set: "r3", label: "NIST SP 800-171 Rev 3", short: "800-171 R3", status: null, level: null, who: null, years: null, cite: "NIST SP 800-171 Rev 3, SP 800-171A Rev 3" },
];
export const target = (id: string) => TARGETS.find((t) => t.id === id);

export const SET_NAMES: Record<SetId, string> = {
  l1: "CMMC Level 1", l2: "CMMC Level 2", l3: "CMMC Level 3", r2: "NIST SP 800-171 Rev 2", r3: "NIST SP 800-171 Rev 3",
};

export type Req = {
  id: string; family: string; familyTitle: string; title: string; text: string; statement: StmtItem[] | null;
  /** The SP 800-171 R2 requirement(s) it corresponds to (Level 1: 32 CFR 170.15 Table 2). */
  nist: string[];
  discussion: string; objectives: { id: string; text: string }[]; examine: string; interview: string; test: string;
  /** Level 3: DoD's Further Discussion, examples and assessment considerations from its CMMC Assessment Guide. */
  further?: string;
  /** Points deducted when NOT MET (Level 2 per 32 CFR 170.24(c)(2); Level 3 one each); null where nothing is scored. */
  points: number | null;
  partial: { points: number; when: string; poam: boolean } | null;
  /** CA.L2-3.12.4: without an SSP the assessment cannot be completed (170.24(c)(2)(i)(B)(5)). */
  ssp: boolean;
  /** Whether a NOT MET result may be on a POA&M for Conditional status; null outside CMMC. */
  poam: boolean | null;
  /** Named in 32 CFR 170.21 as never permitted on a POA&M (the rule's short name is the title). */
  excluded: boolean;
  odps: string[]; controls: string[]; withdrawn: { how: string; to: string[] } | null;
};

const flat = (items: StmtItem[], depth = 0): string => items.map((i) => `${i.label ? `${i.label} ` : ""}${i.prose}${i.items.length ? ` ${flat(i.items, depth + 1)}` : ""}`).join(" ");
export const statementText = (s: StmtItem[]) => flat(s).replace(/\s+/g, " ").trim();
const fci = (s: string) => s.replace(/\bCUI\b/g, "FCI");

/** The requirements of one set, in catalog order. Withdrawn Rev 3 requirements are included only when asked for (the catalog view). */
/** DoD's CMMC Assessment Guide for Level 3 (data/frameworks/cmmc-l3-guide.json): objectives, methods and discussion per requirement. */
export type L3Guide = { source: { title: string; version: string; sha256: string }; reqs: Record<string, { name: string; objectives: { id: string; text: string }[]; examine: string; interview: string; test: string; discussion: string; further: string }> };

export function requirements(b: Bundle, set: SetId, opts: { withdrawn?: boolean; l3Guide?: L3Guide | null } = {}): Req[] {
  const fam = new Map(b.r2.families.map((f) => [f.id, f]));
  const byDd = new Map(b.r2.families.map((f) => [f.dd, f]));
  const r2 = new Map(b.r2.reqs.map((r) => [r.id, r]));
  const l2 = new Map(b.cmmc.l2.map((r) => [r.nist, r]));
  const none = { statement: null, odps: [], controls: [], withdrawn: null, ssp: false, partial: null, excluded: false };
  if (set === "r2" || set === "l2") return b.r2.reqs.map((r) => {
    const c = l2.get(r.id)!;
    return { ...none, id: set === "l2" ? c.id : r.id, family: r.family, familyTitle: fam.get(r.family)!.title, title: set === "l2" ? c.name ?? "" : "", text: r.text, nist: [r.id],
      discussion: r.discussion, objectives: r.objectives, examine: r.examine, interview: r.interview, test: r.test,
      points: c.points, partial: c.partial, ssp: c.ssp, poam: set === "l2" ? c.poam : null, excluded: set === "l2" && !!c.name };
  });
  if (set === "l1") return b.cmmc.l1.map((r) => {
    const f = byDd.get(r.id.slice(0, 2))!;
    const src = r.nist.map((n) => r2.get(n)!);
    // 32 CFR 170.15(c)(1)(i): assessed with the SP 800-171A objectives of the mapped requirement, reading FCI for CUI.
    return { ...none, id: r.id, family: f.id, familyTitle: f.title, title: "", text: r.text, nist: r.nist,
      discussion: src.map((x) => (src.length > 1 ? `${x.id}: ${x.discussion}` : x.discussion)).join("\n\n"),
      objectives: src.flatMap((x) => x.objectives.map((o) => ({ id: o.id, text: fci(o.text) }))),
      examine: src.map((x) => x.examine).join(" "), interview: src.map((x) => x.interview).join(" "), test: src.map((x) => x.test).join(" "),
      points: null, poam: false };
  });
  if (set === "l3") return b.cmmc.l3.map((r) => {
    const f = byDd.get(r.id.slice(0, 2))!;
    // The objectives (SP 800-172A, as DoD's Level 3 guide gives them) are assessed as at Level 2 (32 CFR 170.24(b)).
    const g = opts.l3Guide?.reqs[r.id];
    return { ...none, id: r.id, family: f.id, familyTitle: f.title, title: r.name ?? g?.name ?? "", text: r.text, nist: [], discussion: g?.discussion ?? "", objectives: g?.objectives ?? [],
      examine: g?.examine ?? "", interview: g?.interview ?? "", test: g?.test ?? "", further: g?.further ?? "",
      points: 1, poam: r.poam, excluded: !r.poam, odps: r.odps };
  });
  const f3 = new Map(b.r3.families.map((f) => [f.id, f.title]));
  return b.r3.reqs.filter((r) => opts.withdrawn || !r.withdrawn).map((r) => ({
    ...none, id: r.id, family: r.family, familyTitle: f3.get(r.family) ?? r.family, title: r.title, text: statementText(r.statement), statement: r.statement, nist: [],
    discussion: r.discussion, objectives: r.objectives, examine: r.examine, interview: r.interview, test: r.test, points: null, poam: null,
    controls: r.controls, withdrawn: r.withdrawn,
  }));
}

/**
 * A requirement's result from its objectives (32 CFR 170.24(b)): NOT MET when any objective is NOT MET; otherwise, once every
 * objective is assessed, MET (an N/A objective counts as MET), or N/A when all of them are N/A. Null while undetermined.
 */
export function fromObjectives(ids: string[], r: Record<string, string | undefined>): Result | null {
  const v = ids.map((o) => r[o]);
  if (v.some((x) => x === "NOT MET")) return "NOT MET";
  if (!v.length || v.some((x) => !isResult(x))) return null;
  return v.every((x) => x === "N/A") ? "N/A" : "MET";
}

export type Entry = { result: Result | null; partial?: boolean; poam_id?: number | null; poam_status?: string | null };

export type Score = {
  total: number; met: number; notMet: number; na: number; unassessed: number;
  /** Level 2: 110 less the value of each NOT MET requirement (may be negative). Level 3: 24 less one per NOT MET. */
  score: number | null; max: number | null;
  deductions: { id: string; points: number; partial: boolean }[];
  /** Why the assessment cannot be completed (Level 2 without an SSP), if so. */
  blocked: string | null;
};

const deduct = (r: Req, e: Entry | undefined) => (r.partial && e?.partial ? r.partial.points : r.points ?? 0);

export function score(t: Target, reqs: Req[], res: Map<string, Entry>): Score {
  const count = (v: Result | null) => reqs.filter((r) => (res.get(r.id)?.result ?? null) === v).length;
  const notMet = reqs.filter((r) => res.get(r.id)?.result === "NOT MET");
  const s: Score = { total: reqs.length, met: count("MET"), notMet: notMet.length, na: count("N/A"), unassessed: count(null), score: null, max: null, deductions: [], blocked: null };
  if (t.set === "l2" || t.set === "r2") {
    s.max = reqs.length;
    s.deductions = notMet.filter((r) => !r.ssp).map((r) => ({ id: r.id, points: deduct(r, res.get(r.id)), partial: !!(r.partial && res.get(r.id)?.partial) }));
    s.score = s.max - s.deductions.reduce((k, d) => k + d.points, 0);
    const ssp = notMet.find((r) => r.ssp);
    if (ssp) s.blocked = `${ssp.id} (system security plan) is NOT MET. Without an up-to-date SSP the assessment could not be completed due to incomplete information (32 CFR 170.24(c)(2)(i)(B)(5)).`;
  } else if (t.set === "l3") {
    s.max = reqs.length;
    s.score = s.max - s.notMet;
  }
  return s;
}

export type Outcome = {
  kind: "Final" | "Conditional" | "None" | "Incomplete" | "Not scored";
  /** "Final Level 2 (Self)", "Conditional Level 3 (DIBCAC)", "No CMMC status", ... */
  label: string;
  why: string[];
  /** NOT MET requirements that keep the assessment from Conditional status, with the reason. */
  ineligible: { id: string; why: string }[];
  /** The score needed for Conditional status (Level 2 and 3). */
  needed: number | null;
};

/** The minimum score for Conditional status: score / requirements >= 0.8 (32 CFR 170.21(a)(2)(i), (a)(3)(i)). */
export const conditionalMin = (max: number, ratio = 0.8) => Math.ceil(max * ratio - 1e-9);

export function poamProblem(r: Req, e: Entry | undefined, t: Target): string | null {
  if (t.level === 1) return "POA&Ms are not permitted for Level 1 (32 CFR 170.21(a)(1)).";
  if (r.poam) return null;
  if (t.level === 2) {
    if (r.excluded) return `${r.title}: never permitted on a POA&M (32 CFR 170.21(a)(2)(iii)).`;
    if (r.partial?.poam && e?.partial) return null;
    if (r.partial?.poam) return `Worth ${r.points} points; allowed on a POA&M only when encryption is employed but not FIPS-validated (3 points) (32 CFR 170.21(a)(2)(ii)).`;
    const p = deduct(r, e);
    return `Worth ${p} points; only requirements worth 1 point may be on a POA&M (32 CFR 170.21(a)(2)(ii)).`;
  }
  if (t.level === 3) return `${r.title}: never permitted on a POA&M (32 CFR 170.21(a)(3)(ii)).`;
  return null;
}

/**
 * The CMMC status the results earn (32 CFR 170.15(a)(1), 170.16(a)(1), 170.17(a)(1), 170.18(a)(1), 170.21(a)). For Level 3,
 * `prereq` says whether the system holds a Final Level 2 (C3PAO) with a maximum score (170.18(a)(1), 170.24(c)(3)).
 */
export function outcome(t: Target, reqs: Req[], res: Map<string, Entry>, s = score(t, reqs, res), prereq?: { ok: boolean; note: string }): Outcome {
  const o: Outcome = { kind: "Not scored", label: "", why: [], ineligible: [], needed: null };
  if (!t.level) {
    o.label = `${s.met + s.na} of ${s.total} requirements MET or N/A`;
    if (t.set === "r2") o.why.push(`Scored with the 32 CFR 170.24 values the score would be ${s.score} of ${s.max}.`);
    if (t.set === "r3") o.why.push("No scoring methodology is defined for Rev 3 in the sources bundled here; results are counted.");
    if (s.unassessed) o.why.push(`${s.unassessed} not yet assessed.`);
    return o;
  }
  if (t.level === 3 && prereq && !prereq.ok) o.why.push(prereq.note);
  if (s.unassessed) {
    o.kind = "Incomplete"; o.label = `Incomplete: ${s.unassessed} of ${s.total} requirements not yet assessed`;
    if (s.notMet) o.why.push(`${s.notMet} NOT MET so far.`);
    return o;
  }
  if (s.blocked) { o.kind = "None"; o.label = "Assessment could not be completed"; o.why.push(s.blocked); return o; }
  if (!s.notMet) {
    o.kind = "Final"; o.label = `Final ${t.status}`;
    if (s.max) o.why.push(`Score ${s.score} of ${s.max}: every requirement MET or N/A.`);
    return o;
  }
  if (t.level === 1) {
    o.kind = "None"; o.label = "No CMMC status";
    o.why.push(`${s.notMet} requirement${s.notMet === 1 ? " is" : "s are"} NOT MET. Level 1 requires every requirement MET, and POA&Ms are not permitted (32 CFR 170.15(a)(1), 170.21(a)(1)).`);
    o.ineligible = reqs.filter((r) => res.get(r.id)?.result === "NOT MET").map((r) => ({ id: r.id, why: "POA&Ms are not permitted for Level 1." }));
    return o;
  }
  o.needed = conditionalMin(s.max!);
  o.ineligible = reqs.filter((r) => res.get(r.id)?.result === "NOT MET").map((r) => ({ id: r.id, why: poamProblem(r, res.get(r.id), t) })).filter((x): x is { id: string; why: string } => !!x.why);
  const enough = s.score! >= o.needed;
  if (enough && !o.ineligible.length) {
    o.kind = "Conditional"; o.label = `Conditional ${t.status}`;
    o.why.push(`Score ${s.score} of ${s.max} (at least ${o.needed} needed), and every NOT MET requirement may be on a POA&M. The POA&M must be closed out within 180 days of the CMMC Status Date (32 CFR 170.21(b)).`);
    return o;
  }
  o.kind = "None"; o.label = "No CMMC status";
  if (!enough) o.why.push(`Score ${s.score} of ${s.max}; Conditional status needs at least ${o.needed} (32 CFR 170.21(a)(${t.level})(i)).`);
  if (o.ineligible.length) o.why.push(`${o.ineligible.length} NOT MET requirement${o.ineligible.length === 1 ? "" : "s"} may not be on a POA&M.`);
  return o;
}

/* ---------------- dates ---------------- */

const DAY = 86_400_000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const addYears = (d: string, n: number) => {
  const [y = NaN, m = NaN, day = NaN] = d.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y + n, m - 1, day));
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0); // 29 February
  return t.toISOString().slice(0, 10);
};
const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / DAY);

export type AssessmentDates = { status: string; outcome: string | null; status_date: string | null; closeout_on: string | null };
export type Lifecycle = {
  state: "In progress" | "Final" | "Conditional" | "Conditional expired" | "Expired" | "No CMMC status" | "Completed";
  tone: "ok" | "warn" | "bad" | "";
  closeoutDue: string | null; validUntil: string | null; affirmDue: string | null; notes: string[];
};

/**
 * Where a completed assessment's status stands on `today`. The CMMC Status Date stays the Conditional date after a POA&M
 * closeout (32 CFR 170.4), so validity counts from it: Level 1 for a year, Levels 2 and 3 for three (170.15-170.18).
 * Affirmations are due at Conditional and Final status, after a closeout, and annually after a Final status (170.22(a)(3)).
 */
export type Affirmed = { on: string; occasion: string };
export function lifecycle(t: Target, a: AssessmentDates, affirmed: Affirmed[], today: string): Lifecycle {
  const l: Lifecycle = { state: "In progress", tone: "", closeoutDue: null, validUntil: null, affirmDue: null, notes: [] };
  if (a.status !== "Completed") return l;
  if (!t.level) { l.state = "Completed"; return l; }
  if (a.outcome !== "Final" && a.outcome !== "Conditional") { l.state = "No CMMC status"; l.tone = "bad"; return l; }
  if (!a.status_date) { l.state = "Completed"; l.tone = "warn"; l.notes.push("Record the CMMC Status Date: the date the results were submitted to SPRS or the CMMC instance of eMASS."); return l; }
  const last = affirmed.map((x) => x.on).sort().pop() ?? null;
  if (a.outcome === "Conditional") {
    l.closeoutDue = addDays(a.status_date, 180);
    l.state = today > l.closeoutDue ? "Conditional expired" : "Conditional";
    l.tone = l.state === "Conditional" ? "warn" : "bad";
    if (l.state === "Conditional expired") l.notes.push(`The POA&M was not closed out by ${l.closeoutDue}; the Conditional status has expired (32 CFR 170.21(b)).`);
    l.affirmDue = affirmed.some((x) => x.on >= a.status_date!) ? null : a.status_date;
    return l;
  }
  l.validUntil = addYears(a.status_date, t.years!);
  l.state = today > l.validUntil ? "Expired" : "Final"; l.tone = l.state === "Final" ? "ok" : "bad";
  if (l.state === "Expired") l.notes.push(`A new ${t.level === 1 ? "annual " : ""}assessment was due by ${l.validUntil}.`);
  // After a closeout, the affirmation that follows it (not the one made for the Conditional status) starts the annual cycle.
  const done = a.closeout_on ? affirmed.some((x) => x.on >= a.closeout_on! && x.occasion !== "Conditional status") : affirmed.some((x) => x.on >= a.status_date!);
  l.affirmDue = done ? addYears(last!, 1) : a.closeout_on ?? a.status_date;
  return l;
}

/* ---------------- POA&M items for NOT MET requirements ---------------- */

/**
 * Fields for a POA&M item recording a NOT MET requirement (32 CFR 170.24(c)(2)(i)(B)(6): each NOT MET requirement needs a
 * POA&M). Level 2 severity follows the rule's categories: 5 points (significant exploitation or exfiltration) High,
 * 3 (specific and confined effect) Moderate, 1 (limited or indirect effect) Low; anything else defaults to Moderate.
 */
export function poamFields(t: Target, r: Req, e: Entry & { note?: string }, a: { name: string; assessed_on: string | null; status_date: string | null }, today: string) {
  const pts = t.set === "l2" || t.set === "r2" ? deduct(r, e) : null;
  const severity = pts == null ? "Moderate" : pts >= 5 ? "High" : pts >= 3 ? "Moderate" : "Low";
  const problem = poamProblem(r, e, t);
  const lines = [
    `${t.label} assessment "${a.name}"${a.assessed_on ? ` (${a.assessed_on})` : ""}: ${r.id} is NOT MET.`,
    r.title ? `Requirement: ${r.title}. ${r.text}` : `Requirement: ${r.text}`,
    pts != null ? `Value: ${pts} point${pts === 1 ? "" : "s"} under 32 CFR 170.24.` : "",
    problem && t.level ? `Not eligible for Conditional status: ${problem}` : "",
    e.note ? `Assessor notes: ${e.note}` : "",
  ].filter(Boolean);
  return {
    weakness: `${r.id} NOT MET: ${r.title || r.text}`.slice(0, 300),
    description: lines.join("\n"),
    severity,
    // Conditional status must be closed out within 180 days of the status date (32 CFR 170.21(b)).
    scheduled_completion: t.level && t.level > 1 ? addDays(a.status_date ?? today, 180) : null,
    control_id: r.controls[0] ?? null,
    source: `${t.label} assessment`,
  };
}

/* ---------------- evidence retention ---------------- */

/** How long assessment evidence is kept: six years from the CMMC Status Date (32 CFR 170.15(c)(2), 170.16(c)(4), 170.17(c)(4), 170.18(c)(4)). */
export const RETAIN_YEARS = 6;
export type Hold = { until: string | null; why: string };

/**
 * Which artifacts must not be deleted, from the assessments that cite them: evidence for an assessment still in progress
 * (held with no end date until it is completed), or for a completed CMMC assessment (held for six years from its status
 * date, or its assessment date when no status date is recorded). Where several assessments cite one artifact, the
 * longest hold wins.
 */
export function holdsFrom(rows: { artifact_id: number; name: string; target: string; status: string; status_date: string | null; assessed_on: string | null }[], today: string): Map<number, Hold> {
  const out = new Map<number, Hold>();
  for (const r of rows) {
    let h: Hold | null = null;
    if (r.status !== "Completed") h = { until: null, why: `evidence in the assessment "${r.name}", still in progress` };
    else if (target(r.target)?.level && (r.status_date ?? r.assessed_on)) {
      const until = addYears((r.status_date ?? r.assessed_on)!, RETAIN_YEARS);
      if (until >= today) h = { until, why: `evidence for the ${target(r.target)!.label} assessment "${r.name}" (${r.status_date ? "status date" : "assessed"} ${r.status_date ?? r.assessed_on})` };
    }
    if (!h) continue;
    const prior = out.get(r.artifact_id);
    if (!prior || (prior.until !== null && (h.until === null || h.until > prior.until))) out.set(r.artifact_id, h);
  }
  return out;
}

/**
 * Add the holds recorded at completion: a completed CMMC assessment keeps the artifacts it cited until its retention
 * date, even after it is reopened, its evidence is changed, or it is deleted. The rule for which hold wins is the same
 * as `holdsFrom`'s: an in-progress hold (no end) wins, otherwise the later end.
 */
export function withRetained(holds: Map<number, Hold>, retained: { artifact_ids: number[]; until: string; name: string; target: string }[], today: string): Map<number, Hold> {
  for (const r of retained) {
    if (r.until < today) continue;
    const h: Hold = { until: r.until, why: `evidence for the ${target(r.target)?.label ?? r.target} assessment "${r.name}", kept from its completion` };
    for (const id of r.artifact_ids) {
      const prior = holds.get(id);
      if (!prior || (prior.until !== null && r.until > prior.until)) holds.set(id, h);
    }
  }
  return holds;
}

/** When a completed CMMC assessment's record and evidence may be released: six years from its status date (or assessment date). */
export const retainUntil = (t: string, statusDate: string | null, assessedOn: string | null) =>
  target(t)?.level && (statusDate ?? assessedOn) ? addYears((statusDate ?? assessedOn)!, RETAIN_YEARS) : null;

/* ---------------- frameworks a system must meet ---------------- */

/**
 * The assessments that can satisfy a required framework. A higher CMMC status satisfies the lower ones for the same CMMC
 * Assessment Scope (32 CFR 170.16(a), 170.17(a), 170.18(a)), and CMMC Level 2 assesses exactly the SP 800-171 R2
 * requirements (170.14(c)(3)).
 */
export const SATISFIED_BY: Record<string, string[]> = {
  "cmmc-l1": ["cmmc-l1", "cmmc-l2-self", "cmmc-l2-c3pao", "cmmc-l3"],
  "cmmc-l2-self": ["cmmc-l2-self", "cmmc-l2-c3pao", "cmmc-l3"],
  "cmmc-l2-c3pao": ["cmmc-l2-c3pao", "cmmc-l3"],
  "cmmc-l3": ["cmmc-l3"],
  "nist-171r2": ["nist-171r2", "cmmc-l2-self", "cmmc-l2-c3pao"],
  "nist-171r3": ["nist-171r3"],
};

/** A completed assessment, as the required-framework check sees it. */
export type Done = {
  id: number; name: string; target: string; dates: AssessmentDates; affirmed: Affirmed[]; assessed_on: string | null; met: number; na: number; notMet: number; total: number;
  /** The assessment's score and its maximum (Level 2 and SP 800-171 Rev. 2: out of 110; Level 3: out of 24), where it is scored. */
  score?: number | null; max?: number | null;
};
export type Standing = {
  target: string;
  state: "Met" | "Conditional" | "Not met" | "Expired" | "Not assessed" | "Assessed";
  tone: "ok" | "warn" | "bad";
  via: Done | null;
  detail: string;
};

const newest = (a: Done, b: Done) => (b.dates.status_date ?? b.assessed_on ?? "").localeCompare(a.dates.status_date ?? a.assessed_on ?? "") || b.id - a.id;

/** Whether a system meets one framework it is required to meet, from its completed assessments, on `today`. */
export function standing(required: string, done: Done[], today: string): Standing {
  const t = target(required);
  if (!t) return { target: required, state: "Not assessed", tone: "bad", via: null, detail: "Unknown framework." };
  const by = SATISFIED_BY[required] ?? [required];
  const mine = done.filter((d) => by.includes(d.target)).sort(newest);
  const name = (d: Done) => `"${d.name}"${d.assessed_on ? ` (${d.assessed_on})` : ""}`;
  if (!t.level) {
    const last = mine[0];
    if (!last) return { target: required, state: "Not assessed", tone: "bad", via: null, detail: "No completed assessment." };
    return { target: required, state: "Assessed", tone: last.notMet ? "warn" : "ok", via: last,
      detail: `${last.met + last.na} of ${last.total} requirements MET or N/A in ${name(last)}${last.target !== required ? `, a ${target(last.target)!.label} assessment of the same requirements` : ""}.` };
  }
  const lives = mine.map((d) => ({ d, t: target(d.target)!, l: lifecycle(target(d.target)!, d.dates, d.affirmed, today) }));
  const current = lives.filter((x) => x.l.state === "Final" || x.l.state === "Conditional")
    .sort((a, b) => (a.l.state === b.l.state ? 0 : a.l.state === "Final" ? -1 : 1) || newest(a.d, b.d));
  const x = current[0];
  if (x) {
    const parts = [x.l.state === "Final" ? `Final ${x.t.status} until ${x.l.validUntil}.` : `Conditional ${x.t.status}: POA&M closeout due ${x.l.closeoutDue}.`];
    if (x.t.id !== required) parts.push(`It satisfies ${t.label} for the same CMMC Assessment Scope (${x.t.cite}(a)).`);
    let state: Standing["state"] = x.l.state === "Final" ? "Met" : "Conditional", tone: Standing["tone"] = x.l.state === "Final" ? "ok" : "warn";
    if (required === "cmmc-l3") {
      // Level 3 is kept only with a current Final Level 2 (C3PAO), reassessed every three years (170.18(a)(1)).
      const l2 = done.filter((d) => d.target === "cmmc-l2-c3pao").some((d) => lifecycle(target(d.target)!, d.dates, d.affirmed, today).state === "Final");
      if (!l2) { state = "Not met"; tone = "bad"; parts.push("A current Final Level 2 (C3PAO) is also required to keep Level 3 (32 CFR 170.18(a)(1))."); }
    }
    if (x.l.affirmDue && x.l.affirmDue <= today) {
      if (tone === "ok") tone = "warn";
      parts.push(`An affirmation is due (${x.l.affirmDue}); contract eligibility needs the status and a current affirmation in SPRS (${t.cite}(b), 170.22).`);
    }
    return { target: required, state, tone, via: x.d, detail: parts.join(" ") };
  }
  const lapsed = lives.find((y) => y.l.state === "Expired" || y.l.state === "Conditional expired");
  if (lapsed) return { target: required, state: "Expired", tone: "bad", via: lapsed.d,
    detail: lapsed.l.state === "Expired" ? `${lapsed.t.label} lapsed ${lapsed.l.validUntil}; a new assessment is needed.` : `The Conditional ${lapsed.t.status} expired ${lapsed.l.closeoutDue} without a POA&M closeout.` };
  const last = lives[0];
  if (last) return { target: required, state: "Not met", tone: "bad", via: last.d,
    detail: last.l.state === "Completed" ? `${name(last.d)} has no CMMC Status Date recorded; record it to count the status.` : `The latest assessment, ${name(last.d)}, earned no CMMC status.` };
  return { target: required, state: "Not assessed", tone: "bad", via: null, detail: "No completed assessment." };
}

/* ---------------- across systems ---------------- */

/** One required framework on one system, for the organization-wide view. */
export type OrgRow = {
  system_id: number; system: string; acronym: string | null; target: string; label: string; basis: string; standing: Standing;
  valid_until: string | null; closeout_due: string | null; affirm_due: string | null;
  plan: { state: "None" | "Current" | "Due soon" | "Overdue" | "Not needed"; published_on: string | null; due: string | null };
  scope_gaps: number | null; esp_issues: number | null;
};

export function orgRow(system: { id: number; name: string; acronym: string | null }, req: { target: string; basis: string; standing: Standing },
  plan: OrgRow["plan"], scope: { gaps: number; espProblems: number } | null, today: string): OrgRow {
  const t = target(req.target)!;
  const via = req.standing.via;
  const l = via && target(via.target)?.level ? lifecycle(target(via.target)!, via.dates, via.affirmed, today) : null;
  return {
    system_id: system.id, system: system.name, acronym: system.acronym, target: req.target, label: t.label, basis: req.basis, standing: req.standing,
    valid_until: l?.validUntil ?? null, closeout_due: l?.state === "Conditional" ? l.closeoutDue : null, affirm_due: l && (l.state === "Final" || l.state === "Conditional") ? l.affirmDue : null,
    plan, scope_gaps: t.level ? scope?.gaps ?? null : null, esp_issues: t.level ? scope?.espProblems ?? null : null,
  };
}

export function orgSummary(rows: OrgRow[], today: string) {
  const n = (f: (r: OrgRow) => boolean) => rows.filter(f).length;
  return {
    systems: new Set(rows.map((r) => r.system_id)).size, total: rows.length,
    met: n((r) => r.standing.state === "Met" || (r.standing.state === "Assessed" && r.standing.tone === "ok")),
    conditional: n((r) => r.standing.state === "Conditional"),
    gaps: n((r) => r.standing.tone === "bad"),
    affirmDue: n((r) => !!r.affirm_due && r.affirm_due <= today),
    expiring90: n((r) => !!r.valid_until && r.valid_until >= today && days(today, r.valid_until) <= 90),
    plans: new Set(rows.filter((r) => r.plan.state === "None" || r.plan.state === "Overdue").map((r) => r.system_id)).size,
    scoping: new Set(rows.filter((r) => (r.scope_gaps ?? 0) + (r.esp_issues ?? 0) > 0).map((r) => r.system_id)).size,
  };
}

export const ORG_CSV_HEAD = ["System", "Acronym", "Framework", "Why Required", "Standing", "Detail", "Valid Until", "POA&M Closeout Due", "Affirmation Due", "SSP Status", "SSP Published", "SSP Update Due", "Scoping Gaps", "Service Provider Issues"];
export const orgCsvRow = (r: OrgRow): string[] => [r.system, r.acronym ?? "", r.label, r.basis, r.standing.state, r.standing.detail, r.valid_until ?? "", r.closeout_due ?? "", r.affirm_due ?? "",
  r.plan.state, r.plan.published_on ?? "", r.plan.due ?? "", r.scope_gaps == null ? "" : String(r.scope_gaps), r.esp_issues == null ? "" : String(r.esp_issues)];

/* ---------------- reminders ---------------- */

export type FwReminderInput = {
  system_id: number; system: string;
  assessments: { id: number; name: string; target: string; dates: AssessmentDates; affirmed: Affirmed[]; notMetWithoutPoam: number }[];
  /** Frameworks the system must meet, with where each stands. */
  required?: { target: string; basis: string; standing: Standing }[];
  /** CMMC scoping gaps (32 CFR 170.19), when a CMMC level is required. */
  scope?: { level: number; gaps: number; espProblems: number } | undefined;
  /** The SP 800-171 system security plan, when a required framework calls for one (3.12.4). */
  plan?: { rev: "r2" | "r3"; published_on: string | null } | undefined;
  /** Third-party assessments under way (or in their POA&M closeout) with CMMC Assessment Process milestones past their planned date. */
  process?: { id: number; target: string; name: string; overdue: { label: string; planned_on: string }[] }[];
};
/** Reassessments and affirmations due within this many days are flagged as due soon. */
export const FW_LEAD_DAYS = 60;

/** A required level already met through another assessment (e.g. Level 1 by a Final Level 2): this one's dates are moot. */
export const metElsewhere = (x: Pick<FwReminderInput, "required">, a: { id: number; target: string }) =>
  !!x.required?.some((r) => r.target === a.target && r.standing.state === "Met" && !!r.standing.via && r.standing.via.id !== a.id);

/** Closeout deadlines, affirmations and reassessments for a system's latest completed CMMC assessment of each kind. */
export function fwReminders(x: FwReminderInput, today: string): Reminder[] {
  const out: Reminder[] = [];
  const base = { system_id: x.system_id, system: x.system, kind: "CMMC" as const, roles: ["ISSO", "ISSM", "SO"] };
  // A required framework the system does not meet. Lapsed and due-soon statuses are covered by the assessment's own reminders.
  for (const r of x.required ?? []) {
    const t = target(r.target);
    if (!t) continue;
    const why = r.basis ? ` (${r.basis.slice(0, 80)})` : "";
    const path = `/systems/${x.system_id}/frameworks`;
    if (r.standing.state === "Not assessed")
      out.push({ ...base, path, urgency: t.level ? "Overdue" : "Waiting", due: null, title: `${t.label} is required${why}, but no ${t.level ? "CMMC status" : "completed assessment"} is recorded.` });
    else if (r.standing.state === "Not met")
      out.push({ ...base, path, urgency: "Overdue", due: null, title: `${t.label} is required${why}, but it is not met. ${r.standing.detail}` });
  }
  if (x.plan) {
    const path = `/systems/${x.system_id}/frameworks/ssp?rev=${x.plan.rev}`;
    if (!x.plan.published_on) out.push({ ...base, path, urgency: "Waiting", due: null, title: `No published SP 800-171 system security plan; requirement 3.12.4 (CMMC CA.L2-3.12.4) calls for one.` });
    else {
      const due = addYears(x.plan.published_on, 1);
      if (due < today) out.push({ ...base, path, urgency: "Overdue", due, title: `System security plan last published ${x.plan.published_on}; CMMC requires updating it at least once a year (32 CFR 170.4, CA.L2-3.12.4).` });
      else if (days(today, due) <= 30) out.push({ ...base, path, urgency: "Due soon", due, title: `System security plan update due by ${due} (published ${x.plan.published_on}).` });
    }
  }
  if (x.scope && (x.scope.gaps || x.scope.espProblems))
    out.push({ ...base, path: `/systems/${x.system_id}/frameworks/scope`, urgency: "Waiting", due: null,
      title: `CMMC scope (Level ${x.scope.level} rules): ${[x.scope.gaps ? `${x.scope.gaps} scoping gap${x.scope.gaps === 1 ? "" : "s"}` : "", x.scope.espProblems ? `${x.scope.espProblems} service provider issue${x.scope.espProblems === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} to resolve before an assessment (32 CFR 170.19).` });
  for (const p of x.process ?? []) {
    const t = target(p.target);
    for (const m of p.overdue)
      out.push({ ...base, path: `/systems/${x.system_id}/frameworks/${p.id}`, urgency: "Overdue", due: m.planned_on, title: `${t?.label ?? p.name} (${p.name}): ${m.label} was planned for ${m.planned_on}.` });
  }
  for (const a of x.assessments) {
    const t = target(a.target);
    if (!t?.level) continue;
    if (metElsewhere(x, a)) continue;
    const l = lifecycle(t, a.dates, a.affirmed, today);
    const path = `/systems/${x.system_id}/frameworks/${a.id}`;
    const soon = (d: string | null, lead: number) => !!d && days(today, d) <= lead;
    if (l.state === "Conditional" && soon(l.closeoutDue, 30)) out.push({ ...base, path, urgency: "Due soon", due: l.closeoutDue, title: `${t.label}: POA&M closeout due by ${l.closeoutDue}, or the Conditional status expires (32 CFR 170.21(b)).` });
    if (l.state === "Conditional expired") out.push({ ...base, path, urgency: "Overdue", due: l.closeoutDue, title: `${t.label}: Conditional status expired ${l.closeoutDue}; the POA&M was not closed out within 180 days.` });
    if (l.state === "Final" && soon(l.validUntil, FW_LEAD_DAYS)) out.push({ ...base, path, urgency: "Due soon", due: l.validUntil, title: `${t.label}: a new assessment is due by ${l.validUntil}.` });
    if (l.state === "Expired") out.push({ ...base, path, urgency: "Overdue", due: l.validUntil, title: `${t.label}: status lapsed ${l.validUntil}; a new assessment is overdue.` });
    if ((l.state === "Final" || l.state === "Conditional") && l.affirmDue && soon(l.affirmDue, 30))
      out.push({ ...base, path, roles: ["SO", "ISSM"], urgency: l.affirmDue < today ? "Overdue" : "Due soon", due: l.affirmDue, title: `${t.label}: affirmation of continuing compliance ${l.affirmDue <= today ? "is due" : `due ${l.affirmDue}`} (entered in SPRS by the Affirming Official, 32 CFR 170.22).` });
    if (t.level === 1 && l.state === "No CMMC status")
      out.push({ ...base, path, urgency: "Waiting", due: null, title: `${t.label}: no CMMC status. Remediate the NOT MET requirements and reassess; Level 1 permits no POA&M (32 CFR 170.15(a)(1), 170.21(a)(1)).` });
    else if (a.notMetWithoutPoam && (l.state === "Conditional" || l.state === "Conditional expired" || l.state === "No CMMC status"))
      out.push({ ...base, path, urgency: "Waiting", due: null, title: `${t.label}: ${a.notMetWithoutPoam} NOT MET requirement${a.notMetWithoutPoam === 1 ? " has" : "s have"} no POA&M item (32 CFR 170.24(c)(2)(i)(B)(6)).` });
  }
  return out;
}
