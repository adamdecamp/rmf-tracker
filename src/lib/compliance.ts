import "server-only";
import { visibleSystems } from "./portfolio";
import { systemIdsUnder } from "./orgs";
import { latestSsp } from "./ssp171";
import { sspDue } from "./ssp171-core";
import { scopePicture } from "./cmmc-scope";
import { orgRow, fwReminders, type OrgRow } from "./frameworks-core";
import { systemStandings, fwReminderInput, fwAssessments, fwView } from "./frameworks";
import { systemRoles, type User } from "./auth";
import { EDITOR_ROLES, type RoleId } from "./rmf";

export type MyFwItem = { system_id: number; system: string; acronym: string | null; urgency: "Overdue" | "Due soon" | "Waiting"; title: string; path: string };
const RANK = { Overdue: 0, "Due soon": 1, Waiting: 2 } as const;

/**
 * Framework work for one person: the digest's CMMC items addressed to a role they hold on each system (required frameworks
 * not met, closeouts, reassessments, affirmations, the system security plan, scoping gaps), and the 800-171 / CMMC
 * assessments in progress on systems where they record results.
 */
export function myFrameworkItems(u: User, today = new Date().toISOString().slice(0, 10)): MyFwItem[] {
  const out: MyFwItem[] = [];
  for (const s of visibleSystems(u)) {
    if (s.disposed_at) continue;
    const roles = systemRoles(u.id, s.id);
    if (!roles.length) continue;
    const base = { system_id: s.id, system: s.name, acronym: s.acronym };
    const input = fwReminderInput(s.id, s.name);
    if (input) for (const r of fwReminders(input, today)) if (r.roles.some((x) => roles.includes(x as RoleId))) out.push({ ...base, urgency: r.urgency, title: r.title, path: r.path });
    if (roles.some((r) => r === "SCA" || EDITOR_ROLES.includes(r))) for (const a of fwAssessments(s.id).filter((x) => x.status !== "Completed")) {
      const v = fwView(a, today);
      const carried = [...v.res.values()].filter((x) => x.carried).length;
      out.push({ ...base, urgency: "Waiting", path: `/systems/${s.id}/frameworks/${a.id}`,
        title: `${v.t.label} assessment "${a.name}" in progress: ${v.score.total - v.score.unassessed} of ${v.score.total} assessed${carried ? `, ${carried} carried forward to confirm` : ""}.` });
    }
  }
  return out.sort((a, b) => RANK[a.urgency] - RANK[b.urgency] || a.system.localeCompare(b.system));
}

/** Every framework each visible, live system must meet, with where it stands, for the organization-wide view. */
export function orgFrameworkRows(u: Parameters<typeof visibleSystems>[0], unit: number | null, today = new Date().toISOString().slice(0, 10)): OrgRow[] {
  const under = unit ? systemIdsUnder(unit) : null;
  const out: OrgRow[] = [];
  for (const s of visibleSystems(u)) {
    if (s.disposed_at || (under && !under.has(s.id))) continue;
    const req = systemStandings(s.id, today);
    if (!req.length) continue;
    // A plan is called for by SP 800-171 (3.12.4): CMMC Levels 2 and 3 and either revision, not Level 1 alone.
    const needs = req.filter((r) => r.target !== "cmmc-l1");
    const rev = needs.length && needs.every((r) => r.target === "nist-171r3") ? "r3" : "r2";
    const latest = needs.length ? latestSsp(s.id, rev) : null;
    const due = sspDue(latest, today);
    const plan = needs.length ? { state: due.state, published_on: latest?.published_on ?? null, due: due.due } : { state: "Not needed" as const, published_on: null, due: null };
    const scope = req.some((r) => r.t.level) ? scopePicture(s.id) : null;
    for (const r of req) out.push(orgRow(s, r, plan, scope ? { gaps: scope.gaps.length, espProblems: scope.espProblems } : null, today));
  }
  return out;
}
