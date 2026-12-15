import "server-only";
import { all } from "./db";
import { canView, type User } from "./auth";
import { families, decisionFor, lastCompleted, reassessState } from "./applicability";
import { assessmentById, scoreOf } from "./profile-assess";

export type PostureCell = {
  decision: string | null; from: string | null;
  /** Completed assessments, oldest first (at most the last five), with their readiness: the trend. */
  history: { id: number; at: string; edition: string; pct: number }[];
  reassess: { state: string; due: string | null; months: number } | null;
  latest: { id: number; name: string; edition: string; status: string; pct: number; satisfied: number; inScope: number; notAssessed: number; at: string } | null;
  state: "Assessed" | "In progress" | "Not assessed" | "Not applicable" | "Undecided" | "No decision";
};

/**
 * Framework posture: for the organization and each system the user can see, and each profile family that is loaded
 * or decided, the applicability decision in force and the latest assessment (completed first, else the newest open
 * one) with its readiness. Readiness is from recorded results, not an audit opinion.
 */
export function postureMatrix(u: User, opts: { family?: string | undefined } = {}) {
  const fams = families().filter((f) => f.loaded || all<{ x: number }>("SELECT 1 x FROM profile_applicability WHERE family = ? LIMIT 1", f.family).length)
    .filter((f) => !opts.family || f.family === opts.family);
  const scopes: { id: number | null; name: string }[] = [{ id: null, name: "Organization" },
    ...all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => canView(u, s.id))];
  const latestOf = (family: string, systemId: number | null) => {
    const ids = all<{ id: number }>(`SELECT a.id FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id WHERE p.family = ? AND a.system_id IS ?
      ORDER BY a.status = 'Completed' DESC, COALESCE(a.completed_at, a.created_at) DESC, a.id DESC LIMIT 1`, family, systemId);
    const a = ids[0] ? assessmentById(u, ids[0].id) : null;
    if (!a) return null;
    const sc = scoreOf(a);
    return { id: a.id, name: a.name, edition: a.edition, status: a.status, pct: sc.pct, satisfied: sc.satisfied, inScope: sc.inScope, notAssessed: sc.notAssessed, at: (a.completed_at ?? a.created_at).slice(0, 10) };
  };
  const historyOf = (family: string, systemId: number | null) => all<{ id: number }>(`SELECT a.id FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id
    WHERE p.family = ? AND a.system_id IS ? AND a.status = 'Completed' ORDER BY a.completed_at DESC, a.id DESC LIMIT 5`, family, systemId)
    .map((x) => assessmentById(u, x.id)).filter((a): a is NonNullable<typeof a> => !!a).reverse()
    .map((a) => ({ id: a.id, at: (a.completed_at ?? a.created_at).slice(0, 10), edition: a.edition, pct: scoreOf(a).pct }));
  const rows = scopes.map((s) => ({
    scope: s,
    cells: new Map(fams.map((f) => {
      const d = decisionFor(f.family, s.id), latest = latestOf(f.family, s.id);
      const state: PostureCell["state"] = latest ? (latest.status === "Completed" ? "Assessed" : "In progress")
        : d?.decision === "Does not apply" ? "Not applicable" : d?.decision === "Under review" ? "Undecided" : d?.decision === "Applies" ? "Not assessed" : "No decision";
      const ra = d?.reassess_months ? reassessState({ decision: d.decision, months: d.reassess_months, lastCompleted: lastCompleted(f.family, s.id) }, new Date().toISOString().slice(0, 10)) : null;
      return [f.family, { decision: d?.decision ?? null, from: d?.from ?? null, latest, state, history: historyOf(f.family, s.id), reassess: ra && d?.reassess_months ? { ...ra, months: d.reassess_months } : null }];
    })),
  }));
  // Leave out scopes with nothing to say in any column (no decision and no assessment), except the organization.
  return { families: fams, rows: rows.filter((r) => r.scope.id === null || [...r.cells.values()].some((c) => c.state !== "No decision")) };
}
