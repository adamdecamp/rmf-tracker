import "server-only";
import { all } from "./db";
import { getSystem } from "./systems";
import { cciMap } from "./stig";
import { controlRollup, type ConfigFinding } from "./integ-controls-core";
export * from "./integ-controls-core";

/** Configuration findings on a system with their observations' states, results and CCIs. */
export function configFindings(systemId: number): ConfigFinding[] {
  const fs = all<{ id: number; title: string; severity: string | null; status: string; asset: string | null; stig_rule: string | null }>(
    "SELECT f.id, f.title, f.severity, f.status, a.name AS asset, f.stig_rule FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id WHERE f.system_id = ? AND f.type = 'configuration'", systemId);
  const obs = all<{ finding_id: number; product: string; state: string; status_orig: string | null; ccis: string }>(
    "SELECT o.finding_id, o.product, o.state, o.status_orig, o.ccis FROM integ_obs o JOIN integ_findings f ON f.id = o.finding_id WHERE f.system_id = ? AND f.type = 'configuration'", systemId);
  const by = new Map<number, ConfigFinding["obs"]>();
  for (const o of obs) by.set(o.finding_id, [...(by.get(o.finding_id) ?? []), { product: o.product, state: o.state, status_orig: o.status_orig, ccis: JSON.parse(o.ccis || "[]") }]);
  return fs.map((f) => ({ ...f, obs: by.get(f.id) ?? [] }));
}

/** Control results for a system from every tool's configuration checks, in the system's control revision. */
export function integControlResults(systemId: number) {
  const sys = getSystem(systemId);
  if (!sys) throw new Error("System not found.");
  return { rev: sys.control_rev, ...controlRollup(configFindings(systemId), cciMap(), sys.control_rev === "rev4" ? "rev4" : "rev5") };
}
