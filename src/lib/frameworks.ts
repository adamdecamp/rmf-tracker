import { isOneOf } from "./guards-core";
import "server-only";
import { isDate as realDay } from "./accred-core";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, all, get, run, tx, getSetting, setSetting } from "./db";
import { systemRows } from "./org-batch";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { withRev } from "./rev";
import type { Bundle } from "./frameworks-build-core";
import { needsValidation, requestClosure, pendingClosure } from "./sod";
import { readTable } from "./table-core";
import { isResultsHeader, parseResults } from "./fw-import-core";
import { scopePicture, cmmcRequired } from "./cmmc-scope";
import { summaryLine } from "./cmmc-scope-core";
import { capPicture, overdueMilestones } from "./cap-core";
import { capRows } from "./cap";
import {
  requirements, target, score, outcome, lifecycle, fromObjectives, poamFields, poamProblem, isResult, addDays, standing, holdsFrom, withRetained, retainUntil, RETAIN_YEARS, TARGETS,
  type Req, type L3Guide, type Entry, type Result, type SetId, type Target, type FwReminderInput, type Done, type Hold,
} from "./frameworks-core";

/* ---------------- the bundled catalog ---------------- */

const BUNDLE = path.join(APP_ROOT, "data", "frameworks", "frameworks.json");
const L3_GUIDE = path.join(APP_ROOT, "data", "frameworks", "cmmc-l3-guide.json");
type G = typeof globalThis & { __rmfFw?: { b: Bundle; l3: L3Guide | null; sets: Map<SetId, Req[]>; all: Map<SetId, Req[]> } };

function cache() {
  const g = globalThis as G;
  if (!g.__rmfFw) g.__rmfFw = { b: JSON.parse(fs.readFileSync(BUNDLE, "utf8")), l3: fs.existsSync(L3_GUIDE) ? JSON.parse(fs.readFileSync(L3_GUIDE, "utf8")) : null, sets: new Map(), all: new Map() };
  return g.__rmfFw;
}
/** The edition of DoD's Level 3 guide the objectives come from, or null when it isn't bundled. */
export const l3GuideSource = () => cache().l3?.source ?? null;
export const bundle = (): Bundle => cache().b;
/** The requirements of a set; `withdrawn` adds the withdrawn Rev 3 requirements (the catalog view only). */
export function reqs(set: SetId, withdrawn = false): Req[] {
  const c = cache(), m = withdrawn ? c.all : c.sets;
  if (!m.has(set)) m.set(set, requirements(c.b, set, { withdrawn, l3Guide: c.l3 }));
  return m.get(set)!;
}

/* ---------------- stored assessments ---------------- */

export type FwAssessment = {
  id: number; system_id: number; target: string; name: string; scope: string; cage_codes: string; assessor: string; assessment_uid: string; ssp_ref: string;
  status: string; assessed_on: string | null; status_date: string | null; outcome: string | null; score: number | null; closeout_on: string | null;
  carried_from: number | null; created_by: number | null; created_at: string; updated_at: string;
  retain_until?: string | null; retained_artifacts?: string;
};
export type FwResult = { req_id: string; result: Result | null; partial: number; objectives: string; note: string; artifact_ids: string; poam_id: number | null; closed_out: number; carried: number; updated_at: string | null; updated_by: string | null; poam_status: string | null };
export type FwAffirmation = { id: number; affirmed_on: string; occasion: string; official: string; official_title: string; contact: string; recorded_at: string; recorded_by: string | null };

export const fwAssessment = (id: number) => get<FwAssessment>("SELECT * FROM fw_assessments WHERE id = ?", id);
export const fwAssessments = (systemId: number) => all<FwAssessment>("SELECT * FROM fw_assessments WHERE system_id = ? ORDER BY COALESCE(assessed_on, created_at) DESC, id DESC", systemId);
export const fwAffirmations = (aid: number) => all<FwAffirmation>("SELECT f.*, u.display_name AS recorded_by FROM fw_affirmations f LEFT JOIN users u ON u.id = f.recorded_by WHERE f.assessment_id = ? ORDER BY affirmed_on DESC, id DESC", aid);

export function fwResults(aid: number): Map<string, FwResult> {
  const rows = all<FwResult>(`SELECT r.*, u.display_name AS updated_by, p.status AS poam_status FROM fw_results r LEFT JOIN users u ON u.id = r.updated_by
    LEFT JOIN poam_items p ON p.id = r.poam_id WHERE r.assessment_id = ?`, aid);
  return new Map(rows.map((r) => [r.req_id, r]));
}
const LIVE_POAM = ["Open", "Ongoing", "Risk Accepted"];
export const entries = (res: Map<string, FwResult>) => new Map<string, Entry>([...res].map(([k, r]) => [k, { result: r.result, partial: !!r.partial, poam_id: r.poam_id, poam_status: r.poam_status }]));

function mustTarget(a: FwAssessment): Target {
  const t = target(a.target);
  if (!t) throw new Error(`Unknown assessment type ${a.target}.`);
  return t;
}

/** Level 3 needs a Final Level 2 (C3PAO) with a maximum score for the same scope (32 CFR 170.18(a)(1), 170.24(c)(3)). */
export function l3Prereq(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const rows = all<FwAssessment>("SELECT * FROM fw_assessments WHERE system_id = ? AND target = 'cmmc-l2-c3pao' AND status = 'Completed' AND outcome = 'Final' ORDER BY status_date DESC", systemId);
  const t = target("cmmc-l2-c3pao")!;
  const ok = rows.find((a) => a.score === 110 && lifecycle(t, a, [], today).state === "Final");
  if (!ok) return { ok: false, note: "No current Final Level 2 (C3PAO) with a score of 110 is recorded for this system. It is a prerequisite for a Level 3 certification assessment (32 CFR 170.18(a)(1), 170.24(c)(3))." };
  // Any Level 2 POA&M items must be closed before the Level 3 assessment starts (32 CFR 170.19(e)).
  const open = get<{ n: number }>(`SELECT COUNT(DISTINCT p.id) AS n FROM fw_results r JOIN fw_assessments a ON a.id = r.assessment_id JOIN poam_items p ON p.id = r.poam_id
    WHERE a.system_id = ? AND a.target IN ('cmmc-l2-self', 'cmmc-l2-c3pao') AND p.status IN ('Open', 'Ongoing', 'Risk Accepted')`, systemId)!.n;
  if (open) return { ok: false, note: `${open} POA&M item${open === 1 ? "" : "s"} raised from Level 2 assessments ${open === 1 ? "is" : "are"} still open. Any Level 2 POA&M items must be closed before a Level 3 certification assessment starts (32 CFR 170.19(e)).` };
  return { ok: true, note: `Prerequisite met: Final Level 2 (C3PAO), score 110, status date ${ok.status_date} ("${ok.name}"), with no Level 2 POA&M items open.` };
}

/** Everything a page needs about one assessment: requirements, results, score, status and dates. */
export function fwView(a: FwAssessment, today = new Date().toISOString().slice(0, 10)) {
  const t = mustTarget(a);
  const rq = reqs(t.set);
  const res = fwResults(a.id);
  const ent = entries(res);
  const s = score(t, rq, ent);
  const prereq = t.level === 3 ? l3Prereq(a.system_id, today) : undefined;
  const o = outcome(t, rq, ent, s, prereq);
  const affirmations = fwAffirmations(a.id);
  const life = lifecycle(t, a, affirmations.map((x) => ({ on: x.affirmed_on, occasion: x.occasion })), today);
  const notMetNoPoam = rq.filter((r) => ent.get(r.id)?.result === "NOT MET" && !(ent.get(r.id)?.poam_id && LIVE_POAM.includes(ent.get(r.id)?.poam_status ?? "")));
  return { t, reqs: rq, res, ent, score: s, outcome: o, life, affirmations, prereq, notMetNoPoam };
}

/* ---------------- changes ---------------- */

const clip = (s: string | null | undefined, n: number) => (s ?? "").trim().slice(0, n);
const isDate = (d: string | null | undefined): d is string => !!d && realDay(d);
const today = () => new Date().toISOString().slice(0, 10);

export type FwMeta = { name: string; scope: string; cage_codes: string; assessor: string; assessment_uid: string; ssp_ref: string };
const meta = (m: FwMeta) => ({ name: clip(m.name, 200), scope: clip(m.scope, 4000), cage_codes: clip(m.cage_codes, 500), assessor: clip(m.assessor, 1000), assessment_uid: clip(m.assessment_uid, 200), ssp_ref: clip(m.ssp_ref, 500) });

/** Completed assessments of the same requirement set on a system, which a new assessment can start from. */
export const carrySources = (systemId: number) => all<FwAssessment>("SELECT * FROM fw_assessments WHERE system_id = ? AND status = 'Completed' ORDER BY COALESCE(assessed_on, created_at) DESC, id DESC", systemId);

/**
 * Start an assessment. From an earlier completed one of the same requirement set, its results, objectives, notes and
 * evidence are carried forward, each marked to be confirmed or changed before the new assessment can be completed.
 */
export function createFwAssessment(u: User, systemId: number, targetId: string, m: FwMeta, fromId?: number | null) {
  const t = target(targetId);
  if (!t) throw new Error("Choose what to assess.");
  const x = meta(m);
  if (!x.name) throw new Error("Give the assessment a name.");
  const from = fromId ? fwAssessment(fromId) : undefined;
  if (fromId && (!from || from.system_id !== systemId || from.status !== "Completed")) throw new Error("Results can be carried forward only from a completed assessment of this system.");
  if (from && target(from.target)?.set !== t.set) throw new Error(`"${from.name}" assesses a different set of requirements, so its results can't be carried forward to ${t.label}.`);
  return tx(() => {
    const id = Number(run(`INSERT INTO fw_assessments(system_id, target, name, scope, cage_codes, assessor, assessment_uid, ssp_ref, carried_from, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      systemId, t.id, x.name, x.scope, x.cage_codes, x.assessor, x.assessment_uid, x.ssp_ref, from?.id ?? null, u.id).lastInsertRowid);
    let carried = 0;
    // A POA&M item still open for a carried NOT MET stays linked, so the new assessment doesn't raise a second one.
    if (from) carried = Number(run(`INSERT INTO fw_results(assessment_id, req_id, result, partial, objectives, note, artifact_ids, poam_id, carried, updated_by, updated_at)
      SELECT ?, r.req_id, r.result, r.partial, r.objectives, r.note, r.artifact_ids, CASE WHEN p.status IN (${LIVE_POAM.map(() => "?").join(",")}) THEN p.id END, 1, ?, datetime('now')
      FROM fw_results r LEFT JOIN poam_items p ON p.id = r.poam_id AND p.system_id = ? WHERE r.assessment_id = ? AND r.result IS NOT NULL`, id, ...LIVE_POAM, u.id, systemId, from.id).changes);
    audit(u, "Started a framework assessment", { system: systemId, entity: "fw_assessment", id, details: { target: t.label, name: x.name, ...(from ? { carried_from: from.id, carried } : {}) } });
    return id;
  });
}

/** Confirm carried-forward results as they are (the assessor has re-verified them). */
export function confirmCarried(u: User, a: FwAssessment, reqIds: string[]) {
  if (a.status === "Completed") throw new Error("The assessment is completed.");
  mayRecord(u, a);
  let n = 0;
  tx(() => { for (const r of reqIds) n += Number(run("UPDATE fw_results SET carried = 0, updated_by = ?, updated_at = datetime('now') WHERE assessment_id = ? AND req_id = ? AND carried = 1", u.id, a.id, r).changes); });
  if (n) audit(u, "Confirmed carried-forward results", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { confirmed: n } });
  return n;
}

export function updateFwMeta(u: User, a: FwAssessment, m: FwMeta) {
  const x = meta(m);
  if (!x.name) throw new Error("Give the assessment a name.");
  run("UPDATE fw_assessments SET name = ?, scope = ?, cage_codes = ?, assessor = ?, assessment_uid = ?, ssp_ref = ?, updated_at = datetime('now') WHERE id = ?",
    x.name, x.scope, x.cage_codes, x.assessor, x.assessment_uid, x.ssp_ref, a.id);
  audit(u, "Updated framework assessment details", { system: a.system_id, entity: "fw_assessment", id: a.id, details: x });
}

/* ---------------- external assessors ---------------- */

/** The assessment's external assessors whose access is current (assigned, not removed, not past their last day, active). */
export const activeAssessorIds = (aid: number, day = today()) =>
  all<{ user_id: number }>("SELECT f.user_id FROM fw_assessors f JOIN users u ON u.id = f.user_id WHERE f.assessment_id = ? AND f.removed_at IS NULL AND (f.until IS NULL OR f.until >= ?) AND u.active = 1", aid, day).map((r) => r.user_id);
/** With an external assessor assigned, the results are theirs: staff link evidence but don't change results, objectives or notes. */
export const resultsOwned = (aid: number, day = today()) => activeAssessorIds(aid, day).length > 0;
export const OWNED = "An external assessor is assigned to this assessment, so its results, objectives and notes are theirs to record. You can still link evidence.";

/** Who may record results: staff while no external assessor is assigned; otherwise only an assigned assessor. */
function mayRecord(u: User, a: FwAssessment) {
  if (u.external_org) { if (!activeAssessorIds(a.id).includes(u.id)) throw new Error("You are not assigned to this assessment."); return; }
  if (resultsOwned(a.id)) throw new Error(OWNED);
}

export type ResultInput = { result: string; partial: boolean; objectives: Record<string, string>; note: string; artifact_ids: number[]; keepCarried?: boolean };

/**
 * Which results may change. An assessment in progress takes any result. A Conditional one, during its POA&M closeout,
 * takes changes only to the requirements that were NOT MET at completion (32 CFR 170.21(b)). Otherwise it is locked.
 */
export function fwLocked(a: FwAssessment, prior: FwResult | undefined): string | null {
  if (a.status !== "Completed") return null;
  if (a.outcome === "Conditional" && !a.closeout_on && (prior?.result === "NOT MET" || prior?.closed_out)) return null;
  return a.outcome === "Conditional" && !a.closeout_on
    ? "Only requirements that were NOT MET can change during the POA&M closeout."
    : "The assessment is completed. Reopen it to correct results, or start a new assessment.";
}

/** Record one requirement's result. Objective results, when given, decide it (32 CFR 170.24(b)). */
export function saveResult(u: User, a: FwAssessment, reqId: string, x: ResultInput) {
  const t = mustTarget(a);
  const r = reqs(t.set).find((q) => q.id === reqId);
  if (!r) throw new Error(`${reqId} is not a ${t.label} requirement.`);
  const prior = fwResults(a.id).get(reqId);
  const lock = fwLocked(a, prior);
  if (lock) throw new Error(lock);
  if (u.external_org) mayRecord(u, a);
  const staffOnly = !u.external_org && resultsOwned(a.id);
  const ids = r.objectives.map((o) => o.id);
  const objectives: Record<string, Result> = {};
  for (const [k, v] of Object.entries(x.objectives)) if (ids.includes(k) && isResult(v)) objectives[k] = v;
  const chosen = isResult(x.result) ? x.result : null;
  let result: Result | null = chosen;
  if (Object.keys(objectives).length) {
    const derived = fromObjectives(ids, objectives);
    if (chosen && chosen !== derived)
      throw new Error(derived ? `The objectives give ${derived}, not ${chosen}. A requirement is MET only when every objective is MET or N/A, and NOT MET when any objective is NOT MET.`
        : `${chosen} needs every objective assessed. ${ids.length - Object.keys(objectives).length} of ${ids.length} objectives have no result yet.`);
    result = derived;
  }
  const partial = !!(r.partial && x.partial && result === "NOT MET");
  if (x.partial && !r.partial) throw new Error(`${r.id} has no partially effective scoring.`);
  // During the closeout, closed_out marks the requirements that were NOT MET at completion (and so may still change).
  const wasNotMet = prior?.result === "NOT MET" || !!prior?.closed_out;
  if (a.status === "Completed" && !wasNotMet) throw new Error("Only requirements that were NOT MET can change during the POA&M closeout.");
  if (a.status === "Completed" && !result) throw new Error("During the POA&M closeout a requirement keeps a result: MET or N/A once remediated, otherwise NOT MET.");
  // Staff link the evidence; an external assessor examines it but doesn't change what is linked.
  const art = u.external_org ? JSON.parse(prior?.artifact_ids ?? "[]") as number[]
    : [...new Set(x.artifact_ids)].filter((id) => Number.isInteger(id) && get("SELECT 1 FROM artifacts WHERE id = ? AND system_id = ?", id, a.system_id));
  if (staffOnly && ((prior?.result ?? null) !== result || !!prior?.partial !== partial || JSON.stringify(objectives) !== JSON.stringify(JSON.parse(prior?.objectives ?? "{}")) || clip(x.note, 4000) !== (prior?.note ?? "")))
    throw new Error(OWNED);
  const closedOut = a.status === "Completed" && wasNotMet ? 1 : prior?.closed_out ?? 0;
  // Saving confirms a carried-forward result, unless only its note changed (keepCarried) and the result stands as carried.
  const carried = staffOnly ? prior?.carried ?? 0 : x.keepCarried && prior?.carried && (prior.result ?? null) === result && !!prior.partial === partial ? 1 : 0;
  run(`INSERT INTO fw_results(assessment_id, req_id, result, partial, objectives, note, artifact_ids, closed_out, carried, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'))
       ON CONFLICT(assessment_id, req_id) DO UPDATE SET result = excluded.result, partial = excluded.partial, objectives = excluded.objectives, note = excluded.note,
       artifact_ids = excluded.artifact_ids, closed_out = excluded.closed_out, carried = excluded.carried, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    a.id, reqId, result, partial ? 1 : 0, JSON.stringify(objectives), clip(x.note, 4000), JSON.stringify(art), closedOut, carried, u.id);
  run("UPDATE fw_assessments SET updated_at = datetime('now') WHERE id = ?", a.id);
  if ((prior?.result ?? null) !== result || !!prior?.partial !== partial)
    audit(u, "Recorded a framework assessment result", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { requirement: reqId, from: prior?.result ?? null, to: result, partial, objectives: Object.keys(objectives).length } });
  return result;
}

/** Link evidence to a requirement and leave its result, objectives and notes as they are (staff, when an assessor owns them). */
export function saveEvidence(u: User, a: FwAssessment, reqId: string, artifactIds: number[]) {
  const prior = fwResults(a.id).get(reqId);
  const objectives = JSON.parse(prior?.objectives ?? "{}") as Record<string, string>;
  return saveResult(u, a, reqId, { result: Object.keys(objectives).length ? "" : prior?.result ?? "", partial: !!prior?.partial, objectives, note: prior?.note ?? "", artifact_ids: artifactIds, keepCarried: true });
}

/** Quick entry from the list: requirement-level results only. Requirements whose objectives carry results keep them. */
export function saveQuick(u: User, a: FwAssessment, input: { req: string; result: string; partial: boolean }[]) {
  const t = mustTarget(a);
  const known = new Map(reqs(t.set).map((r) => [r.id, r]));
  const res = fwResults(a.id);
  let changed = 0;
  const skipped: string[] = [];
  tx(() => {
    for (const x of input) {
      const r = known.get(x.req);
      if (!r) continue;
      const prior = res.get(x.req);
      const want = isResult(x.result) ? x.result : null;
      const part = !!(r.partial && x.partial && want === "NOT MET");
      if ((prior?.result ?? null) === want && !!prior?.partial === part) continue;
      const objs = JSON.parse(prior?.objectives ?? "{}") as Record<string, string>;
      if (Object.keys(objs).length) { skipped.push(`${x.req}: its objectives decide the result; change them on the requirement's page`); continue; }
      const lock = fwLocked(a, prior);
      if (lock) { skipped.push(`${x.req}: ${lock}`); continue; }
      try {
        saveResult(u, a, x.req, { result: want ?? "", partial: part, objectives: {}, note: prior?.note ?? "", artifact_ids: JSON.parse(prior?.artifact_ids ?? "[]") });
        changed++;
      } catch (e) { skipped.push(`${x.req}: ${e instanceof Error ? e.message : String(e)}`); }
    }
  });
  return { changed, skipped };
}

/**
 * Import results and notes from a spreadsheet: this app's results or objectives CSV, a C3PAO's findings workbook, or any
 * table with a Requirement (or Objective) column and a Result column. Rows that name an assessment objective record that
 * objective's result, and the requirement follows from its objectives (32 CFR 170.24(b)); their notes, when the
 * requirement's own row gives none, become the requirement's note, one line per objective. Check only by default: it
 * reports what would change. Without objective rows, results decided by recorded objectives are left alone.
 */
export function importResults(u: User, a: FwAssessment, name: string, data: Buffer, apply: boolean) {
  const t = mustTarget(a);
  if (a.status === "Completed") throw new Error("Results can be imported into an assessment in progress.");
  mayRecord(u, a);
  const rq = reqs(t.set), known = new Map(rq.map((r) => [r.id, r]));
  const { rows } = readTable(name, data, isResultsHeader);
  const p = parseResults(rows, rq);
  if (!p.rows.length && !p.objectives.length && p.problems.length) throw new Error(p.problems.slice(0, 3).join(" "));
  const res = fwResults(a.id);
  type Change = { req: string; result: Result | null; partial: boolean; note: string; objectives: Record<string, string> | null; resultChange: boolean; noteChange: boolean; objectiveChanges: number };
  const changes: Change[] = [];
  const skipped: string[] = [], problems = [...p.problems];
  const byReq = new Map<string, typeof p.objectives>();
  for (const o of p.objectives) byReq.set(o.req, [...(byReq.get(o.req) ?? []), o]);
  const reqRow = new Map(p.rows.map((r) => [r.req, r]));
  for (const req of new Set([...p.rows.map((r) => r.req), ...byReq.keys()])) {
    const r = reqRow.get(req), os = byReq.get(req) ?? [], prior = res.get(req), q = known.get(req)!;
    const priorObjs = JSON.parse(prior?.objectives ?? "{}") as Record<string, string>;
    const objNote = os.filter((o) => o.note).map((o) => `${o.obj}: ${o.note}`).join("\n");
    const note = r?.note || objNote || (r?.note ?? null);
    const noteChange = note !== null && note !== (prior?.note ?? "");
    if (os.length) {
      // The objectives decide: merged over those recorded, an objective without a result in the file is left as it was.
      const objs = { ...priorObjs };
      for (const o of os) if (o.result) objs[o.obj] = o.result;
      const derived = fromObjectives(q.objectives.map((x) => x.id), objs);
      if (r?.result && r.result !== derived) { problems.push(`${req}: the file gives ${r.result}, but its objectives give ${derived ?? "no result yet"}; left alone.`); continue; }
      const objectiveChanges = Object.keys(objs).filter((k) => objs[k] !== priorObjs[k]).length;
      const resultChange = derived !== (prior?.result ?? null);
      if (!objectiveChanges && !noteChange && !resultChange) continue;
      changes.push({ req, result: derived, partial: !!(r?.partial ?? prior?.partial) && derived === "NOT MET", note: noteChange ? note! : prior?.note ?? "", objectives: objs, resultChange, noteChange, objectiveChanges });
      continue;
    }
    const resultChange = !!r && r.result !== null && (r.result !== (prior?.result ?? null) || (r.result === "NOT MET" && r.partial !== !!prior?.partial));
    if (!resultChange && !noteChange) continue;
    if (resultChange && Object.keys(priorObjs).length) { skipped.push(`${req}: its objectives decide the result`); continue; }
    changes.push({ req, result: resultChange ? r!.result : prior?.result ?? null, partial: resultChange ? r!.partial : !!prior?.partial, note: noteChange ? note! : prior?.note ?? "", objectives: null, resultChange, noteChange, objectiveChanges: 0 });
  }
  const results = changes.filter((c) => c.resultChange).length, notes = changes.filter((c) => c.noteChange).length, objectives = changes.reduce((k, c) => k + c.objectiveChanges, 0);
  if (apply) {
    tx(() => {
      for (const c of changes) {
        const prior = res.get(c.req);
        const priorObjs = JSON.parse(prior?.objectives ?? "{}") as Record<string, string>;
        const objs = c.objectives ?? (c.resultChange ? {} : priorObjs);
        saveResult(u, a, c.req, { result: c.objectives ? "" : c.resultChange ? c.result ?? "" : Object.keys(priorObjs).length ? "" : prior?.result ?? "", partial: c.partial,
          objectives: objs, note: c.note, artifact_ids: JSON.parse(prior?.artifact_ids ?? "[]"), keepCarried: !c.resultChange && !c.objectiveChanges });
      }
    });
    audit(u, "Imported framework assessment results", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { file: name, rows: p.rows.length + p.objectives.length, results, objectives, notes, problems: problems.length, skipped: skipped.length } });
  }
  return { read: p.rows.length + p.objectives.length, results, objectives, notes, problems, skipped, changes };
}

/** Complete the assessment: every requirement needs a result. The outcome and score are kept as they stood then. */
export function completeFwAssessment(u: User, a: FwAssessment, assessedOn: string, statusDate: string | null) {
  if (a.status === "Completed") throw new Error("The assessment is already completed.");
  if (!isDate(assessedOn)) throw new Error("Give the date the assessment was completed.");
  if (assessedOn > today()) throw new Error("The completion date can't be in the future.");
  if (statusDate && (!isDate(statusDate) || statusDate < assessedOn || statusDate > today())) throw new Error("The CMMC Status Date is the date the results were submitted: on or after the assessment date, and not in the future.");
  const v = fwView(a);
  if (v.score.unassessed) throw new Error(`${v.score.unassessed} requirement${v.score.unassessed === 1 ? " has" : "s have"} no result yet.`);
  const carried = [...v.res.values()].filter((r) => r.carried).length;
  if (carried) throw new Error(`${carried} result${carried === 1 ? " was" : "s were"} carried forward and not yet confirmed. Confirm or change each one first.`);
  const kind = v.outcome.kind === "Incomplete" ? "None" : v.outcome.kind;
  tx(() => {
    run(`UPDATE fw_assessments SET status = 'Completed', assessed_on = ?, status_date = ?, outcome = ?, score = ?, updated_at = datetime('now') WHERE id = ?`,
      assessedOn, v.t.level ? statusDate : null, kind, v.score.score, a.id);
    retain(a.id);
  });
  audit(u, "Completed a framework assessment", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { target: v.t.label, outcome: v.outcome.label, score: v.score.score, assessed_on: assessedOn, status_date: statusDate } });
  return v.outcome.label;
}

export function setStatusDate(u: User, a: FwAssessment, d: string) {
  const t = mustTarget(a);
  if (a.status !== "Completed" || !t.level) throw new Error("A CMMC Status Date is recorded on a completed CMMC assessment.");
  if (a.closeout_on) throw new Error("The status date can't change after the POA&M closeout.");
  if (!isDate(d) || (a.assessed_on && d < a.assessed_on) || d > today()) throw new Error("The CMMC Status Date is the date the results were submitted: on or after the assessment date, and not in the future.");
  run("UPDATE fw_assessments SET status_date = ?, updated_at = datetime('now') WHERE id = ?", d, a.id);
  retain(a.id);
  audit(u, "Recorded a CMMC Status Date", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { from: a.status_date, to: d } });
}

/**
 * Record the POA&M closeout (32 CFR 170.21(b)): every requirement that was NOT MET must now be MET or N/A, within 180 days
 * of the Conditional status date. The status becomes Final and keeps the Conditional status date (32 CFR 170.4).
 */
export function closeoutFwAssessment(u: User, a: FwAssessment, on: string) {
  if (a.status !== "Completed" || a.outcome !== "Conditional" || a.closeout_on) throw new Error("Only a Conditional status that has not been closed out has a POA&M closeout.");
  if (!a.status_date) throw new Error("Record the CMMC Status Date first.");
  if (!isDate(on) || on < a.status_date || on > today()) throw new Error("The closeout date is on or after the CMMC Status Date, and not in the future.");
  const due = addDays(a.status_date, 180);
  if (on > due) throw new Error(`The closeout deadline was ${due}. The Conditional status expired, so the closeout can't be recorded; a new assessment is needed.`);
  const v = fwView(a);
  if (v.score.notMet) throw new Error(`${v.score.notMet} requirement${v.score.notMet === 1 ? " is" : "s are"} still NOT MET.`);
  run("UPDATE fw_assessments SET outcome = 'Final', score = ?, closeout_on = ?, updated_at = datetime('now') WHERE id = ?", v.score.score, on, a.id);
  audit(u, "Recorded a POA&M closeout", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { closeout_on: on, score: v.score.score, closed: [...v.res.values()].filter((r) => r.closed_out).map((r) => r.req_id) } });
}

export const OCCASIONS = ["Conditional status", "Final status", "POA&M closeout", "Annual"] as const;

/** An affirmation of continuing compliance, as entered in SPRS by the Affirming Official (32 CFR 170.22). */
export function recordAffirmation(u: User, a: FwAssessment, x: { affirmed_on: string; occasion: string; official: string; official_title: string; contact: string }) {
  const t = mustTarget(a);
  if (!t.level || a.status !== "Completed" || (a.outcome !== "Final" && a.outcome !== "Conditional")) throw new Error("Affirmations are recorded for a Final or Conditional CMMC status.");
  if (!isDate(x.affirmed_on) || x.affirmed_on > today() || (a.status_date && x.affirmed_on < a.status_date)) throw new Error("The affirmation date is on or after the CMMC Status Date, and not in the future.");
  if (!isOneOf(OCCASIONS, x.occasion)) throw new Error("Choose what the affirmation is for.");
  const official = clip(x.official, 200), title = clip(x.official_title, 200), contact = clip(x.contact, 300);
  if (!official || !title || !contact) throw new Error("An affirmation names the Affirming Official, their title and contact information (32 CFR 170.22(a)(2)).");
  run("INSERT INTO fw_affirmations(assessment_id, affirmed_on, occasion, official, official_title, contact, recorded_by) VALUES (?,?,?,?,?,?,?)", a.id, x.affirmed_on, x.occasion, official, title, contact, u.id);
  audit(u, "Recorded a CMMC affirmation", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { affirmed_on: x.affirmed_on, occasion: x.occasion, official } });
}

/** Reopen a completed assessment to correct it. Not after a closeout: the record of what was closed out stays. */
export function reopenFwAssessment(u: User, a: FwAssessment, why: string) {
  if (a.status !== "Completed") throw new Error("The assessment is not completed.");
  if (a.closeout_on) throw new Error("A closed-out assessment can't be reopened; start a new assessment.");
  const reason = clip(why, 1000);
  if (!reason) throw new Error("Say why the assessment is being reopened.");
  tx(() => {
    run("UPDATE fw_assessments SET status = 'In progress', outcome = NULL, score = NULL, assessed_on = NULL, status_date = NULL, updated_at = datetime('now') WHERE id = ?", a.id);
    run("UPDATE fw_results SET closed_out = 0 WHERE assessment_id = ?", a.id);
  });
  audit(u, "Reopened a framework assessment", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { reason, was: { outcome: a.outcome, score: a.score, assessed_on: a.assessed_on, status_date: a.status_date } } });
}

export function deleteFwAssessment(u: User, a: FwAssessment) {
  if (a.status === "Completed") throw new Error("A completed assessment is kept as a record (assessment artifacts are retained for six years, 32 CFR 170.15-170.18). Reopen it to correct it instead.");
  if (a.retain_until && a.retain_until >= today()) throw new Error(`This assessment was completed before, so its record and evidence are kept until ${a.retain_until} (32 CFR 170.15-170.18), even while it is reopened.`);
  run("DELETE FROM fw_assessments WHERE id = ?", a.id);
  audit(u, "Deleted a framework assessment", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { name: a.name, target: a.target } });
}

/** Raise a POA&M item for each NOT MET requirement that has no live item (32 CFR 170.24(c)(2)(i)(B)(6)). */
export function raiseFwPoams(u: User, a: FwAssessment) {
  const sys = getSystem(a.system_id);
  if (!sys) throw new Error("System not found.");
  const v = fwView(a);
  let made = 0, linked = 0;
  tx(() => {
    for (const r of v.notMetNoPoam) {
      // The same requirement NOT MET in another assessment of this system may already have an item still open: link it
      // rather than raise a duplicate.
      const open = get<{ id: number }>(`SELECT p.id FROM fw_results x JOIN fw_assessments o ON o.id = x.assessment_id JOIN poam_items p ON p.id = x.poam_id
        WHERE o.system_id = ? AND o.id <> ? AND x.req_id = ? AND p.system_id = ? AND p.status IN (${LIVE_POAM.map(() => "?").join(",")}) ORDER BY p.id DESC LIMIT 1`, a.system_id, a.id, r.id, a.system_id, ...LIVE_POAM);
      if (open) { run("UPDATE fw_results SET poam_id = ? WHERE assessment_id = ? AND req_id = ?", open.id, a.id, r.id); linked++; continue; }
      const e = v.res.get(r.id)!;
      const p = poamFields(v.t, r, { result: "NOT MET", partial: !!e.partial, note: e.note }, a, today());
      // Rev 3 names its 800-53 source controls; they apply only to a system on Rev 5.
      const control = p.control_id && sys.control_rev === "rev5" ? withRev(sys.control_rev, p.control_id) : null;
      const id = Number(run(`INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?,?,?)`,
        a.system_id, control, p.weakness, p.description, p.source, p.severity, "Open", p.scheduled_completion).lastInsertRowid);
      run("UPDATE fw_results SET poam_id = ? WHERE assessment_id = ? AND req_id = ?", id, a.id, r.id);
      made++;
    }
  });
  audit(u, "Raised POA&M items for NOT MET requirements", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { created: made, ...(linked ? { linked } : {}) } });
  return made;
}

/* ---------------- SP 800-53 work already on the system ---------------- */

export type SourceControl = { id: string; control_id: string; label: string; selected: boolean; included: boolean; impl_status: string | null; impl_statement: string; responsible_role: string;
  control_type: string | null; assess_status: string | null; last_assessed: string | null; approximate: boolean };

/**
 * How a Rev 3 requirement's SP 800-53 Rev 5 source controls stand on this system: selected or not, implementation and
 * assessment status, and the implementation statement. A Rev 4 system is matched by control number, marked approximate.
 */
export function sourceControls(systemId: number, controls: string[]): SourceControl[] {
  const sys = getSystem(systemId);
  if (!sys || !controls.length) return [];
  return controls.map((c) => {
    const control_id = withRev(sys.control_rev, c);
    const r = get<{ included: number; impl_status: string; impl_statement: string; responsible_role: string; control_type: string; assess_status: string; last_assessed: string | null }>(
      "SELECT included, impl_status, impl_statement, responsible_role, control_type, assess_status, last_assessed FROM system_controls WHERE system_id = ? AND control_id = ?", systemId, control_id);
    return { id: c, control_id, label: c.toUpperCase().replace(/\.(\d+)$/, "($1)"), selected: !!r, included: !!r?.included, impl_status: r?.impl_status ?? null, impl_statement: r?.impl_statement ?? "",
      responsible_role: r?.responsible_role ?? "", control_type: r?.control_type ?? null, assess_status: r?.assess_status ?? null, last_assessed: r?.last_assessed ?? null, approximate: sys.control_rev !== "rev5" };
  });
}

/* ---------------- evidence retention ---------------- */


/**
 * Artifacts on a system that must not be deleted: evidence cited by an assessment still in progress (until it is
 * completed), or by a completed CMMC assessment (for six years from its status date, or its assessment date when no
 * status date is recorded yet). The latest hold wins.
 */
export function artifactHolds(systemId: number, today = new Date().toISOString().slice(0, 10)): Map<number, Hold> {
  const rows = all<{ artifact_id: number; name: string; target: string; status: string; status_date: string | null; assessed_on: string | null }>(
    `SELECT j.value AS artifact_id, a.name, a.target, a.status, a.status_date, a.assessed_on FROM fw_results r JOIN fw_assessments a ON a.id = r.assessment_id, json_each(r.artifact_ids) j
     WHERE a.system_id = ?`, systemId);
  const retained = all<{ name: string; target: string; retain_until: string; retained_artifacts: string }>(
    "SELECT name, target, retain_until, retained_artifacts FROM fw_assessments WHERE system_id = ? AND retain_until >= ?", systemId, today)
    .map((r) => ({ name: r.name, target: r.target, until: r.retain_until, artifact_ids: (JSON.parse(r.retained_artifacts || "[]") as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0) }));
  return withRetained(holdsFrom(rows, today), retained, today);
}

/**
 * Record, on a completed CMMC assessment, how long its record and cited evidence are kept and which artifacts those
 * are. Both only grow: a later status date extends the date, and reopening or editing never releases an artifact.
 */
function retain(aid: number) {
  const a = get<{ target: string; status_date: string | null; assessed_on: string | null; retain_until: string | null; retained_artifacts: string }>(
    "SELECT target, status_date, assessed_on, retain_until, retained_artifacts FROM fw_assessments WHERE id = ?", aid);
  if (!a) return;
  const until = retainUntil(a.target, a.status_date, a.assessed_on);
  if (!until) return;
  const cited = all<{ id: number }>("SELECT DISTINCT CAST(j.value AS INTEGER) AS id FROM fw_results r, json_each(r.artifact_ids) j WHERE r.assessment_id = ?", aid).map((r) => r.id);
  const kept = [...new Set([...(JSON.parse(a.retained_artifacts || "[]") as number[]), ...cited])].sort((x, y) => x - y);
  run("UPDATE fw_assessments SET retain_until = ?, retained_artifacts = ? WHERE id = ?", a.retain_until && a.retain_until > until ? a.retain_until : until, JSON.stringify(kept), aid);
}

/** Why an artifact can't be deleted yet, or null. */
export function deletionBlocked(systemId: number, artifactId: number): string | null {
  const h = artifactHolds(systemId).get(artifactId);
  if (!h) return null;
  return h.until
    ? `This artifact is ${h.why}. Assessment artifacts are kept for ${RETAIN_YEARS} years from the CMMC Status Date, so it can't be deleted before ${h.until} (32 CFR 170.15(c)(2), 170.16(c)(4), 170.17(c)(4), 170.18(c)(4)). Upload a new version instead.`
    : `This artifact is ${h.why}. Remove it from the requirement first, or upload a new version instead.`;
}

/* ---------------- organization defaults ---------------- */

/** The organization's Affirming Official and CAGE codes, to prefill affirmations and new assessments. */
export function fwDefaults() {
  return { official: getSetting("fw_affirming_official") ?? "", official_title: getSetting("fw_affirming_title") ?? "", contact: getSetting("fw_affirming_contact") ?? "", cage_codes: getSetting("fw_cage_codes") ?? "" };
}
export function saveFwDefaults(u: User, d: ReturnType<typeof fwDefaults>) {
  const x = { official: clip(d.official, 200), official_title: clip(d.official_title, 200), contact: clip(d.contact, 300), cage_codes: clip(d.cage_codes, 500) };
  setSetting("fw_affirming_official", x.official); setSetting("fw_affirming_title", x.official_title); setSetting("fw_affirming_contact", x.contact); setSetting("fw_cage_codes", x.cage_codes);
  audit(u, "Changed the CMMC organization defaults", { details: x });
}

/* ---------------- exports ---------------- */

export const FW_FILES = ["results.csv", "objectives.csv", "artifacts.csv"] as const;

/**
 * CSV rows for an assessment: the results with the summary SPRS and the CMMC instance of eMASS ask for (32 CFR 170.15(a)(1)(i),
 * 170.16(a)(1)(i), 170.17(a)(1)(i), 170.18(a)(1)(i)); the result of each objective; or the evidence artifacts with their
 * SHA-256 hashes (170.17(a)(1)(i)(J), 170.17(c)(4)).
 */
export function fwCsvRows(a: FwAssessment, file: (typeof FW_FILES)[number], sysName: string): string[][] {
  const v = fwView(a);
  const arts = new Map(all<{ id: number; title: string; filename: string; sha256: string; size: number; uploaded_at: string }>("SELECT id, title, filename, sha256, size, uploaded_at FROM artifacts WHERE system_id = ?", a.system_id).map((x) => [x.id, x]));
  const artIds = (r: FwResult | undefined) => (JSON.parse(r?.artifact_ids ?? "[]") as number[]).filter((id) => arts.has(id));
  if (file === "artifacts.csv") {
    const used = new Map<number, string[]>();
    for (const r of v.reqs) for (const id of artIds(v.res.get(r.id))) used.set(id, [...(used.get(id) ?? []), r.id]);
    return [["Artifact", "File name", "Hash value", "Hashing algorithm", "Size (bytes)", "Uploaded", "Requirements"],
      ...[...used].map(([id, rs]) => { const x = arts.get(id)!; return [x.title, x.filename, x.sha256, "SHA-256", String(x.size), x.uploaded_at, rs.join(" ")]; })];
  }
  if (file === "objectives.csv") {
    const rows = [["Requirement", "Objective", "Objective text", "Objective result", "Requirement result"]];
    for (const r of v.reqs) {
      const res = v.res.get(r.id), objs = JSON.parse(res?.objectives ?? "{}") as Record<string, string>;
      for (const o of r.objectives) rows.push([r.id, o.id, o.text, objs[o.id] ?? "", res?.result ?? ""]);
    }
    return rows;
  }
  const pts = v.score.max != null;
  const summary: string[][] = [
    ["Assessment", a.name], ["Type", v.t.label], ["System", sysName], ["CMMC Assessment Scope", a.scope], ["CAGE codes", a.cage_codes], ["Assessor", a.assessor],
    ["Assessment unique identifier", a.assessment_uid], ["System security plan (name, date, version)", a.ssp_ref], ["Status", a.status], ["Assessed on", a.assessed_on ?? ""],
    ...(v.t.level ? [["CMMC Status Date", a.status_date ?? ""], ["POA&M closeout", a.closeout_on ?? ""]] : []),
    ["Result", v.outcome.label], ...(pts ? [["Score", `${v.score.score} of ${v.score.max}`]] : []),
    ["MET / NOT MET / N/A / not assessed", `${v.score.met} / ${v.score.notMet} / ${v.score.na} / ${v.score.unassessed}`],
    ...(v.t.level ? [[`Asset categories (32 CFR 170.19, Level ${v.t.level})`, summaryLine(scopePicture(a.system_id, v.t.level).summary)]] : []), [],
  ];
  const head = ["Requirement", "Family", "Title", "Requirement text", "Result", ...(pts ? ["Points deducted", "Partially effective"] : []), ...(v.t.level && v.t.level > 1 ? ["POA&M permitted"] : []), "POA&M item", "POA&M status", "Objectives assessed", "Notes", "Evidence artifacts", "Updated", "Updated by"];
  const ded = new Map(v.score.deductions.map((d) => [d.id, d.points]));
  const body = v.reqs.map((r) => {
    const res = v.res.get(r.id);
    const objs = Object.keys(JSON.parse(res?.objectives ?? "{}")).length;
    return [r.id, r.familyTitle, r.title, r.text, res?.result ?? "", ...(pts ? [res?.result === "NOT MET" ? String(ded.get(r.id) ?? 0) : "", res?.partial ? "Yes" : ""] : []),
      ...(v.t.level && v.t.level > 1 ? [r.poam || (r.partial?.poam && res?.partial) ? "Yes" : "No"] : []),
      res?.poam_id ? String(res.poam_id) : "", res?.poam_status ?? "", r.objectives.length ? `${objs} of ${r.objectives.length}` : "", res?.note ?? "",
      artIds(res).map((id) => arts.get(id)!.filename).join("; "), res?.updated_at ?? "", res?.updated_by ?? ""];
  });
  return [...summary, head, ...body];
}

/* ---------------- frameworks a system must meet ---------------- */

export type Required = { target: string; basis: string; added_at: string; added_by: string | null };
export const requiredFrameworks = (systemId: number) =>
  systemRows<Required>("requiredFrameworks", systemId, "f.system_id", (where, by) =>
    `SELECT f.target, f.basis, f.added_at, u.display_name AS added_by${by ? ", f.system_id" : ""} FROM system_frameworks f LEFT JOIN users u ON u.id = f.added_by WHERE ${where}${by ? ` ORDER BY ${by}f.rowid` : ""}`, true)
    .filter((r) => target(r.target))
    .sort((a, b) => TARGETS.findIndex((t) => t.id === a.target) - TARGETS.findIndex((t) => t.id === b.target));

/** The system's completed assessments, as the required-framework check reads them. */
export function doneFor(systemId: number): Done[] {
  return all<FwAssessment>("SELECT * FROM fw_assessments WHERE system_id = ? AND status = 'Completed'", systemId).filter((a) => target(a.target)).map((a) => {
    const v = fwView(a);
    return { id: a.id, name: a.name, target: a.target, dates: a, assessed_on: a.assessed_on, affirmed: v.affirmations.map((x) => ({ on: x.affirmed_on, occasion: x.occasion })),
      met: v.score.met, na: v.score.na, notMet: v.score.notMet, total: v.score.total, score: v.score.score, max: v.score.max };
  });
}

/** Each framework the system must meet, with where it stands today. */
export function systemStandings(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const done = doneFor(systemId);
  return requiredFrameworks(systemId).map((r) => ({ ...r, t: target(r.target)!, standing: standing(r.target, done, today) }));
}

export function setRequired(u: User, systemId: number, targetId: string, basis: string) {
  const t = target(targetId);
  if (!t) throw new Error("Choose a framework.");
  const b = clip(basis, 300);
  const had = get<{ basis: string }>("SELECT basis FROM system_frameworks WHERE system_id = ? AND target = ?", systemId, t.id);
  run(`INSERT INTO system_frameworks(system_id, target, basis, added_by) VALUES (?,?,?,?) ON CONFLICT(system_id, target) DO UPDATE SET basis = excluded.basis`, systemId, t.id, b, u.id);
  audit(u, had ? "Changed why a system must meet a framework" : "Required a framework for a system", { system: systemId, entity: "system_framework", id: t.id, details: { framework: t.label, basis: b, was: had?.basis } });
  return t.label;
}

/**
 * Require one framework on several systems at once (for example, every system a new contract's CUI will touch). Systems
 * that already require it keep their own reason; the caller must be an ISSM or system owner on each system.
 */
export function requireOnSystems(u: User, systemIds: number[], targetId: string, basis: string, may: (systemId: number) => boolean) {
  const t = target(targetId);
  if (!t) throw new Error("Choose a framework.");
  if (!systemIds.length) throw new Error("Choose at least one system.");
  const added: number[] = [], already: number[] = [], refused: number[] = [];
  tx(() => {
    for (const id of [...new Set(systemIds)]) {
      if (!getSystem(id) || !may(id)) { refused.push(id); continue; }
      if (get("SELECT 1 FROM system_frameworks WHERE system_id = ? AND target = ?", id, t.id)) { already.push(id); continue; }
      setRequired(u, id, t.id, basis);
      added.push(id);
    }
  });
  return { label: t.label, added, already, refused };
}

export function removeRequired(u: User, systemId: number, targetId: string) {
  const t = target(targetId);
  if (!t || !run("DELETE FROM system_frameworks WHERE system_id = ? AND target = ?", systemId, t.id).changes) throw new Error("That framework is not required for this system.");
  audit(u, "Removed a required framework from a system", { system: systemId, entity: "system_framework", id: t.id, details: { framework: t.label } });
  return t.label;
}

/* ---------------- POA&M items for requirements now met ---------------- */

/**
 * The 800-171 / CMMC requirement a POA&M item was raised for, with whether it may count toward Conditional status
 * (32 CFR 170.21(a)) and when the closeout is due.
 */
export function fwPoamOrigin(poamId: number) {
  const r = get<{ assessment_id: number; req_id: string; result: string | null; partial: number }>("SELECT assessment_id, req_id, result, partial FROM fw_results WHERE poam_id = ? ORDER BY assessment_id DESC LIMIT 1", poamId);
  if (!r) return null;
  const a = fwAssessment(r.assessment_id);
  const t = a ? target(a.target) : undefined;
  if (!a || !t) return null;
  const req = reqs(t.set).find((x) => x.id === r.req_id);
  const problem = req && t.level ? poamProblem(req, { result: "NOT MET", partial: !!r.partial }, t) : null;
  const life = lifecycle(t, a, fwAffirmations(a.id).map((x) => ({ on: x.affirmed_on, occasion: x.occasion })), today());
  return { assessment: a, target: t, req_id: r.req_id, result: r.result, title: req?.title || req?.text.slice(0, 120) || "", problem, closeoutDue: life.state === "Conditional" ? life.closeoutDue : null };
}

/** Linked POA&M items still open whose requirement is now MET or N/A, for the button that completes them. */
export function completablePoams(aid: number) {
  return all<{ req_id: string; result: string; pid: number; severity: string; status: string; system_id: number }>(
    `SELECT r.req_id, r.result, p.id AS pid, p.severity, p.status, p.system_id FROM fw_results r JOIN poam_items p ON p.id = r.poam_id
     WHERE r.assessment_id = ? AND r.result IN ('MET', 'N/A') AND p.status IN ('Open', 'Ongoing')`, aid);
}

/**
 * Complete the POA&M items for requirements now MET or N/A, with the evidence noted. Items whose severity needs validation
 * (separation of duties) become closure requests for the ISSM or SCA instead, as everywhere else.
 */
export function completeFwPoams(u: User, a: FwAssessment) {
  const t = mustTarget(a);
  const done: number[] = [], requested: number[] = [];
  tx(() => {
    for (const r of completablePoams(a.id)) {
      const evidence = `${r.req_id} is ${r.result} in the ${t.label} assessment "${a.name}"${a.closeout_on ? ` (POA&M closeout ${a.closeout_on})` : ""}.`;
      if (needsValidation(r.severity)) {
        if (!pendingClosure(r.pid)) { requestClosure(u, { id: r.pid, system_id: r.system_id, severity: r.severity }, "Completed", evidence); requested.push(r.pid); }
        continue;
      }
      run("UPDATE poam_items SET status = 'Completed', completed_at = datetime('now'), updated_at = datetime('now'), description = description || ? WHERE id = ?", `\n${evidence}`, r.pid);
      done.push(r.pid);
    }
  });
  audit(u, "Completed POA&M items for requirements now met", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { completed: done, requested } });
  return { done, requested };
}

/* ---------------- reminders ---------------- */

/** The latest completed CMMC assessment of each kind on a system, and its required frameworks, for the digests. */
export function fwReminderInput(systemId: number, system: string): FwReminderInput | null {
  const rows = systemRows<FwAssessment>("fwCompleted", systemId, "system_id", (where, by) => `SELECT * FROM fw_assessments WHERE ${where} AND status = 'Completed' ORDER BY ${by}COALESCE(status_date, assessed_on) DESC, id DESC`);
  const latest = new Map<string, FwAssessment>();
  for (const r of rows) if (target(r.target)?.level && !latest.has(r.target)) latest.set(r.target, r);
  const required = systemStandings(systemId).map((r) => ({ target: r.target, basis: r.basis, standing: r.standing }));
  // Third-party assessments still under way, or in their POA&M closeout: their CAP milestones past the planned date.
  const day = today();
  const process = all<FwAssessment>("SELECT * FROM fw_assessments WHERE system_id = ? AND target IN ('cmmc-l2-c3pao', 'cmmc-l3') AND (status <> 'Completed' OR (outcome = 'Conditional' AND closeout_on IS NULL))", systemId)
    .map((a) => ({ id: a.id, target: a.target, name: a.name, overdue: overdueMilestones(capPicture(capRows(a.id), a, day)).map((m) => ({ label: m.label, planned_on: m.planned_on! })) }))
    .filter((p) => p.overdue.length);
  if (!latest.size && !required.length && !process.length) return null;
  const sc = cmmcRequired(systemId) ? scopePicture(systemId) : null;
  // A plan is called for by SP 800-171 (3.12.4), so by CMMC Levels 2 and 3 and either revision; not by Level 1 alone.
  const needsPlan = required.filter((r) => r.target !== "cmmc-l1");
  const planRev = needsPlan.length && needsPlan.every((r) => r.target === "nist-171r3") ? "r3" : "r2";
  const plan = needsPlan.length ? { rev: planRev as "r2" | "r3", published_on: get<{ published_on: string }>("SELECT published_on FROM fw_ssp_versions WHERE system_id = ? AND rev = ? ORDER BY published_on DESC, id DESC LIMIT 1", systemId, planRev)?.published_on ?? null } : undefined;
  return {
    system_id: systemId, system, required, plan, process, scope: sc ? { level: sc.level, gaps: sc.gaps.length, espProblems: sc.espProblems } : undefined,
    assessments: [...latest.values()].map((a) => {
      const v = fwView(a);
      return { id: a.id, name: a.name, target: a.target, dates: a, affirmed: v.affirmations.map((x) => ({ on: x.affirmed_on, occasion: x.occasion })), notMetWithoutPoam: v.notMetNoPoam.length };
    }),
  };
}

export { TARGETS };
