import "server-only";
import { isDate } from "./accred-core";
import { all, get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { audit, hasRole, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { bareId, withRev } from "./rev";
import { addMonths } from "./reviews-core";
import { isDate } from "./accred-core";
import { functionProblem, functionOutcome, overall, planGaps, reviewOutcomeFor, cpSummary, cpOrder, TEST_KINDS, type Func, type Outcome, type Profile } from "./contingency-core";
export * from "./contingency-core";

export const CP_ROLES = [...EDITOR_ROLES] as const;
const assertCan = (u: User, systemId: number) => { if (!hasRole(u, systemId, [...CP_ROLES])) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to edit contingency planning."); };

export type ProfileRow = Profile & { plan_version: string; telecom: string; notes: string; updated_at: string; plan_title: string | null };
export type FuncRow = Func & { dependencies: string; procedure: string };
export type TestRow = { id: number; test_date: string; kind: string; scenario: string; participants: string; result: string | null; findings: string; outcomes: string; artifact_id: number | null; artifact_title: string | null; review_event_id: number | null; poam_ids: string; recorded_by_name: string | null };

export const profile = (systemId: number) => systemRows<ProfileRow>("cpProfileRow", systemId, "p.system_id", (where) =>
  `SELECT p.*, a.title AS plan_title FROM contingency_profiles p LEFT JOIN artifacts a ON a.id = p.plan_artifact_id WHERE ${where}`)[0] ?? null;
export const functions = (systemId: number) => all<FuncRow>("SELECT * FROM contingency_functions WHERE system_id = ? ORDER BY priority, name", systemId);
export const tests = (systemId: number) => all<TestRow>("SELECT t.*, a.title AS artifact_title, u.display_name AS recorded_by_name FROM contingency_tests t LEFT JOIN artifacts a ON a.id = t.artifact_id LEFT JOIN users u ON u.id = t.recorded_by WHERE t.system_id = ? ORDER BY t.test_date DESC, t.id DESC", systemId);

/** The selected controls planGaps asks about, in both revisions' IDs: ConMon runs gaps for every system, so only these are read. */
const GAP_IDS = ["cp-6", "cp-7", "cp-9"].flatMap((c) => [withRev("rev5", c), withRev("rev4", c)]);

export function gaps(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const selected = new Set(all<{ control_id: string }>(`SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1 AND control_id IN (${GAP_IDS.map(() => "?").join(",")})`, systemId, ...GAP_IDS).map((r) => bareId(r.control_id)));
  const last = get<{ d: string | null }>("SELECT MAX(test_date) AS d FROM contingency_tests WHERE system_id = ? AND kind <> 'Backup restoration test'", systemId)?.d ?? null;
  return planGaps(profile(systemId), functions(systemId), selected, last, today);
}

/**
 * Every live system the user can see, with when its contingency plan is next due a test (CP-4) and its plan gaps, as
 * gaps() gives them, in five queries rather than five per system.
 */
export function contingencyAcross(u: User, today = new Date().toISOString().slice(0, 10)) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const sumOf = contingencySummaries(today);
  return systems.map((s) => ({ s, sum: sumOf(s.id) })).sort((a, b) => cpOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

/** Every system's contingency summary, read in four queries: a lookup by system id (for the org page and the reminders). */
export function contingencySummaries(today = new Date().toISOString().slice(0, 10)) {
  const profiles = new Map(all<Profile & { system_id: number }>("SELECT system_id, alt_storage, alt_processing, backup_frequency, backup_location, plan_artifact_id, plan_approved_on FROM contingency_profiles").map((p) => [p.system_id, p]));
  const funcs = new Map<number, Func[]>();
  for (const f of all<Func & { system_id: number }>("SELECT system_id, id, name, priority, mtd_hours, rto_hours, rpo_hours FROM contingency_functions ORDER BY priority, name")) { const xs = funcs.get(f.system_id) ?? []; xs.push(f); funcs.set(f.system_id, xs); }
  const last = new Map<number, { test_date: string; kind: string; result: string | null }>();
  for (const t of all<{ system_id: number; test_date: string; kind: string; result: string | null }>("SELECT system_id, test_date, kind, result FROM contingency_tests WHERE kind <> 'Backup restoration test' ORDER BY test_date DESC, id DESC"))
    if (!last.has(t.system_id)) last.set(t.system_id, t);
  const selected = new Map<number, Set<string>>();
  for (const r of all<{ system_id: number; control_id: string }>(`SELECT system_id, control_id FROM system_controls WHERE included = 1 AND control_id IN (${GAP_IDS.map(() => "?").join(",")})`, ...GAP_IDS)) {
    const s = selected.get(r.system_id) ?? new Set<string>(); s.add(bareId(r.control_id)); selected.set(r.system_id, s);
  }
  return (systemId: number) => {
    const p = profiles.get(systemId) ?? null, fs = funcs.get(systemId) ?? [], t = last.get(systemId) ?? null;
    return cpSummary(p, fs, t, planGaps(p, fs, selected.get(systemId) ?? new Set(), t?.test_date ?? null, today), today);
  };
}

export function saveProfile(u: User, systemId: number, p: { plan_artifact_id: number | null; plan_version: string; plan_approved_on: string | null; alt_storage: string; alt_processing: string; telecom: string; backup_frequency: string; backup_location: string; notes: string }) {
  assertCan(u, systemId);
  if (p.plan_artifact_id && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", p.plan_artifact_id, systemId)) throw new Error("Choose a plan document from this system's artifacts.");
  run(`INSERT INTO contingency_profiles(system_id, plan_artifact_id, plan_version, plan_approved_on, alt_storage, alt_processing, telecom, backup_frequency, backup_location, notes, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
       ON CONFLICT(system_id) DO UPDATE SET plan_artifact_id = excluded.plan_artifact_id, plan_version = excluded.plan_version, plan_approved_on = excluded.plan_approved_on, alt_storage = excluded.alt_storage,
         alt_processing = excluded.alt_processing, telecom = excluded.telecom, backup_frequency = excluded.backup_frequency, backup_location = excluded.backup_location, notes = excluded.notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    systemId, p.plan_artifact_id, p.plan_version, p.plan_approved_on, p.alt_storage, p.alt_processing, p.telecom, p.backup_frequency, p.backup_location, p.notes, u.id);
  audit(u, "Updated contingency plan record", { system: systemId, entity: "contingency" });
}

export function saveFunction(u: User, systemId: number, id: number, f: Omit<FuncRow, "id">) {
  assertCan(u, systemId);
  const p = functionProblem(f);
  if (p) throw new Error(p);
  if (id) {
    if (!get("SELECT 1 AS x FROM contingency_functions WHERE id = ? AND system_id = ?", id, systemId)) throw new Error("Function not found.");
    run("UPDATE contingency_functions SET name = ?, priority = ?, mtd_hours = ?, rto_hours = ?, rpo_hours = ?, dependencies = ?, procedure = ? WHERE id = ?", f.name.trim(), f.priority, f.mtd_hours, f.rto_hours, f.rpo_hours, f.dependencies, f.procedure, id);
  } else id = Number(run("INSERT INTO contingency_functions(system_id, name, priority, mtd_hours, rto_hours, rpo_hours, dependencies, procedure) VALUES (?,?,?,?,?,?,?,?)", systemId, f.name.trim(), f.priority, f.mtd_hours, f.rto_hours, f.rpo_hours, f.dependencies, f.procedure).lastInsertRowid);
  audit(u, "Saved contingency function", { system: systemId, entity: "contingency_function", id, details: { name: f.name, mtd: f.mtd_hours, rto: f.rto_hours, rpo: f.rpo_hours } });
}

export function deleteFunction(u: User, systemId: number, id: number) {
  assertCan(u, systemId);
  const f = get<{ name: string }>("SELECT name FROM contingency_functions WHERE id = ? AND system_id = ?", id, systemId);
  if (!f) throw new Error("Function not found.");
  run("DELETE FROM contingency_functions WHERE id = ?", id);
  audit(u, "Deleted contingency function", { system: systemId, entity: "contingency_function", id, details: { name: f.name } });
}

export type TestInput = { test_date: string; kind: string; scenario: string; participants: string; findings: string; artifact_id: number | null; measured: Map<number, { recovery: number | null; loss: number | null }>; makePoams: boolean };

/**
 * Record a test or exercise (CP-4). Each function's measured recovery is compared with its RTO and RPO. Missed objectives can
 * open POA&M items, and the test is also recorded against the system's CP-4 (or, for a backup restoration test, CP-9(1))
 * recurring review, so the cadence is tracked in one place.
 */
export function recordTest(u: User, systemId: number, rev: string, t: TestInput) {
  assertCan(u, systemId);
  if (!(TEST_KINDS as readonly string[]).includes(t.kind)) throw new Error("Choose the kind of test.");
  if (!isDate(t.test_date)) throw new Error("Enter the test date.");
  if (t.test_date > new Date().toISOString().slice(0, 10)) throw new Error("The test date cannot be in the future.");
  if (!t.scenario.trim()) throw new Error("Describe the scenario that was tested.");
  if (t.artifact_id && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", t.artifact_id, systemId)) t.artifact_id = null;
  const funcs = functions(systemId);
  const outcomes: (Outcome & { name: string })[] = funcs.filter((f) => t.measured.has(f.id)).map((f) => ({ ...functionOutcome(f, t.measured.get(f.id)!.recovery, t.measured.get(f.id)!.loss), name: f.name }));
  const result = overall(outcomes);
  if (result && result !== "Met" && !t.findings.trim()) throw new Error("Describe the findings: some recovery objectives were not met.");
  const reviewKey = t.kind === "Backup restoration test" ? "cp-9.1" : "cp-4";
  const review = get<{ id: number; title: string; last_done: string | null }>("SELECT id, title, last_done FROM recurring_reviews WHERE system_id = ? AND active = 1 AND control_id = ? ORDER BY id LIMIT 1", systemId, reviewKey);
  const res = tx(() => {
    const poams: number[] = [];
    if (t.makePoams) for (const o of outcomes.filter((x) => x.met === false))
      poams.push(Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, scheduled_completion) VALUES (?,?,?,?,?,?,?)",
        systemId, withRev(rev, "cp-4"), `Contingency test ${t.test_date}: ${o.name} missed its recovery objective`.slice(0, 300), `${t.kind}: ${o.why}.\n${t.findings}`.trim(), "Contingency Plan Test", "Moderate", addMonths(t.test_date, 3)).lastInsertRowid));
    let ev: number | null = null;
    if (review) {
      const outcome = reviewOutcomeFor(result);
      ev = Number(run("INSERT INTO review_events(review_id, done_on, outcome, summary, artifact_id, poam_id, recorded_by) VALUES (?,?,?,?,?,?,?)",
        review.id, t.test_date, outcome, `${t.kind}: ${t.scenario}${result ? ` Result: ${result}.` : ""}${t.findings ? ` ${t.findings}` : ""}`.slice(0, 4000), t.artifact_id, poams[0] ?? null, u.id).lastInsertRowid);
      if (!review.last_done || t.test_date > review.last_done) run("UPDATE recurring_reviews SET last_done = ? WHERE id = ?", t.test_date, review.id);
    }
    const id = Number(run("INSERT INTO contingency_tests(system_id, test_date, kind, scenario, participants, result, findings, outcomes, artifact_id, review_event_id, poam_ids, recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      systemId, t.test_date, t.kind, t.scenario.trim(), t.participants.trim(), result, t.findings.trim(), JSON.stringify(outcomes), t.artifact_id, ev, JSON.stringify(poams), u.id).lastInsertRowid);
    return { id, poams, review: review?.title ?? null };
  });
  audit(u, "Recorded contingency plan test", { system: systemId, entity: "contingency_test", id: res.id, details: { kind: t.kind, date: t.test_date, result, poams: res.poams, review: res.review } });
  return { ...res, result };
}
