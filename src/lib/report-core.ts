// Saved views and the report builder: a report is a source (systems, POA&M items, controls, inventory), the columns to
// show, up to a few filters and a sort. Every column and operator comes from the lists below, so a spec read from an
// address or a saved view can only ever produce these queries. Pure: report.ts runs them for the user's systems.
import { SEVERITIES, POAM_STATUSES, IMPL_STATUSES, CONTROL_TYPES, DECISIONS } from "./rmf.ts";
import { KINDS as COMPONENT_KINDS } from "./inventory-core.ts";

export type ColType = "text" | "choice" | "date" | "number";
export type Column = { key: string; label: string; sql: string; type: ColType; choices?: readonly string[]; default?: boolean };
export type Source = { id: string; label: string; noun: string; from: string; systemCol: string; columns: Column[]; order: string };

const SYS = (alias: string): Column[] => [
  { key: "system", label: "System", sql: `${alias}.name`, type: "text", default: true },
  { key: "acronym", label: "Acronym", sql: `COALESCE(${alias}.acronym, '')`, type: "text" },
  { key: "unit", label: "Organization unit", sql: "COALESCE(ou.name, '')", type: "text" },
];

export const SOURCES: [Source, Source, ...Source[]] = [
  { id: "systems", label: "Systems", noun: "system", from: "systems s LEFT JOIN org_units ou ON ou.id = s.org_unit_id", systemCol: "s.id", order: "s.name", columns: [
    { key: "name", label: "Name", sql: "s.name", type: "text", default: true },
    { key: "acronym", label: "Acronym", sql: "COALESCE(s.acronym, '')", type: "text", default: true },
    { key: "unit", label: "Organization unit", sql: "COALESCE(ou.name, '')", type: "text" },
    { key: "type", label: "System type", sql: "COALESCE(s.system_type, '')", type: "text" },
    { key: "impact", label: "Impact", sql: "CASE WHEN 'High' IN (s.conf, s.integ, s.avail) THEN 'High' WHEN 'Moderate' IN (s.conf, s.integ, s.avail) THEN 'Moderate' WHEN 'Low' IN (s.conf, s.integ, s.avail) THEN 'Low' ELSE '' END", type: "choice", choices: ["High", "Moderate", "Low"], default: true },
    { key: "step", label: "RMF step", sql: "COALESCE(s.current_step, '')", type: "text" },
    { key: "ato_status", label: "Authorization", sql: "COALESCE(s.ato_status, '')", type: "choice", choices: [...DECISIONS, "Not Authorized"], default: true },
    { key: "ato_expiration", label: "Authorization expires", sql: "COALESCE(s.ato_expiration, '')", type: "date", default: true },
    { key: "open_poam", label: "Open POA&M items", sql: "(SELECT COUNT(*) FROM poam_items p WHERE p.system_id = s.id AND p.status IN ('Open','Ongoing'))", type: "number", default: true },
    { key: "controls", label: "Selected controls", sql: "(SELECT COUNT(*) FROM system_controls sc WHERE sc.system_id = s.id AND sc.included = 1)", type: "number" },
    { key: "ccp", label: "Common control provider", sql: "CASE WHEN s.is_ccp = 1 THEN 'Yes' ELSE 'No' END", type: "choice", choices: ["Yes", "No"] },
    { key: "decommissioned", label: "Decommissioned", sql: "CASE WHEN s.disposed_at IS NULL THEN 'No' ELSE 'Yes' END", type: "choice", choices: ["Yes", "No"] },
  ] },
  { id: "poam", label: "POA&M items", noun: "item", from: "poam_items p JOIN systems s ON s.id = p.system_id LEFT JOIN org_units ou ON ou.id = s.org_unit_id", systemCol: "p.system_id", order: "p.scheduled_completion IS NULL, p.scheduled_completion, p.id", columns: [
    ...SYS("s"),
    { key: "id", label: "Item", sql: "p.id", type: "number" },
    { key: "weakness", label: "Weakness", sql: "p.weakness", type: "text", default: true },
    { key: "control", label: "Control", sql: "UPPER(COALESCE(p.control_id, ''))", type: "text", default: true },
    { key: "severity", label: "Severity", sql: "COALESCE(p.severity, '')", type: "choice", choices: [...SEVERITIES].reverse(), default: true },
    { key: "status", label: "Status", sql: "p.status", type: "choice", choices: POAM_STATUSES, default: true },
    { key: "source", label: "Source", sql: "COALESCE(p.source, '')", type: "text" },
    { key: "poc", label: "Point of contact", sql: "COALESCE(p.poc, '')", type: "text" },
    { key: "due", label: "Scheduled completion", sql: "COALESCE(p.scheduled_completion, '')", type: "date", default: true },
    { key: "completed", label: "Completed", sql: "COALESCE(p.completed_at, '')", type: "date" },
    { key: "acceptance_expires", label: "Risk acceptance expires", sql: "COALESCE(p.acceptance_expires, '')", type: "date" },
    { key: "created", label: "Created", sql: "substr(p.created_at, 1, 10)", type: "date" },
  ] },
  { id: "controls", label: "Control implementations", noun: "control", from: "system_controls sc JOIN systems s ON s.id = sc.system_id LEFT JOIN org_units ou ON ou.id = s.org_unit_id LEFT JOIN controls c ON c.id = sc.control_id", systemCol: "sc.system_id", order: "s.name, c.sort_id", columns: [
    ...SYS("s"),
    { key: "control", label: "Control", sql: "COALESCE(c.label, UPPER(sc.control_id))", type: "text", default: true },
    { key: "title", label: "Title", sql: "COALESCE(c.title, '')", type: "text", default: true },
    { key: "family", label: "Family", sql: "UPPER(COALESCE(c.family_id, ''))", type: "text" },
    { key: "selected", label: "Selected", sql: "CASE WHEN sc.included = 1 THEN 'Yes' ELSE 'No' END", type: "choice", choices: ["Yes", "No"] },
    { key: "type", label: "Control type", sql: "COALESCE(sc.control_type, '')", type: "choice", choices: CONTROL_TYPES },
    { key: "status", label: "Implementation status", sql: "COALESCE(sc.impl_status, '')", type: "choice", choices: IMPL_STATUSES, default: true },
    { key: "assess", label: "Assessment result", sql: "COALESCE(sc.assess_status, '')", type: "text", default: true },
    { key: "last_assessed", label: "Last assessed", sql: "COALESCE(sc.last_assessed, '')", type: "date" },
    { key: "role", label: "Responsible role", sql: "COALESCE(sc.responsible_role, '')", type: "text" },
    { key: "has_statement", label: "Has a statement", sql: "CASE WHEN TRIM(COALESCE(sc.impl_statement, '')) <> '' THEN 'Yes' ELSE 'No' END", type: "choice", choices: ["Yes", "No"] },
    { key: "copied", label: "Copied, not yet reviewed", sql: "CASE WHEN sc.copied_from IS NULL THEN 'No' ELSE 'Yes' END", type: "choice", choices: ["Yes", "No"] },
  ] },
  { id: "inventory", label: "Inventory", noun: "component", from: "components k JOIN systems s ON s.id = k.system_id LEFT JOIN org_units ou ON ou.id = s.org_unit_id", systemCol: "k.system_id", order: "s.name, k.name", columns: [
    ...SYS("s"),
    { key: "name", label: "Name", sql: "k.name", type: "text", default: true },
    { key: "kind", label: "Kind", sql: "COALESCE(k.kind, '')", type: "choice", choices: COMPONENT_KINDS, default: true },
    { key: "vendor", label: "Vendor", sql: "COALESCE(k.vendor, '')", type: "text", default: true },
    { key: "version", label: "Version", sql: "COALESCE(k.version, '')", type: "text", default: true },
    { key: "os", label: "Operating system", sql: "COALESCE(k.os, '')", type: "text" },
    { key: "location", label: "Location", sql: "COALESCE(k.location, '')", type: "text" },
    { key: "host", label: "IP or FQDN", sql: "COALESCE(k.ip_or_fqdn, '')", type: "text" },
    { key: "approval", label: "Approval", sql: "COALESCE(k.approval_status, '')", type: "text" },
    { key: "eol", label: "End of life", sql: "COALESCE(NULLIF(k.extended_eol_date, ''), k.eol_date, '')", type: "date", default: true },
    { key: "public", label: "Public facing", sql: "CASE WHEN k.public_facing = 1 THEN 'Yes' ELSE 'No' END", type: "choice", choices: ["Yes", "No"] },
  ] },
];

export const OPS: Record<ColType, { id: string; label: string }[]> = {
  text: [{ id: "contains", label: "contains" }, { id: "eq", label: "is" }, { id: "ne", label: "is not" }, { id: "empty", label: "is empty" }, { id: "filled", label: "is not empty" }],
  choice: [{ id: "eq", label: "is" }, { id: "ne", label: "is not" }, { id: "empty", label: "is empty" }, { id: "filled", label: "is not empty" }],
  date: [{ id: "before", label: "is before" }, { id: "after", label: "is on or after" }, { id: "within", label: "is within the next (days)" }, { id: "past", label: "has passed" }, { id: "empty", label: "is empty" }, { id: "filled", label: "is not empty" }],
  number: [{ id: "eq", label: "=" }, { id: "gt", label: ">" }, { id: "lt", label: "<" }],
};
const NO_VALUE = new Set(["empty", "filled", "past"]);
export const needsValue = (op: string) => !NO_VALUE.has(op);

export const MAX_FILTERS = 4;
export const MAX_COLUMNS = 14;
export const PREVIEW_ROWS = 200;
export const EXPORT_ROWS = 50_000;
export const VIEW_NAME_MAX = 120;

export type Filter = { col: string; op: string; value: string };
export type Spec = { source: string; columns: string[]; filters: Filter[]; sort: string; dir: "asc" | "desc" };

export const sourceOf = (id: string) => SOURCES.find((s) => s.id === id);
export function defaultSpec(source = "poam"): Spec {
  const s = sourceOf(source) ?? SOURCES[1];
  return { source: s.id, columns: s.columns.filter((c) => c.default).map((c) => c.key), filters: [], sort: "", dir: "asc" };
}

/** Keeps only known columns and operators, so whatever arrives (address, form, saved JSON) is safe to run. */
export function cleanSpec(raw: unknown): Spec {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof Spec, unknown>>;
  const src = sourceOf(String(r.source ?? "")) ?? SOURCES[1];
  const col = (k: unknown) => src.columns.find((c) => c.key === k);
  const columns = (Array.isArray(r.columns) ? r.columns : []).filter((k, i, a) => col(k) && a.indexOf(k) === i).slice(0, MAX_COLUMNS) as string[];
  const filters = (Array.isArray(r.filters) ? r.filters : []).flatMap((f): Filter[] => {
    const x = (f ?? {}) as Partial<Filter>;
    const c = col(x.col);
    if (!c || !OPS[c.type].some((o) => o.id === x.op)) return [];
    const value = String(x.value ?? "").trim().slice(0, 200);
    if (needsValue(x.op!) && !value) return [];
    if (c.type === "date" && (x.op === "before" || x.op === "after") && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return [];
    if ((c.type === "number" || x.op === "within") && !/^-?\d{1,9}$/.test(value)) return [];
    return [{ col: c.key, op: x.op!, value: needsValue(x.op!) ? value : "" }];
  }).slice(0, MAX_FILTERS);
  return { source: src.id, columns: columns.length ? columns : defaultSpec(src.id).columns, filters, sort: col(r.sort) ? String(r.sort) : "", dir: r.dir === "desc" ? "desc" : "asc" };
}

/** The spec from the builder form's fields (GET): source, col (repeated), f1c/f1o/f1v ... f4, sort, dir. */
export function specFromParams(get: (k: string) => string | undefined, getAll: (k: string) => string[]): Spec {
  const filters = Array.from({ length: MAX_FILTERS }, (_, i) => ({ col: get(`f${i + 1}c`) ?? "", op: get(`f${i + 1}o`) ?? "", value: get(`f${i + 1}v`) ?? "" }));
  return cleanSpec({ source: get("source"), columns: getAll("col"), filters, sort: get("sort"), dir: get("dir") });
}

/** The same spec as address parameters, for links and the CSV download. */
export function specParams(s: Spec): URLSearchParams {
  const p = new URLSearchParams({ source: s.source });
  for (const c of s.columns) p.append("col", c);
  s.filters.forEach((f, i) => { p.set(`f${i + 1}c`, f.col); p.set(`f${i + 1}o`, f.op); if (f.value) p.set(`f${i + 1}v`, f.value); });
  if (s.sort) { p.set("sort", s.sort); p.set("dir", s.dir); }
  return p;
}

const likeEscape = (v: string) => `%${v.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

/**
 * The query for a spec over the systems a user may see (`vis`: "all" or the ids). Every piece of SQL comes from SOURCES;
 * filter values are bound parameters.
 */
export function buildQuery(s: Spec, vis: number[] | "all", today: string, limit: number): { sql: string; args: (string | number)[]; columns: Column[] } {
  const src = sourceOf(s.source)!;
  const cols = s.columns.map((k) => src.columns.find((c) => c.key === k)!);
  const where: string[] = [], args: (string | number)[] = [];
  if (vis !== "all") {
    if (!vis.length) where.push("1 = 0");
    else { where.push(`${src.systemCol} IN (${vis.map(() => "?").join(",")})`); args.push(...vis); }
  }
  if (src.id !== "systems") where.push("s.disposed_at IS NULL");
  for (const f of s.filters) {
    const c = src.columns.find((x) => x.key === f.col)!;
    const e = c.sql;
    switch (f.op) {
      case "contains": where.push(`lower(${e}) LIKE lower(?) ESCAPE '\\'`); args.push(likeEscape(f.value)); break;
      case "eq": where.push(c.type === "number" ? `${e} = ?` : `lower(${e}) = lower(?)`); args.push(c.type === "number" ? Number(f.value) : f.value); break;
      case "ne": where.push(`lower(${e}) <> lower(?)`); args.push(f.value); break;
      case "gt": where.push(`${e} > ?`); args.push(Number(f.value)); break;
      case "lt": where.push(`${e} < ?`); args.push(Number(f.value)); break;
      case "empty": where.push(`${e} = ''`); break;
      case "filled": where.push(`${e} <> ''`); break;
      case "before": where.push(`${e} <> '' AND ${e} < ?`); args.push(f.value); break;
      case "after": where.push(`${e} >= ?`); args.push(f.value); break;
      case "past": where.push(`${e} <> '' AND ${e} < ?`); args.push(today); break;
      case "within": where.push(`${e} >= ? AND ${e} <= ?`); args.push(today, addDays(today, Number(f.value))); break;
    }
  }
  const sortCol = s.sort ? src.columns.find((c) => c.key === s.sort) : undefined;
  const order = sortCol ? `${sortCol.sql} ${s.dir === "desc" ? "DESC" : "ASC"}, ${src.order}` : src.order;
  const sql = `SELECT ${cols.map((c, i) => `${c.sql} AS c${i}`).join(", ")} FROM ${src.from}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order} LIMIT ${Math.max(1, Math.floor(limit))}`;
  return { sql, args, columns: cols };
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** One line saying what the report shows, for the saved views list and the page heading. */
export function describe(s: Spec): string {
  const src = sourceOf(s.source)!;
  const parts = s.filters.map((f) => {
    const c = src.columns.find((x) => x.key === f.col)!;
    const op = OPS[c.type].find((o) => o.id === f.op)!.label;
    return `${c.label.toLowerCase()} ${op}${f.value ? ` ${f.value}` : ""}`;
  });
  return `${src.label}${parts.length ? ` where ${parts.join(" and ")}` : ""}`;
}

export function viewNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "Give the view a name.";
  if (n.length > VIEW_NAME_MAX) return `Keep the name to ${VIEW_NAME_MAX} characters.`;
  return null;
}
