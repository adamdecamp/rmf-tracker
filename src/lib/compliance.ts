import "server-only";
import { visibleSystems } from "./portfolio";
import { systemIdsUnder } from "./orgs";
import { systemStandings } from "./frameworks";
import { latestSsp } from "./ssp171";
import { sspDue } from "./ssp171-core";
import { scopePicture } from "./cmmc-scope";
import { orgRow, type OrgRow } from "./frameworks-core";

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
