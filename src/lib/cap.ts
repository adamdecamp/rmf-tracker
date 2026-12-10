import "server-only";
// The CMMC Assessment Process (CAP) milestones of a third-party assessment (cap-core.ts has the phases and rules).
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import type { FwAssessment } from "./frameworks";
import { capPicture, milestone, milestoneProblem, type CapRow } from "./cap-core";

const today = () => new Date().toISOString().slice(0, 10);

export const capRows = (aid: number) => all<CapRow>("SELECT key, planned_on, done_on, owner, note FROM fw_cap WHERE assessment_id = ?", aid);
export const capView = (a: FwAssessment, day = today()) => capPicture(capRows(a.id), a, day);

/** Record a milestone's planned date, date done, owner and note. */
export function saveMilestone(u: User, a: FwAssessment, key: string, x: { planned_on: string; done_on: string; owner: string; note: string }) {
  const m = milestone(key);
  const v = { planned_on: x.planned_on.trim() || null, done_on: x.done_on.trim() || null, owner: x.owner.trim().slice(0, 200), note: x.note.trim().slice(0, 1000) };
  const p = milestoneProblem(m, v, today());
  if (p) throw new Error(p);
  const prior = get<CapRow>("SELECT key, planned_on, done_on, owner, note FROM fw_cap WHERE assessment_id = ? AND key = ?", a.id, key);
  run(`INSERT INTO fw_cap(assessment_id, key, planned_on, done_on, owner, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
       ON CONFLICT(assessment_id, key) DO UPDATE SET planned_on = excluded.planned_on, done_on = excluded.done_on, owner = excluded.owner, note = excluded.note,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`, a.id, key, v.planned_on, v.done_on, v.owner, v.note, u.id);
  if (prior?.planned_on !== v.planned_on || prior?.done_on !== v.done_on || (prior?.owner ?? "") !== v.owner)
    audit(u, "Updated a CMMC assessment process milestone", { system: a.system_id, entity: "fw_assessment", id: a.id, details: { milestone: m!.label, ...v } });
}

/** The whole timeline from one form: every milestone given, in a transaction (one bad date saves nothing). */
export function saveMilestones(u: User, a: FwAssessment, xs: { key: string; planned_on: string; done_on: string; owner: string; note: string }[]) {
  let n = 0;
  tx(() => {
    for (const x of xs) {
      const before = JSON.stringify(get("SELECT planned_on, done_on, owner, note FROM fw_cap WHERE assessment_id = ? AND key = ?", a.id, x.key) ?? null);
      try { saveMilestone(u, a, x.key, x); } catch (e) { const msg = e instanceof Error ? e.message : String(e); throw new Error(msg.includes(":") ? msg : `${milestone(x.key)?.label ?? x.key}: ${msg}`); }
      if (JSON.stringify(get("SELECT planned_on, done_on, owner, note FROM fw_cap WHERE assessment_id = ? AND key = ?", a.id, x.key) ?? null) !== before) n++;
    }
  });
  return n;
}
