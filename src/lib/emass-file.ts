import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { bareId, withRev } from "./rev";
import { readXlsx } from "./xlsx-read-core";
import { poamsFromWorkbook, controlsFromWorkbook, apRowsFromWorkbook, detectKind } from "./emass-file-core";
import { controlImportPlan, poamImportPlan, poamDraft, fromUnix, type RemoteControl, type RemotePoamFull, type LocalControlRow } from "./emass-import-core";
import { apMapFromRows } from "./emass-api-core";
export * from "./emass-file-core";

type FilePoam = RemotePoamFull & { milestones: { description: string; scheduledCompletionDate: number }[] };
export type StoredImport = { id: number; system_id: number; user_id: number; kind: "poam" | "controls"; filename: string; sha256: string; created_at: string; data: { items?: FilePoam[]; controls?: RemoteControl[]; sheet: string; columns: string[] } };

const tag = (systemId: number) => { const s = getSystem(systemId)!; return (s.acronym || `SYS${s.id}`).replace(/[^A-Za-z0-9_-]+/g, "_"); };

/** Parse an uploaded eMASS export. AP maps are saved at once; POA&M and control exports are kept for a preview. */
export function readEmassExport(systemId: number, u: User, name: string, data: Buffer, saveApPairs: (pairs: [string, string][], source: string) => void): { kind: "ap"; pairs: number } | { kind: "poam" | "controls"; id: number } {
  const sheets = readXlsx(data);
  const kind = detectKind(sheets);
  if (!kind) throw new Error("This does not look like an eMASS POA&M, control or test result export: no table with the expected column headings was found in the first 30 rows.");
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  if (kind === "ap") {
    const { pairs } = apMapFromRows(apRowsFromWorkbook(sheets)!);
    if (!pairs.length) throw new Error("The test result export has no CCI and AP pairs.");
    saveApPairs(pairs, `eMASS export ${name.slice(0, 80)}`);
    audit(u, "Imported eMASS assessment procedure map from export", { system: systemId, details: { file: name, sha256: sha, pairs: pairs.length } });
    return { kind, pairs: pairs.length };
  }
  const parsed = kind === "poam" ? poamsFromWorkbook(sheets) : controlsFromWorkbook(sheets);
  if ("error" in parsed) throw new Error(parsed.error);
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, kind, name.slice(0, 200), sha, JSON.stringify(parsed)).lastInsertRowid);
  audit(u, "Uploaded eMASS export for import", { system: systemId, details: { file: name, sha256: sha, kind } });
  return { kind, id };
}

export function storedImport(systemId: number, id: number, userId: number): StoredImport | null {
  const r = get<Omit<StoredImport, "data"> & { data: string }>("SELECT * FROM emass_file_imports WHERE id = ? AND system_id = ? AND user_id = ? AND created_at >= datetime('now', '-1 day')", id, systemId, userId);
  return r ? { ...r, data: JSON.parse(r.data) } : null;
}

/** Local POA&M items keyed by eMASS display ID, since exports carry the display ID rather than eMASS's internal ID. */
const localByDisplay = (systemId: number) => all<{ id: number; emass_display_id: number | null }>("SELECT id, emass_display_id FROM poam_items WHERE system_id = ?", systemId).map((r) => ({ id: r.id, emass_poam_id: r.emass_display_id }));

const localControls = (systemId: number) => all<LocalControlRow>("SELECT control_id, impl_status, impl_statement, responsible_role, control_type, inherited_from, planned_date FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((c) => ({ ...c, control_id: bareId(c.control_id) }));

export function filePreview(imp: StoredImport, mode: "fill" | "overwrite") {
  if (imp.kind === "poam") return { kind: "poam" as const, poams: poamImportPlan(localByDisplay(imp.system_id), imp.data.items ?? [], tag(imp.system_id)) };
  return { kind: "controls" as const, controls: controlImportPlan(localControls(imp.system_id), imp.data.controls ?? [], mode) };
}

export function applyFileImport(imp: StoredImport, u: User, mode: "fill" | "overwrite") {
  const s = getSystem(imp.system_id)!;
  if (imp.kind === "controls") {
    const plan = controlImportPlan(localControls(s.id), imp.data.controls ?? [], mode).filter((c) => c.action === "Update");
    if (!plan.length) throw new Error("No control details to import.");
    tx(() => {
      for (const c of plan) {
        const keys = Object.keys(c.changes) as (keyof typeof c.changes)[];
        run(`UPDATE system_controls SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`,
          ...keys.map((k) => { const v = c.changes[k]![1]; return k === "planned_date" && !v ? null : v; }), s.id, withRev(s.control_rev, c.control));
      }
      run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
    });
    audit(u, "Imported control details from eMASS export", { system: s.id, details: { file: imp.filename, sha256: imp.sha256, mode, controls: plan.length } });
    return { controls: plan.length };
  }
  const plan = poamImportPlan(localByDisplay(s.id), imp.data.items ?? [], tag(s.id)).filter((p) => p.action !== "Linked");
  if (!plan.length) throw new Error("Every POA&M item in the export is already tracked here.");
  let imported = 0, linked = 0;
  tx(() => {
    for (const p of plan) {
      const item = p.remote as FilePoam;
      if (p.action === "Link") { run("UPDATE poam_items SET emass_display_id = ? WHERE id = ? AND system_id = ?", item.displayPoamId ?? null, p.localId!, s.id); linked++; continue; }
      const d = poamDraft(item);
      const id = Number(run(`INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, likelihood, impact, status, poc, resources, scheduled_completion, remediation_plan, risk_acceptance, completed_at, emass_display_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        s.id, d.control ? withRev(s.control_rev, d.control) : null, d.weakness, d.description, d.source === "eMASS" ? "eMASS export" : d.source, d.severity, d.likelihood, d.impact, d.status, d.poc, d.resources, d.scheduled_completion, d.remediation_plan, d.risk_acceptance, d.completed_at, item.displayPoamId ?? null).lastInsertRowid);
      for (const m of item.milestones ?? []) run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?,?,?)", id, m.description, fromUnix(m.scheduledCompletionDate));
      imported++;
    }
    run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
  });
  audit(u, "Imported POA&M items from eMASS export", { system: s.id, details: { file: imp.filename, sha256: imp.sha256, imported, linked } });
  return { imported, linked };
}
