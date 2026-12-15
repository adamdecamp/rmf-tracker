import "server-only";
// Word SSP upload (ssp-docx-core.ts): read the statements, match them to the system's controls, keep them for the copy
// page's preview, and remove them when no longer wanted. The file itself is not stored.
import crypto from "node:crypto";
import { q } from "./db";
import { audit, assertRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getSystem } from "./systems";
import { docxBlocks, readSsp, rawLabel, DOCX_MAX } from "./ssp-docx-core";
import { bareId } from "./rev";
import { statementText, type StatementItem, type Param } from "./catalog";

export type SspReport = { found: number; matched: number; out: string[]; notHere: string[]; duplicates: string[]; tables: number; sections: number };
export type SspImport = { id: number; file_name: string; created_at: string; by: string | null; report: SspReport; n: number };

/** Keep at most this many uploaded files per system; the oldest goes first. */
const KEEP = 10;

export async function importSspDocx(u: User, systemId: number, fileName: string, buf: Buffer): Promise<{ id: number; report: SspReport }> {
  assertRole(u, systemId, EDITOR_ROLES, "import implementation statements");
  const sys = getSystem(systemId);
  if (!sys) throw new Error("System not found.");
  if (buf.length > DOCX_MAX) throw new Error(`The file is larger than ${DOCX_MAX / 1024 / 1024} MB.`);
  if (!/\.docx$/i.test(fileName)) throw new Error("Choose a Word document (.docx). Save older .doc files as .docx first.");
  // The control's own requirement, so a paragraph that only repeats it (as SSP templates do) is not taken as the statement.
  const reqs = new Map((await q.all<{ id: string; statement: string; params: string }>("SELECT id, statement, params FROM controls WHERE id IN (SELECT control_id FROM system_controls WHERE system_id = ?)", systemId)).map((r) => {
    let t = "";
    try { t = statementText(JSON.parse(r.statement || "null") as StatementItem | null, JSON.parse(r.params || "[]") as Param[]); } catch { /* checked without it */ }
    return [r.id, t];
  }));
  const { found, duplicates } = readSsp(docxBlocks(buf), sys.control_rev, (id) => reqs.get(id) ?? "");
  const mine = new Map((await q.all<{ control_id: string; included: number }>("SELECT control_id, included FROM system_controls WHERE system_id = ?", systemId)).map((r) => [r.control_id, r.included]));
  const matched = found.filter((f) => mine.get(f.id) === 1);
  const report: SspReport = {
    found: found.length, matched: matched.length,
    out: found.filter((f) => mine.get(f.id) === 0).map((f) => f.label),
    notHere: found.filter((f) => !mine.has(f.id)).map((f) => f.label),
    duplicates, tables: found.filter((f) => f.how === "table").length, sections: found.filter((f) => f.how === "section").length,
  };
  if (!found.length) throw new Error("No control statements were found in that document. RAMP looks for a heading or short line that starts with a control (\"AC-2 Account Management\") followed by its text, or a table with a control column and an implementation statement column.");
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  const name = fileName.replace(/^.*[\\/]/, "").slice(0, 200);
  const id = await q.tx(async () => {
    const row = await q.get<{ id: number }>("INSERT INTO ssp_imports(system_id, file_name, sha256, rev, statements, report, created_by) VALUES (?,?,?,?,?,?,?) RETURNING id",
      systemId, name, sha, sys.control_rev, JSON.stringify(found.map((f) => ({ control_id: f.id, statement: f.text }))), JSON.stringify(report), u.id);
    await q.run(`DELETE FROM ssp_imports WHERE system_id = ? AND id NOT IN (SELECT id FROM ssp_imports WHERE system_id = ? ORDER BY id DESC LIMIT ${KEEP})`, systemId, systemId);
    return row!.id;
  });
  audit(u, "Read statements from a Word SSP", { system: systemId, entity: "ssp_import", id, details: { file: name, sha256: sha, found: report.found, matched: report.matched, not_in_system: report.notHere.length } });
  return { id, report };
}

export async function sspImports(systemId: number): Promise<SspImport[]> {
  const rows = await q.all<{ id: number; file_name: string; created_at: string; by: string | null; report: string; statements: string }>(
    "SELECT i.id, i.file_name, i.created_at, u.display_name AS by, i.report, i.statements FROM ssp_imports i LEFT JOIN users u ON u.id = i.created_by WHERE i.system_id = ? ORDER BY i.id DESC", systemId);
  return rows.map((r) => {
    let report: SspReport = { found: 0, matched: 0, out: [], notHere: [], duplicates: [], tables: 0, sections: 0 };
    try { report = { ...report, ...JSON.parse(r.report) }; } catch { /* a redacted report reads as empty */ }
    let n = 0;
    try { n = (JSON.parse(r.statements) as unknown[]).length; } catch { /* redacted */ }
    return { id: r.id, file_name: r.file_name, created_at: r.created_at, by: r.by, report, n };
  });
}

/** Remove an uploaded file's statements. Statements already copied keep their text; their mark then reads "a Word file since removed". */
export async function removeSspImport(u: User, systemId: number, id: number) {
  assertRole(u, systemId, EDITOR_ROLES, "remove an imported Word file");
  const f = await q.get<{ file_name: string }>("SELECT file_name FROM ssp_imports WHERE id = ? AND system_id = ?", id, systemId);
  if (!f) throw new Error("That Word file is no longer here.");
  await q.run("DELETE FROM ssp_imports WHERE id = ?", id);
  audit(u, "Removed an imported Word SSP", { system: systemId, entity: "ssp_import", id, details: { file: f.file_name } });
}

export { rawLabel, bareId };
