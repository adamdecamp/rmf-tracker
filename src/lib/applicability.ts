import "server-only";
import { all, get, run } from "./db";
import { audit, canView, hasRole, type User } from "./auth";
import { KNOWN_FAMILIES } from "./profiles-core";
import { units } from "./orgs";
import { applicabilityProblem, applicabilityState, applicabilityReminders, effectiveDecision, unitChain, reassessState, DECISIONS, type ApplicabilityRow, type ScopedDecision } from "./applicability-core";
export * from "./applicability-core";

export type Applicability = ApplicabilityRow & { id: number; rationale: string; source: string; decided_by: string | null; decided_at: string; reassess_months: number | null };

const today = () => new Date().toISOString().slice(0, 10);

/** Family keys and titles to decide on: every loaded profile family, then the known ones not yet loaded. */
export function families() {
  const loaded = all<{ family: string; title: string }>("SELECT family, MAX(title) title FROM profiles GROUP BY family ORDER BY family");
  const seen = new Set(loaded.map((f) => f.family));
  return [...loaded.map((f) => ({ ...f, loaded: true })), ...KNOWN_FAMILIES.filter((k) => !seen.has(k.family)).map((k) => ({ family: k.family, title: k.title, loaded: false }))];
}

/** Decisions the user may see: the organization's and business units', and those of systems they can see. */
export function applicability(u: User): Applicability[] {
  const titles = new Map(families().map((f) => [f.family, f.title]));
  const rows: Applicability[] = all<Omit<Applicability, "title">>(`SELECT a.id, a.family, a.system_id, s.name system, a.unit_id, ou.name unit, a.decision, a.rationale, a.source, a.review_by, a.reassess_months, a.decided_at, d.display_name decided_by,
      CASE WHEN a.unit_id IS NOT NULL THEN 0
        ELSE (SELECT COUNT(*) FROM profile_assessments pa JOIN profiles p ON p.id = pa.profile_id WHERE p.family = a.family AND pa.system_id IS a.system_id) END assessments
    FROM profile_applicability a LEFT JOIN systems s ON s.id = a.system_id LEFT JOIN org_units ou ON ou.id = a.unit_id LEFT JOIN users d ON d.id = a.decided_by
    ORDER BY a.family, a.unit_id IS NOT NULL, a.system_id IS NOT NULL, ou.name, s.name`)
    .filter((r) => !r.system_id || canView(u, r.system_id)).map((r) => ({ ...r, title: titles.get(r.family) ?? r.family }));
  // A business unit's count covers the systems in it and in the units below it, and only those the user can see: a count
  // must not tell what is on systems across an organization boundary.
  const unitRows = rows.filter((r) => r.unit_id);
  if (unitRows.length) {
    const byFamily = all<{ family: string; system_id: number }>("SELECT p.family, pa.system_id FROM profile_assessments pa JOIN profiles p ON p.id = pa.profile_id WHERE pa.system_id IS NOT NULL");
    const visible = new Map<number, boolean>(), seen = (id: number) => { if (!visible.has(id)) visible.set(id, canView(u, id)); return visible.get(id)!; };
    const sys = all<{ id: number; org_unit_id: number | null }>("SELECT id, org_unit_id FROM systems"), us = units();
    for (const r of unitRows) {
      const under = new Set(us.filter((x) => unitChain(x.id, us).some((c) => c.id === r.unit_id)).map((x) => x.id));
      const ids = new Set(sys.filter((x) => x.org_unit_id != null && under.has(x.org_unit_id)).map((x) => x.id));
      r.assessments = byFamily.filter((a) => a.family === r.family && ids.has(a.system_id) && seen(a.system_id)).length;
    }
  }
  return rows;
}

const decisionsOf = (family: string) => all<ScopedDecision>("SELECT system_id, unit_id, decision, rationale, reassess_months FROM profile_applicability WHERE family = ?", family);

/** The decision that holds for a system (its own, else its nearest business unit's, else the organization's), or for the organization. */
export function decisionFor(family: string, systemId: number | null) {
  const unitId = systemId ? get<{ org_unit_id: number | null }>("SELECT org_unit_id FROM systems WHERE id = ?", systemId)?.org_unit_id ?? null : null;
  return effectiveDecision(systemId, systemId ? unitChain(unitId, units()) : [], decisionsOf(family));
}

/** Who decides: administrators anywhere; for a system, its ISSM or SO; for a business unit, an ISSM or SO named on it or a unit above it. */
export function mayDecide(u: User, scope: { system_id: number | null; unit_id: number | null }) {
  if (u.is_admin) return true;
  if (scope.system_id) return hasRole(u, scope.system_id, ["ISSM", "SO"]);
  if (scope.unit_id) {
    const chain = new Set(unitChain(scope.unit_id, units()).map((x) => x.id));
    return all<{ org_unit_id: number }>("SELECT org_unit_id FROM org_roles WHERE user_id = ? AND role IN ('ISSM','SO')", u.id).some((r) => chain.has(r.org_unit_id));
  }
  return false;
}

export function setApplicability(u: User, x: { family: string; system_id: number | null; unit_id: number | null; decision: string; rationale: string; source: string; review_by: string; reassess_months?: string }) {
  if (x.system_id && x.unit_id) throw new Error("Choose one scope: a system or a business unit.");
  if (!mayDecide(u, x)) throw new Error(x.system_id ? "Only an administrator, or the system's ISSM or SO, decides what applies to it." : x.unit_id ? "Only an administrator, or an ISSM or SO of this business unit or one above it, decides what applies to it." : "Only an administrator decides what applies to the organization.");
  if (!families().some((f) => f.family === x.family)) throw new Error("Choose a profile family.");
  if (x.system_id && !get("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NULL", x.system_id)) throw new Error("System not found.");
  if (x.unit_id && !get("SELECT 1 AS x FROM org_units WHERE id = ?", x.unit_id)) throw new Error("Business unit not found.");
  const p = applicabilityProblem({ decision: x.decision, rationale: x.rationale, review_by: x.review_by || null, today: today() });
  if (p) throw new Error(p);
  const decision = DECISIONS.find((d) => d === x.decision)!;
  const months = x.reassess_months?.trim() ? Number(x.reassess_months) : null;
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 120)) throw new Error("Reassess every 1 to 120 months, or leave it blank.");
  if (months !== null && decision !== "Applies") throw new Error("A reassessment interval is for a profile that applies.");
  const where = "family = ? AND system_id IS ? AND unit_id IS ?", key = [x.family, x.system_id, x.unit_id] as const;
  const prev = get<{ decision: string }>(`SELECT decision FROM profile_applicability WHERE ${where}`, ...key);
  if (prev) run(`UPDATE profile_applicability SET decision = ?, rationale = ?, source = ?, review_by = ?, reassess_months = ?, decided_by = ?, decided_at = datetime('now') WHERE ${where}`,
    decision, x.rationale.trim().slice(0, 2000), x.source.trim().slice(0, 300), x.review_by || null, months, u.id, ...key);
  else run("INSERT INTO profile_applicability(family, system_id, unit_id, decision, rationale, source, review_by, reassess_months, decided_by) VALUES (?,?,?,?,?,?,?,?,?)",
    x.family, x.system_id, x.unit_id, decision, x.rationale.trim().slice(0, 2000), x.source.trim().slice(0, 300), x.review_by || null, months, u.id);
  audit(u, "Decided framework applicability", { system: x.system_id ?? undefined, entity: "profile_applicability", details: { family: x.family, unit_id: x.unit_id ?? undefined, decision, reassess_months: months ?? undefined, previously: prev?.decision ?? null } });
}

/** For each visible system, the decision that holds for one family and where it comes from. */
export function effectiveForSystems(u: User, family: string) {
  const ds = decisionsOf(family), us = units();
  return all<{ id: number; name: string; org_unit_id: number | null }>("SELECT id, name, org_unit_id FROM systems WHERE disposed_at IS NULL ORDER BY name")
    .filter((s) => canView(u, s.id)).map((s) => ({ ...s, eff: effectiveDecision(s.id, unitChain(s.org_unit_id, us), ds) }));
}

export function applicabilityReminderRows(): ApplicabilityRow[] {
  const titles = new Map(families().map((f) => [f.family, f.title]));
  return all<Omit<ApplicabilityRow, "title">>(`SELECT a.family, a.system_id, s.name system, a.unit_id, ou.name unit, a.decision, a.review_by, 0 assessments
    FROM profile_applicability a LEFT JOIN systems s ON s.id = a.system_id LEFT JOIN org_units ou ON ou.id = a.unit_id
    WHERE a.review_by IS NOT NULL AND (a.system_id IS NULL OR s.disposed_at IS NULL)`).map((r) => ({ ...r, title: titles.get(r.family) ?? r.family }));
}
/** For each business unit, the ISSMs and SOs named on it or a unit above it (who may decide for it), with administrators. */
function unitDeciders() {
  const us = units(), roles = all<{ user_id: number; org_unit_id: number }>("SELECT r.user_id, r.org_unit_id FROM org_roles r JOIN users u ON u.id = r.user_id WHERE r.role IN ('ISSM','SO') AND u.active = 1");
  const admins = all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((x) => x.id);
  return new Map(us.map((x) => { const chain = new Set(unitChain(x.id, us).map((c) => c.id)); return [x.id, [...new Set([...admins, ...roles.filter((r) => chain.has(r.org_unit_id)).map((r) => r.user_id)])]]; }));
}
export const applicabilityRemindersNow = (day: string) => applicabilityReminders(applicabilityReminderRows(), day, unitDeciders());
export const stateOf = (r: Applicability) => applicabilityState(r, today());

/** When the latest completed assessment of a profile family for a scope (a system, or the organization) was completed. */
export const lastCompleted = (family: string, systemId: number | null) => get<{ at: string | null }>(`SELECT MAX(a.completed_at) at FROM profile_assessments a JOIN profiles p ON p.id = a.profile_id
  WHERE p.family = ? AND a.system_id IS ? AND a.status = 'Completed'`, family, systemId)?.at ?? null;

/** Reassessments due: for the organization and each live system, every family whose decision in force applies with an interval. */
export function reassessRows(today = new Date().toISOString().slice(0, 10)) {
  const us = units(), fams = all<{ family: string }>("SELECT DISTINCT family FROM profile_applicability WHERE reassess_months IS NOT NULL").map((f) => f.family);
  const titles = new Map(families().map((f) => [f.family, f.title]));
  const systems = all<{ id: number; name: string; org_unit_id: number | null }>("SELECT id, name, org_unit_id FROM systems WHERE disposed_at IS NULL");
  const out: { family: string; title: string; system_id: number | null; system: string; state: "Never assessed" | "Overdue" | "Due soon"; due: string | null; months: number; from: string }[] = [];
  for (const family of fams) {
    const ds = decisionsOf(family);
    for (const s of [{ id: null as number | null, name: "Organization", org_unit_id: null as number | null }, ...systems]) {
      const eff = effectiveDecision(s.id, s.id ? unitChain(s.org_unit_id, us) : [], ds);
      const st = eff ? reassessState({ decision: eff.decision, months: eff.reassess_months, lastCompleted: lastCompleted(family, s.id) }, today) : null;
      if (st && eff) out.push({ family, title: titles.get(family) ?? family, system_id: s.id, system: s.name, ...st, months: eff.reassess_months!, from: eff.from });
    }
  }
  return out;
}
