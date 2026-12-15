import { errorMessage } from "./guards-core";
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, all, get, run, tx, getSetting, setSetting } from "./db";
import { outboundFetch } from "./network";
import { audit, type User } from "./auth";
import { registration } from "./registration";
import { frParamValues, frProfile, frRules, frKsis, frResponseProblem, frResponseMap, frResponseFor, frEvidenceProblem, parseLatestRelease, releaseState, FR26_LATEST_URL, type FrRelease, type FrData, type FrResponse, type FrEvidence } from "./fedramp26-core";
import { buildSdr, sdrGaps, EVIDENCE_TYPES, type SdrPort, type SdrEvidence } from "./fedramp-sdr-core";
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
export const frResponses = (systemId: number): FrResponse[] => all<FrResponse & { tests: string; evidence: string }>(
  "SELECT kind, item_id, stance, explanation, cycle, verified_by, verified_on, release, updated_at, tests, evidence FROM fr_responses WHERE system_id = ?", systemId)
  .map((r) => { const j = (v: string) => { try { return JSON.parse(v || "[]"); } catch { return []; } }; return { ...r, tests: j(r.tests), evidence: j(r.evidence) }; });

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
  if (x.kind !== "KSI") { x.cycle = ""; x.tests = []; x.evidence = []; }
  const tests = (x.tests ?? []).map((t) => t.trim().slice(0, 500)).filter(Boolean).slice(0, 100);
  const evidence: FrEvidence[] = (x.evidence ?? []).slice(0, 100).map((e) => ({ type: e.type, ...(e.artifact_id ? { artifact_id: e.artifact_id } : { description: (e.description ?? "").trim().slice(0, 1000) }), ...(e.location ? { location: e.location.trim() } : {}), ...(e.date ? { date: e.date } : {}) }));
  const ep = frEvidenceProblem(evidence, EVIDENCE_TYPES);
  if (ep) throw new Error(ep);
  for (const e of evidence) if (e.artifact_id && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", e.artifact_id, systemId)) throw new Error(`Artifact #${e.artifact_id} isn't on this system.`);
  if (!x.stance && !x.explanation && !x.verified_by && !x.cycle && !tests.length && !evidence.length) {
    const n = Number(run("DELETE FROM fr_responses WHERE system_id = ? AND kind = ? AND item_id = ?", systemId, x.kind, x.item_id).changes);
    if (n) audit(u, "Cleared a FedRAMP 2026 response", { system: systemId, details: { kind: x.kind, item: x.item_id } });
    return n > 0;
  }
  run(`INSERT INTO fr_responses(system_id, kind, item_id, stance, explanation, cycle, verified_by, verified_on, release, updated_by, updated_at, tests, evidence) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'),?,?)
    ON CONFLICT(system_id, kind, item_id) DO UPDATE SET stance = excluded.stance, explanation = excluded.explanation, cycle = excluded.cycle, verified_by = excluded.verified_by,
      verified_on = excluded.verified_on, release = excluded.release, updated_by = excluded.updated_by, updated_at = excluded.updated_at, tests = excluded.tests, evidence = excluded.evidence`,
    systemId, x.kind, x.item_id, x.stance, x.explanation, x.cycle, x.verified_by, x.verified_on, d.info.version, u.id, JSON.stringify(tests), JSON.stringify(evidence));
  audit(u, "Recorded a FedRAMP 2026 response", { system: systemId, details: { kind: x.kind, item: x.item_id, stance: x.stance, verified: !!x.verified_by } });
  return true;
}

/** Evidence as the SDR schema shapes it: an artifact is described by its title, file and SHA-256 (RAMP's own address needs a
 *  sign-in, so none is given); evidence held elsewhere keeps its description and URL. An artifact since removed is left out. */
function evidenceOf(systemId: number, e: FrEvidence): SdrEvidence | null {
  if (e.artifact_id) {
    const a = get<{ title: string; filename: string; sha256: string; uploaded_at: string }>("SELECT title, filename, sha256, uploaded_at FROM artifacts WHERE id = ? AND system_id = ?", e.artifact_id, systemId);
    return a ? { type: e.type, description: `${a.title} (${a.filename}, SHA-256 ${a.sha256}), held in the authorization package as artifact #${e.artifact_id}`, lastUpdated: a.uploaded_at.slice(0, 10) } : null;
  }
  return { type: e.type, description: e.description ?? "", ...(e.location ? { location: e.location } : {}), ...(e.date ? { lastUpdated: e.date } : {}) };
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
    type: rel.profile.type, rules: pick(rules, "FRR"), ksis: pick(ksis, "KSI").map((k) => ({ ...k, cycle: (k as { cycle?: string }).cycle ?? "", tests: (k as FrResponse).tests ?? [],
      evidence: ((k as FrResponse).evidence ?? []).map((e) => evidenceOf(systemId, e)).filter((e): e is SdrEvidence => !!e) })), controls, ports });
  const gaps = sdrGaps({ cpoUri: reg.fr_cpo_uri, ruleIds: rules.map((r) => r.id), ksiIds: ksis.map((k) => k.id), answered: new Set([...resp.values()].filter((r) => r.stance).map((r) => `${r.kind}:${r.item_id}`)) });
  return { sdr, gaps, profile: rel.profile, rules, ksis };
}

/** The last check for a newer FedRAMP rules release (administrators run it; connected mode, api.github.com allowed). */
export function fr26ReleaseCheck() {
  const raw = getSetting("fr26_latest");
  let last: (FrRelease & { checked: string }) | null = null;
  try { last = raw ? JSON.parse(raw) : null; } catch { last = null; }
  return { bundled: FR26_SOURCE.release, last, error: getSetting("fr26_latest_error") || null, state: releaseState(FR26_SOURCE.release, last?.tag ?? null) };
}

export async function checkFr26Release() {
  try {
    const res = await outboundFetch(FR26_LATEST_URL, { headers: { Accept: "application/vnd.github+json", "User-Agent": "RAMP" } });
    const r = parseLatestRelease(await res.text());
    setSetting("fr26_latest", JSON.stringify({ ...r, checked: new Date().toISOString() }));
    setSetting("fr26_latest_error", "");
    return fr26ReleaseCheck();
  } catch (e) {
    setSetting("fr26_latest_error", `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC: ${errorMessage(e)}`.slice(0, 500));
    throw e;
  }
}
