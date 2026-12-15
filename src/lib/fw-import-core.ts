// Reading 800-171 / CMMC results from a spreadsheet: this app's own results CSV, a findings report saved as CSV or .xlsx,
// or any table with a requirement column and a result column. Pure: the server reads the file and saves the results.
import type { Req, Result } from "./frameworks-core.ts";

export const isResultsHeader = (row: string[]) => {
  const cells = row.map((c) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " "));
  return cells.some((c) => REQ_COL.test(c) || OBJ_COL.test(c)) && cells.some((c) => RESULT_COL.test(c) || REQ_RESULT_COL.test(c) || OBJ_RESULT_COL.test(c));
};
// Column names this app's exports use, and those a C3PAO's findings workbook commonly uses.
const REQ_COL = /^(requirement|requirement id|security requirement|security requirement id|practice|practice id|control|control id|id|req)$/;
const OBJ_COL = /^(objective|objective id|assessment objective|assessment objective id|determination statement|determination statement id)$/;
const RESULT_COL = /^(result|status|assessment result|finding|determination|assessment finding|met\/not met)$/;
const REQ_RESULT_COL = /^requirement result$/;
const OBJ_RESULT_COL = /^(objective result|objective status|objective determination)$/;
const NOTE_COL = /^(notes?|comments?|assessor notes|assessor comments?|remarks|rationale|finding description|finding details|observations?|evidence notes)$/;
const PARTIAL_COL = /^partially effective$/;

/** "Met", "NOT MET", "Not-Met", "N/A", "not applicable"... to a result; "" or "Not assessed" means no result given. */
export function readResult(v: string): Result | null | "bad" {
  const s = v.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (!s || s === "not assessed" || s === "—") return null;
  if (s === "met" || s === "satisfied") return "MET";
  if (s === "not met" || s === "notmet" || s === "other than satisfied") return "NOT MET";
  if (s === "n/a" || s === "na" || s === "not applicable") return "N/A";
  return "bad";
}

export type ImportRow = { line: number; req: string; result: Result | null; partial: boolean; note: string | null };
/** One objective's finding (a row that names an assessment objective). */
export type ObjectiveRow = { line: number; req: string; obj: string; result: Result | null; note: string | null };

/**
 * The objective a cell names, among the requirement's: its full identifier (3.1.1[a], A.03.01.01.a, ...), the
 * requirement's own identifier with the objective's letter (AC.L2-3.1.1[a]), or the letter alone ([a], a, or a Level 3
 * parameter objective's ODP1) when the requirement is in its own column.
 */
export function objectiveOf(cell: string, r: Req): string | null {
  const c = cell.trim().toLowerCase().replace(/\s+/g, "");
  if (!c) return null;
  const exact = r.objectives.find((o) => o.id.toLowerCase() === c);
  if (exact) return exact.id;
  const tail = (id: string) => { const m = id.toLowerCase().match(/(\[[^\]]+\]|\.[a-z0-9]+|odp\[\d+\])$/); return m ? (m[1] ?? "").replace(/^\./, "").replace(/^\[|\]$/g, "") : null; };
  const want = c.match(/\[([^\]]+)\]$/)?.[1] ?? (/^([a-z]{1,3}|odp\d+)$/.test(c) ? c : c.match(/\.([a-z]{1,3})$/)?.[1] ?? null);
  if (!want) return null;
  const hit = r.objectives.filter((o) => tail(o.id) === want);
  return hit.length === 1 ? (hit[0]?.id ?? null) : null;
}

/**
 * The rows of a results table, matched to the assessment's requirements. A requirement may be named by its own identifier
 * (AC.L2-3.1.1) or by the SP 800-171 number it corresponds to (3.1.1). Rows that name nothing known, give an unreadable
 * result, or repeat a requirement are reported, not imported.
 */
export function parseResults(rows: string[][], reqs: Req[]): { rows: ImportRow[]; objectives: ObjectiveRow[]; problems: string[] } {
  const problems: string[] = [];
  const top = rows[0];
  if (!top || !isResultsHeader(top)) return { rows: [], objectives: [], problems: ["No header row with a Requirement (or Objective) column and a Result column was found."] };
  const head = top.map((c) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " "));
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  const ci = col(REQ_COL), oi = col(OBJ_COL), ri = col(RESULT_COL), rri = col(REQ_RESULT_COL), ori = col(OBJ_RESULT_COL), ni = col(NOTE_COL), pi = col(PARTIAL_COL);
  const reqResult = rri >= 0 ? rri : ri, objResult = ori >= 0 ? ori : ri;
  const byId = new Map<string, string>();
  for (const r of reqs) { byId.set(r.id.toLowerCase(), r.id); const only = r.nist.length === 1 ? r.nist[0] : undefined; if (only !== undefined && !byId.has(only)) byId.set(only, r.id); }
  const known = new Map(reqs.map((r) => [r.id, r]));
  // A requirement named with an objective's suffix (AC.L2-3.1.1[a], 3.1.1[a], A.03.01.01.a): the requirement it belongs to.
  const reqOf = (raw: string) => {
    const k = raw.trim().toLowerCase();
    return byId.get(k) ?? byId.get(k.replace(/\[[^\]]*\]$/, "")) ?? byId.get(k.replace(/^a\./, "").replace(/\.(odp\[\d+\]|[a-z]{1,3})$/, ""));
  };
  const seen = new Set<string>(), seenObj = new Set<string>();
  const out: ImportRow[] = [], objs: ObjectiveRow[] = [];
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const rawReq = ci >= 0 ? (row[ci] ?? "").trim() : "", rawObj = oi >= 0 ? (row[oi] ?? "").trim() : "";
    if (!rawReq && !rawObj) return;
    const req = rawReq ? reqOf(rawReq) : reqOf(rawObj);
    if (!req) { problems.push(`Row ${line}: "${(rawReq || rawObj).slice(0, 40)}" is not a requirement of this assessment.`); return; }
    const note = ni >= 0 ? (row[ni] ?? "").trim() : null;
    if (rawObj) {
      const obj = objectiveOf(rawObj, known.get(req)!);
      if (!obj) { problems.push(`Row ${line}: "${rawObj.slice(0, 40)}" is not an assessment objective of ${req}.`); return; }
      if (seenObj.has(obj)) { problems.push(`Row ${line}: objective ${obj} appears more than once.`); return; }
      seenObj.add(obj);
      const result = objResult >= 0 ? readResult(row[objResult] ?? "") : null;
      if (result === "bad") { problems.push(`Row ${line}: "${(row[objResult] ?? "").slice(0, 30)}" is not MET, NOT MET or N/A.`); return; }
      objs.push({ line, req, obj, result, note });
      return;
    }
    if (seen.has(req)) { problems.push(`Row ${line}: ${req} appears more than once.`); return; }
    seen.add(req);
    const result = reqResult >= 0 ? readResult(row[reqResult] ?? "") : null;
    if (result === "bad") { problems.push(`Row ${line}: "${(row[reqResult] ?? "").slice(0, 30)}" is not MET, NOT MET or N/A.`); return; }
    let partial = pi >= 0 && /^(yes|y|true|x)$/i.test((row[pi] ?? "").trim());
    if (partial && !known.get(req)?.partial) { problems.push(`Row ${line}: ${req} has no partially effective scoring; the mark is ignored.`); partial = false; }
    out.push({ line, req, result, partial, note });
  });
  return { rows: out, objectives: objs, problems };
}
