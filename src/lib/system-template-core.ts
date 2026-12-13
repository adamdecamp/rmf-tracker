/**
 * System templates: a saved control selection (baseline, overlays, tailoring, allocation and inheritance), and if the
 * person saving it chooses, the implementation statements, responsible roles and parameter values, taken from one
 * system so that the next system of the same kind starts from it instead of from a bare baseline (S-1, S-2, S-3, I-1).
 *
 * Pure functions: building the saved form from a system's rows, reading it back, and planning what applying it to a new
 * system would write. The server module (system-templates.ts) reads and writes the database.
 */

export const TEMPLATE_FORMAT = "rmf-tracker-system-template/1";
export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 1000;
/** The mark on a statement copied from a template, read by statement-copy.ts to name where it came from. */
export const templateTag = (id: number) => `template:${id}`;
export const parseTemplateTag = (tag: string | null | undefined): number | null => {
  const m = /^template:([1-9]\d{0,8})$/.exec(tag ?? "");
  return m ? Number(m[1]) : null;
};

export type TemplateControl = {
  id: string;
  origin: string;
  included: boolean;
  tailoring: string;
  type: string;
  /** The common control provider system it was inherited from, if any. */
  inheritedFrom: number | null;
  /** Inherited from one of the source system's external (cloud) providers, which belong to that system only. */
  external: boolean;
  frequency: number;
  statement?: string;
  role?: string;
  params?: Record<string, string>;
};

export type TemplateData = {
  format: typeof TEMPLATE_FORMAT;
  rev: string;
  baseline: string | null;
  privacy: boolean;
  /** The source system's classification when saved; statements are not copied down to a lower one. */
  classification: string;
  controls: TemplateControl[];
};

export type SourceRow = {
  control_id: string; origin: string; included: number; tailoring_justification: string; control_type: string;
  inherited_from: number | null; provider_id: number | null; assess_frequency_days: number;
  impl_statement: string; responsible_role: string; param_values: string;
};

export type BuildOptions = { statements: boolean; params: boolean };

const parseParams = (raw: string | null | undefined): Record<string, string> => {
  try {
    const v = JSON.parse(raw || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string" && x.trim() !== "")) as Record<string, string>;
  } catch { return {}; }
};

/** The saved form of a system's control selection. Statements and parameter values only when asked for. */
export function buildTemplate(src: { rev: string; baseline: string | null; privacy: boolean; classification: string }, rows: SourceRow[], opts: BuildOptions): TemplateData {
  return {
    format: TEMPLATE_FORMAT,
    rev: src.rev,
    baseline: src.baseline,
    privacy: src.privacy,
    classification: src.classification,
    controls: rows.map((r) => {
      const c: TemplateControl = {
        id: r.control_id, origin: r.origin, included: !!r.included, tailoring: r.tailoring_justification ?? "",
        type: r.control_type, inheritedFrom: r.inherited_from ?? null, external: r.provider_id != null,
        frequency: r.assess_frequency_days,
      };
      if (opts.statements && r.impl_statement?.trim()) { c.statement = r.impl_statement; if (r.responsible_role?.trim()) c.role = r.responsible_role; }
      if (opts.params) { const p = parseParams(r.param_values); if (Object.keys(p).length) c.params = p; }
      return c;
    }),
  };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Reads a saved template back, or null when it is not one (for example after a spillage cleanup redacted it). */
export function parseTemplate(raw: string | null | undefined): TemplateData | null {
  let v: unknown;
  try { v = JSON.parse(raw ?? ""); } catch { return null; }
  const t = v as Partial<TemplateData> | null;
  if (!t || t.format !== TEMPLATE_FORMAT || typeof t.rev !== "string" || !Array.isArray(t.controls)) return null;
  const controls: TemplateControl[] = [];
  for (const x of t.controls as Partial<TemplateControl>[]) {
    if (!x || typeof x.id !== "string" || !x.id) return null;
    const c: TemplateControl = {
      id: x.id, origin: str(x.origin) || "added", included: x.included !== false, tailoring: str(x.tailoring),
      type: str(x.type) || "System-Specific", inheritedFrom: Number.isInteger(x.inheritedFrom) && (x.inheritedFrom as number) > 0 ? (x.inheritedFrom as number) : null,
      external: !!x.external, frequency: Number.isInteger(x.frequency) && (x.frequency as number) > 0 ? (x.frequency as number) : 365,
    };
    if (typeof x.statement === "string" && x.statement.trim()) c.statement = x.statement;
    if (typeof x.role === "string" && x.role.trim()) c.role = x.role;
    if (x.params && typeof x.params === "object" && !Array.isArray(x.params)) { const p = parseParams(JSON.stringify(x.params)); if (Object.keys(p).length) c.params = p; }
    controls.push(c);
  }
  return { format: TEMPLATE_FORMAT, rev: t.rev, baseline: typeof t.baseline === "string" && t.baseline ? t.baseline : null, privacy: !!t.privacy, classification: str(t.classification), controls };
}

export type TemplateStats = { controls: number; tailoredOut: number; statements: number; params: number; inherited: number };
export function templateStats(t: TemplateData): TemplateStats {
  const s: TemplateStats = { controls: 0, tailoredOut: 0, statements: 0, params: 0, inherited: 0 };
  for (const c of t.controls) {
    if (c.included) s.controls++; else s.tailoredOut++;
    if (c.statement) s.statements++;
    if (c.params) s.params++;
    if (c.inheritedFrom || c.external) s.inherited++;
  }
  return s;
}
/** Whether applying the template would copy any of the source system's own wording or values. */
export const carriesContent = (t: TemplateData) => t.controls.some((c) => c.statement || c.params);

export function templateProblem(name: string, description: string): string | null {
  if (!name.trim()) return "Give the template a name.";
  if (name.trim().length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters.`;
  if (description.length > DESCRIPTION_MAX) return `Keep the description to ${DESCRIPTION_MAX} characters.`;
  return null;
}

/** What applying writes for one control. */
export type ApplyRow = {
  control_id: string; origin: string; included: number; tailoring_justification: string; control_type: string;
  inherited_from: number | null; assess_frequency_days: number;
  impl_statement: string; responsible_role: string; param_values: string;
  /** The statement came from the template, so it is marked as a copy to review. */
  copied: boolean;
};

export type ApplyPlan = {
  rows: ApplyRow[];
  /** Controls no longer in the catalog (withdrawn or not loaded), by id. */
  missing: string[];
  /** Controls whose provider system no longer offers them as common controls: kept, without the provider. */
  providerDropped: string[];
  /** Controls inherited from the source system's own external provider: kept, without the provider. */
  external: string[];
};

export type ApplyContext = {
  rev: string;
  /** Control ids in the catalog for the receiving system's revision, not withdrawn. */
  catalog: Set<string>;
  /** For each common control provider that can still be inherited from, the controls it offers. */
  offered: Map<number, Set<string>>;
  /** The receiving system, which a template saved from it must not inherit from itself. */
  systemId: number;
};

/** Why the template cannot be applied to this system, or null. */
export function applyProblem(t: TemplateData, to: { rev: string; controls: number }): string | null {
  if (to.controls > 0) return "This system already has controls selected. A template can be applied only to a system with none, so nothing it holds is overwritten.";
  if (t.rev !== to.rev) return `The template was saved from a ${t.rev === "rev4" ? "Rev. 4" : "Rev. 5"} system and this system uses ${to.rev === "rev4" ? "Rev. 4" : "Rev. 5"}. Change the revision under Prepare, or use a template of the same revision.`;
  return null;
}

/** What applying the template to a system with no controls yet would write. */
export function planApply(t: TemplateData, ctx: ApplyContext): ApplyPlan {
  const plan: ApplyPlan = { rows: [], missing: [], providerDropped: [], external: [] };
  const seen = new Set<string>();
  for (const c of t.controls) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (!ctx.catalog.has(c.id)) { plan.missing.push(c.id); continue; }
    let from = c.inheritedFrom;
    if (from != null && (from === ctx.systemId || !ctx.offered.get(from)?.has(c.id))) { plan.providerDropped.push(c.id); from = null; }
    if (c.external) plan.external.push(c.id);
    plan.rows.push({
      control_id: c.id, origin: c.origin, included: c.included ? 1 : 0, tailoring_justification: c.tailoring,
      control_type: c.type, inherited_from: from, assess_frequency_days: c.frequency,
      impl_statement: c.statement ?? "", responsible_role: c.role ?? "", param_values: JSON.stringify(c.params ?? {}),
      copied: !!c.statement,
    });
  }
  return plan;
}

export function applyMessage(p: ApplyPlan, name: string): string {
  const n = p.rows.length, st = p.rows.filter((r) => r.copied).length;
  const parts = [`Applied the template ${name}: ${n} control${n === 1 ? "" : "s"}${st ? `, ${st} statement${st === 1 ? "" : "s"} to review` : ""}.`];
  if (p.missing.length) parts.push(`${p.missing.length} not in the catalog and skipped.`);
  if (p.providerDropped.length + p.external.length) parts.push(`${p.providerDropped.length + p.external.length} inherited control(s) need their provider chosen again.`);
  return parts.join(" ");
}
