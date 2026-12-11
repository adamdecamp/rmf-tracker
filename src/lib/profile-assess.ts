import "server-only";
import { isDate } from "./accred-core";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { audit, canView, hasRole, type User } from "./auth";
import { profile, profileReqs, assessable } from "./profiles";
import { decisionFor, unitChain } from "./applicability";
import { csf11Previously } from "./related-results";
import { cellDate } from "./xlsx-read-core";
import { notifyUsers } from "./notify";
import { createRequest as createEvidenceRequest } from "./evidence";
import { periodProblem, resultProblem, assessmentScore, carryForward, assignmentState, assignmentProblem, profilePoamFields, approvalProblem, reviewWait, ruleOf, resultSheetChanges, ownerSheetChanges, REVIEW_RULES, type ReviewRule, RESULTS, IMPLEMENTATION, EVIDENCE, REMEDIATION, type PResult } from "./profile-assess-core";
export * from "./profile-assess-core";

export type PAssessment = { id: number; profile_id: number; system_id: number | null; system: string | null; name: string; type: string; as_of: string | null; period_start: string | null; period_end: string | null;
  status: string; assessor: string; formal_ref: string; carried_from: number | null; created_at: string; creator: string | null; completed_at: string | null; completer: string | null; reopen_note: string; profile: string; edition: string; family: string;
  submitted_by?: number | null; submitted_at?: string | null; review_note?: string; review_rule?: string | null; submitter?: string | null };
export type PResultRow = { req_ref: string; result: PResult; implementation: string; evidence: string; evidence_ref: string; evidence_on: string | null; artifact_id: number | null; artifact: string | null;
  remediation: string; justification: string; note: string; previously: string; assessed_at: string | null; assessor_name: string | null; owner_id: number | null; owner_name: string | null; due_date: string | null };

const SELECT = `SELECT a.*, s.name system, p.title profile, p.edition, p.family, cu.display_name creator, co.display_name completer, su.display_name submitter
  FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id LEFT JOIN systems s ON s.id = a.system_id
  LEFT JOIN users cu ON cu.id = a.created_by LEFT JOIN users co ON co.id = a.completed_by LEFT JOIN users su ON su.id = a.submitted_by`;

/** Organization assessments are open to every signed-in user; a system's, to those who can see the system. */
const visible = (u: User, a: { system_id: number | null }) => !a.system_id || canView(u, a.system_id);
/** Who records results: administrators, or the ISSM or SCA of the system assessed. */
export const mayAssess = (u: User, systemId: number | null) => u.is_admin || (!!systemId && hasRole(u, systemId, ["ISSM", "SCA"]));

export const assessmentsFor = (u: User, profileId: number) => all<PAssessment>(`${SELECT} WHERE a.profile_id = ? ORDER BY a.id DESC`, profileId).filter((a) => visible(u, a));
export function assessmentById(u: User, id: number) { const a = get<PAssessment>(`${SELECT} WHERE a.id = ?`, id); return a && visible(u, a) ? a : null; }
export const resultsOf = (id: number) => all<PResultRow>(`SELECT r.*, ar.title artifact, u.display_name assessor_name, o.display_name owner_name FROM profile_results r
  LEFT JOIN artifacts ar ON ar.id = r.artifact_id LEFT JOIN users u ON u.id = r.assessed_by LEFT JOIN users o ON o.id = r.owner_id WHERE r.assessment_id = ? ORDER BY r.rowid`, id);

export function scoreOf(a: PAssessment) {
  const refs = profileReqs(a.profile_id).filter(assessable).map((r) => r.ref);
  return assessmentScore(refs, resultsOf(a.id).map((r) => ({ ref: r.req_ref, result: r.result, evidence: r.evidence })));
}
/** Earlier completed assessments of the same family a new one can start from (same scope). */
export const carrySources = (u: User, family: string, systemId: number | null) =>
  all<PAssessment>(`${SELECT} WHERE p.family = ? AND a.status = 'Completed' AND a.system_id IS ? ORDER BY a.id DESC`, family, systemId).filter((a) => visible(u, a));

const date = (v: string, label: string) => { if (!v) return null; if (!isDate(v)) throw new Error(`${label}: enter a date.`); return v; };
const one = <T extends readonly string[]>(list: T, v: string, label: string): T[number] => { const x = list.find((k) => k === v); if (!x) throw new Error(`${label}: choose one of the listed values.`); return x; };

export function createAssessment(u: User, x: { profile_id: number; system_id: number | null; name: string; type: string; as_of: string; period_start: string; period_end: string; assessor: string; formal_ref: string; carry_from: number | null }) {
  const p = profile(x.profile_id);
  if (!p) throw new Error("Profile not found.");
  if (p.status !== "Active") throw new Error(`This edition is ${p.status.toLowerCase()}; assess against an active edition.`);
  if (x.system_id && !get("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NULL", x.system_id)) throw new Error("System not found.");
  if (!mayAssess(u, x.system_id)) throw new Error(x.system_id ? "Only an administrator, or the system's ISSM or SCA, starts an assessment of it." : "Only an administrator starts an organization assessment.");
  const dec = decisionFor(p.family, x.system_id);
  if (dec?.decision === "Does not apply") throw new Error(`${p.title} is recorded as not applying to ${x.system_id ? `this system (decided for ${dec.from})` : "the organization"}: ${dec.rationale.slice(0, 200)}. Change the applicability decision first if that has changed.`);
  const d = { type: x.type, as_of: date(x.as_of, "As of"), period_start: date(x.period_start, "Period start"), period_end: date(x.period_end, "Period end") };
  const pp = periodProblem(d); if (pp) throw new Error(pp);
  if (!x.name.trim()) throw new Error("Name the assessment.");
  const refs = profileReqs(p.id).filter(assessable).map((r) => r.ref);
  let carried: ReturnType<typeof carryForward> | null = null;
  if (x.carry_from) {
    const src = get<{ id: number; system_id: number | null; family: string; edition: string; status: string }>("SELECT a.id, a.system_id, p.family, p.edition, a.status FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id WHERE a.id = ?", x.carry_from);
    if (!src || src.family !== p.family || src.status !== "Completed" || src.system_id !== x.system_id) throw new Error("Start only from a completed assessment of the same profile family and scope.");
    if (p.family === "nist-csf" && p.edition === "2.0" && src.edition === "1.1") {
      // CSF 1.1 and 2.0 identifiers differ: each 2.0 Subcategory notes the 1.1 results NIST's references list for it.
      const prev = csf11Previously(src.id);
      carried = { carried: refs.filter((r) => prev.has(r)).map((ref) => ({ ref, previously: prev.get(ref)! })), added: refs.filter((r) => !prev.has(r)), dropped: [] };
    } else carried = carryForward(all<{ ref: string; result: string }>("SELECT req_ref ref, result FROM profile_results WHERE assessment_id = ?", src.id), refs);
  }
  const id = tx(() => {
    const aid = Number(run(`INSERT INTO profile_assessments(profile_id, system_id, name, type, as_of, period_start, period_end, assessor, formal_ref, carried_from, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, x.system_id, x.name.trim().slice(0, 200), d.type, d.as_of, d.period_start, d.period_end, x.assessor.trim().slice(0, 200), x.formal_ref.trim().slice(0, 300), x.carry_from, u.id).lastInsertRowid);
    const prev = new Map((carried?.carried ?? []).map((c) => [c.ref, c.previously]));
    for (const ref of refs) run("INSERT INTO profile_results(assessment_id, req_ref, previously) VALUES (?,?,?)", aid, ref, prev.get(ref) ?? "");
    return aid;
  });
  audit(u, "Started profile assessment", { system: x.system_id ?? undefined, entity: "profile_assessment", id, details: { profile: `${p.family} ${p.edition}`, type: d.type, requirements: refs.length, carried_from: x.carry_from ?? undefined, dropped: carried?.dropped.length || undefined } });
  return { id, carried };
}

function loadForEdit(u: User, id: number) {
  const a = get<{ id: number; system_id: number | null; status: string; period_start: string | null }>("SELECT id, system_id, status, period_start FROM profile_assessments WHERE id = ?", id);
  if (!a) throw new Error("Assessment not found.");
  if (!mayAssess(u, a.system_id)) throw new Error("Only an administrator, or the system's ISSM or SCA, records results for this assessment.");
  if (a.status === "Completed") throw new Error("This assessment is completed and read-only. Reopen it, with a reason, to change it.");
  if (a.status === "In review") throw new Error("This assessment is submitted for review, so it is read-only until it is approved or returned.");
  return a;
}

/** Record one requirement's statuses. A tool or scan never sets these; a person does. */
export function saveResult(u: User, id: number, ref: string, x: { result: string; implementation: string; evidence: string; evidence_ref: string; evidence_on: string; artifact_id: number | null; remediation: string; justification: string; note: string }) {
  const a = loadForEdit(u, id);
  if (!get("SELECT 1 AS x FROM profile_results WHERE assessment_id = ? AND req_ref = ?", id, ref)) throw new Error("That requirement is not in this assessment.");
  const p = resultProblem(x); if (p) throw new Error(p);
  const r = { result: one(RESULTS, x.result, "Result"), implementation: one(IMPLEMENTATION, x.implementation, "Implementation"), evidence: one(EVIDENCE, x.evidence, "Evidence"), remediation: one(REMEDIATION, x.remediation, "Remediation") };
  if (x.artifact_id && (!a.system_id || !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", x.artifact_id, a.system_id))) throw new Error("Choose an artifact of the system being assessed.");
  const on = date(x.evidence_on, "Evidence date");
  if (on && on > new Date().toISOString().slice(0, 10)) throw new Error("The evidence date is in the future.");
  run(`UPDATE profile_results SET result = ?, implementation = ?, evidence = ?, evidence_ref = ?, evidence_on = ?, artifact_id = ?, remediation = ?, justification = ?, note = ?, assessed_by = ?, assessed_at = datetime('now')
    WHERE assessment_id = ? AND req_ref = ?`, r.result, r.implementation, r.evidence, x.evidence_ref.trim().slice(0, 500), on, x.artifact_id, r.remediation, x.justification.trim().slice(0, 2000), x.note.trim().slice(0, 4000), u.id, id, ref);
  if (a.status === "Planned") run("UPDATE profile_assessments SET status = 'In progress' WHERE id = ?", id);
  audit(u, "Recorded profile assessment result", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { requirement: ref, ...r } });
}

/** Keep a review step (submitted, returned, approved, completed, reopened) with its note: the full history stays, not only the latest note. */
const logStep = (id: number, u: User, action: string, rule: string | null, note = "") =>
  run("INSERT INTO profile_review_log(assessment_id, user_id, action, rule, note) VALUES (?,?,?,?,?)", id, u.id, action, rule, note.trim().slice(0, 1000));
export const reviewLog = (id: number) => all<{ id: number; at: string; who: string | null; action: string; rule: string | null; note: string }>(
  "SELECT l.id, l.at, u.display_name who, l.action, l.rule, l.note FROM profile_review_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.assessment_id = ? ORDER BY l.id", id);

/** Submit an assessment for review: it becomes read-only until someone else approves it (then Completed) or returns it. */
export function submitAssessment(u: User, id: number, formalRef: string) {
  const a = loadForEdit(u, id);
  const rule = reviewRule(a.system_id);
  if (rule === "single") {
    run("UPDATE profile_assessments SET status = 'Completed', submitted_by = ?, submitted_at = datetime('now'), completed_by = ?, completed_at = datetime('now'), review_rule = 'single', review_note = '', formal_ref = CASE WHEN ? <> '' THEN ? ELSE formal_ref END WHERE id = ?", u.id, u.id, formalRef.trim(), formalRef.trim().slice(0, 300), id);
    logStep(id, u, "Completed", "single");
    audit(u, "Completed profile assessment (single-person rule)", { system: a.system_id ?? undefined, entity: "profile_assessment", id });
    return "Completed";
  }
  run("UPDATE profile_assessments SET status = 'In review', submitted_by = ?, submitted_at = datetime('now'), review_note = '', formal_ref = CASE WHEN ? <> '' THEN ? ELSE formal_ref END WHERE id = ?", u.id, formalRef.trim(), formalRef.trim().slice(0, 300), id);
  logStep(id, u, "Submitted", "two-person");
  audit(u, "Submitted profile assessment for review", { system: a.system_id ?? undefined, entity: "profile_assessment", id });
  return "In review";
}

function forReview(u: User, id: number) {
  const a = get<{ system_id: number | null; status: string; submitted_by: number | null }>("SELECT system_id, status, submitted_by FROM profile_assessments WHERE id = ?", id);
  if (!a) throw new Error("Assessment not found.");
  const p = approvalProblem({ status: a.status, submittedBy: a.submitted_by, approver: u.id, mayAssess: !!mayAssess(u, a.system_id) });
  if (p) throw new Error(p);
  return a;
}

/** Approve a submitted assessment (someone other than the submitter): it becomes Completed and read-only. */
export function completeAssessment(u: User, id: number, note = "") {
  const a = forReview(u, id);
  // An assessment submitted under the two-person rule keeps it, even if the system's rule changes while it waits.
  run("UPDATE profile_assessments SET status = 'Completed', completed_by = ?, completed_at = datetime('now'), review_note = ?, review_rule = 'two-person' WHERE id = ?", u.id, note.trim().slice(0, 1000), id);
  logStep(id, u, "Approved", "two-person", note);
  audit(u, "Approved and completed profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { submitted_by: a.submitted_by } });
}

/** Return a submitted assessment to the assessors, with what to change. */
export function returnAssessment(u: User, id: number, note: string) {
  const a = forReview(u, id);
  if (!note.trim()) throw new Error("Say what needs changing before it is approved.");
  run("UPDATE profile_assessments SET status = 'In progress', review_note = ? WHERE id = ?", note.trim().slice(0, 1000), id);
  logStep(id, u, "Returned", "two-person", note);
  audit(u, "Returned profile assessment for changes", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { note: note.trim().slice(0, 300) } });
}

/** Assessments submitted for review that this user may approve (not their own submissions). */
export function assessmentsToReview(u: User) {
  return all<PAssessment & { submitted_by: number | null; submitted_at: string | null; submitter: string | null }>(`SELECT a.*, s.name system, p.title profile, p.edition, p.family, su.display_name submitter, NULL creator, NULL completer
    FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id LEFT JOIN systems s ON s.id = a.system_id LEFT JOIN users su ON su.id = a.submitted_by WHERE a.status = 'In review' AND s.disposed_at IS NULL ORDER BY a.submitted_at`)
    .filter((a) => a.submitted_by !== u.id && mayAssess(u, a.system_id));
}

/** Who may approve a submitted assessment: administrators and, for a system, its ISSMs and SCAs (unit roles too, as mayAssess counts them); never the submitter. */
function reviewersOf(a: { system_id: number | null; submitted_by: number | null }) {
  const ids = new Set(all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((x) => x.id));
  if (a.system_id) for (const r of all<{ user_id: number }>("SELECT DISTINCT r.user_id FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND r.role IN ('ISSM','SCA') AND u.active = 1", a.system_id)) ids.add(r.user_id);
  if (a.submitted_by) ids.delete(a.submitted_by);
  return [...ids];
}
const activeAdmins = () => all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((x) => x.id);

/** For the reminder digest: assessments waiting for review for a week or more, to the people who may approve them. */
export function reviewReminderRows(today = new Date().toISOString().slice(0, 10)) {
  return all<{ id: number; name: string; system_id: number | null; system: string | null; submitted_by: number | null; submitted_at: string | null }>(
    `SELECT a.id, a.name, a.system_id, s.name system, a.submitted_by, a.submitted_at FROM profile_assessments a LEFT JOIN systems s ON s.id = a.system_id
     WHERE a.status = 'In review' AND (a.system_id IS NULL OR s.disposed_at IS NULL)`)
    .flatMap((a) => { const w = reviewWait(a.submitted_at, today); return w ? [{ ...a, ...w, users: reviewersOf(a), admins: activeAdmins() }] : []; })
    .filter((a) => a.users.length > 0);
}

export function reopenAssessment(u: User, id: number, reason: string) {
  if (!u.is_admin) throw new Error("Only an administrator reopens a completed assessment.");
  const a = get<{ system_id: number | null; status: string }>("SELECT system_id, status FROM profile_assessments WHERE id = ?", id);
  if (!a) throw new Error("Assessment not found.");
  if (a.status !== "Completed") throw new Error("This assessment is not completed.");
  if (!reason.trim()) throw new Error("Say why the completed assessment is reopened.");
  run("UPDATE profile_assessments SET status = 'In progress', review_rule = NULL, reopen_note = ? WHERE id = ?", reason.trim().slice(0, 1000), id);
  logStep(id, u, "Reopened", null, reason);
  audit(u, "Reopened profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { reason: reason.trim().slice(0, 300) } });
}


/**
 * Delete an assessment started by mistake: only while no result has been recorded (still Planned), so no
 * assessment work is ever lost. Later assessments started from it keep their own results.
 */
export function deleteAssessment(u: User, id: number) {
  const a = loadForEdit(u, id);
  if (a.status !== "Planned" || get("SELECT 1 AS x FROM profile_results WHERE assessment_id = ? AND assessed_by IS NOT NULL", id)) throw new Error("Results are recorded in this assessment, so it stays. Complete it, or record why it was abandoned in its results.");
  const d = get<{ name: string; profile_id: number }>("SELECT name, profile_id FROM profile_assessments WHERE id = ?", id)!;
  run("DELETE FROM profile_assessments WHERE id = ?", id);
  audit(u, "Deleted profile assessment", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: d });
  return d.profile_id;
}

/* ---------- requirement owners ---------- */

/**
 * Assign requirements of an open assessment to someone, with an optional due date (or clear the owner). The owner
 * needs an active account and, for a system's assessment, a role on that system. Whoever may record results assigns.
 */
export function assignRequirements(u: User, id: number, refs: string[], ownerId: number | null, due: string, opts: { defer?: (send: () => void) => void } = {}) {
  const a = loadForEdit(u, id);
  const today = new Date().toISOString().slice(0, 10);
  const pr = assignmentProblem({ refs, due: due || null, today, periodEnd: null });
  if (pr) throw new Error(pr);
  if (ownerId) {
    if (!get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", ownerId)) throw new Error("The owner needs an active account.");
    if (a.system_id && !canView({ id: ownerId, is_admin: get<{ is_admin: number }>("SELECT is_admin FROM users WHERE id = ?", ownerId)!.is_admin } as User, a.system_id)) throw new Error("The owner needs a role on the system being assessed.");
  }
  let n = 0;
  tx(() => { for (const ref of [...new Set(refs)].slice(0, 2000)) n += Number(run("UPDATE profile_results SET owner_id = ?, due_date = ? WHERE assessment_id = ? AND req_ref = ?", ownerId, ownerId ? due || null : null, id, ref).changes); });
  if (!n) throw new Error("None of those requirements is in this assessment.");
  if (ownerId && ownerId !== u.id) {
    const x = get<{ name: string; title: string; edition: string; system: string | null }>("SELECT a.name, p.title, p.edition, s.name system FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id LEFT JOIN systems s ON s.id = a.system_id WHERE a.id = ?", id)!;
    // Inside a larger transaction the caller sends it once everything is saved, so a rolled-back import sends nothing.
    (opts.defer ?? ((send) => send()))(() => notifyUsers([ownerId], `Assessment requirements assigned to you: ${x.name}`, `${u.display_name} assigned you ${n} requirement(s) of ${x.title} ${x.edition} in the assessment "${x.name}" (${x.system ?? "organization-wide"})${due ? `, due ${due}` : ""}. Record their results, or ask the assessor.`, `/frameworks/profiles/assessments/${id}?show=Assigned+to+me`));
  }
  audit(u, ownerId ? "Assigned profile assessment requirements" : "Cleared profile assessment requirement owners", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { requirements: n, owner: ownerId, due: due || null } });
  return n;
}

export type MyRequirement = { assessment_id: number; assessment: string; profile: string; edition: string; system: string | null; req_ref: string; result: string; due_date: string | null; state: ReturnType<typeof assignmentState> };

/** Requirements assigned to this user in assessments still open, not yet assessed first. */
export function myRequirements(u: User): MyRequirement[] {
  const today = new Date().toISOString().slice(0, 10);
  return all<Omit<MyRequirement, "state"> & { system_id: number | null }>(`SELECT r.assessment_id, a.name assessment, p.title profile, p.edition, s.name system, a.system_id, r.req_ref, r.result, r.due_date
    FROM profile_results r JOIN profile_assessments a ON a.id = r.assessment_id JOIN profiles p ON p.id = a.profile_id LEFT JOIN systems s ON s.id = a.system_id
    WHERE r.owner_id = ? AND a.status <> 'Completed' ORDER BY r.result <> 'Not assessed', r.due_date IS NULL, r.due_date, a.id, r.rowid`, u.id)
    .filter((r) => visible(u, r)).map((r) => ({ ...r, state: assignmentState(r, today) }));
}

/** For the reminder digest: assigned, not yet assessed, late or due within 14 days, in open assessments. */
export function assignmentReminderRows() {
  const today = new Date().toISOString().slice(0, 10);
  return all<{ assessment_id: number; assessment: string; system_id: number | null; system: string | null; req_ref: string; result: string; due_date: string | null; owner_id: number }>(
    `SELECT r.assessment_id, a.name assessment, a.system_id, s.name system, r.req_ref, r.result, r.due_date, r.owner_id FROM profile_results r JOIN profile_assessments a ON a.id = r.assessment_id
     LEFT JOIN systems s ON s.id = a.system_id WHERE r.owner_id IS NOT NULL AND r.due_date IS NOT NULL AND r.result = 'Not assessed' AND a.status <> 'Completed' AND (a.system_id IS NULL OR s.disposed_at IS NULL)`)
    .map((r) => ({ ...r, state: assignmentState(r, today) })).filter((r) => r.state === "Late" || r.state === "Due soon");
}

/* ---------- POA&M items for shortfalls ---------- */

/** Who raises POA&M items from a system's assessment: an administrator, or the system's ISSM, ISSO or SCA. */
const mayRaise = (u: User, systemId: number) => u.is_admin || hasRole(u, systemId, ["ISSM", "ISSO", "SCA"]);

/**
 * Raise a POA&M item for each not-satisfied or partially satisfied requirement with no live item, linked both ways.
 * Only for an assessment of a system. A completed assessment can still raise items: the shortfall stands.
 */
export function raiseProfilePoams(u: User, id: number) {
  const a = assessmentById(u, id);
  if (!a) throw new Error("Assessment not found.");
  if (!a.system_id) throw new Error("POA&M items belong to a system; this is an organization assessment.");
  if (!mayRaise(u, a.system_id)) throw new Error("Only an administrator, or the system's ISSM, ISSO or SCA, raises POA&M items.");
  const titles = new Map(profileReqs(a.profile_id).map((r) => [r.ref, r.title]));
  const rows = all<{ req_ref: string; result: string; note: string; due_date: string | null; owner_id: number | null; poam_id: number | null }>("SELECT req_ref, result, note, due_date, owner_id, poam_id FROM profile_results WHERE assessment_id = ? AND result IN ('Not satisfied','Partially satisfied')", id);
  let made = 0, live = 0;
  tx(() => { for (const r of rows) {
    if (r.poam_id && get("SELECT 1 AS x FROM poam_items WHERE id = ? AND status IN ('Open','Ongoing','Risk Accepted')", r.poam_id)) { live++; continue; }
    // The same requirement short in another assessment of this system against the profile (any edition) may already have
    // an item open: link it rather than raise a duplicate.
    const open = get<{ id: number }>(`SELECT p.id FROM profile_results x JOIN profile_assessments o ON o.id = x.assessment_id JOIN profiles pf ON pf.id = o.profile_id JOIN poam_items p ON p.id = x.poam_id
      WHERE o.system_id = ? AND o.id <> ? AND pf.family = (SELECT family FROM profiles WHERE id = ?) AND x.req_ref = ? AND p.system_id = ? AND p.status IN ('Open','Ongoing','Risk Accepted')
      ORDER BY p.id DESC LIMIT 1`, a.system_id, id, a.profile_id, r.req_ref, a.system_id);
    if (open) { run("UPDATE profile_results SET poam_id = ? WHERE assessment_id = ? AND req_ref = ?", open.id, id, r.req_ref); live++; continue; }
    const p = profilePoamFields({ profile: a.profile, edition: a.edition, ref: r.req_ref, title: titles.get(r.req_ref) ?? "", result: r.result, note: r.note, due_date: r.due_date, assessment: a.name });
    const pid = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion, owner_id) VALUES (?,?,?,?,?,?,?,?,?)",
      a.system_id, null, p.weakness, p.description, p.source, p.severity, "Open", p.scheduled_completion, r.owner_id).lastInsertRowid);
    run("UPDATE profile_results SET poam_id = ? WHERE assessment_id = ? AND req_ref = ?", pid, id, r.req_ref);
    made++;
  } });
  audit(u, "Raised POA&M items from a profile assessment", { system: a.system_id, entity: "profile_assessment", id, details: { created: made, already_open: live } });
  return { made, live };
}

/** The linked POA&M item of each requirement, with its current status. */
export const linkedPoams = (id: number) => new Map(all<{ req_ref: string; poam_id: number; status: string }>(
  "SELECT r.req_ref, p.id poam_id, p.status FROM profile_results r JOIN poam_items p ON p.id = r.poam_id WHERE r.assessment_id = ?", id).map((x) => [x.req_ref, x]));

/** Open assessments the user can see, newest first, with readiness and shortfalls lacking an open POA&M item. */
export function openAssessmentsFor(u: User) {
  return all<PAssessment>(`${SELECT} WHERE a.status <> 'Completed' ORDER BY a.id DESC`).filter((a) => visible(u, a)).map((a) => {
    const sc = scoreOf(a);
    const unraised = a.system_id ? get<{ n: number }>(`SELECT COUNT(*) n FROM profile_results r LEFT JOIN poam_items p ON p.id = r.poam_id
      WHERE r.assessment_id = ? AND r.result IN ('Not satisfied','Partially satisfied') AND (p.id IS NULL OR p.status NOT IN ('Open','Ongoing','Risk Accepted'))`, a.id)!.n : 0;
    return { a, sc, unraised };
  });
}

/* ---------- the review rule, per system ---------- */

const unitRules = () => all<{ id: number; parent_id: number | null; name: string; profile_review_rule: string | null }>("SELECT id, parent_id, name, profile_review_rule FROM org_units");

/**
 * The completion rule that holds, and where it is set: a system's own choice, else its nearest business unit's (up the
 * tree), else the organization's. Organization-wide assessments follow the organization's. Unset everywhere: two-person.
 */
export function reviewRuleInfo(systemId: number | null, unitId?: number | null): { rule: ReviewRule; from: string; own: boolean } {
  const org = { rule: ruleOf(getSetting("profile_review_rule")), from: "the organization", own: !systemId && !unitId };
  let start = unitId ?? null;
  if (systemId) {
    const s = get<{ profile_review_rule: string | null; org_unit_id: number | null }>("SELECT profile_review_rule, org_unit_id FROM systems WHERE id = ?", systemId);
    if (s?.profile_review_rule) return { rule: ruleOf(s.profile_review_rule), from: "this system", own: true };
    start = s?.org_unit_id ?? null;
  }
  const us = unitRules(), by = new Map(us.map((x) => [x.id, x]));
  for (const c of unitChain(start, us)) { const r = by.get(c.id)?.profile_review_rule; if (r) return { rule: ruleOf(r), from: c.id === unitId ? "this business unit" : c.name, own: c.id === unitId }; }
  return { ...org, own: org.own };
}
export const reviewRule = (systemId: number | null): ReviewRule => reviewRuleInfo(systemId).rule;

/** Who sets it: an administrator anywhere; for a system, also its ISSM; for a business unit, an ISSM named on it or a unit above it. */
export function maySetRule(u: User, systemId: number | null, unitId: number | null = null) {
  if (u.is_admin) return true;
  if (systemId) return hasRole(u, systemId, ["ISSM"]);
  if (unitId) { const chain = new Set(unitChain(unitId, unitRules()).map((x) => x.id)); return all<{ org_unit_id: number }>("SELECT org_unit_id FROM org_roles WHERE user_id = ? AND role = 'ISSM'", u.id).some((r) => chain.has(r.org_unit_id)); }
  return false;
}

/** Set the rule for a system, a business unit or the organization. "inherit" clears a system's or unit's own choice. */
export function setReviewRule(u: User, systemId: number | null, rule: string, unitId: number | null = null) {
  if (systemId && unitId) throw new Error("Choose one scope: a system or a business unit.");
  if (!maySetRule(u, systemId, unitId)) throw new Error(systemId ? "Only an administrator, or the system's ISSM, sets its review rule." : unitId ? "Only an administrator, or an ISSM of this business unit or one above it, sets its review rule." : "Only an administrator sets the rule for organization-wide assessments.");
  const inherit = rule === "inherit" && (!!systemId || !!unitId);
  const r = inherit ? null : REVIEW_RULES.find((x) => x === rule) ?? null;
  if (!inherit && !r) throw new Error(systemId || unitId ? "Choose two-person, single-person, or follow the rule above." : "Choose two-person or single-person.");
  const before = reviewRuleInfo(systemId, unitId);
  if (systemId) { if (!run("UPDATE systems SET profile_review_rule = ? WHERE id = ?", r, systemId).changes) throw new Error("System not found."); }
  else if (unitId) { if (!run("UPDATE org_units SET profile_review_rule = ? WHERE id = ?", r, unitId).changes) throw new Error("Business unit not found."); }
  else setSetting("profile_review_rule", r!);
  audit(u, "Set the framework assessment review rule", { system: systemId ?? undefined, details: { rule: r ?? "inherit", unit_id: unitId ?? undefined, previously: before.own ? before.rule : `inherited (${before.rule})` } });
}

export type RuleRow = { system_id: number | null; unit_id: number | null; scope: string; kind: "Organization" | "Business unit" | "System"; rule: ReviewRule; from: string; own: boolean; editable: boolean };

/** The organization, every business unit, and the systems the user may see: the rule in force, where it comes from, and whether the user may change it. */
export function reviewRules(u: User): RuleRow[] {
  const org = reviewRuleInfo(null);
  const unitRows = unitRules().sort((a, b) => a.name.localeCompare(b.name)).map((x) => { const i = reviewRuleInfo(null, x.id); return { system_id: null, unit_id: x.id, scope: x.name, kind: "Business unit" as const, ...i, editable: maySetRule(u, null, x.id) }; });
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => canView(u, s.id))
    .map((s) => { const i = reviewRuleInfo(s.id); return { system_id: s.id as number | null, unit_id: null, scope: s.name, kind: "System" as const, ...i, editable: maySetRule(u, s.id) }; });
  return [{ system_id: null, unit_id: null, scope: "Organization-wide assessments", kind: "Organization", ...org, own: true, editable: maySetRule(u, null) }, ...unitRows, ...systems];
}

/* ---------- results from a sheet ---------- */

/**
 * Apply results edited offline in the assessment's results CSV (or an Excel copy). Same rules as recording one by
 * one; every row is checked first and nothing is applied if any row has a problem. `checkOnly` reports without
 * applying. An evidence reference shown with its artifact ("artifact · reference") keeps the artifact.
 */
export function importResults(u: User, id: number, rows: string[][], checkOnly: boolean): string {
  loadForEdit(u, id);
  const cur = resultsOf(id);
  const shown = (r: PResultRow) => [r.artifact, r.evidence_ref].filter(Boolean).join(" · ");
  const current = new Map(cur.map((r) => [r.req_ref, { result: r.result, implementation: r.implementation, evidence: r.evidence, evidence_ref: shown(r), evidence_on: r.evidence_on ?? "", remediation: r.remediation, justification: r.justification, note: r.note }]));
  const today = new Date().toISOString().slice(0, 10);
  const { changes, errors: e1, unchanged, unknown } = resultSheetChanges(rows, current, cellDate, today);
  // Owners: whoever may own work here (a role on the system; anyone active for an organization assessment).
  const sysId = get<{ system_id: number | null }>("SELECT system_id FROM profile_assessments WHERE id = ?", id)!.system_id;
  const people = all<{ id: number; name: string; username: string }>(sysId
    ? "SELECT DISTINCT u.id, u.display_name name, u.username FROM users u WHERE u.active = 1 AND (u.is_admin = 1 OR u.id IN (SELECT user_id FROM effective_roles WHERE system_id = ?))"
    : "SELECT id, display_name name, username FROM users WHERE active = 1", ...(sysId ? [sysId] : []));
  const own = ownerSheetChanges(rows, new Map(cur.map((r) => [r.req_ref, { owner_id: r.owner_id, due_date: r.due_date }])), people, cellDate, today);
  const errors = [...e1, ...own.errors];
  const tail = `${unchanged} with unchanged results${unknown.length ? `; ${unknown.length} requirement(s) not in this assessment skipped (${unknown.slice(0, 5).join(", ")})` : ""}`;
  if (errors.length) throw new Error(`Nothing was applied. ${errors.length} problem(s): ${errors.slice(0, 8).join(" ")}${errors.length > 8 ? " …" : ""}`);
  const ownMsg = own.changes.length ? `, ${own.changes.length} owner or due date change(s)` : "";
  if (checkOnly) return `Check only: ${changes.length} result change(s)${ownMsg} would be applied; ${tail}.`;
  if (!changes.length && !own.changes.length) return `No changes: ${tail}.`;
  const byRef = new Map(cur.map((r) => [r.req_ref, r])), notices: (() => void)[] = [];
  tx(() => { for (const c of changes) {
    const was = byRef.get(c.ref)!, art = was.artifact;
    let ref = c.values.evidence_ref;
    if (art && ref === art) ref = ""; else if (art && ref.startsWith(`${art} · `)) ref = ref.slice(art.length + 3);
    saveResult(u, id, c.ref, { ...c.values, evidence_ref: ref, artifact_id: was.artifact_id });
  }
  // Owners, grouped so each person is assigned (and told) once per due date.
  const groups = new Map<string, string[]>();
  for (const c of own.changes) { const k = `${c.owner_id ?? ""}|${c.due_date ?? ""}`; groups.set(k, [...(groups.get(k) ?? []), c.ref]); }
  for (const [k, refs] of groups) { const [o, d] = k.split("|"); assignRequirements(u, id, refs, o ? Number(o) : null, d, { defer: (send) => notices.push(send) }); }
  });
  for (const send of notices) send();
  audit(u, "Imported profile assessment results", { entity: "profile_assessment", id, details: { changed: changes.length, owners: own.changes.length, unchanged, skipped: unknown.length } });
  return `Applied ${changes.length} result change(s)${ownMsg}; ${tail}.`;
}

/* ---------- accepted evidence requests as a requirement's evidence ---------- */

/**
 * Record an accepted evidence request as the evidence of the requirement it was raised for: evidence Reviewed (an SCA
 * accepted it), the reference "Evidence request #N", collected on the day it was answered, and its first file as the
 * artifact. The result itself is left as it is: the assessor still decides it.
 */
export function useRequestEvidence(u: User, id: number, requestId: number) {
  const a = loadForEdit(u, id);
  const r = get<{ id: number; system_id: number; status: string; profile_assessment_id: number | null; profile_req_ref: string | null; responded_at: string | null }>(
    "SELECT id, system_id, status, profile_assessment_id, profile_req_ref, responded_at FROM evidence_requests WHERE id = ?", requestId);
  if (!r || r.profile_assessment_id !== id || !r.profile_req_ref || r.system_id !== a.system_id) throw new Error("That evidence request was not raised for this assessment.");
  if (r.status !== "Accepted") throw new Error("Only accepted evidence is used: this request is " + r.status.toLowerCase() + ".");
  const cur = resultsOf(id).find((x) => x.req_ref === r.profile_req_ref);
  if (!cur) throw new Error("That requirement is not in this assessment.");
  const file = get<{ id: number }>("SELECT id FROM artifacts WHERE evidence_request_id = ? AND superseded_at IS NULL ORDER BY id LIMIT 1", r.id);
  const ref = `Evidence request #${r.id}`;
  saveResult(u, id, r.profile_req_ref, { result: cur.result, implementation: cur.implementation, evidence: "Reviewed",
    evidence_ref: cur.evidence_ref && !cur.evidence_ref.includes(ref) ? `${cur.evidence_ref}; ${ref}`.slice(0, 500) : ref,
    evidence_on: (r.responded_at ?? "").slice(0, 10), artifact_id: file?.id ?? cur.artifact_id, remediation: cur.remediation, justification: cur.justification, note: cur.note });
  return r.profile_req_ref;
}

/* ---------- results inherited from the organization-wide assessment ---------- */

/**
 * The organization-wide assessment a system's assessment can inherit from: the latest of the same profile edition
 * (an identifier can mean something else in another edition), completed first. Organization assessments are visible to everyone signed in.
 */
export function orgSource(a: { system_id: number | null; profile_id: number }) {
  if (!a.system_id) return null;
  const x = get<{ id: number; name: string; status: string; edition: string; profile_id: number }>(`SELECT a.id, a.name, a.status, p.edition, a.profile_id FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id
    WHERE a.profile_id = ? AND a.system_id IS NULL ORDER BY a.status = 'Completed' DESC, COALESCE(a.completed_at, a.created_at) DESC, a.id DESC LIMIT 1`, a.profile_id);
  if (!x) return null;
  return { ...x, results: new Map(resultsOf(x.id).filter((r) => r.result !== "Not assessed").map((r) => [r.req_ref, r])) };
}

/**
 * Inherit organization-wide results (common controls) for requirements of a system's assessment: each takes the
 * organization's result, evidence status and justification, with a note and evidence reference naming the source.
 * Only requirements the organization assessed, under the same identifier; an assessor chooses which.
 */
export function inheritResults(u: User, id: number, refs: string[]) {
  const a = loadForEdit(u, id);
  const me = get<{ profile_id: number }>("SELECT profile_id FROM profile_assessments WHERE id = ?", id)!;
  const src = orgSource({ system_id: a.system_id, profile_id: me.profile_id });
  if (!src) throw new Error(a.system_id ? "There is no organization-wide assessment of this profile edition to inherit from." : "An organization-wide assessment inherits from nothing.");
  const want = [...new Set(refs)].slice(0, 2000);
  if (!want.length) throw new Error("Choose at least one requirement.");
  const mine = new Map(resultsOf(id).map((r) => [r.req_ref, r]));
  let n = 0; const skipped: string[] = [], kept: string[] = [];
  tx(() => { for (const ref of want) {
    const o = src.results.get(ref), cur = mine.get(ref);
    if (!o || !cur) { skipped.push(ref); continue; }
    if (cur.result !== "Not assessed") { kept.push(ref); continue; }
    const note = `Inherited from the organization-wide assessment "${src.name}" (#${src.id}, ${src.status.toLowerCase()})${o.note ? `: ${o.note}` : "."}`.slice(0, 4000);
    saveResult(u, id, ref, { result: o.result, implementation: o.implementation, evidence: o.evidence, evidence_ref: `Organization assessment #${src.id}${o.evidence_ref ? `: ${o.evidence_ref}` : ""}`.slice(0, 500),
      evidence_on: o.evidence_on ?? "", artifact_id: cur.artifact_id, remediation: o.remediation, justification: o.justification, note });
    n++;
  } });
  if (!n) throw new Error(kept.length && !skipped.length ? "Those requirements already have results here; inheriting never replaces a recorded result." : "The organization-wide assessment has no recorded result for those requirements.");
  audit(u, "Inherited organization-wide results", { system: a.system_id ?? undefined, entity: "profile_assessment", id, details: { from: src.id, inherited: n, skipped: skipped.length, kept: kept.length } });
  return `Inherited ${n} result(s) from "${src.name}".${skipped.length ? ` ${skipped.length} had no organization result and were left as they are.` : ""}${kept.length ? ` ${kept.length} already had a result here, which was kept.` : ""}`;
}

/** Request evidence for several requirements at once, one request each, from one person. */
export function requestEvidenceFor(u: User, id: number, refs: string[], x: { assignee_id: number; title: string; due_date: string | null }) {
  const a = get<{ system_id: number | null; status: string }>("SELECT system_id, status FROM profile_assessments WHERE id = ?", id);
  if (!a) throw new Error("Assessment not found.");
  if (!a.system_id) throw new Error("Evidence requests belong to a system; this is an organization-wide assessment.");
  if (a.status === "Completed") throw new Error("This assessment is completed.");
  const want = [...new Set(refs)].slice(0, 200);
  if (!want.length) throw new Error("Choose at least one requirement.");
  if (!x.title.trim()) throw new Error("Say what evidence is needed.");
  if (x.due_date && !isDate(x.due_date)) throw new Error("Due: enter a date.");
  const ids: number[] = [];
  tx(() => { for (const ref of want) ids.push(createEvidenceRequest(u, a.system_id!, { title: `${ref}: ${x.title.trim()}`.slice(0, 300), detail: "", assessment_id: null, control_id: null, assignee_id: x.assignee_id, due_date: x.due_date, profile: { assessment_id: id, req_ref: ref } })); });
  return ids;
}

/* ---------- one assessment across several systems ---------- */

/**
 * Start the same assessment for several systems: one assessment each, named from the pattern ("{system}" is replaced
 * by the system's name). Each is an ordinary start, with the same checks (who may assess, applicability), so a system
 * can be refused while the others start; the reasons are returned. With `carryLatest`, each starts from that
 * system's latest completed assessment of the same profile family, if it has one.
 */
export function createForSystems(u: User, x: { profile_id: number; name: string; type: string; as_of: string; period_start: string; period_end: string; assessor: string; formal_ref: string }, systemIds: number[], carryLatest: boolean) {
  const ids = [...new Set(systemIds.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  if (!ids.length) throw new Error("Choose at least one system.");
  if (!x.name.trim()) throw new Error("Name the assessments.");
  const p = profile(x.profile_id);
  if (!p) throw new Error("Profile not found.");
  const made: { system_id: number; id: number; carried: boolean }[] = [], refused: { system: string; why: string }[] = [];
  for (const sid of ids) {
    const sys = get<{ name: string }>("SELECT name FROM systems WHERE id = ? AND disposed_at IS NULL", sid);
    if (!sys) { refused.push({ system: `#${sid}`, why: "System not found." }); continue; }
    const name = x.name.includes("{system}") ? x.name.replaceAll("{system}", sys.name) : `${x.name} (${sys.name})`;
    const carry = carryLatest ? get<{ id: number }>("SELECT a.id FROM profile_assessments a JOIN profiles q ON q.id = a.profile_id WHERE q.family = ? AND a.system_id = ? AND a.status = 'Completed' ORDER BY a.completed_at DESC, a.id DESC LIMIT 1", p.family, sid)?.id ?? null : null;
    try { const r = createAssessment(u, { ...x, profile_id: p.id, system_id: sid, name, carry_from: carry }); made.push({ system_id: sid, id: r.id, carried: !!carry }); }
    catch (e) { refused.push({ system: sys.name, why: e instanceof Error ? e.message : String(e) }); }
  }
  return { made, refused };
}

/**
 * Record one result for several requirements (for example, a group judged not applicable with the same
 * justification). Implementation, evidence and remediation stay as recorded; the note or justification given replaces
 * each one's. Same rules as one by one; all or nothing.
 */
export function setResults(u: User, id: number, refs: string[], x: { result: string; note: string; justification: string }) {
  loadForEdit(u, id);
  const want = [...new Set(refs)].slice(0, 2000);
  if (!want.length) throw new Error("Choose at least one requirement.");
  const cur = new Map(resultsOf(id).map((r) => [r.req_ref, r]));
  const missing = want.filter((r) => !cur.has(r));
  if (missing.length) throw new Error(`Not in this assessment: ${missing.slice(0, 5).join(", ")}.`);
  tx(() => { for (const ref of want) { const c = cur.get(ref)!;
    saveResult(u, id, ref, { result: x.result, implementation: c.implementation, evidence: c.evidence, evidence_ref: c.evidence_ref, evidence_on: c.evidence_on ?? "", artifact_id: c.artifact_id, remediation: c.remediation,
      justification: x.result === "Not applicable" ? x.justification : c.justification, note: x.note.trim() ? x.note : c.note });
  } });
  return want.length;
}

/** Open assessments whose period ended more than `graceDays` ago: for the reminder digest. */
export function pastPeriodRows(today = new Date().toISOString().slice(0, 10), graceDays = 14) {
  const cut = new Date(Date.parse(`${today}T00:00:00Z`) - graceDays * 86400000).toISOString().slice(0, 10);
  return all<{ id: number; name: string; system_id: number | null; system: string | null; status: string; period_end: string }>(`SELECT a.id, a.name, a.system_id, s.name system, a.status, a.period_end FROM profile_assessments a LEFT JOIN systems s ON s.id = a.system_id
    WHERE a.status IN ('Planned','In progress') AND a.period_end IS NOT NULL AND a.period_end < ? AND (a.system_id IS NULL OR s.disposed_at IS NULL)`, cut);
}
