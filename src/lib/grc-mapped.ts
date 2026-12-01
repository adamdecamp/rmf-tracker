import "server-only";
import crypto from "node:crypto";
import { get, run } from "./db";
import { audit, type User } from "./auth";
import { readTable } from "./table-core";
import { readRecords } from "./integ-mapped-core";
import { assertImporter, type StoredPoam, type StoredAr } from "./oscal-results-import";
import { mappingProblems, mappedPoamItems, mappedResults, mappedControls, GRC_FIELDS, GRC_VALUE_MAPS, type GrcKind, type GrcMapping } from "./grc-mapped-core";
import type { StoredSsp } from "./oscal-import";
export * from "./grc-mapped-core";

// GRC tool exports (CSV, Excel, JSON) through a column mapping (docs/GRC-SYNC-DESIGN.md, step 3). The rows become the same
// records the OSCAL import plans, so preview, apply, POA&M ownership and closure validation are shared.

const MAX_ROWS = 50_000;
/** The kind named in a form or a stored row; anything unexpected is a POA&M import. */
export const kindOf = (v: string): GrcKind => (v === "ar" ? "ar" : v === "ctl" ? "ctl" : "poam");
/** The system page each kind of import lives on. */
export const pageFor = (kind: GrcKind) => (kind === "ar" ? "assess" : kind === "ctl" ? "implement" : "poam");
export type StoredMapped = { id: number; filename: string; sha256: string; source: string; kind: GrcKind; headers: string[]; rows: Record<string, string>[]; note: string | null };

/** Records of a CSV, TSV, Excel or JSON export, keyed by header. */
export function readExport(name: string, data: Buffer): { headers: string[]; rows: Record<string, string>[]; note: string | null } {
  let rows: Record<string, string>[], note: string | null = null;
  if (/\.(xlsx|tsv)$/i.test(name)) {
    const t = readTable(name, data, (r) => r.filter((c) => c && c.trim()).length >= 2);
    const head = (t.rows[0] ?? []).map((h) => (h ?? "").trim());
    rows = t.rows.slice(1).map((r) => Object.fromEntries(head.filter(Boolean).map((h) => [h, (r[head.indexOf(h)] ?? "").trim()])));
    if (t.sheet) note = `read from the "${t.sheet}" sheet`;
  } else {
    const r = readRecords(name, data.toString("utf8"));
    rows = r.rows; note = r.note;
  }
  if (!rows.length) throw new Error(`${name} has no records under a header row.`);
  if (rows.length > MAX_ROWS) throw new Error(`${name} has ${rows.length} records; split it below ${MAX_ROWS}.`);
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter(Boolean);
  return { headers, rows, note };
}

export function readMappedUpload(systemId: number, u: User, kind: GrcKind, name: string, data: Buffer, source: string) {
  assertImporter(u, systemId);
  const label = source.trim().slice(0, 80);
  if (!label) throw new Error("Name the tool the export came from (for example Archer), so its column mapping is kept for next time.");
  const x = readExport(name, data);
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, `mapped-${kind}`, name.slice(0, 200), sha, JSON.stringify({ source: label, ...x })).lastInsertRowid);
  audit(u, "Uploaded GRC export for import", { system: systemId, details: { file: name, sha256: sha, source: label, kind, records: x.rows.length } });
  return id;
}

export function storedMapped(systemId: number, id: number, userId: number): StoredMapped | null {
  const r = get<{ id: number; kind: string; filename: string; sha256: string; data: string }>("SELECT id, kind, filename, sha256, data FROM emass_file_imports WHERE id = ? AND system_id = ? AND user_id = ? AND kind IN ('mapped-poam','mapped-ar','mapped-ctl') AND created_at >= datetime('now', '-1 day')", id, systemId, userId);
  if (!r) return null;
  const d = JSON.parse(r.data) as { source: string; headers: string[]; rows: Record<string, string>[]; note: string | null };
  return { id: r.id, filename: r.filename, sha256: r.sha256, kind: kindOf(r.kind.replace(/^mapped-/, "")), ...d };
}

export const savedMapping = (systemId: number, source: string, kind: GrcKind): GrcMapping | null => {
  const r = get<{ mapping: string }>("SELECT mapping FROM grc_mappings WHERE system_id = ? AND source = ? AND kind = ?", systemId, source, kind);
  return r ? JSON.parse(r.mapping) : null;
};

/** Keep only known keys, check them against the file, and save for this system, source and kind. */
export function saveMapping(u: User, systemId: number, imp: StoredMapped, input: Record<string, string>): GrcMapping {
  assertImporter(u, systemId);
  const keys = [...GRC_FIELDS[imp.kind].map((f) => f.key), ...GRC_VALUE_MAPS[imp.kind].map((v) => v.key)];
  const m: GrcMapping = Object.fromEntries(keys.map((k) => [k, (input[k] ?? "").trim().slice(0, 2000)]).filter(([, v]) => v));
  const problems = mappingProblems(imp.kind, m, imp.headers);
  if (problems.length) throw new Error(problems.join(" "));
  run(`INSERT INTO grc_mappings(system_id, source, kind, mapping, updated_by) VALUES (?,?,?,?,?)
       ON CONFLICT(system_id, source, kind) DO UPDATE SET mapping = excluded.mapping, updated_by = excluded.updated_by, updated_at = datetime('now')`, systemId, imp.source, imp.kind, JSON.stringify(m), u.id);
  audit(u, "Saved GRC export column mapping", { system: systemId, details: { source: imp.source, kind: imp.kind, fields: Object.keys(m) } });
  return m;
}

/** The export as the records the OSCAL import plans, through the saved mapping; null until a valid mapping is saved. */
export function asPoamImport(systemId: number, imp: StoredMapped): StoredPoam | null {
  const m = savedMapping(systemId, imp.source, "poam");
  if (imp.kind !== "poam" || !m || mappingProblems("poam", m, imp.headers).length) return null;
  const x = mappedPoamItems(imp.rows, m);
  return { id: imp.id, filename: imp.filename, sha256: imp.sha256, source: imp.source, data: { title: imp.filename, oscalVersion: "", items: x.items, warnings: [...(imp.note ? [`Records ${imp.note}.`] : []), ...x.warnings] } };
}

export function asArImport(systemId: number, imp: StoredMapped): StoredAr | null {
  const m = savedMapping(systemId, imp.source, "ar");
  if (imp.kind !== "ar" || !m || mappingProblems("ar", m, imp.headers).length) return null;
  const x = mappedResults(imp.rows, m, { source: imp.source, fileTitle: imp.filename.replace(/\.[^.]+$/, "") });
  return { id: imp.id, filename: imp.filename, sha256: imp.sha256, source: imp.source, data: { title: imp.filename, oscalVersion: "", results: x.results, warnings: [...(imp.note ? [`Records ${imp.note}.`] : []), ...x.warnings] } };
}

/** Control implementations as the OSCAL SSP import's record, so its plan (fill or overwrite) and apply are reused. */
export function asSspImport(systemId: number, imp: StoredMapped): StoredSsp | null {
  const m = savedMapping(systemId, imp.source, "ctl");
  if (imp.kind !== "ctl" || !m || mappingProblems("ctl", m, imp.headers).length) return null;
  const x = mappedControls(imp.rows, m);
  return { id: imp.id, filename: imp.filename, sha256: imp.sha256, data: { title: imp.filename, systemName: "", shortName: "", description: "", boundary: "", cia: null, revision: null, oscalVersion: "", controls: x.controls, locations: [], warnings: [...(imp.note ? [`Records ${imp.note}.`] : []), ...x.warnings] } };
}
