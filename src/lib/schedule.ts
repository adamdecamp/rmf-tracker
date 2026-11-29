import "server-only";
import { all, get, run, tx } from "./db";
import { audit, assertRole, type User } from "./auth";
import { getSystem } from "./systems";
import { STANDARD, detect, generate, stateOf, forecast, scheduleFlags, planProblem, addDays, type Event, type Milestone } from "./schedule-core";
export * from "./schedule-core";

export type Row = Milestone & { id: number; notes: string; sort: number; custom: boolean };
const today = () => new Date().toISOString().slice(0, 10);

/** Dates the app already knows: approvals, completed assessments, package submissions and decisions. */
export function events(systemId: number): Event[] {
  const out: Event[] = [];
  for (const w of all<{ kind: string; closed_at: string | null; submitted_at: string; status: string }>("SELECT kind, status, closed_at, submitted_at FROM workflows WHERE system_id = ?", systemId)) {
    if (w.kind === "authorization") out.push({ kind: "package", date: w.submitted_at });
    else if (w.status === "Approved" && w.closed_at && ["categorization", "ssp", "sap"].includes(w.kind)) out.push({ kind: w.kind as Event["kind"], date: w.closed_at });
  }
  for (const a of all<{ end_date: string | null }>("SELECT end_date FROM assessments WHERE system_id = ? AND status = 'Complete' AND end_date IS NOT NULL", systemId)) out.push({ kind: "assessment", date: a.end_date! });
  for (const d of all<{ decision_date: string }>("SELECT decision_date FROM authorizations WHERE system_id = ?", systemId)) out.push({ kind: "decision", date: d.decision_date });
  return out;
}

export const cycleStart = (systemId: number) => get<{ cycle_start: string | null }>("SELECT cycle_start FROM schedules WHERE system_id = ?", systemId)?.cycle_start ?? null;

export function milestones(systemId: number): Row[] {
  const ev = events(systemId), start = cycleStart(systemId);
  return all<Omit<Row, "detected" | "custom"> & { custom: number }>("SELECT id, key, title, planned, baseline, actual, notes, sort, key LIKE 'custom-%' AS custom FROM schedule_milestones WHERE system_id = ? ORDER BY COALESCE(planned, actual, baseline, '9999'), sort, id", systemId)
    .map((r) => ({ ...r, custom: !!r.custom, detected: detect(r.key, ev, start) }));
}

export function schedulePicture(systemId: number) {
  const s = getSystem(systemId);
  const ms = milestones(systemId), day = today();
  // A new cycle starts the day after the last authorization decision, so that decision's records don't count again.
  const lastDecision = get<{ d: string | null }>("SELECT MAX(decision_date) AS d FROM authorizations WHERE system_id = ?", systemId)?.d;
  return {
    cycleStart: cycleStart(systemId), ms, day, suggestedStart: lastDecision ? addDays(lastDecision, 1) : day,
    states: new Map(ms.map((m) => [m.id, stateOf(m, day)])),
    forecast: forecast(ms, day),
    flags: s && !s.disposed_at && ms.length ? scheduleFlags(ms, day, s.ato_status === "Not Authorized" ? null : s.ato_expiration) : [],
  };
}

const EDIT = ["SO", "ISSM", "ISSO"] as const;

export function generatePlan(u: User, systemId: number, target: string, start: string | null, replace: boolean) {
  assertRole(u, systemId, [...EDIT], "plan the schedule");
  if (start && start > target) throw new Error("The cycle starts after the target decision date.");
  const cur = milestones(systemId);
  const plan = generate(target, cur, replace);
  tx(() => {
    run("INSERT INTO schedules(system_id, cycle_start, updated_by) VALUES (?,?,?) ON CONFLICT(system_id) DO UPDATE SET cycle_start = excluded.cycle_start, updated_by = excluded.updated_by, updated_at = datetime('now')", systemId, start, u.id);
    STANDARD.forEach((s, i) => {
      const p = plan.find((x) => x.key === s.key)!;
      const row = cur.find((x) => x.key === s.key);
      if (row) run("UPDATE schedule_milestones SET planned = ?, baseline = COALESCE(baseline, ?), sort = ? WHERE id = ?", p.planned, p.planned, i * 10, row.id);
      else run("INSERT INTO schedule_milestones(system_id, key, title, planned, baseline, sort) VALUES (?,?,?,?,?,?)", systemId, s.key, s.title, p.planned, p.planned, i * 10);
    });
  });
  audit(u, "Planned RMF schedule", { system: systemId, entity: "schedule", details: { target, cycle_start: start ?? undefined, replaced: replace || undefined } });
}

export function savePlan(u: User, systemId: number, rows: { id: number; title: string; planned: string | null; actual: string | null; notes: string }[], start: string | null) {
  assertRole(u, systemId, [...EDIT], "edit the schedule");
  const p = planProblem(rows.map((r) => ({ key: String(r.id), ...r })), today());
  if (p) throw new Error(p);
  const cur = new Map(milestones(systemId).map((m) => [m.id, m]));
  const changed: Record<string, unknown>[] = [];
  tx(() => {
    run("INSERT INTO schedules(system_id, cycle_start, updated_by) VALUES (?,?,?) ON CONFLICT(system_id) DO UPDATE SET cycle_start = excluded.cycle_start, updated_by = excluded.updated_by, updated_at = datetime('now')", systemId, start, u.id);
    for (const r of rows) {
      const c = cur.get(r.id);
      if (!c) throw new Error("Milestone not found.");
      // The first planned date becomes the baseline; later changes show as slip until someone re-baselines.
      run("UPDATE schedule_milestones SET title = ?, planned = ?, baseline = COALESCE(baseline, ?), actual = ?, notes = ? WHERE id = ? AND system_id = ?",
        c.custom ? r.title.trim().slice(0, 200) : c.title, r.planned, r.planned, r.actual, r.notes.slice(0, 1000), r.id, systemId);
      if (c.planned !== r.planned || c.actual !== r.actual) changed.push({ milestone: c.title, planned: r.planned ?? undefined, was: c.planned ?? undefined, actual: r.actual ?? undefined });
    }
  });
  audit(u, "Updated RMF schedule", { system: systemId, entity: "schedule", details: { changed, cycle_start: start ?? undefined } });
  return changed.length;
}

export function rebaseline(u: User, systemId: number, reason: string) {
  assertRole(u, systemId, ["ISSM", "SO", "AO"], "re-baseline the schedule");
  if (!reason.trim()) throw new Error("Say why the schedule is being re-baselined.");
  const n = run("UPDATE schedule_milestones SET baseline = planned WHERE system_id = ? AND planned IS NOT NULL AND (baseline IS NULL OR baseline <> planned)", systemId).changes;
  audit(u, "Re-baselined RMF schedule", { system: systemId, entity: "schedule", details: { milestones: n, reason: reason.trim().slice(0, 500) } });
  return n;
}

export function addMilestone(u: User, systemId: number, title: string, planned: string | null) {
  assertRole(u, systemId, [...EDIT], "edit the schedule");
  if (!title.trim()) throw new Error("Give the milestone a title.");
  const k = (get<{ n: number }>("SELECT COUNT(*) AS n FROM schedule_milestones WHERE system_id = ?", systemId)!.n) + 1;
  run("INSERT INTO schedule_milestones(system_id, key, title, planned, baseline, sort) VALUES (?,?,?,?,?,?)", systemId, `custom-${Date.now()}-${k}`, title.trim().slice(0, 200), planned, planned, 1000 + k);
  audit(u, "Added schedule milestone", { system: systemId, entity: "schedule", details: { title, planned: planned ?? undefined } });
}

export function deleteMilestone(u: User, systemId: number, id: number) {
  assertRole(u, systemId, [...EDIT], "edit the schedule");
  const m = milestones(systemId).find((x) => x.id === id);
  if (!m) throw new Error("Milestone not found.");
  if (!m.custom) throw new Error("Standard milestones can't be deleted; leave the date blank if it doesn't apply.");
  run("DELETE FROM schedule_milestones WHERE id = ?", id);
  audit(u, "Deleted schedule milestone", { system: systemId, entity: "schedule", details: { title: m.title } });
}
