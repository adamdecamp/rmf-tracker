import "server-only";
// System templates: saving a system's control selection, and applying it to a new system (system-template-core.ts).
import { q } from "./db";
import { audit, hasRole, type User } from "./auth";
import { classificationProblem } from "./statement-copy-core";
import {
  buildTemplate, parseTemplate, planApply, applyProblem, templateStats, templateProblem, carriesContent, templateTag, applyMessage,
  type ApplyPlan, type BuildOptions, type SourceRow, type TemplateData, type TemplateStats,
} from "./system-template-core";

export type TemplateRow = {
  id: number; name: string; description: string; control_rev: string; baseline: string | null; data: string;
  source_system_id: number | null; created_by: number | null; created_at: string; updated_at: string;
  creator: string | null; source_name: string | null;
};
export type Template = Omit<TemplateRow, "data"> & { t: TemplateData | null; stats: TemplateStats | null };

const SELECT = `SELECT t.id, t.name, t.description, t.control_rev, t.baseline, t.data, t.source_system_id, t.created_by, t.created_at, t.updated_at,
  u.display_name AS creator, s.name AS source_name
  FROM system_templates t LEFT JOIN users u ON u.id = t.created_by LEFT JOIN systems s ON s.id = t.source_system_id`;

const shape = ({ data, ...r }: TemplateRow): Template => { const t = parseTemplate(data); return { ...r, t, stats: t ? templateStats(t) : null }; };

export async function listTemplates(rev?: string): Promise<Template[]> {
  const rows = await q.all<TemplateRow>(`${SELECT}${rev ? " WHERE t.control_rev = ?" : ""} ORDER BY lower(t.name), t.id`, ...(rev ? [rev] : []));
  return rows.map(shape);
}
export async function getTemplate(id: number): Promise<Template | null> {
  const r = await q.get<TemplateRow>(`${SELECT} WHERE t.id = ?`, id);
  return r ? shape(r) : null;
}
export async function templateNames(): Promise<Map<number, string>> {
  return new Map((await q.all<{ id: number; name: string }>("SELECT id, name FROM system_templates")).map((r) => [r.id, r.name]));
}

/** Administrators and the system's ISSM save templates from it; its statements become available to every system's editors. */
export const canSaveFrom = (u: User, systemId: number) => !!u.is_admin || hasRole(u, systemId, ["ISSM"]);
/** Administrators and the person who saved a template rename or delete it. */
export const canManage = (u: User, t: Pick<Template, "created_by">) => !!u.is_admin || (t.created_by != null && t.created_by === u.id);

const classificationOf = async (systemId: number) =>
  (await q.get<{ classification: string }>("SELECT classification FROM registrations WHERE system_id = ?", systemId))?.classification ?? "";

async function nameTaken(name: string, except = 0) {
  return !!(await q.get("SELECT 1 AS x FROM system_templates WHERE lower(name) = lower(?) AND id <> ?", name.trim(), except));
}

export async function saveTemplate(u: User, systemId: number, input: { name: string; description: string } & BuildOptions): Promise<number> {
  if (!canSaveFrom(u, systemId)) throw new Error("Only an administrator or the system's ISSM can save a template from it.");
  const problem = templateProblem(input.name, input.description);
  if (problem) throw new Error(problem);
  if (await nameTaken(input.name)) throw new Error("A template with that name already exists. Choose another name.");
  const sys = await q.get<{ control_rev: string; baseline: string | null; include_privacy: number }>("SELECT control_rev, baseline, include_privacy FROM systems WHERE id = ?", systemId);
  if (!sys) throw new Error("System not found.");
  const rows = await q.all<SourceRow>(
    `SELECT sc.control_id, sc.origin, sc.included, sc.tailoring_justification, sc.control_type, sc.inherited_from, sc.provider_id, sc.assess_frequency_days,
       sc.impl_statement, sc.responsible_role, sc.param_values
     FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? ORDER BY c.family_id, c.sort_id`, systemId);
  if (!rows.length) throw new Error("This system has no controls selected yet, so there is nothing to save.");
  const t = buildTemplate({ rev: sys.control_rev, baseline: sys.baseline, privacy: !!sys.include_privacy, classification: await classificationOf(systemId) }, rows, input);
  const id = (await q.get<{ id: number }>(
    "INSERT INTO system_templates(name, description, control_rev, baseline, data, source_system_id, created_by) VALUES (?,?,?,?,?,?,?) RETURNING id",
    input.name.trim(), input.description.trim(), sys.control_rev, sys.baseline, JSON.stringify(t), systemId, u.id))!.id;
  const st = templateStats(t);
  audit(u, "Saved system template", { system: systemId, entity: "system_template", id, details: { name: input.name.trim(), controls: st.controls, statements: st.statements, params: st.params } });
  return id;
}

export async function updateTemplate(u: User, id: number, name: string, description: string) {
  const t = await getTemplate(id);
  if (!t) throw new Error("Template not found.");
  if (!canManage(u, t)) throw new Error("Only an administrator or the person who saved the template can change it.");
  const problem = templateProblem(name, description);
  if (problem) throw new Error(problem);
  if (await nameTaken(name, id)) throw new Error("A template with that name already exists. Choose another name.");
  await q.run("UPDATE system_templates SET name = ?, description = ?, updated_at = datetime('now') WHERE id = ?", name.trim(), description.trim(), id);
  audit(u, "Updated system template", { entity: "system_template", id, details: { name: name.trim() } });
}

export async function deleteTemplate(u: User, id: number) {
  const t = await getTemplate(id);
  if (!t) throw new Error("Template not found.");
  if (!canManage(u, t)) throw new Error("Only an administrator or the person who saved the template can delete it.");
  await q.run("DELETE FROM system_templates WHERE id = ?", id);
  audit(u, "Deleted system template", { entity: "system_template", id, details: { name: t.name } });
  return t.name;
}

export type ApplyPreview = { template: Template; problem: string | null; plan: ApplyPlan | null };

/** What applying the template to the system would do, or why it cannot. */
export async function previewApply(systemId: number, templateId: number): Promise<ApplyPreview | null> {
  const template = await getTemplate(templateId);
  if (!template) return null;
  if (!template.t) return { template, problem: "This template can no longer be read (it may have been removed in a spillage cleanup).", plan: null };
  const sys = await q.get<{ control_rev: string }>("SELECT control_rev FROM systems WHERE id = ?", systemId);
  if (!sys) return null;
  const have = (await q.get<{ n: number }>("SELECT COUNT(*) AS n FROM system_controls WHERE system_id = ?", systemId))!.n;
  let problem = applyProblem(template.t, { rev: sys.control_rev, controls: have });
  if (!problem && carriesContent(template.t)) {
    problem = classificationProblem({ name: `The system the template ${template.name} was saved from`, classification: template.t.classification }, { classification: await classificationOf(systemId) });
    if (problem) problem = problem.replace("Statements are not copied", "Statements and parameter values are not copied");
  }
  if (problem) return { template, problem, plan: null };
  const catalog = new Set((await q.all<{ id: string }>("SELECT id FROM controls WHERE rev = ? AND withdrawn = 0", sys.control_rev)).map((r) => r.id));
  const offered = new Map<number, Set<string>>();
  for (const r of await q.all<{ system_id: number; control_id: string }>(
    "SELECT sc.system_id, sc.control_id FROM system_controls sc JOIN systems s ON s.id = sc.system_id WHERE s.is_ccp = 1 AND s.disposed_at IS NULL AND sc.offered_as_common = 1")) {
    if (!offered.has(r.system_id)) offered.set(r.system_id, new Set());
    offered.get(r.system_id)!.add(r.control_id);
  }
  return { template, problem: null, plan: planApply(template.t, { rev: sys.control_rev, catalog, offered, systemId }) };
}

/** Applies the template to a system with no controls yet. The caller checks the editor role and the categorization. */
export async function applyTemplate(u: User, systemId: number, templateId: number): Promise<string> {
  return q.tx(async () => {
    const p = await previewApply(systemId, templateId);
    if (!p) throw new Error("Template not found.");
    if (p.problem || !p.plan) throw new Error(p.problem ?? "The template cannot be applied.");
    const { template, plan } = p;
    const tag = templateTag(template.id);
    for (const r of plan.rows) {
      await q.run(
        `INSERT INTO system_controls(system_id, control_id, origin, included, tailoring_justification, control_type, inherited_from, assess_frequency_days,
           impl_statement, responsible_role, param_values, copied_from, copied_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,${r.copied ? "datetime('now')" : "NULL"})`,
        systemId, r.control_id, r.origin, r.included, r.tailoring_justification, r.control_type, r.inherited_from, r.assess_frequency_days,
        r.impl_statement, r.responsible_role, r.param_values, r.copied ? tag : null);
    }
    await q.run("UPDATE systems SET baseline = COALESCE(?, baseline), include_privacy = CASE WHEN ? = 1 THEN 1 ELSE include_privacy END, updated_at = datetime('now') WHERE id = ?",
      template.t!.baseline, template.t!.privacy ? 1 : 0, systemId);
    audit(u, "Applied system template", { system: systemId, entity: "system_template", id: template.id, details: {
      name: template.name, controls: plan.rows.length, statements: plan.rows.filter((r) => r.copied).length,
      missing: plan.missing.length, provider_dropped: plan.providerDropped.length, external: plan.external.length } });
    return applyMessage(plan, template.name);
  });
}
