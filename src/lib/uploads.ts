import "server-only";
import path from "node:path";
import { get } from "./db";
import { audit, assertRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { setTask, getSystem } from "./systems";
import { parseCsv } from "./table-core";
import { parseScanCsv } from "./scan-csv-core";
import { readScanUploads, importScan } from "./scan";
import { readUploads, importChecklist } from "./stig";
import { screenFiles } from "./handling";

export type Upload = { name: string; data: Buffer };
export const MAX_UPLOAD = 200 * 1024 * 1024;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Mark a task In Progress only if no one has started (or finished) it yet. */
export function startTask(systemId: number, taskId: string, userId: number) {
  if (!get("SELECT 1 AS x FROM task_status WHERE system_id = ? AND task_id = ? AND status <> 'Not Started'", systemId, taskId)) setTask(systemId, taskId, "In Progress", userId);
}

/** Import .nessus, .zip and .csv scan files for a system (the Scans tab and the API share this). */
export function importScanUploads(u: User, id: number, files: Upload[], linkComponents: boolean, via?: string) {
  assertRole(u, id, [...EDITOR_ROLES, "SCA"], "import vulnerability scans");
  if (!files.length) throw new Error("Choose .nessus, .zip or .csv files.");
  screenFiles(u, { name: "Scans tab", system_id: id }, files);
  const raw: Upload[] = [];
  const csvParsed: { name: string; data: Buffer; scan: ReturnType<typeof parseScanCsv> }[] = [];
  for (const f of files) {
    const name = path.basename(f.name);
    if (!/\.(nessus|zip|csv)$/i.test(name)) throw new Error(`${name}: only .nessus, .zip and .csv files are accepted.`);
    if (f.data.length > MAX_UPLOAD) throw new Error(`${name} is larger than 200 MB.`);
    if (/\.csv$/i.test(name)) {
      try { csvParsed.push({ name, data: f.data, scan: parseScanCsv(parseCsv(f.data.toString("utf8")), name) }); }
      catch (e) { throw new Error(`${name}: ${msg(e)}`); }
    } else raw.push({ name, data: f.data });
  }
  const parsed = [...readScanUploads(raw), ...csvParsed];
  const csvWarnings = csvParsed.flatMap((p) => p.scan.warnings.map((w) => `${p.name}: ${w}`));
  const results = parsed.map((p) => ({ name: p.name, ...importScan(id, p.name, p.data, p.scan, u.id, linkComponents) }));
  const fresh = results.filter((r) => !r.duplicate);
  audit(u, "Imported vulnerability scans", { system: id, entity: "scan", details: { files: results.map((r) => `${r.name}: ${r.duplicate ? "already imported" : `${r.hosts} host(s), ${r.vulns} finding(s)${r.older ? `, ${r.older} older than current` : ""}`}`), via } });
  if (fresh.length) startTask(id, "M-2", u.id);
  const dup = results.length - fresh.length, older = fresh.reduce((a, r) => a + r.older, 0), ambiguous = fresh.reduce((a, r) => a + r.ambiguous, 0);
  return {
    results, warnings: csvWarnings,
    message: `Imported ${fresh.length} scan file(s): ${fresh.reduce((a, r) => a + r.hosts, 0)} host(s), ${fresh.reduce((a, r) => a + r.vulns, 0)} vulnerability finding(s)${csvWarnings.length ? ` (${csvWarnings.join(" ")})` : ""}${dup ? `; ${dup} already imported` : ""}${older ? `; ${older} host result(s) were older than the current scan and kept as history` : ""}${ambiguous ? `; ${ambiguous} host(s) matched more than one component and were left unlinked` : ""}.`,
  };
}

/** Import .ckl, .cklb and .zip STIG checklists for a system (the STIGs tab and the API share this). */
export function importStigUploads(u: User, id: number, files: Upload[], linkComponents: boolean, via?: string) {
  assertRole(u, id, [...EDITOR_ROLES, "SCA"], "import STIG checklists");
  if (!files.length) throw new Error("Choose .ckl, .cklb or .zip files.");
  screenFiles(u, { name: "STIGs tab", system_id: id }, files);
  for (const f of files) {
    if (!/\.(ckl|cklb|zip)$/i.test(f.name)) throw new Error(`${path.basename(f.name)}: only .ckl, .cklb and .zip files are accepted.`);
    if (f.data.length > MAX_UPLOAD) throw new Error(`${path.basename(f.name)} is larger than 200 MB.`);
  }
  const parsed = readUploads(files.map((f) => ({ name: path.basename(f.name), data: f.data })));
  const results = parsed.flatMap((p) => importChecklist(id, getSystem(id)!.control_rev, p.name, p.data, p.cl, u.id, linkComponents));
  const fresh = results.filter((r) => !r.duplicate);
  audit(u, "Imported STIG checklists", { system: id, entity: "stig", details: { checklists: results.map((r) => `${r.host}: ${r.stig}${r.duplicate ? " (already imported)" : `, ${r.open} open`}`), via } });
  if (fresh.length) startTask(id, "I-2", u.id);
  const dup = results.length - fresh.length, unlinked = new Set(fresh.filter((r) => r.ambiguous).map((r) => r.host)).size;
  return { results, message: `Imported ${fresh.length} checklist(s) from ${parsed.length} file(s)${dup ? `; ${dup} already imported` : ""}${unlinked ? `; ${unlinked} host(s) matched more than one component and were left unlinked` : ""}. ${fresh.reduce((a, r) => a + r.open, 0)} open findings.` };
}
