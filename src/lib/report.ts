import "server-only";
// Saved views and the report builder (report-core.ts): runs a report over the systems the user can see, and keeps views.
import { q } from "./db";
import { audit, visibleSystemIds, type User } from "./auth";
import { buildQuery, cleanSpec, describe, viewNameProblem, PREVIEW_ROWS, EXPORT_ROWS, type Spec, type Column } from "./report-core";

export * from "./report-core";

export type ReportResult = { columns: Column[]; rows: (string | number | null)[][]; more: boolean };

export async function runReport(u: User, spec: Spec, limit = PREVIEW_ROWS): Promise<ReportResult> {
  const { sql, args, columns } = buildQuery(spec, visibleSystemIds(u), new Date().toISOString().slice(0, 10), limit + 1);
  const raw = await q.all<Record<string, string | number | null>>(sql, ...args);
  return { columns, rows: raw.slice(0, limit).map((r) => columns.map((_, i) => r[`c${i}`] ?? null)), more: raw.length > limit };
}
export const exportReport = (u: User, spec: Spec) => runReport(u, spec, EXPORT_ROWS);

export type SavedView = { id: number; owner_id: number | null; owner: string | null; name: string; spec: Spec; shared: number; updated_at: string; mine: boolean; summary: string };

/** The user's own views, then those others shared. */
export async function savedViews(u: User): Promise<SavedView[]> {
  const rows = await q.all<{ id: number; owner_id: number | null; owner: string | null; name: string; spec: string; shared: number; updated_at: string }>(
    `SELECT v.id, v.owner_id, u.display_name AS owner, v.name, v.spec, v.shared, v.updated_at FROM saved_views v LEFT JOIN users u ON u.id = v.owner_id
     WHERE v.owner_id = ? OR v.shared = 1 ORDER BY v.owner_id = ? DESC, lower(v.name)`, u.id, u.id);
  return rows.map((r) => { let raw: unknown = {}; try { raw = JSON.parse(r.spec); } catch { /* removed or unreadable: falls back to the default */ }
    const spec = cleanSpec(raw); return { ...r, spec, mine: r.owner_id === u.id, summary: describe(spec) }; });
}

export async function viewFor(u: User, id: number): Promise<SavedView | null> {
  return (await savedViews(u)).find((v) => v.id === id) ?? null;
}

export async function saveView(u: User, f: { id?: number | undefined; name: string; spec: unknown; shared: boolean }): Promise<number> {
  const problem = viewNameProblem(f.name);
  if (problem) throw new Error(problem);
  const spec = cleanSpec(f.spec), name = f.name.trim();
  const shared = f.shared ? 1 : 0;
  if (f.id) {
    const v = await q.get<{ owner_id: number | null }>("SELECT owner_id FROM saved_views WHERE id = ?", f.id);
    if (!v || (v.owner_id !== u.id && !u.is_admin)) throw new Error("Only the person who saved a view, or an administrator, can change it.");
    await q.run("UPDATE saved_views SET name = ?, spec = ?, shared = ?, updated_at = datetime('now') WHERE id = ?", name, JSON.stringify(spec), shared, f.id);
    audit(u, "Updated saved view", { entity: "saved_view", id: f.id, details: { name, shared: !!shared, source: spec.source } });
    return f.id;
  }
  const id = (await q.get<{ id: number }>("INSERT INTO saved_views(owner_id, name, spec, shared) VALUES (?,?,?,?) RETURNING id", u.id, name, JSON.stringify(spec), shared))!.id;
  audit(u, "Saved a report view", { entity: "saved_view", id, details: { name, shared: !!shared, source: spec.source } });
  return id;
}

export async function deleteView(u: User, id: number) {
  const v = await q.get<{ owner_id: number | null; name: string }>("SELECT owner_id, name FROM saved_views WHERE id = ?", id);
  if (!v || (v.owner_id !== u.id && !u.is_admin)) throw new Error("Only the person who saved a view, or an administrator, can delete it.");
  await q.run("DELETE FROM saved_views WHERE id = ?", id);
  audit(u, "Deleted saved view", { entity: "saved_view", id, details: { name: v.name } });
  return v.name;
}
