// A GRC tool's CSV, Excel or JSON export of POA&M items or assessment results, read through a column mapping the system's
// ISSO sets (docs/GRC-SYNC-DESIGN.md, step 3). No vendor schema is assumed: Archer, Xacta and other exports differ by
// customer. Rows become the same records the OSCAL import plans (OscalPoamItem, OscalResult), so preview, apply,
// ownership and closure validation are shared. Pure.
import { controlFrom, type OscalPoamItem, type OscalResult, type OscalFinding } from "./oscal-results-import-core.ts";
import type { SspControl } from "./oscal-import-core.ts";
import { isDate } from "./accred-core.ts";

export type GrcKind = "poam" | "ar" | "ctl";
/** The fields a mapping names, per kind; the first ones are required. */
export const GRC_FIELDS: Record<GrcKind, { key: string; label: string; required?: boolean; help?: string }[]> = {
  poam: [
    { key: "id", label: "Record ID", required: true, help: "The tool's own ID for the item, so a later export updates it" },
    { key: "title", label: "Weakness / title", required: true },
    { key: "description", label: "Description" },
    { key: "control", label: "Control (e.g. AC-2(1))" },
    { key: "severity", label: "Severity" },
    { key: "status", label: "Status" },
    { key: "due", label: "Scheduled completion date" },
    { key: "remediation", label: "Remediation plan" },
    { key: "remarks", label: "Remarks / comments" },
  ],
  ctl: [
    { key: "control", label: "Control (e.g. AC-2(1))", required: true },
    { key: "status", label: "Implementation status" },
    { key: "statement", label: "Implementation statement / narrative" },
    { key: "responsible", label: "Responsible role" },
    { key: "designation", label: "Designation (system-specific, hybrid, common)" },
  ],
  ar: [
    { key: "control", label: "Control (e.g. AC-2(1))", required: true },
    { key: "result", label: "Result", required: true },
    { key: "objective", label: "Objective ID (e.g. ac-2_obj.a-1)", help: "Leave empty when results are per control" },
    { key: "assessment", label: "Assessment ID or name", help: "Rows are grouped into one assessment per value; empty: the whole file is one assessment" },
    { key: "finding", label: "Finding text" },
    { key: "evidence", label: "Evidence / observation" },
  ],
};

/** Value lists that translate the tool's words into RAMP's, as "their value = RAMP value; ...". */
/** The allowed values of one of a kind's value maps (the index is fixed by the code that reads that kind). */
const targetsOf = (kind: GrcKind, i: number): readonly string[] => GRC_VALUE_MAPS[kind][i]?.targets ?? [];

export const GRC_VALUE_MAPS: Record<GrcKind, { key: string; label: string; targets: readonly string[]; example: string }[]> = {
  poam: [
    { key: "statusValues", label: "Status values", targets: ["Open", "Ongoing", "Risk Accepted", "Completed", "Closed"], example: "New=Open; In Progress=Ongoing; Accepted=Risk Accepted; Closed=Completed" },
    { key: "severityValues", label: "Severity values", targets: ["Very Low", "Low", "Moderate", "High", "Very High"], example: "Critical=Very High; High=High; Medium=Moderate; Low=Low" },
  ],
  ctl: [
    { key: "statusValues", label: "Implementation status values", targets: ["Planned", "Implemented", "Partially Implemented", "Not Implemented", "Alternative Implementation", "Not Applicable"], example: "In Place=Implemented; Partial=Partially Implemented; Planned=Planned; N/A=Not Applicable" },
    { key: "designationValues", label: "Designation values", targets: ["System-Specific", "Hybrid", "Common"], example: "System=System-Specific; Shared=Hybrid; Inherited=Common" },
  ],
  ar: [
    { key: "resultValues", label: "Result values", targets: ["Satisfied", "Other Than Satisfied", "Not Applicable"], example: "Pass=Satisfied; Fail=Other Than Satisfied; N/A=Not Applicable" },
  ],
};

export type GrcMapping = Record<string, string>;

/** "a=B; c=D" into a case-insensitive lookup whose values must be among `targets`. */
export function parseValueMap(text: string | undefined, targets: readonly string[]): { map: Map<string, string>; problems: string[] } {
  const map = new Map<string, string>(), problems: string[] = [];
  for (const part of (text ?? "").split(/[;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const i = part.lastIndexOf("=");
    if (i <= 0) { problems.push(`"${part}" needs the form their value=RAMP value`); continue; }
    const from = part.slice(0, i).trim().toLowerCase(), to = part.slice(i + 1).trim();
    const t = targets.find((x) => x.toLowerCase() === to.toLowerCase());
    if (!t) { problems.push(`"${to}" isn't one of ${targets.join(", ")}`); continue; }
    map.set(from, t);
  }
  return { map, problems };
}

/** Problems with a mapping: required fields not chosen, a column not in the file, a bad value list. */
export function mappingProblems(kind: GrcKind, m: GrcMapping, headers: string[]): string[] {
  const out: string[] = [];
  for (const f of GRC_FIELDS[kind]) {
    const col = (m[f.key] ?? "").trim();
    if (f.required && !col) out.push(`Choose the column for ${f.label}.`);
    if (col && !headers.includes(col)) out.push(`The file has no column "${col}" (for ${f.label}).`);
  }
  for (const v of GRC_VALUE_MAPS[kind]) out.push(...parseValueMap(m[v.key], v.targets).problems.map((p) => `${v.label}: ${p}.`));
  return out;
}

const cell = (r: Record<string, string>, col: string | undefined) => (col ? (r[col] ?? "").trim() : "");
const lookup = (map: Map<string, string>, targets: readonly string[], v: string) => map.get(v.toLowerCase()) ?? targets.find((t) => t.toLowerCase() === v.toLowerCase()) ?? null;

/** A date as YYYY-MM-DD from ISO, M/D/YYYY or an Excel day number; null otherwise. */
export function dateOf(v: string): string | null {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return isDate(t.slice(0, 10)) ? t.slice(0, 10) : null;
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) { const [, mo = "", dd = "", yy = ""] = us; const d = `${yy}-${mo.padStart(2, "0")}-${dd.padStart(2, "0")}`; return isDate(d) ? d : null; }
  if (/^\d{5}(\.\d+)?$/.test(t)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000); return d.toISOString().slice(0, 10); }
  return null;
}

export function mappedPoamItems(rows: Record<string, string>[], m: GrcMapping): { items: OscalPoamItem[]; warnings: string[] } {
  const sv = parseValueMap(m.statusValues, targetsOf("poam", 0)).map, sev = parseValueMap(m.severityValues, targetsOf("poam", 1)).map;
  const items: OscalPoamItem[] = [], seen = new Set<string>(), warn: string[] = [];
  let noId = 0, dup = 0, oddStatus = new Set<string>(), oddSev = new Set<string>(), badControl = 0, badDate = 0;
  for (const r of rows) {
    const id = cell(r, m.id), title = cell(r, m.title);
    if (!id || !title) { noId++; continue; }
    if (seen.has(id)) { dup++; continue; }
    seen.add(id);
    const st = cell(r, m.status), status = st ? lookup(sv, targetsOf("poam", 0), st) : null;
    if (st && !status) oddStatus.add(st);
    const sv2 = cell(r, m.severity), severity = sv2 ? lookup(sev, targetsOf("poam", 1), sv2) : null;
    if (sv2 && !severity) oddSev.add(sv2);
    const c = cell(r, m.control), control = c ? controlFrom(c) || null : null;
    if (c && !control) badControl++;
    const d = cell(r, m.due), due = d ? dateOf(d) : null;
    if (d && !due) badDate++;
    items.push({ uuid: id.slice(0, 200), title: title.slice(0, 300), description: cell(r, m.description), control, severity, status, statusOrig: st, deadline: due, remediation: cell(r, m.remediation).slice(0, 4000), milestones: [], remarks: cell(r, m.remarks), ownId: null });
  }
  if (noId) warn.push(`${noId} row(s) without a record ID or title, left out.`);
  if (dup) warn.push(`${dup} row(s) repeat a record ID already read, left out.`);
  if (oddStatus.size) warn.push(`Status values not in your list, left as they are here (new items start Open): ${[...oddStatus].slice(0, 8).join(", ")}.`);
  if (oddSev.size) warn.push(`Severity values not in your list (new items start Moderate): ${[...oddSev].slice(0, 8).join(", ")}.`);
  if (badControl) warn.push(`${badControl} row(s) name a control RAMP can't read, imported without one.`);
  if (badDate) warn.push(`${badDate} row(s) have a date RAMP can't read (use YYYY-MM-DD or M/D/YYYY), imported without one.`);
  return { items, warnings: warn };
}

/**
 * Rows grouped into one result per assessment value (or one for the file), with a result per control or objective.
 * A result's ID is the source, the kind and the assessment value, so the same assessment exported again updates.
 */
export function mappedResults(rows: Record<string, string>[], m: GrcMapping, opts: { source: string; fileTitle: string }): { results: OscalResult[]; warnings: string[] } {
  const rv = parseValueMap(m.resultValues, targetsOf("ar", 0)).map;
  const groups = new Map<string, OscalFinding[]>(), warn: string[] = [];
  let badControl = 0, oddResult = new Set<string>();
  for (const r of rows) {
    const control = controlFrom(cell(r, m.control));
    if (!control) { badControl++; continue; }
    const rv0 = cell(r, m.result), result = lookup(rv, targetsOf("ar", 0), rv0) as OscalFinding["result"] | null;
    if (!result) { oddResult.add(rv0 || "(empty)"); continue; }
    const obj = cell(r, m.objective).toLowerCase();
    const objective = obj && obj.startsWith(`${control}_obj`) && obj !== `${control}_obj` ? obj : "";
    const g = cell(r, m.assessment) || opts.fileTitle;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push({ uuid: "", control, objective, result, finding: result === "Other Than Satisfied" ? cell(r, m.finding).slice(0, 8000) || "Reported as not satisfied." : "", evidence: cell(r, m.evidence).slice(0, 8000) });
  }
  if (badControl) warn.push(`${badControl} row(s) without a control RAMP can read, left out.`);
  if (oddResult.size) warn.push(`Result values not in your list, left out: ${[...oddResult].slice(0, 8).join(", ")}.`);
  const results: OscalResult[] = [...groups].map(([name, findings]) => ({ uuid: `mapped:${opts.source}:${name}`.slice(0, 300), title: name.slice(0, 300), description: `Imported from ${opts.source}.`, start: null, end: null, findings, skipped: 0 }));
  return { results, warnings: warn };
}

/**
 * Rows to control implementations, the same records the OSCAL SSP import plans (fill or overwrite, controls not selected
 * here offered separately). One row per control; a repeated control keeps the first row.
 */
export function mappedControls(rows: Record<string, string>[], m: GrcMapping): { controls: SspControl[]; warnings: string[] } {
  const st = parseValueMap(m.statusValues, targetsOf("ctl", 0)).map, dv = parseValueMap(m.designationValues, targetsOf("ctl", 1)).map;
  const out: SspControl[] = [], seen = new Set<string>(), warn: string[] = [];
  let bad = 0, dup = 0;
  const oddStatus = new Set<string>(), oddDes = new Set<string>();
  for (const r of rows) {
    const id = controlFrom(cell(r, m.control));
    if (!id) { bad++; continue; }
    if (seen.has(id)) { dup++; continue; }
    seen.add(id);
    const sv = cell(r, m.status), status = sv ? lookup(st, targetsOf("ctl", 0), sv) : null;
    if (sv && !status) oddStatus.add(sv);
    const d = cell(r, m.designation), controlType = d ? lookup(dv, targetsOf("ctl", 1), d) : null;
    if (d && !controlType) oddDes.add(d);
    out.push({ id, status, statement: cell(r, m.statement).slice(0, 20000), responsible: cell(r, m.responsible).slice(0, 300), controlType, params: {} });
  }
  if (bad) warn.push(`${bad} row(s) without a control RAMP can read, left out.`);
  if (dup) warn.push(`${dup} row(s) repeat a control already read; the first row is used.`);
  if (oddStatus.size) warn.push(`Implementation status values not in your list, left as they are here: ${[...oddStatus].slice(0, 8).join(", ")}.`);
  if (oddDes.size) warn.push(`Designation values not in your list, left as they are here: ${[...oddDes].slice(0, 8).join(", ")}.`);
  return { controls: out, warnings: warn };
}
