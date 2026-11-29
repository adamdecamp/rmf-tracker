import "server-only";
import { all, run, tx } from "./db";
import { audit, type User } from "./auth";
import type { Rev } from "./rev";
import type { Param } from "./catalog";
import { fillControlParams } from "./params-core";
export * from "./params-core";

export type OrgParam = { param_id: string; value: string; source: string; updated_by: string | null; updated_at: string | null };

/** The organization's values for one catalog revision's parameters. */
export function orgParams(rev: Rev): Map<string, OrgParam> {
  const rows = all<OrgParam>("SELECT o.param_id, o.value, o.source, u.display_name AS updated_by, o.updated_at FROM org_params o LEFT JOIN users u ON u.id = o.updated_by WHERE o.rev = ?", rev);
  return new Map(rows.map((r) => [r.param_id, r]));
}

/** Every control in the revision that has parameters, in catalog order. */
export const catalogParams = (rev: Rev) => all<{ id: string; label: string; title: string; family_id: string; params: string }>(
  "SELECT id, label, title, family_id, params FROM controls WHERE rev = ? AND withdrawn = 0 AND params <> '[]' ORDER BY family_id, sort_id", rev)
  .map((c) => ({ ...c, params: JSON.parse(c.params) as Param[] })).filter((c) => c.params.length);

/**
 * Set organization values (administrators). A row without a source keeps the one already recorded; a blank value removes
 * the organization value when `clearBlank` (the form) and is skipped otherwise (an import).
 */
export function saveOrgParams(u: User, rev: Rev, rows: { id: string; value: string; source: string }[], opts: { clearBlank: boolean }) {
  const known = new Set(catalogParams(rev).flatMap((c) => c.params.map((p) => p.id)));
  const prior = orgParams(rev);
  let changed = 0;
  tx(() => {
    for (const r of rows) {
      if (!known.has(r.id)) continue;
      const p = prior.get(r.id);
      const value = r.value.trim().slice(0, 1000), source = (r.source.trim() || p?.source || "").slice(0, 300);
      if (!value) { if (opts.clearBlank && p) { run("DELETE FROM org_params WHERE rev = ? AND param_id = ?", rev, r.id); changed++; } continue; }
      if (p && p.value === value && p.source === source) continue;
      run(`INSERT INTO org_params(rev, param_id, value, source, updated_by, updated_at) VALUES (?,?,?,?,?,datetime('now'))
        ON CONFLICT(rev, param_id) DO UPDATE SET value = excluded.value, source = excluded.source, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, rev, r.id, value, source, u.id);
      changed++;
    }
  });
  if (changed) audit(u, "Set organization values for SP 800-53 parameters", { details: { rev, changed } });
  return changed;
}

/** For each selected control of a system, its parameters with blanks filled from the organization's values. */
export function systemParamFill(systemId: number, rev: Rev) {
  const org = orgParams(rev);
  if (!org.size) return { controls: [], total: 0 };
  const rows = all<{ control_id: string; param_values: string; params: string }>(
    "SELECT sc.control_id, sc.param_values, c.params FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.included = 1 AND c.params <> '[]'", systemId);
  const controls = rows.map((r) => {
    const ids = (JSON.parse(r.params) as Param[]).map((p) => p.id);
    return { control_id: r.control_id, ...fillControlParams(ids, JSON.parse(r.param_values || "{}"), org) };
  }).filter((x) => x.filled);
  return { controls, total: controls.reduce((a, x) => a + x.filled, 0) };
}

/** Fill the blank parameters of a system's selected controls with the organization's values; values already set stay. */
export function fillSystemParams(u: User, systemId: number, rev: Rev) {
  const f = systemParamFill(systemId, rev);
  tx(() => { for (const c of f.controls) run("UPDATE system_controls SET param_values = ?, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?", JSON.stringify(c.next), systemId, c.control_id); });
  if (f.total) audit(u, "Filled SP 800-53 parameters from the organization's values", { system: systemId, details: { parameters: f.total, controls: f.controls.length } });
  return { parameters: f.total, controls: f.controls.length };
}
