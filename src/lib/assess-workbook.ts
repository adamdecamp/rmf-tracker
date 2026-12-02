import "server-only";
import { all, get, run, tx, getSetting } from "./db";
import { audit, assertRole, type User } from "./auth";
import { renderProse, type Objective, type Param } from "./catalog";
import { xlsx } from "./xlsx";
import { readXlsx } from "./xlsx-read-core";
import { buildRows, planImport, readMeta, key, HEAD, SHEET, META_SHEET, RESULTS, SEVERITIES, METHODS, type Current, type ScopeControl } from "./assess-workbook-core";
export * from "./assess-workbook-core";

type Assessment = { id: number; system_id: number; name: string; status: string; control_ids: string };
const load = (aid: number) => { const a = get<Assessment>("SELECT id, system_id, name, status, control_ids FROM assessments WHERE id = ?", aid); if (!a) throw new Error("Assessment not found."); return a; };
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");

/** The controls in scope with their objectives' determination statements, parameters filled in from the system. */
function scope(a: Assessment): ScopeControl[] {
  const ids: string[] = JSON.parse(a.control_ids);
  if (!ids.length) return [];
  const values = new Map(all<{ control_id: string; param_values: string }>(`SELECT control_id, param_values FROM system_controls WHERE system_id = ? AND control_id IN (${ids.map(() => "?").join(",")})`, a.system_id, ...ids).map((r) => [r.control_id, JSON.parse(r.param_values) as Record<string, string>]));
  return all<{ id: string; label: string; title: string; objectives: string; params: string }>(`SELECT id, label, title, objectives, params FROM controls WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY family_id, sort_id`, ...ids).map((c) => {
    const ps: Param[] = JSON.parse(c.params);
    return { id: c.id, label: c.label, title: c.title, objectives: (JSON.parse(c.objectives) as Objective[]).filter((o) => o.prose).map((o) => ({ id: o.id, label: o.label, text: renderProse(o.prose, ps, values.get(c.id) ?? {}) })) };
  });
}

function current(aid: number) {
  return new Map(all<Current & { control_id: string; objective_id: string }>("SELECT control_id, objective_id, result, methods, evidence, finding, severity, assessed_at FROM assessment_results WHERE assessment_id = ?", aid).map((r) => [key(r.control_id, r.objective_id), r]));
}

export function workbook(u: User, aid: number) {
  const a = load(aid);
  const sys = get<{ name: string; acronym: string | null }>("SELECT name, acronym FROM systems WHERE id = ?", a.system_id)!;
  const rows = buildRows(scope(a), current(aid));
  const exported = now();
  audit(u, "Exported assessment workbook", { system: a.system_id, entity: "assessment", id: aid, details: { rows: rows.length } });
  const body = xlsx([
    { name: SHEET, rows: [[...HEAD], ...rows], widths: [18, 10, 14, 60, 20, 18, 40, 50, 12, 20, 18] },
    { name: META_SHEET, widths: [24, 90], rows: [
      ["About this workbook", ""],
      ["System:", `${sys.name}${sys.acronym ? ` (${sys.acronym})` : ""}`], ["Assessment:", a.name], ["Assessment ID:", String(a.id)], ["Exported (UTC):", exported], ["Exported by:", u.display_name], [],
      ["How to use:", "Fill in Result, Methods, Evidence, Finding and Severity on the Results sheet, then import the file on the assessment's page."],
      ["Result:", `${RESULTS.join(", ")} (OTS and N/A also work), or Clear to remove a result. Leave it blank to keep what the app has.`],
      ["Methods:", `${METHODS.join(", ")}, separated by commas.`], ["Severity:", SEVERITIES.join(", ")],
      ["Findings:", "An Other Than Satisfied result needs a finding."],
      ["Don't edit:", "the Key column, or the columns after Severity; they tie each row to the app and detect results changed by someone else since export."],
    ] },
  ], new Date(), getSetting("classification_banner") || "");
  return { body, name: `${(sys.acronym || sys.name).replace(/[^A-Za-z0-9._-]+/g, "_")}_assessment_${a.id}.xlsx` };
}

/** Import a filled-in workbook. Nothing is applied when any row is invalid. */
export function importWorkbook(u: User, aid: number, buf: Buffer, overwrite: boolean) {
  const a = load(aid);
  assertRole(u, a.system_id, ["SCA"], "record assessment results");
  if (a.status === "Complete") throw new Error("This assessment is complete; reopen it to change results.");
  const sheets = readXlsx(buf);
  const res = sheets.find((s) => s.name === SHEET), meta = readMeta(sheets.find((s) => s.name === META_SHEET)?.rows ?? []);
  if (!res || (res.rows[0]?.[0] ?? "").trim() !== HEAD[0]) throw new Error(`This is not an assessment workbook from RAMP (no "${SHEET}" sheet).`);
  if (meta.assessmentId && meta.assessmentId !== aid) throw new Error(`This workbook is for assessment ${meta.assessmentId}, not this one.`);
  const sc = scope(a);
  const plan = planImport(res.rows.slice(1), { scope: new Map(sc.map((c) => [c.id, new Set(c.objectives.map((o) => o.id))])), labels: new Map(sc.flatMap((c) => [[c.id, c.label] as [string, string], ...c.objectives.map((o) => [key(c.id, o.id), `${c.label} ${o.label}`] as [string, string])])), current: current(aid), exportedAt: meta.exportedAt, overwrite });
  if (plan.errors.length) throw new Error(`Nothing was imported. ${plan.errors.length} problem(s): ${plan.errors.slice(0, 8).join(" ")}${plan.errors.length > 8 ? " …" : ""}`);
  tx(() => {
    for (const c of plan.changes) {
      if (c.action === "clear") run("DELETE FROM assessment_results WHERE assessment_id = ? AND control_id = ? AND objective_id = ?", aid, c.control, c.objective);
      else run(`INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(assessment_id, control_id, objective_id) DO UPDATE SET result = excluded.result, methods = excluded.methods, evidence = excluded.evidence, finding = excluded.finding, severity = excluded.severity, assessed_by = excluded.assessed_by, assessed_at = datetime('now')`,
        aid, c.control, c.objective, c.result!, c.methods, c.evidence, c.finding, c.severity, u.id);
    }
    if (plan.changes.length && a.status === "Planned") run("UPDATE assessments SET status = 'In Progress' WHERE id = ?", aid);
  });
  const n = (k: string) => plan.changes.filter((c) => c.action === k).length;
  audit(u, "Imported assessment workbook", { system: a.system_id, entity: "assessment", id: aid, details: { created: n("create"), updated: n("update"), cleared: n("clear"), unchanged: plan.unchanged, conflicts: plan.conflicts.length, overwrite: overwrite || undefined, exported: meta.exportedAt } });
  return `${n("create")} result(s) added, ${n("update")} updated, ${n("clear")} cleared, ${plan.unchanged} unchanged.${plan.conflicts.length ? ` ${plan.conflicts.length} skipped because they changed in the app after export: ${plan.conflicts.slice(0, 5).join(" ")}${plan.conflicts.length > 5 ? " …" : ""} Import again with "overwrite" to replace them.` : ""}`;
}
