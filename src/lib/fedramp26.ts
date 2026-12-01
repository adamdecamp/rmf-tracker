import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, all, run, tx } from "./db";
import { audit, type User } from "./auth";
import { registration } from "./registration";
import { frParamValues, frProfile, type FrData } from "./fedramp26-core";
import { fillControlParams } from "./params-core";
import type { Param } from "./catalog";

export const FR26_SOURCE = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "data", "fedramp", "fedramp-consolidated-rules-source.json"), "utf8")) as {
  release: string; releaseUrl: string; published: string; files: { rules: { path: string } };
};
let cache: FrData | undefined;
/** The bundled FedRAMP Consolidated Rules for 2026, as published. */
export const fr26 = (): FrData => (cache ??= JSON.parse(fs.readFileSync(path.join(APP_ROOT, FR26_SOURCE.files.rules.path), "utf8")) as FrData);

/** Whether FedRAMP 2026 applies to show for a system: a certification profile (even partial) or a FedRAMP baseline. */
export function frRelevant(systemId: number) {
  const r = registration(systemId);
  const s = all<{ baseline: string | null; control_rev: string }>("SELECT baseline, control_rev FROM systems WHERE id = ?", systemId)[0];
  return { show: !!(r.fr_type || r.fr_path || r.fr_class || s?.baseline?.startsWith("fedramp-")), rev5: s?.control_rev !== "rev4", profile: frProfile(r.fr_type, r.fr_path, r.fr_class) };
}

/**
 * Blank parameters of a Rev. 5 system's selected controls that FedRAMP 2026 gives values for (its class's, when recorded).
 * FedRAMP's values use the Rev. 5 catalog's parameter IDs, so a Rev. 4 system gets none.
 */
export function frParamFill(systemId: number) {
  const rel = frRelevant(systemId);
  if (!rel.rev5) return { controls: [], total: 0, available: 0 };
  const values = frParamValues(fr26(), rel.profile?.cls ?? null);
  const rows = all<{ control_id: string; param_values: string; params: string }>(
    "SELECT sc.control_id, sc.param_values, c.params FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.included = 1 AND c.params <> '[]'", systemId);
  const controls = rows.map((r) => ({ control_id: r.control_id, ...fillControlParams((JSON.parse(r.params) as Param[]).map((p) => p.id), JSON.parse(r.param_values || "{}"), values) })).filter((x) => x.filled);
  return { controls, total: controls.reduce((a, x) => a + x.filled, 0), available: values.size };
}

/** Fill those blanks; values already set stay. */
export function fillFrParams(u: User, systemId: number) {
  const f = frParamFill(systemId);
  tx(() => { for (const c of f.controls) run("UPDATE system_controls SET param_values = ?, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?", JSON.stringify(c.next), systemId, c.control_id); });
  if (f.total) audit(u, "Filled SP 800-53 parameters from the FedRAMP Consolidated Rules for 2026", { system: systemId, details: { parameters: f.total, controls: f.controls.length, release: FR26_SOURCE.release } });
  return { parameters: f.total, controls: f.controls.length };
}
