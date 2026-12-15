// Offline assessment workbook: one row per control and per SP 800-53A objective in an assessment's scope, filled in
// by the assessor away from the app and imported back. Pure.

export const RESULTS = ["Satisfied", "Other Than Satisfied", "Not Applicable"] as const;
export const SEVERITIES = ["Very Low", "Low", "Moderate", "High", "Very High"] as const;
export const METHODS = ["Examine", "Interview", "Test"] as const;
export const HEAD = ["Key", "Control", "Objective", "Determination statement", "Result", "Methods", "Evidence", "Finding", "Severity", "Result in app when exported", "Assessed in app"] as const;
export const SHEET = "Results";
export const META_SHEET = "About";

export type ScopeControl = { id: string; label: string; title: string; objectives: { id: string; label: string; text: string }[] };
export type Current = { result: string; methods: string; evidence: string; finding: string; severity: string | null; assessed_at: string };
export const key = (control: string, objective: string) => `${control}|${objective}`;

/** Workbook rows: the whole control first, then each objective with a determination statement. */
export function buildRows(scope: ScopeControl[], current: Map<string, Current>): (string | null)[][] {
  const out: (string | null)[][] = [];
  for (const c of scope) {
    const rows = [{ id: "", label: "", text: `${c.title} (whole control)` }, ...c.objectives];
    for (const o of rows) {
      const k = key(c.id, o.id), cur = current.get(k);
      out.push([k, c.label, o.label, o.text, cur?.result ?? "", cur?.methods ?? "", cur?.evidence ?? "", cur?.finding ?? "", cur?.severity ?? "", cur?.result ?? "", cur?.assessed_at ?? ""]);
    }
  }
  return out;
}

/** Accept the common ways assessors write a result; "Clear" removes one. null: blank; undefined: not recognized. */
export function normResult(v: string): string | null | undefined {
  const t = v.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (!t) return null;
  if (t === "clear") return "clear";
  if (["satisfied", "s", "compliant", "pass"].includes(t)) return "Satisfied";
  if (["other than satisfied", "ots", "o", "non compliant", "noncompliant", "fail"].includes(t)) return "Other Than Satisfied";
  if (["not applicable", "na", "n/a", "n a"].includes(t)) return "Not Applicable";
  return undefined;
}

function normMethods(v: string): string | undefined {
  const parts = v.split(/[,;/]+/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const m = METHODS.find((x) => x.toLowerCase() === p.toLowerCase());
    if (!m) return undefined;
    if (!out.includes(m)) out.push(m);
  }
  return out.join(", ");
}

export type Change = { control: string; objective: string; action: "create" | "update" | "clear"; result?: string; methods: string; evidence: string; finding: string; severity: string | null };
export type Plan = { changes: Change[]; unchanged: number; skippedBlank: number; conflicts: string[]; errors: string[] };

/**
 * Compare the workbook with the app. `labels` maps a control ID, or a row key, to how it reads in messages.
 * Rows with a blank Result are left alone. A row whose result in the app changed
 * after the workbook was exported is a conflict and is skipped unless `overwrite`. Any invalid row is an error, and
 * the caller applies nothing when there are errors.
 */
export function planImport(rows: string[][], ctx: { scope: Map<string, Set<string>>; labels: Map<string, string>; current: Map<string, Current>; exportedAt: string | null; overwrite: boolean }): Plan {
  const plan: Plan = { changes: [], unchanged: 0, skippedBlank: 0, conflicts: [], errors: [] };
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const line = i + 2;
    const [k = "", , , , rawResult = "", rawMethods = "", evidence = "", finding = "", rawSev = "", exportedResult = "", exportedAssessed = ""] = r.map((x) => String(x ?? "").trim());
    if (!k && !rawResult) return;
    const [control = "", objective = ""] = k.split("|");
    const label = ctx.labels.get(k) ?? `${ctx.labels.get(control) ?? control}${objective ? ` ${objective}` : ""}`;
    if (!ctx.scope.has(control) || (objective && !ctx.scope.get(control)!.has(objective))) { plan.errors.push(`Row ${line}: "${k}" is not part of this assessment; don't edit the Key column.`); return; }
    if (seen.has(k)) { plan.errors.push(`Row ${line}: ${label} appears more than once.`); return; }
    seen.add(k);
    const result = normResult(rawResult);
    if (result === undefined) { plan.errors.push(`Row ${line}: ${label} has an unknown result "${rawResult}"; use ${RESULTS.join(", ")} or Clear.`); return; }
    if (result === null) { plan.skippedBlank++; return; }
    const methods = normMethods(rawMethods);
    if (methods === undefined) { plan.errors.push(`Row ${line}: ${label} methods must be ${METHODS.join(", ")}.`); return; }
    const severity = rawSev ? SEVERITIES.find((x) => x.toLowerCase() === rawSev.toLowerCase()) ?? null : null;
    if (rawSev && !severity) { plan.errors.push(`Row ${line}: ${label} severity must be one of ${SEVERITIES.join(", ")}.`); return; }
    if (result === "Other Than Satisfied" && !finding) { plan.errors.push(`Row ${line}: ${label} is Other Than Satisfied but has no finding.`); return; }
    const cur = ctx.current.get(k);
    const after = { methods, evidence: evidence.slice(0, 8000), finding: finding.slice(0, 8000), severity };
    if (result === "clear") {
      if (!cur) { plan.unchanged++; return; }
    } else if (cur && cur.result === result && cur.methods === methods && cur.evidence === after.evidence && cur.finding === after.finding && (cur.severity ?? null) === severity) { plan.unchanged++; return; }
    // Someone changed this result in the app after the workbook was exported. The row carries when the app's result was
    // last saved, so a change to its evidence, finding or severity counts too, not only a different result.
    const changedSince = !!cur && (exportedAssessed
      ? cur.assessed_at !== exportedAssessed
      : !!ctx.exportedAt && cur.assessed_at > ctx.exportedAt && cur.result !== exportedResult);
    const removedSince = !cur && !!exportedResult;
    if ((changedSince || removedSince) && !ctx.overwrite) {
      const what = removedSince ? "cleared" : cur!.result === exportedResult ? "edited" : `changed to ${cur!.result}`;
      plan.conflicts.push(`${label}: ${what} in the app after this workbook was exported; kept the app's ${removedSince ? "state" : "result"}.`);
      return;
    }
    plan.changes.push({ control, objective, action: result === "clear" ? "clear" : cur ? "update" : "create", ...(result === "clear" ? {} : { result }), ...after });
  });
  return plan;
}

/** Read "Label: value" pairs from the About sheet. */
export function readMeta(rows: string[][]) {
  const m = new Map<string, string>();
  for (const r of rows) if (r[0] && r[1] !== undefined) m.set(String(r[0]).replace(/:$/, "").trim().toLowerCase(), String(r[1]).trim());
  return { assessmentId: Number(m.get("assessment id")) || null, exportedAt: m.get("exported (utc)") || null };
}
