import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { all, get, run, tx, APP_ROOT, DATA_DIR } from "./db";
import { systemRows } from "./org-batch";
import { parseChecklist, unzipChecklists, parseCciList, controlsForCcis, controlStigResult, catOf, summarizeChecklists, stigOrder, type CciMap, type Checklist, type ChecklistCounts } from "./stig-core";
import { visibleSystemIds, type User } from "./auth";
import { bareId, type Rev } from "./rev";
import { findHostComponent } from "./host-component";
export * from "./stig-core";

const BUNDLED = path.join(APP_ROOT, "data", "cci", "cci-map.json");
const OVERRIDE = () => path.join(DATA_DIR, "cci-map.json");
type G = typeof globalThis & { __cci?: { file: string; mtime: number; map: CciMap } };

export function cciMap(): CciMap {
  const file = fs.existsSync(OVERRIDE()) ? OVERRIDE() : BUNDLED;
  const mtime = fs.statSync(file).mtimeMs;
  const g = globalThis as G;
  if (!g.__cci || g.__cci.file !== file || g.__cci.mtime !== mtime) g.__cci = { file, mtime, map: JSON.parse(fs.readFileSync(file, "utf8")) };
  return g.__cci.map;
}
export const cciIsOverride = () => fs.existsSync(OVERRIDE());
export function installCciList(xml: string) {
  const map = parseCciList(xml);
  fs.writeFileSync(OVERRIDE(), JSON.stringify(map));
  return { version: map.version, count: Object.keys(map.items).length };
}

/** Expand uploads (.ckl, .cklb, .zip) into parsed checklists. */
export function readUploads(files: { name: string; data: Buffer }[]) {
  const out: { name: string; data: Buffer; cl: Checklist }[] = [];
  for (const f of files) {
    const entries = /\.zip$/i.test(f.name) ? unzipChecklists(f.data) : [f];
    for (const e of entries) out.push({ ...e, cl: parseChecklist(e.name, e.data) });
  }
  return out;
}

/** Store a checklist. A newer import for the same host and STIG supersedes the older one. */
export function importChecklist(systemId: number, rev: Rev, name: string, data: Buffer, cl: Checklist, userId: number, linkComponents: boolean) {
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  const map = cciMap();
  const host = cl.host.name || cl.host.fqdn || cl.host.ip || (cl.host.webOrDb ? `${cl.host.webDbSite} ${cl.host.webDbInstance}`.trim() : "") || "(no host)";
  // A web or database checklist covers one site or instance: two SQL Server instances on one host are separate targets.
  const target = cl.host.webOrDb ? [cl.host.webDbSite, cl.host.webDbInstance].map((x) => x.trim()).filter(Boolean).join(" / ").slice(0, 200) : "";
  const results: { stig: string; host: string; open: number; duplicate: boolean; ambiguous: boolean }[] = [];
  let ambiguous = false;
  tx(() => {
    let componentId: number | null = null;
    if (linkComponents && host !== "(no host)") {
      const found = findHostComponent(systemId, [host], [cl.host.ip, cl.host.fqdn]);
      ambiguous = found === "ambiguous";
      if (!ambiguous) componentId = typeof found === "object" ? found.id : Number(run("INSERT INTO components(system_id, name, kind, ip_or_fqdn, notes) VALUES (?,?,?,?,?)", systemId, host, cl.host.webOrDb ? "Software" : "Hardware", cl.host.fqdn || cl.host.ip, `Created from STIG checklist ${name}${cl.host.role ? `; role ${cl.host.role}` : ""}`).lastInsertRowid);
    }
    for (const s of cl.stigs) {
      // Stored under its title when the checklist has no STIG ID: look up and supersede by the same value, or a re-import
      // of such a checklist never replaced the last one and both counted.
      const sid = s.stigId || s.title;
      if (get("SELECT 1 AS x FROM stig_checklists WHERE system_id = ? AND sha256 = ? AND stig_id = ?", systemId, sha, sid)) { results.push({ stig: s.title, host, open: 0, duplicate: true, ambiguous }); continue; }
      const eff = (f: (typeof s.findings)[number]) => (f.severityOverride ? f.severityOverride.toLowerCase() : f.severity);
      const open = s.findings.filter((f) => f.status === "Open");
      const cnt = (st: string) => s.findings.filter((f) => f.status === st).length;
      run("UPDATE stig_checklists SET superseded = 1 WHERE system_id = ? AND lower(host_name) = lower(?) AND stig_id = ? AND target = ? AND superseded = 0", systemId, host, sid, target);
      const id = Number(run(
        `INSERT INTO stig_checklists(system_id, component_id, host_name, host_ip, host_fqdn, host_role, target, stig_id, stig_title, stig_version, stig_release, format, filename, sha256,
           open_cat1, open_cat2, open_cat3, naf, na, not_reviewed, imported_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        systemId, componentId, host, cl.host.ip, cl.host.fqdn, cl.host.role, target, sid, s.title, s.version, s.release, cl.format, name, sha,
        open.filter((f) => eff(f) === "high").length, open.filter((f) => eff(f) === "medium").length, open.filter((f) => eff(f) === "low").length,
        cnt("NotAFinding"), cnt("Not_Applicable"), cnt("Not_Reviewed"), userId).lastInsertRowid);
      for (const f of s.findings) {
        run(`INSERT INTO stig_findings(checklist_id, vuln_id, rule_id, rule_ver, rule_title, severity, severity_override, severity_justification, status, finding_details, comments, fix_text, ccis, controls)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, f.vulnId, f.ruleId, f.ruleVer, f.ruleTitle, f.severity, f.severityOverride, f.severityJustification, f.status, f.findingDetails.slice(0, 20000), f.comments.slice(0, 20000), f.fixText.slice(0, 20000),
          JSON.stringify(f.ccis), JSON.stringify(controlsForCcis(f.ccis, map, rev)));
      }
      results.push({ stig: s.title, host, open: open.length, duplicate: false, ambiguous });
    }
  });
  return results;
}

export type ChecklistRow = { id: number; host_name: string; host_ip: string; host_role: string; target: string; stig_id: string; stig_title: string; stig_version: string; stig_release: string; format: string; filename: string; open_cat1: number; open_cat2: number; open_cat3: number; naf: number; na: number; not_reviewed: number; superseded: number; imported_at: string; component_id: number | null; total: number };

export const checklists = (systemId: number, includeSuperseded = false) => systemRows<ChecklistRow>(`checklists:${includeSuperseded}`, systemId, "c.system_id", (where, by) =>
  `SELECT c.*, (SELECT COUNT(*) FROM stig_findings f WHERE f.checklist_id = c.id) total FROM stig_checklists c WHERE ${where} ${includeSuperseded ? "" : "AND c.superseded = 0"} ORDER BY ${by}c.host_name, c.stig_title, c.imported_at DESC`);

export type FindingRow2 = { id: number; checklist_id: number; host_name: string; stig_title: string; vuln_id: string; rule_id: string; rule_ver: string; rule_title: string; severity: string; severity_override: string; severity_justification: string; status: string; finding_details: string; comments: string; fix_text: string; ccis: string; controls: string };

/** Current (non-superseded) findings for a system, optionally limited to one control. */
export function currentFindings(systemId: number, opts: { control?: string; status?: string } = {}) {
  const where = ["c.system_id = ?", "c.superseded = 0"], args: (string | number)[] = [systemId];
  if (opts.control) { where.push("EXISTS (SELECT 1 FROM json_each(f.controls) j WHERE j.value = ?)"); args.push(bareId(opts.control)); }
  if (opts.status) { where.push("f.status = ?"); args.push(opts.status); }
  return all<FindingRow2>(`SELECT f.*, c.host_name, c.stig_title FROM stig_findings f JOIN stig_checklists c ON c.id = f.checklist_id WHERE ${where.join(" AND ")} ORDER BY CASE COALESCE(NULLIF(f.severity_override,''), f.severity) WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, f.vuln_id, c.host_name`, ...args);
}

export const effSeverity = (f: { severity: string; severity_override: string }) => (f.severity_override || f.severity).toLowerCase();

/** Per-control results derived from current STIG findings (bare control IDs). */
export function stigControlResults(systemId: number) {
  const rows = currentFindings(systemId);
  const by = new Map<string, { status: string; severity: string; ccis: string[]; f: FindingRow2 }[]>();
  for (const f of rows) for (const c of JSON.parse(f.controls) as string[]) {
    const list = by.get(c) ?? []; list.push({ status: f.status, severity: effSeverity(f), ccis: JSON.parse(f.ccis), f }); by.set(c, list);
  }
  return [...by.entries()].map(([control, list]) => ({
    control, result: controlStigResult(list), total: list.length,
    open: list.filter((x) => x.status === "Open"), cat1: list.filter((x) => x.status === "Open" && x.severity === "high").length,
    notReviewed: list.filter((x) => x.status === "Not_Reviewed").length,
  }));
}

export const stigSummary = (systemId: number) => summarizeChecklists(checklists(systemId));

/** Every live system the user can see, with its current checklists summed as its STIGs tab sums them, in two queries. */
export function stigAcross(u: User) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const sumOf = stigSummaries();
  return systems.map((s) => ({ s, sum: sumOf(s.id) })).sort((a, b) => stigOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

/** Every system's STIG summary, read in one query: a lookup by system id that gives what stigSummary(id) gives. */
export function stigSummaries() {
  const by = new Map<number, ChecklistCounts[]>();
  for (const c of all<ChecklistCounts & { system_id: number }>(
    `SELECT c.system_id, c.host_name, c.open_cat1, c.open_cat2, c.open_cat3, c.naf, c.na, c.not_reviewed, c.imported_at, COALESCE(n.total, 0) AS total
     FROM stig_checklists c LEFT JOIN (SELECT checklist_id, COUNT(*) AS total FROM stig_findings GROUP BY checklist_id) n ON n.checklist_id = c.id
     WHERE c.superseded = 0`)) { const xs = by.get(c.system_id) ?? []; xs.push(c); by.set(c.system_id, xs); }
  return (systemId: number) => summarizeChecklists(by.get(systemId) ?? []);
}

export { catOf };
