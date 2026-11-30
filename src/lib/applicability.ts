import "server-only";
import { all, get, run } from "./db";
import { audit, canView, hasRole, type User } from "./auth";
import { KNOWN_FAMILIES } from "./profiles-core";
import { applicabilityProblem, applicabilityState, applicabilityReminders, DECISIONS, type ApplicabilityRow, type Decision } from "./applicability-core";
export * from "./applicability-core";

export type Applicability = ApplicabilityRow & { id: number; rationale: string; source: string; decided_by: string | null; decided_at: string };

const today = () => new Date().toISOString().slice(0, 10);

/** Family keys and titles to decide on: every loaded profile family, then the known ones not yet loaded. */
export function families() {
  const loaded = all<{ family: string; title: string }>("SELECT family, MAX(title) title FROM profiles GROUP BY family ORDER BY family");
  const seen = new Set(loaded.map((f) => f.family));
  return [...loaded.map((f) => ({ ...f, loaded: true })), ...KNOWN_FAMILIES.filter((k) => !seen.has(k.family)).map((k) => ({ family: k.family, title: k.title, loaded: false }))];
}

/** Decisions the user may see: the organization's, and those of systems they can see. */
export function applicability(u: User): Applicability[] {
  const titles = new Map(families().map((f) => [f.family, f.title]));
  return all<Omit<Applicability, "title">>(`SELECT a.id, a.family, a.system_id, s.name system, a.decision, a.rationale, a.source, a.review_by, a.decided_at, d.display_name decided_by,
      (SELECT COUNT(*) FROM profile_assessments pa JOIN profiles p ON p.id = pa.profile_id WHERE p.family = a.family AND pa.system_id IS a.system_id) assessments
    FROM profile_applicability a LEFT JOIN systems s ON s.id = a.system_id LEFT JOIN users d ON d.id = a.decided_by ORDER BY a.family, s.name IS NOT NULL, s.name`)
    .filter((r) => !r.system_id || canView(u, r.system_id)).map((r) => ({ ...r, title: titles.get(r.family) ?? r.family }));
}

export const decisionFor = (family: string, systemId: number | null) =>
  get<{ decision: Decision; rationale: string }>("SELECT decision, rationale FROM profile_applicability WHERE family = ? AND system_id IS ?", family, systemId) ?? null;

/** Who decides: an administrator for the organization; for a system, an administrator or its ISSM or SO. */
export const mayDecide = (u: User, systemId: number | null) => !!u.is_admin || (!!systemId && hasRole(u, systemId, ["ISSM", "SO"]));

export function setApplicability(u: User, x: { family: string; system_id: number | null; decision: string; rationale: string; source: string; review_by: string }) {
  if (!mayDecide(u, x.system_id)) throw new Error(x.system_id ? "Only an administrator, or the system's ISSM or SO, decides what applies to it." : "Only an administrator decides what applies to the organization.");
  if (!families().some((f) => f.family === x.family)) throw new Error("Choose a profile family.");
  if (x.system_id && !get("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NULL", x.system_id)) throw new Error("System not found.");
  const p = applicabilityProblem({ decision: x.decision, rationale: x.rationale, review_by: x.review_by || null, today: today() });
  if (p) throw new Error(p);
  const decision = DECISIONS.find((d) => d === x.decision)!;
  const prev = get<{ decision: string }>("SELECT decision FROM profile_applicability WHERE family = ? AND system_id IS ?", x.family, x.system_id);
  if (prev) run("UPDATE profile_applicability SET decision = ?, rationale = ?, source = ?, review_by = ?, decided_by = ?, decided_at = datetime('now') WHERE family = ? AND system_id IS ?",
    decision, x.rationale.trim().slice(0, 2000), x.source.trim().slice(0, 300), x.review_by || null, u.id, x.family, x.system_id);
  else run("INSERT INTO profile_applicability(family, system_id, decision, rationale, source, review_by, decided_by) VALUES (?,?,?,?,?,?,?)",
    x.family, x.system_id, decision, x.rationale.trim().slice(0, 2000), x.source.trim().slice(0, 300), x.review_by || null, u.id);
  audit(u, "Decided framework applicability", { system: x.system_id ?? undefined, entity: "profile_applicability", details: { family: x.family, decision, previously: prev?.decision ?? null } });
}

export function applicabilityReminderRows(): ApplicabilityRow[] {
  const titles = new Map(families().map((f) => [f.family, f.title]));
  return all<Omit<ApplicabilityRow, "title">>(`SELECT a.family, a.system_id, s.name system, a.decision, a.review_by, 0 assessments FROM profile_applicability a LEFT JOIN systems s ON s.id = a.system_id
    WHERE a.review_by IS NOT NULL AND (a.system_id IS NULL OR s.disposed_at IS NULL)`).map((r) => ({ ...r, title: titles.get(r.family) ?? r.family }));
}
export const applicabilityRemindersNow = (day: string) => applicabilityReminders(applicabilityReminderRows(), day);
export const stateOf = (r: Applicability) => applicabilityState(r, today());
