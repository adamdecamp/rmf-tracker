// Reading 800-171 / CMMC results from a spreadsheet: this app's own results CSV, a findings report saved as CSV or .xlsx,
// or any table with a requirement column and a result column. Pure: the server reads the file and saves the results.
import type { Req, Result } from "./frameworks-core.ts";

export const isResultsHeader = (row: string[]) => {
  const cells = row.map((c) => (c ?? "").trim().toLowerCase());
  return cells.some((c) => REQ_COL.test(c)) && cells.some((c) => RESULT_COL.test(c));
};
const REQ_COL = /^(requirement|requirement id|security requirement|practice|practice id|control|id|req)$/;
const RESULT_COL = /^(result|status|assessment result|finding|determination)$/;
const NOTE_COL = /^(notes?|comments?|assessor notes|remarks)$/;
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

/**
 * The rows of a results table, matched to the assessment's requirements. A requirement may be named by its own identifier
 * (AC.L2-3.1.1) or by the SP 800-171 number it corresponds to (3.1.1). Rows that name nothing known, give an unreadable
 * result, or repeat a requirement are reported, not imported.
 */
export function parseResults(rows: string[][], reqs: Req[]): { rows: ImportRow[]; problems: string[] } {
  const problems: string[] = [];
  if (!rows.length || !isResultsHeader(rows[0])) return { rows: [], problems: ["No header row with a Requirement column and a Result column was found."] };
  const head = rows[0].map((c) => (c ?? "").trim().toLowerCase());
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  const ci = col(REQ_COL), ri = col(RESULT_COL), ni = col(NOTE_COL), pi = col(PARTIAL_COL);
  const byId = new Map<string, string>();
  for (const r of reqs) { byId.set(r.id.toLowerCase(), r.id); if (r.nist.length === 1 && !byId.has(r.nist[0])) byId.set(r.nist[0], r.id); }
  const seen = new Set<string>();
  const out: ImportRow[] = [];
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const raw = (row[ci] ?? "").trim();
    if (!raw) return;
    const req = byId.get(raw.toLowerCase());
    if (!req) { problems.push(`Row ${line}: "${raw.slice(0, 40)}" is not a requirement of this assessment.`); return; }
    if (seen.has(req)) { problems.push(`Row ${line}: ${req} appears more than once.`); return; }
    seen.add(req);
    const result = readResult(row[ri] ?? "");
    if (result === "bad") { problems.push(`Row ${line}: "${(row[ri] ?? "").slice(0, 30)}" is not MET, NOT MET or N/A.`); return; }
    let partial = pi >= 0 && /^(yes|y|true|x)$/i.test((row[pi] ?? "").trim());
    if (partial && !reqs.find((x) => x.id === req)?.partial) { problems.push(`Row ${line}: ${req} has no partially effective scoring; the mark is ignored.`); partial = false; }
    out.push({ line, req, result, partial, note: ni >= 0 ? (row[ni] ?? "").trim() : null });
  });
  return { rows: out, problems };
}
