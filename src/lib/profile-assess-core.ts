// Assessments against a framework profile edition. Pure.
//
// Five things stay separate for every requirement: how far it is implemented, where its evidence stands, the
// assessment result, remediation, and (for the assessment as a whole) any formal assurance. A connected tool or a
// successful scan never sets a result; missing data is "Not assessed", and that counts against readiness, never for it.
import { isOneOf } from "./guards-core.ts";
import { isDate } from "./accred-core.ts";

export const RESULTS = ["Satisfied", "Partially satisfied", "Not satisfied", "Not applicable", "Not assessed"] as const;
export type PResult = (typeof RESULTS)[number];
export const IMPLEMENTATION = ["Not recorded", "Implemented", "Partially implemented", "Planned", "Not implemented"] as const;
export const EVIDENCE = ["Not collected", "Collected", "Reviewed", "Stale"] as const;
export const REMEDIATION = ["None", "Open", "In progress", "Done"] as const;

/** The kind of assessment. Only the formal ones carry a report or certificate reference, which is recorded, never computed. */
export const ASSESS_TYPES = ["Internal readiness", "Internal audit", "SOC 2 Type 1", "SOC 2 Type 2", "Certification audit", "Surveillance audit", "Other external assessment"] as const;
export type AssessType = (typeof ASSESS_TYPES)[number];
export const isFormal = (t: string) => !["Internal readiness", "Internal audit"].includes(t);

export const ASSESS_STATUSES = ["Planned", "In progress", "In review", "Completed"] as const;

/** Who may approve a submitted assessment: someone who may assess it, other than whoever submitted it (two-person review). */
export function approvalProblem(x: { status: string; submittedBy: number | null; approver: number; mayAssess: boolean }): string | null {
  if (x.status !== "In review") return "Only an assessment submitted for review can be approved or returned.";
  if (!x.mayAssess) return "Only an administrator, or the system's ISSM or SCA, reviews this assessment.";
  if (x.submittedBy === x.approver) return "Someone other than the person who submitted it reviews the assessment.";
  return null;
}

/**
 * Dates an assessment needs. A SOC 2 Type 1 report is as of a date; a Type 2 report covers a period. Other types
 * may give either.
 */
export function periodProblem(x: { type: string; as_of: string | null; period_start: string | null; period_end: string | null }): string | null {
  if (!isOneOf(ASSESS_TYPES, x.type)) return "Choose the assessment type.";
  if (x.period_start && x.period_end && x.period_end < x.period_start) return "The period ends before it starts.";
  if (x.type === "SOC 2 Type 1" && !x.as_of) return "A SOC 2 Type 1 report is as of a date: enter it.";
  if (x.type === "SOC 2 Type 1" && (x.period_start || x.period_end)) return "A SOC 2 Type 1 report is as of one date, not a period. Use Type 2 for a period.";
  if (x.type === "SOC 2 Type 2" && !(x.period_start && x.period_end)) return "A SOC 2 Type 2 report covers a period: enter its start and end.";
  return null;
}

/** What a result needs: not applicable needs its justification; a shortfall needs a note on what is missing. */
export function resultProblem(x: { result: string; justification: string; note: string }): string | null {
  if (!isOneOf(RESULTS, x.result)) return "Choose a result.";
  if (x.result === "Not applicable" && !x.justification.trim()) return "Not applicable needs its justification (why the requirement is out of scope).";
  if ((x.result === "Not satisfied" || x.result === "Partially satisfied") && !x.note.trim()) return `${x.result} needs a note on what is missing.`;
  return null;
}

export type Row = { ref: string; result: PResult; evidence: string };

/**
 * The readiness picture of one assessment. The denominator is every assessable requirement minus those judged not
 * applicable; requirements not yet assessed stay in the denominator, so missing work never reads as passing.
 * Evidence still to be collected or gone stale is reported apart.
 */
export function assessmentScore(reqRefs: string[], rows: Row[]) {
  const by = new Map(rows.map((r) => [r.ref, r]));
  const n = { satisfied: 0, partial: 0, notSatisfied: 0, na: 0, notAssessed: 0, evidenceMissing: 0, evidenceStale: 0 };
  for (const ref of reqRefs) {
    const r = by.get(ref), res = r?.result ?? "Not assessed";
    if (res === "Satisfied") n.satisfied++; else if (res === "Partially satisfied") n.partial++; else if (res === "Not satisfied") n.notSatisfied++;
    else if (res === "Not applicable") n.na++; else n.notAssessed++;
    if (res === "Satisfied" || res === "Partially satisfied") { if (!r || r.evidence === "Not collected") n.evidenceMissing++; else if (r.evidence === "Stale") n.evidenceStale++; }
  }
  const inScope = reqRefs.length - n.na;
  const pct = inScope ? Math.round((1000 * n.satisfied) / inScope) / 10 : 0;
  const explain = inScope
    ? `${n.satisfied} of ${inScope} in-scope requirements satisfied (${pct}%); ${n.partial} partially, ${n.notSatisfied} not satisfied, ${n.notAssessed} not yet assessed (counted as not passing). ${n.na} judged not applicable and left out of the denominator.${n.evidenceMissing ? ` ${n.evidenceMissing} satisfied or partial result(s) have no evidence collected.` : ""}${n.evidenceStale ? ` ${n.evidenceStale} rest on stale evidence.` : ""} This is a readiness estimate from recorded results, not an audit opinion, attestation or certification.`
    : "Every requirement is judged not applicable, or the edition has none.";
  return { ...n, total: reqRefs.length, inScope, pct, explain };
}

/**
 * Starting a new assessment from an earlier one (a new period, or a new edition): earlier results come across only
 * as a reference ("previously …"), and every requirement starts Not assessed until someone confirms it. Requirements
 * of the new edition with no counterpart are listed, as are earlier ones that no longer exist.
 */
export function carryForward(prev: { ref: string; result: string }[], newRefs: string[]) {
  const old = new Map(prev.map((p) => [p.ref, p.result]));
  const set = new Set(newRefs);
  return {
    carried: newRefs.filter((r) => old.has(r)).map((ref) => ({ ref, previously: old.get(ref)! })),
    added: newRefs.filter((r) => !old.has(r)),
    dropped: prev.map((p) => p.ref).filter((r) => !set.has(r)),
  };
}

/** What the package says about itself: never more than the assessment is. */
export function packageStanding(a: { status: string; type: string; formal_ref: string; completed_at: string | null; completer: string | null; submitter?: string | null; submitted_at?: string | null; review_rule?: string | null }) {
  const formal = isFormal(a.type);
  const trail = a.review_rule === "single" ? " under the single-person review rule, with no second-person approval"
    : a.review_rule === "two-person" ? ` under the two-person review rule${a.submitter ? `, submitted by ${a.submitter}` : ""} and approved by someone else` : "";
  return [
    a.status === "Completed" ? `Completed ${a.completed_at?.slice(0, 10) ?? ""}${a.completer ? ` by ${a.completer}` : ""}${trail}; the results are read-only.`
      : a.status === "In review" ? `Status In review: NOT FINAL. Submitted${a.submitter ? ` by ${a.submitter}` : ""}${a.submitted_at ? ` on ${a.submitted_at.slice(0, 10)}` : ""} and awaiting a second person's approval.`
      : `Status ${a.status}: NOT FINAL. Results may still change.`,
    formal ? `Type ${a.type}${a.formal_ref ? `, report or certificate reference ${a.formal_ref}` : ", with no report or certificate reference recorded"}. The opinion, attestation or certification itself is the issuing body's document, not this package.`
      : `Type ${a.type}: an internal assessment. It is not an audit opinion, attestation, certification or authorization.`,
    "Tool findings and reused evidence are context offered to the assessor; the recorded result is the assessor's decision.",
  ];
}

/** Library evidence kinds that come from tools rather than people. */
export const TOOL_EVIDENCE = ["Tool output", "Configuration result", "Vulnerability scan"] as const;

export type ReqTech = { mapped: boolean; findings: number; openFindings: number; toolEvidence: number };

/**
 * Three coverages, kept apart. Assessment coverage: requirements with a recorded result. Control coverage:
 * requirements with an accepted mapping to a library control. Technical coverage: mapped requirements whose controls
 * have tool findings linked or accepted tool-produced evidence. Technical coverage says where tools report; it is not
 * a result and never counts toward readiness.
 */
export function coverageSplit(reqRefs: string[], rows: { ref: string; result: string }[], tech: Map<string, ReqTech>) {
  const by = new Map(rows.map((r) => [r.ref, r.result]));
  const n = reqRefs.length;
  const assessed = reqRefs.filter((r) => (by.get(r) ?? "Not assessed") !== "Not assessed").length;
  const mapped = reqRefs.filter((r) => tech.get(r)?.mapped).length;
  const technical = reqRefs.filter((r) => { const t = tech.get(r); return !!t?.mapped && (t.findings > 0 || t.toolEvidence > 0); }).length;
  const pct = (x: number) => (n ? Math.round((1000 * x) / n) / 10 : 0);
  return {
    total: n, assessed, mapped, technical,
    explain: n ? `Assessment coverage: ${assessed} of ${n} requirements have a recorded result (${pct(assessed)}%). Control coverage: ${mapped} have an accepted mapping to a library control (${pct(mapped)}%). Technical coverage: ${technical} have tool findings or tool-produced evidence on their mapped controls (${pct(technical)}%). Technical coverage shows where connected tools report; it is not a result and does not count toward readiness.` : "The edition has no assessable requirements.",
  };
}

export type Gap = { ref: string; result: string; reasons: string[]; remediation: string; rank: number };

/**
 * Gap analysis: requirements that need work or a closer look, with every reason. Not satisfied and partially
 * satisfied results; satisfied or partial results resting on missing or stale evidence; and requirements not yet
 * assessed whose mapped controls have open tool findings. Open findings are given as a reason to look, not as a result.
 */
export function gapAnalysis(reqRefs: string[], rows: { ref: string; result: string; evidence: string; remediation: string }[], tech: Map<string, ReqTech>): Gap[] {
  const by = new Map(rows.map((r) => [r.ref, r]));
  const out: Gap[] = [];
  for (const ref of reqRefs) {
    const r = by.get(ref), res = r?.result ?? "Not assessed", t = tech.get(ref), reasons: string[] = [];
    let rank = 9;
    if (res === "Not satisfied") { reasons.push("Not satisfied"); rank = 0; }
    else if (res === "Partially satisfied") { reasons.push("Partially satisfied"); rank = 1; }
    if ((res === "Satisfied" || res === "Partially satisfied") && (!r || r.evidence === "Not collected")) { reasons.push("No evidence collected for this result"); rank = Math.min(rank, 2); }
    if ((res === "Satisfied" || res === "Partially satisfied") && r?.evidence === "Stale") { reasons.push("Evidence is stale"); rank = Math.min(rank, 2); }
    if (t?.openFindings && res !== "Not applicable") { reasons.push(`${t.openFindings} open tool finding(s) on mapped controls${res === "Satisfied" ? " (check the result still holds)" : ""}`); rank = Math.min(rank, res === "Satisfied" ? 3 : 4); }
    if (res === "Not assessed" && !t?.mapped) { reasons.push("Not assessed and not mapped to any library control"); rank = Math.min(rank, 5); }
    if (reasons.length) out.push({ ref, result: res, reasons, remediation: r?.remediation ?? "None", rank });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/** Days ahead that an assigned requirement counts as due soon. */
export const ASSIGN_LEAD_DAYS = 14;

/** Where an assigned requirement stands: done once a result is recorded; otherwise late, due soon, or open. */
export function assignmentState(x: { result: string; due_date: string | null }, today: string): "Done" | "Late" | "Due soon" | "Open" {
  if (x.result !== "Not assessed") return "Done";
  if (!x.due_date) return "Open";
  if (x.due_date < today) return "Late";
  const lead = new Date(Date.parse(`${today}T00:00:00Z`) + ASSIGN_LEAD_DAYS * 86400000).toISOString().slice(0, 10);
  return x.due_date <= lead ? "Due soon" : "Open";
}

export function assignmentProblem(x: { refs: string[]; due: string | null; today: string; periodEnd: string | null }): string | null {
  if (!x.refs.length) return "Choose at least one requirement.";
  if (x.due && !isDate(x.due)) return "Due: enter a date.";
  if (x.due && x.due < x.today) return "The due date is in the past.";
  return null;
}

/** POA&M source label for items raised from framework profile assessments. */
export const PROFILE_POAM_SOURCE = "Framework profile assessment";

/**
 * The POA&M fields for a shortfall. Severity is a starting point the ISSM adjusts: Moderate for not satisfied, Low for
 * partially satisfied. No scheduled completion is invented: the requirement's due date is used when it has one.
 */
export function profilePoamFields(x: { profile: string; edition: string; ref: string; title: string; result: string; note: string; due_date: string | null; assessment: string }) {
  return {
    weakness: `${x.profile} ${x.edition} ${x.ref}${x.title ? `: ${x.title}` : ""}`.slice(0, 500),
    description: `${x.result} in the assessment "${x.assessment}".${x.note ? ` What is missing: ${x.note}` : ""}`.slice(0, 8000),
    severity: x.result === "Not satisfied" ? "Moderate" : "Low",
    scheduled_completion: x.due_date,
    source: PROFILE_POAM_SOURCE,
  };
}

/** How an assessment is completed, chosen per system (and once for organization-wide assessments). */
export const REVIEW_RULES = ["two-person", "single"] as const;
export type ReviewRule = (typeof REVIEW_RULES)[number];
export const REVIEW_RULE_LABEL: Record<ReviewRule, string> = {
  "two-person": "Two-person: submitted, then approved by someone else",
  single: "Single-person: completing finalizes it",
};
/** The rule in force: two-person unless single was chosen (an unknown value falls back to the stricter rule). */
export const ruleOf = (v: string | null | undefined): ReviewRule => (v === "single" ? "single" : "two-person");

/** A submitted assessment waiting this many days is a reminder to its reviewers; twice as long, it is overdue. */
export const REVIEW_WAIT_DAYS = 7;
export function reviewWait(submittedAt: string | null, today: string): { days: number; urgency: "Due soon" | "Overdue" } | null {
  if (!submittedAt || !/^\d{4}-\d{2}-\d{2}/.test(submittedAt)) return null;
  const days = Math.floor((Date.parse(today.slice(0, 10)) - Date.parse(submittedAt.slice(0, 10))) / 86400000);
  if (!(days >= REVIEW_WAIT_DAYS)) return null;
  return { days, urgency: days >= 2 * REVIEW_WAIT_DAYS ? "Overdue" : "Due soon" };
}

/* ---------- results from a sheet (the exported results CSV, edited offline) ---------- */

export type ResultValues = { result: string; implementation: string; evidence: string; evidence_ref: string; evidence_on: string; remediation: string; justification: string; note: string };
const SHEET_COLS: [keyof ResultValues | "ref", RegExp][] = [
  ["ref", /^requirement$/i], ["result", /^result$/i], ["implementation", /^implementation$/i], ["evidence", /^evidence$/i],
  ["evidence_ref", /^evidence reference$/i], ["evidence_on", /^evidence collected$/i], ["remediation", /^remediation$/i],
  ["justification", /^not applicable because$/i], ["note", /^note$/i],
];
const pickOf = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());

/**
 * Changes to apply from a results sheet: the columns of the exported results CSV (Requirement and Result required;
 * the others optional, and a column left out keeps what is recorded). Only rows that change something are returned.
 * Every problem is reported, with its row, so nothing is applied until the sheet is clean.
 */
export function resultSheetChanges(rows: string[][], current: Map<string, ResultValues>, toDate: (v: string) => string | null, today: string) {
  const h = rows.findIndex((r) => r.some((c) => /^requirement$/i.test((c ?? "").trim())) && r.some((c) => /^result$/i.test((c ?? "").trim())));
  if (h < 0) throw new Error("No header row with Requirement and Result columns. Start from the assessment's results CSV.");
  const col = new Map(SHEET_COLS.map(([k, re]) => [k, (rows[h] ?? []).findIndex((c) => re.test((c ?? "").trim()))]).filter(([, i]) => (i as number) >= 0) as [string, number][]);
  const changes: { ref: string; values: ResultValues }[] = [], errors: string[] = [], unknown: string[] = [];
  let unchanged = 0;
  for (const [i, r] of rows.slice(h + 1).entries()) {
    const ref = (r[col.get("ref")!] ?? "").trim(); if (!ref) continue;
    const cur = current.get(ref); if (!cur) { unknown.push(ref); continue; }
    const cell = (k: keyof ResultValues) => (col.has(k) ? String(r[col.get(k)!] ?? "").trim() : null);
    const line = `Row ${h + i + 2} (${ref})`;
    const v: ResultValues = { ...cur };
    for (const [k, list] of [["result", RESULTS], ["implementation", IMPLEMENTATION], ["evidence", EVIDENCE], ["remediation", REMEDIATION]] as const) {
      const c = cell(k); if (c === null || c === "") continue;
      const m = pickOf(list, c); if (!m) { errors.push(`${line}: ${k} "${c.slice(0, 40)}" is not one of ${list.join(", ")}.`); continue; }
      v[k] = m;
    }
    for (const k of ["evidence_ref", "justification", "note"] as const) { const c = cell(k); if (c !== null) v[k] = c; }
    const on = cell("evidence_on");
    if (on !== null) { if (!on) v.evidence_on = ""; else { const d = toDate(on); if (!d) errors.push(`${line}: evidence collected "${on.slice(0, 20)}" is not a date.`); else if (d > today) errors.push(`${line}: the evidence date is in the future.`); else v.evidence_on = d; } }
    const p = resultProblem(v); if (p) errors.push(`${line}: ${p}`);
    if ((Object.keys(v) as (keyof ResultValues)[]).every((k) => (v[k] ?? "") === (cur[k] ?? ""))) { unchanged++; continue; }
    changes.push({ ref, values: v });
  }
  return { changes, errors, unchanged, unknown };
}

/* ---------- comparing two assessments ---------- */

const RANK: Record<string, number> = { Satisfied: 3, "Partially satisfied": 2, "Not satisfied": 1 };
export type Change = "Improved" | "Worsened" | "Changed" | "Same" | "New" | "Removed";

/**
 * Requirement by requirement, an earlier assessment against a later one (matched by identifier). Improved and
 * worsened compare satisfied, partially and not satisfied; any other difference (to or from not applicable or not
 * assessed) is just changed.
 */
export function compareResults(before: { ref: string; result: string }[], after: { ref: string; result: string }[]) {
  const b = new Map(before.map((x) => [x.ref, x.result])), a = new Map(after.map((x) => [x.ref, x.result]));
  const rows: { ref: string; before: string | null; after: string | null; change: Change }[] = [];
  for (const [ref, now] of a) {
    const was = b.get(ref);
    const change: Change = was === undefined ? "New" : was === now ? "Same" : RANK[was] && RANK[now] ? (RANK[now] > RANK[was] ? "Improved" : "Worsened") : "Changed";
    rows.push({ ref, before: was ?? null, after: now, change });
  }
  for (const [ref, was] of b) if (!a.has(ref)) rows.push({ ref, before: was, after: null, change: "Removed" });
  const count = (c: Change) => rows.filter((r) => r.change === c).length;
  return { rows, summary: { improved: count("Improved"), worsened: count("Worsened"), changed: count("Changed"), same: count("Same"), added: count("New"), removed: count("Removed") } };
}

/**
 * Owner and due-date changes from a results sheet's Owner and Due columns (either may be absent; absent keeps what is
 * recorded). An owner is named by display name or user name among `people` (those who may own work here); a name two
 * people share must be given as the user name. A blank owner clears it, and a due date needs an owner.
 */
export function ownerSheetChanges(rows: string[][], current: Map<string, { owner_id: number | null; due_date: string | null }>, people: { id: number; name: string; username: string }[], toDate: (v: string) => string | null, today: string) {
  const h = rows.findIndex((r) => r.some((c) => /^requirement$/i.test((c ?? "").trim())) && r.some((c) => /^result$/i.test((c ?? "").trim())));
  if (h < 0) return { changes: [], errors: [] };
  const at = (re: RegExp) => (rows[h] ?? []).findIndex((c) => re.test((c ?? "").trim()));
  const ci = at(/^requirement$/i), oi = at(/^owner$/i), di = at(/^due$/i);
  const changes: { ref: string; owner_id: number | null; due_date: string | null }[] = [], errors: string[] = [];
  if (oi < 0 && di < 0) return { changes, errors };
  const byUser = new Map(people.map((p) => [p.username.toLowerCase(), p]));
  const byName = new Map<string, typeof people>(); for (const p of people) { const k = p.name.trim().toLowerCase(); byName.set(k, [...(byName.get(k) ?? []), p]); }
  for (const [i, r] of rows.slice(h + 1).entries()) {
    const ref = (r[ci] ?? "").trim(), cur = current.get(ref); if (!ref || !cur) continue;
    const line = `Row ${h + i + 2} (${ref})`;
    let owner = cur.owner_id, due = cur.due_date;
    if (oi >= 0) {
      const v = String(r[oi] ?? "").trim();
      if (!v) owner = null;
      else { const u = byUser.get(v.toLowerCase()), n = byName.get(v.toLowerCase()) ?? [];
        if (u) owner = u.id; else if (n.length === 1 && n[0]) owner = n[0].id;
        else { errors.push(n.length > 1 ? `${line}: more than one person is named "${v.slice(0, 60)}"; give the user name.` : `${line}: owner "${v.slice(0, 60)}" is not someone who can own work here.`); continue; } }
    }
    if (di >= 0) {
      const v = String(r[di] ?? "").trim();
      if (!v) due = null; else { const d = toDate(v); if (!d) { errors.push(`${line}: due "${v.slice(0, 20)}" is not a date.`); continue; } due = d; }
    }
    if (!owner) due = null;
    if (owner === cur.owner_id && due === cur.due_date) continue;
    if (due && due < today) { errors.push(`${line}: the due date is in the past; set a new one.`); continue; }
    changes.push({ ref, owner_id: owner, due_date: due });
  }
  return { changes, errors };
}
