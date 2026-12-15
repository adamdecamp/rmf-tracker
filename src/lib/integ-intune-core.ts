// Microsoft Intune managed devices (Microsoft Graph v1.0, GET /deviceManagement/managedDevices). Pure. Built from
// Microsoft Learn: the managedDevice resource and its complianceState enum (unknown, compliant, noncompliant,
// conflict, error, inGracePeriod, configManager), Graph paging (@odata.nextLink until absent) and the national cloud
// endpoints. Not run against a live tenant.

import { isObjectLike, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, type Batch, type Obs, type AssetObs } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
/** A MAC as Graph gives it ("001A2B3C4D5E" or with separators) in the usual colon form; null when absent. */
export function macOf(v: unknown): string | null {
  const h = String(v ?? "").replace(/[^0-9a-f]/gi, "").toLowerCase();
  return h.length === 12 && h !== "000000000000" ? h.match(/../g)!.join(":") : null;
}

/** The device list: a Graph response ({ value: [...] }) or a plain array. */
export function intuneDevices(d: unknown): Record<string, unknown>[] {
  const list = Array.isArray(d) ? d : arrayOrNull(dig(d, "value"));
  if (!list) throw new Error("Expecting a Microsoft Graph managedDevices response ({ \"value\": [...] }) or a JSON array of devices.");
  return list.filter(isObjectLike);
}

/**
 * Devices as assets, and each device's compliance as a configuration finding: noncompliant is open (medium),
 * inGracePeriod open (low: noncompliant, still within its grace period), compliant closed; conflict and error are kept
 * for review; unknown and configManager (compliance managed by Configuration Manager) record no finding.
 */
export function fromIntuneDevices(list: Record<string, unknown>[], label: string, now = new Date()): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, stale = 0, none = 0;
  const staleCut = now.getTime() - 30 * 86400000;
  for (const d of list) {
    const id = s(d.id), name = s(d.deviceName);
    if (!id || !name) { skipped++; continue; }
    const ref = `intune:${id}`, seen = iso(d.lastSyncDateTime);
    if (seen && Date.parse(seen) < staleCut) stale++;
    assets.push(emptyAsset({ ref, kind: "host", hostname: normHost(name.split(".")[0]), fqdn: name.includes(".") ? normHost(name) : null, mac: macOf(d.wiFiMacAddress) ?? macOf(d.ethernetMacAddress),
      agentId: s(d.azureADDeviceId) ?? id, os: [s(d.operatingSystem), s(d.osVersion)].filter(Boolean).join(" ") || null }));
    const state = s(d.complianceState);
    const open = state === "noncompliant" || state === "inGracePeriod" ? true : state === "compliant" ? false : state === "conflict" || state === "error" ? null : undefined;
    if (open === undefined) { none++; continue; }
    obs.push(emptyObs({
      type: "configuration", assetRef: ref, sourceId: `${id}|compliance`, title: `Intune compliance: ${name}`,
      description: [`Compliance state: ${state}.`, [s(d.operatingSystem), s(d.osVersion)].filter(Boolean).join(" "), s(d.userPrincipalName) ? `User: ${d.userPrincipalName}` : "",
        s(d.managedDeviceOwnerType) ? `Owner type: ${d.managedDeviceOwnerType}` : "", d.isEncrypted === false ? "Not encrypted." : "", s(d.jailBroken) && !/^(false|unknown)$/i.test(String(d.jailBroken)) ? `Jailbroken: ${d.jailBroken}` : ""].filter(Boolean).join(" · "),
      severityOrig: state, severity: state === "noncompliant" ? "medium" : state === "inGracePeriod" ? "low" : state === "compliant" ? "info" : null,
      statusOrig: state, open, detectedAt: seen, firstSeen: iso(d.enrolledDateTime) ?? seen, lastSeen: seen, observedAt: seen,
      confidence: "high", reviewNeeded: open === null,
      raw: { device_id: id, azure_ad_device_id: s(d.azureADDeviceId), serial: s(d.serialNumber), model: s(d.model), manufacturer: s(d.manufacturer), user: s(d.userPrincipalName),
        management_agent: s(d.managementAgent), registration: s(d.deviceRegistrationState), encrypted: d.isEncrypted ?? null, jailbroken: s(d.jailBroken), last_sync: seen },
    }));
  }
  if (skipped) warn.push(`${skipped} device(s) without an id or name were skipped.`);
  if (stale) warn.push(`${stale} device(s) haven't synced with Intune in over 30 days; their compliance state may be out of date.`);
  if (none) warn.push(`${none} device(s) report no usable compliance state (unknown, or managed by Configuration Manager); they are inventoried without a compliance finding.`);
  if (obs.length) warn.push("Severity is RAMP's: noncompliant medium, in grace period low. Intune's compliance policies decide what noncompliant means.");
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/** Graph and sign-in hosts by cloud (Microsoft Learn, national cloud deployments). The government scopes aren't stated there, so they are entered. */
export const GRAPH_CLOUDS: Record<string, { graph: string; login: string; scope: string | null }> = {
  commercial: { graph: "https://graph.microsoft.com", login: "https://login.microsoftonline.com", scope: "https://graph.microsoft.com/.default" },
  usgov: { graph: "https://graph.microsoft.us", login: "https://login.microsoftonline.us", scope: null },
  dod: { graph: "https://dod-graph.microsoft.us", login: "https://login.microsoftonline.us", scope: null },
};
