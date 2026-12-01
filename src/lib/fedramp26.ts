import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, all, run, tx } from "./db";
import { audit, type User } from "./auth";
import { registration } from "./registration";
import { frParamValues, frProfile, frRules, frKsis, frResponseProblem, frResponseMap, frResponseFor, type FrData, type FrResponse } from "./fedramp26-core";
import { buildSdr, sdrGaps, type SdrPort } from "./fedramp-sdr-core";
import { systemControls, effImpl } from "./systems";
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

/** The system's recorded responses to the FedRAMP 2026 rules and KSIs. */
export const frResponses = (systemId: number) => all<FrResponse>(
  "SELECT kind, item_id, stance, explanation, cycle, verified_by, verified_on, release, updated_at FROM fr_responses WHERE system_id = ?", systemId);

/**
 * Record (or clear, with no stance and no text) how the system handles a rule or KSI. The rule must apply to its recorded
 * certification profile; any KSI in the release can be answered.
 */
export function saveFrResponse(u: User, systemId: number, r: Omit<FrResponse, "release" | "updated_at">) {
  const t = (v: string, n: number) => v.trim().slice(0, n);
  const x = { ...r, explanation: t(r.explanation, 8000), cycle: t(r.cycle, 1000), verified_by: t(r.verified_by, 200), verified_on: r.verified_on || null };
  const p = frResponseProblem(x);
  if (p) throw new Error(p);
  const d = fr26(), rel = frRelevant(systemId);
  if (x.kind === "FRR") {
    if (!rel.profile) throw new Error("Record the system's FedRAMP certification type, path and class first.");
    if (!frRules(d, rel.profile).some((y) => y.id === x.item_id)) throw new Error(`${x.item_id} doesn't apply to this system's certification profile.`);
  } else if (!frKsis(d, null).some((k) => k.id === x.item_id)) throw new Error(`${x.item_id} isn't a Key Security Indicator in this release.`);
  if (x.kind !== "KSI") x.cycle = "";
  if (!x.stance && !x.explanation && !x.verified_by && !x.cycle) {
    const n = Number(run("DELETE FROM fr_responses WHERE system_id = ? AND kind = ? AND item_id = ?", systemId, x.kind, x.item_id).changes);
    if (n) audit(u, "Cleared a FedRAMP 2026 response", { system: systemId, details: { kind: x.kind, item: x.item_id } });
    return n > 0;
  }
  run(`INSERT INTO fr_responses(system_id, kind, item_id, stance, explanation, cycle, verified_by, verified_on, release, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(system_id, kind, item_id) DO UPDATE SET stance = excluded.stance, explanation = excluded.explanation, cycle = excluded.cycle, verified_by = excluded.verified_by,
      verified_on = excluded.verified_on, release = excluded.release, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    systemId, x.kind, x.item_id, x.stance, x.explanation, x.cycle, x.verified_by, x.verified_on, d.info.version, u.id);
  audit(u, "Recorded a FedRAMP 2026 response", { system: systemId, details: { kind: x.kind, item: x.item_id, stance: x.stance, verified: !!x.verified_by } });
  return true;
}

/**
 * The system's Security Decision Record as FedRAMP's draft schema shapes it, with what a complete record still lacks.
 * Built from the recorded profile, responses, selected controls and the PPSM registry; nothing is sent anywhere.
 */
export function sdrFor(systemId: number, exportedBy: string) {
  const rel = frRelevant(systemId);
  if (!rel.profile) return null;
  const reg = registration(systemId), d = fr26();
  const rules = frRules(d, rel.profile).filter((r) => r.affects.includes("Providers"));
  const ksis = rel.profile.type === "20x" ? frKsis(d, rel.profile.cls).filter((k) => k.statement) : [];
  const resp = frResponseMap(frResponses(systemId));
  const now = new Date().toISOString();
  const controls = systemControls(systemId, "AND sc.included = 1").map((r) => ({
    label: r.label, impl_status: effImpl(r), impl_statement: r.control_type === "Common" ? (r.provider_statement || r.impl_statement) : r.impl_statement,
    params: (() => { try { return JSON.parse(r.param_values || "{}") as Record<string, string>; } catch { return {}; } })(),
    provider: r.provider_name, inherited: r.control_type === "Common" || r.control_type === "Hybrid" }));
  const ports = all<SdrPort>("SELECT service, port_low, port_high, protocol, purpose, direction FROM ppsm_entries WHERE system_id = ? AND status <> 'Removed' ORDER BY port_low, protocol", systemId);
  const pick = <T extends { id: string }>(xs: T[], kind: "FRR" | "KSI") => xs.map((x) => ({ id: x.id, ...(frResponseFor(resp, kind, x.id) ?? { stance: "", explanation: "", cycle: "", verified_by: "", verified_on: null }) }));
  const sdr = buildSdr({ cpoUri: reg.fr_cpo_uri, version: now.slice(0, 19).replace("T", " ") + " UTC", lastUpdated: now, updateSource: `RAMP, exported by ${exportedBy}`,
    type: rel.profile.type, rules: pick(rules, "FRR"), ksis: pick(ksis, "KSI").map((k) => ({ ...k, cycle: (k as { cycle?: string }).cycle ?? "" })), controls, ports });
  const gaps = sdrGaps({ cpoUri: reg.fr_cpo_uri, ruleIds: rules.map((r) => r.id), ksiIds: ksis.map((k) => k.id), answered: new Set([...resp.values()].filter((r) => r.stance).map((r) => `${r.kind}:${r.item_id}`)) });
  return { sdr, gaps, profile: rel.profile, rules, ksis };
}
