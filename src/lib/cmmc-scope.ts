import { isOneOf } from "./guards-core";
import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { SPECIALIZED, ESP_DATA, FEDRAMP, gaps, summary, espTreatment, isCategory, type Level, type ScopeAsset } from "./cmmc-scope-core";

export type ScopeRow = ScopeAsset & { ip_or_fqdn: string; vendor: string; esp_csp: number; esp_data: string; esp_fedramp: string; esp_crm: number; updated_at: string | null };

export const scopeAssets = (systemId: number) => all<ScopeRow>(
  `SELECT c.id, c.name, c.kind, c.ip_or_fqdn, c.vendor, COALESCE(s.category, '') AS category, COALESCE(s.specialized, '') AS specialized, COALESCE(s.note, '') AS note,
     COALESCE(s.diagram, 0) AS diagram, COALESCE(s.esp_csp, 0) AS esp_csp, COALESCE(s.esp_data, '') AS esp_data, COALESCE(s.esp_fedramp, '') AS esp_fedramp,
     COALESCE(s.esp_crm, 0) AS esp_crm, s.updated_at
   FROM components c LEFT JOIN cmmc_assets s ON s.component_id = c.id WHERE c.system_id = ? ORDER BY c.kind, c.name`, systemId);

/** The highest CMMC level the system is required to meet (Level 2 when none is recorded). */
export function scopeLevel(systemId: number): Level {
  const t = all<{ target: string }>("SELECT target FROM system_frameworks WHERE system_id = ?", systemId).map((r) => r.target);
  return t.includes("cmmc-l3") ? 3 : t.some((x) => x.startsWith("cmmc-l2")) ? 2 : t.includes("cmmc-l1") ? 1 : 2;
}
export const cmmcRequired = (systemId: number) => !!get("SELECT 1 FROM system_frameworks WHERE system_id = ? AND target LIKE 'cmmc-%'", systemId);

export function scopePicture(systemId: number, level: Level = scopeLevel(systemId)) {
  const assets = scopeAssets(systemId);
  const services = assets.filter((a) => a.kind === "Service").map((a) => ({ a, t: espTreatment({ csp: !!a.esp_csp, data: a.esp_data, fedramp: a.esp_fedramp, crm: !!a.esp_crm }) }));
  const espProblems = services.filter((x) => x.t.esp !== false).reduce((k, x) => k + x.t.problems.length, 0);
  return { level, assets, summary: summary(level, assets), gaps: gaps(level, assets), services, espProblems };
}

const pick = <T extends readonly string[]>(list: T, v: string) => (isOneOf(list, v) ? v : "");

/** Save the category, kind of Specialized Asset, SSP treatment and diagram mark for some of a system's components. */
export function saveScope(u: User, systemId: number, rows: { id: number; category: string; specialized: string; note: string; diagram: boolean }[]) {
  let changed = 0;
  tx(() => {
    for (const r of rows) {
      if (!get("SELECT 1 FROM components WHERE id = ? AND system_id = ?", r.id, systemId)) continue;
      const category = isCategory(r.category) ? r.category : "";
      const specialized = category === "Specialized Asset" ? pick(SPECIALIZED, r.specialized) : "";
      const note = r.note.trim().slice(0, 1000);
      const prior = get<{ category: string; specialized: string; note: string; diagram: number }>("SELECT category, specialized, note, diagram FROM cmmc_assets WHERE component_id = ?", r.id);
      if (prior && prior.category === category && prior.specialized === specialized && prior.note === note && !!prior.diagram === r.diagram) continue;
      if (!prior && !category && !note && !r.diagram) continue;
      run(`INSERT INTO cmmc_assets(component_id, system_id, category, specialized, note, diagram, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
           ON CONFLICT(component_id) DO UPDATE SET category = excluded.category, specialized = excluded.specialized, note = excluded.note, diagram = excluded.diagram,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`, r.id, systemId, category, specialized, note, r.diagram ? 1 : 0, u.id);
      changed++;
    }
  });
  if (changed) audit(u, "Updated CMMC asset categories", { system: systemId, details: { changed } });
  return changed;
}

/** Save how each service counts as an External Service Provider (32 CFR 170.19(c)(2)). */
export function saveEsps(u: User, systemId: number, rows: { id: number; csp: boolean; data: string; fedramp: string; crm: boolean }[]) {
  let changed = 0;
  tx(() => {
    for (const r of rows) {
      if (!get("SELECT 1 FROM components WHERE id = ? AND system_id = ? AND kind = 'Service'", r.id, systemId)) continue;
      const data = pick(ESP_DATA, r.data), fedramp = r.csp ? pick(FEDRAMP, r.fedramp) : "";
      const prior = get<{ esp_csp: number; esp_data: string; esp_fedramp: string; esp_crm: number }>("SELECT esp_csp, esp_data, esp_fedramp, esp_crm FROM cmmc_assets WHERE component_id = ?", r.id);
      if (prior && !!prior.esp_csp === r.csp && prior.esp_data === data && prior.esp_fedramp === fedramp && !!prior.esp_crm === r.crm) continue;
      if (!prior && !r.csp && !data && !r.crm) continue;
      run(`INSERT INTO cmmc_assets(component_id, system_id, esp_csp, esp_data, esp_fedramp, esp_crm, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
           ON CONFLICT(component_id) DO UPDATE SET esp_csp = excluded.esp_csp, esp_data = excluded.esp_data, esp_fedramp = excluded.esp_fedramp, esp_crm = excluded.esp_crm,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`, r.id, systemId, r.csp ? 1 : 0, data, fedramp, r.crm ? 1 : 0, u.id);
      changed++;
    }
  });
  if (changed) audit(u, "Updated external service provider scoping", { system: systemId, details: { changed } });
  return changed;
}
