import "server-only";
// Changes since authorization: reads the records a baseline holds, takes baselines, and compares (ato-baseline-core.ts).
import { q } from "./db";
import { audit, hasRole, type User } from "./auth";
import { diff, parse, serialize, OPEN_POAM, type Baseline, type Change, type State } from "./ato-baseline-core";

/**
 * Today's records for a system, in baseline form. `poamIds` adds those items whatever their status, so a comparison can
 * say which items open on the decision are now closed; a baseline itself holds only the items open when it is taken.
 */
export async function readState(systemId: number, poamIds: number[] = []): Promise<State | null> {
  const s = await q.get<State["system"]>(
    "SELECT name, acronym, description, mission, boundary, environment, system_type, conf, integ, avail, baseline, control_rev, include_privacy, privacy_pii FROM systems WHERE id = ?", systemId);
  if (!s) return null;
  const registration = (await q.get<NonNullable<State["registration"]>>(
    "SELECT classification, networks, nss, hva, cloud_model, cloud_level, cloud_provider FROM registrations WHERE system_id = ?", systemId)) ?? null;
  const infoTypes = await q.all<State["infoTypes"][number]>(
    "SELECT t.code, t.name, s.conf, s.integ, s.avail FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ? ORDER BY t.code", systemId);
  const controls = await q.all<State["controls"][number]>(
    `SELECT control_id AS id, included, control_type, inherited_from, provider_id, impl_status, impl_statement, responsible_role, param_values, assess_status
     FROM system_controls WHERE system_id = ? ORDER BY control_id`, systemId);
  const components = await q.all<State["components"][number]>(
    "SELECT id, name, kind, vendor, version, os, ip_or_fqdn, location, public_facing, approval_status FROM components WHERE system_id = ? ORDER BY id", systemId);
  const interconnections = await q.all<State["interconnections"][number]>(
    `SELECT id, name, partner_system, partner_org, direction, method, data_types, classification, pii_shared, cds, ports, agreement_type, status
     FROM interconnections WHERE system_id = ? ORDER BY id`, systemId);
  const ports = await q.all<State["ports"][number]>(
    "SELECT id, port_low, port_high, protocol, service, direction, boundary, remote, classification, cal, status FROM ppsm_entries WHERE system_id = ? ORDER BY id", systemId);
  const providers = await q.all<State["providers"][number]>("SELECT id, name, authorization FROM external_providers WHERE system_id = ? ORDER BY id", systemId);
  const keep = new Set(poamIds), open = new Set(OPEN_POAM);
  const poam = (await q.all<State["poam"][number]>(
    "SELECT id, weakness, severity, status, scheduled_completion, control_id FROM poam_items WHERE system_id = ? ORDER BY id", systemId))
    .filter((p) => open.has(p.status) || keep.has(p.id));
  return { system: s, registration, infoTypes, controls, components, interconnections, ports, providers, poam };
}

export type BaselineRow = {
  id: number; system_id: number; authorization_id: number; sha256: string; recorded_late: number; taken_at: string; taken_by_name: string | null;
  decision: string; decision_date: string;
};

/** The baselines a system has, newest decision first (without their data). */
export const baselinesFor = (systemId: number) => q.all<BaselineRow>(
  `SELECT b.id, b.system_id, b.authorization_id, b.sha256, b.recorded_late, b.taken_at, u.display_name AS taken_by_name, a.decision, a.decision_date
   FROM ato_baselines b JOIN authorizations a ON a.id = b.authorization_id LEFT JOIN users u ON u.id = b.taken_by
   WHERE b.system_id = ? ORDER BY a.decision_date DESC, a.id DESC`, systemId);

/** The latest decision, whether it has a baseline, and whether it is one that authorizes (a DATO doesn't). */
export const latestDecision = (systemId: number) => q.get<{ id: number; decision: string; decision_date: string; baseline_id: number | null }>(
  `SELECT a.id, a.decision, a.decision_date, b.id AS baseline_id FROM authorizations a LEFT JOIN ato_baselines b ON b.authorization_id = a.id
   WHERE a.system_id = ? ORDER BY a.decision_date DESC, a.id DESC LIMIT 1`, systemId);

/** Take the baseline for a decision. Called as the AO decides; `late` for a decision made before baselines existed. */
export async function takeBaseline(systemId: number, authorizationId: number, userId: number | null, late = false) {
  const state = await readState(systemId);
  if (!state) throw new Error("No such system.");
  const { json, sha256 } = serialize(state);
  await q.run("INSERT INTO ato_baselines(system_id, authorization_id, data, sha256, recorded_late, taken_by) VALUES (?,?,?,?,?,?)",
    systemId, authorizationId, json, sha256, late ? 1 : 0, userId);
  return { sha256, controls: state.controls.length };
}

/**
 * Record a baseline now for the latest decision when it has none (decided before this version, or imported from eMASS).
 * It holds today's records, not the decision day's, and says so wherever it is shown.
 */
export async function recordBaselineNow(u: User, systemId: number) {
  if (!hasRole(u, systemId, ["AO", "AODR", "ISSM"])) throw new Error("Only the AO, AODR or ISSM can record the baseline.");
  const d = await latestDecision(systemId);
  if (!d) throw new Error("This system has no authorization decision yet.");
  if (d.baseline_id) throw new Error("The latest decision already has a baseline.");
  if (d.decision === "DATO") throw new Error("The latest decision is a denial, so there is nothing authorized to compare with.");
  const r = await takeBaseline(systemId, d.id, u.id, true);
  audit(u, "Recorded an authorization baseline", { system: systemId, entity: "ato_baseline", id: d.id, details: { decision: d.decision, decision_date: d.decision_date, sha256: r.sha256, late: true } });
}

export type Comparison = { row: BaselineRow; base: Baseline | null; changes: Change[] };

/** Compare a baseline (the latest by default) with today's records. Null when the system has none. */
export async function compare(systemId: number, baselineId?: number): Promise<Comparison | null> {
  const rows = await baselinesFor(systemId);
  const row = baselineId ? rows.find((r) => r.id === baselineId) : rows.find((r) => r.decision !== "DATO") ?? rows[0];
  if (!row) return null;
  const data = await q.get<{ data: string }>("SELECT data FROM ato_baselines WHERE id = ?", row.id);
  const base = parse(data?.data ?? "");
  if (!base) return { row, base: null, changes: [] };
  const now = await readState(systemId, base.poam.map((p) => p.id));
  return { row, base, changes: now ? diff(base, now) : [] };
}
