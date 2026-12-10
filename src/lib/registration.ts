import "server-only";
import { moduleOn } from "./modules";
import { cmsHva } from "./cms-ars";
import { all, get, run } from "./db";
import { perSystem } from "./org-batch";
import { audit, assertRole, type User } from "./auth";
import { getSystem, overallImpact } from "./systems";
import { providerMarketplace } from "./fedramp-mkt";
import { EMPTY, checks, csspStatus, connectionStatus, inputProblem, isClassified, type Registration } from "./registration-core";
import { overlayControls } from "./zt";
export * from "./registration-core";

type Row = Omit<Registration, "networks" | "nss" | "fisma_reportable" | "hva"> & { networks: string; nss: number; fisma_reportable: number; hva: number; updated_at: string | null };

export function registration(systemId: number): Registration & { updated_at: string | null } {
  const r = get<Row>("SELECT * FROM registrations WHERE system_id = ?", systemId);
  if (!r) return { ...EMPTY, updated_at: null };
  let networks: string[] = [];
  try { networks = JSON.parse(r.networks); } catch { /* keep empty */ }
  return {
    classification: r.classification, networks, nss: !!r.nss, fisma_reportable: !!r.fisma_reportable, mission_criticality: r.mission_criticality,
    hva: !!r.hva, hva_id: r.hva_id, cloud_model: r.cloud_model, cloud_level: r.cloud_level, cloud_provider: r.cloud_provider,
    cssp_provider: r.cssp_provider, cssp_signed: r.cssp_signed, cssp_expires: r.cssp_expires,
    connection_approval: r.connection_approval, connection_ref: r.connection_ref, connection_expires: r.connection_expires, operated_by: r.operated_by,
    dod_component: r.dod_component, ditpr_id: r.ditpr_id, inventory_id: r.inventory_id, fr_type: r.fr_type ?? "", fr_path: r.fr_path ?? "", fr_class: r.fr_class ?? "", fr_cpo_uri: r.fr_cpo_uri ?? "", fr_id: r.fr_id ?? "", updated_at: r.updated_at,
  };
}

const today = () => new Date().toISOString().slice(0, 10);

/** The profile, its CSSP status and its consistency checks. */
export function registrationPicture(systemId: number) {
  const s = getSystem(systemId);
  const reg = registration(systemId);
  if (!s) return { reg, cssp: csspStatus(reg, today()), conn: connectionStatus(reg, today()), checks: [] };
  return {
    reg, cssp: csspStatus(reg, today()), conn: connectionStatus(reg, today()),
    checks: s.disposed_at ? [] : checks(reg, { impact: overallImpact(s), conf: s.conf, avail: s.avail, baseline: s.baseline, registered: !!s.registered_at,
      ato_expires: ["ATO", "ATO with Conditions", "IATT"].includes(s.ato_status) ? s.ato_expiration : null,
      publicFacing: get<{ n: number }>("SELECT COUNT(*) AS n FROM components WHERE system_id = ? AND public_facing = 1", systemId)?.n ?? 0,
      classifiedOverlayMissing: (() => {
        // Only read for a classified system (the only one the check applies to): the portfolio pages run this for every system.
        if (!isClassified(reg.classification) || s.control_rev !== "rev5" || !get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND included = 1 LIMIT 1", systemId)) return 0;
        const selected = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((r) => r.control_id));
        return overlayControls("classified").filter((id) => !selected.has(id)).length;
      })(),
      cmsHvaMissing: (() => {
        if (!reg.hva || !s.baseline?.startsWith("cms-") || !moduleOn("cms")) return 0;
        const selected = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((r) => r.control_id));
        return cmsHva().filter((id) => !selected.has(id)).length;
      })(),
      cmsHvaApplied: perSystem("cmsHvaApplied", systemId, () => !!get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND origin = 'overlay:cms-hva' AND included = 1 LIMIT 1", systemId),
        () => new Map(all<{ system_id: number }>("SELECT DISTINCT system_id FROM system_controls WHERE origin = 'overlay:cms-hva' AND included = 1").map((r) => [r.system_id, true])), false),
      cloudProviders: get<{ n: number }>("SELECT COUNT(*) AS n FROM external_providers WHERE system_id = ?", systemId)?.n ?? 0,
      marketplace: providerMarketplace(systemId, overallImpact(s)).map((p) => ({ name: p.name, state: p.check.state, text: p.check.text })),
      cuiCrypto: get<{ n: number }>("SELECT COUNT(*) AS n FROM crypto_items WHERE system_id = ? AND protects_cui = 1 AND status <> 'Retired'", systemId)?.n ?? 0,
      cui: !!get("SELECT 1 AS x FROM system_frameworks WHERE system_id = ? AND target IN ('cmmc-l2-self','cmmc-l2-c3pao','cmmc-l3','nist-171r2','nist-171r3')", systemId) }, today()),
  };
}

export function saveRegistration(u: User, systemId: number, r: Registration) {
  assertRole(u, systemId, ["SO", "ISSM", "ISSO"], "edit the registration profile");
  return writeRegistration(u, systemId, r);
}

/**
 * The registration profile a system starts with, entered while registering it. Whoever registers the system may set it
 * whatever role they take on it; later edits go through saveRegistration and its role check.
 */
export function initialRegistration(u: User, systemId: number, r: Registration) {
  if (registration(systemId).updated_at) throw new Error("This system already has a registration profile.");
  return writeRegistration(u, systemId, r);
}

function writeRegistration(u: User, systemId: number, r: Registration) {
  const p = inputProblem(r);
  if (p) throw new Error(p);
  const before = registration(systemId);
  const t = (v: string) => v.trim().slice(0, 200);
  run(`INSERT INTO registrations(system_id, classification, networks, nss, fisma_reportable, mission_criticality, hva, hva_id, cloud_model, cloud_level, cloud_provider, cssp_provider, cssp_signed, cssp_expires, connection_approval, connection_ref, connection_expires, operated_by, dod_component, ditpr_id, inventory_id, fr_type, fr_path, fr_class, fr_cpo_uri, fr_id, updated_at, updated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),?)
       ON CONFLICT(system_id) DO UPDATE SET classification = excluded.classification, networks = excluded.networks, nss = excluded.nss, fisma_reportable = excluded.fisma_reportable,
         mission_criticality = excluded.mission_criticality, hva = excluded.hva, hva_id = excluded.hva_id, cloud_model = excluded.cloud_model, cloud_level = excluded.cloud_level,
         cloud_provider = excluded.cloud_provider, cssp_provider = excluded.cssp_provider, cssp_signed = excluded.cssp_signed, cssp_expires = excluded.cssp_expires,
         connection_approval = excluded.connection_approval, connection_ref = excluded.connection_ref, connection_expires = excluded.connection_expires, operated_by = excluded.operated_by,
         dod_component = excluded.dod_component, ditpr_id = excluded.ditpr_id, inventory_id = excluded.inventory_id, fr_type = excluded.fr_type, fr_path = excluded.fr_path, fr_class = excluded.fr_class, fr_cpo_uri = excluded.fr_cpo_uri, fr_id = excluded.fr_id, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    systemId, r.classification, JSON.stringify(r.networks), r.nss ? 1 : 0, r.fisma_reportable ? 1 : 0, r.mission_criticality, r.hva ? 1 : 0, t(r.hva_id), r.cloud_model, r.cloud_level, t(r.cloud_provider),
    t(r.cssp_provider), r.cssp_signed, r.cssp_expires, r.connection_approval, t(r.connection_ref), r.connection_expires, r.operated_by, t(r.dod_component), t(r.ditpr_id), t(r.inventory_id), r.fr_type ?? "", r.fr_path ?? "", r.fr_class ?? "", (r.fr_cpo_uri ?? "").trim().slice(0, 500), (r.fr_id ?? "").trim(), u.id);
  // Record only what changed.
  const changed: Record<string, unknown> = {};
  for (const k of Object.keys(EMPTY) as (keyof Registration)[]) {
    const a = JSON.stringify(before[k]), b = JSON.stringify(r[k]);
    if (a !== b) changed[k] = r[k];
  }
  audit(u, "Updated registration profile", { system: systemId, entity: "system", id: systemId, details: changed });
  return Object.keys(changed).length;
}
