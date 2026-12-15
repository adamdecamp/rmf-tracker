// Microsoft Configuration Manager (MECM / SCCM) devices and software update compliance, from saved administration
// service (AdminService) or PowerShell output. Pure. Built from Microsoft Learn: "What is the administration service"
// (https://<SMSProvider>/AdminService/wmi/<ClassName>, OData v4) and the SDK class reference for SMS_R_System (ResourceID,
// Name, NetbiosName, IPAddresses, MACAddresses, ResourceDomainORWorkgroup, ResourceNames, OperatingSystemNameandVersion,
// Client 0/1, Active, Obsolete, Decommissioned, SMSUniqueIdentifier, LastLogonTimestamp), SMS_UpdateComplianceStatus
// (CI_ID, MachineID, Status 0 unknown / 1 not required / 2 required / 3 installed, LastStatusCheckTime,
// LastStatusChangeTime, ArticleID, BulletinID, LocalizedDisplayName) and SMS_SoftwareUpdate (CI_ID, ArticleID, BulletinID,
// LocalizedDisplayName, LocalizedDescription, LocalizedInformativeURL, SeverityName, DatePosted). The reference gives no
// list of SeverityName values; RAMP reads Microsoft's Critical, Important, Moderate and Low ratings. RAMP doesn't sign in
// to the administration service (it takes Windows or Entra ID sign-in only), so these are file imports.

import { isObjectLike, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

export type MecmKind = "systems" | "compliance" | "updates";

/** Rows of an OData { value: [...] } response, a PowerShell array, or a single object; and which class they are. */
export function mecmRows(d: unknown): { kind: MecmKind; rows: Record<string, unknown>[] } {
  const o: unknown = d;
  const rows: Record<string, unknown>[] = (Array.isArray(o) ? o : arrayOrNull(dig(o, "value")) ?? (isObjectLike(o) ? [o] : [])).filter(isObjectLike);
  const r = rows[0];
  if (r && "MachineID" in r && "CI_ID" in r && "Status" in r) return { kind: "compliance", rows };
  if (r && "ResourceID" in r && ("NetbiosName" in r || "Name" in r)) return { kind: "systems", rows };
  if (r && "CI_ID" in r && ("ArticleID" in r || "LocalizedDisplayName" in r)) return { kind: "updates", rows };
  throw new Error("Expecting saved SMS_R_System, SMS_UpdateComplianceStatus or SMS_SoftwareUpdate output (an OData { \"value\": [...] } response or a JSON array).");
}

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : typeof v === "string" && v ? [v] : []);
/** ISO, PowerShell "/Date(ms)/" or WMI DMTF "yyyymmddHHMMSS.mmmmmm+UUU" (UTC offset in minutes). */
export function mecmTime(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const ps = v.match(/^\/Date\((-?\d+)(?:[+-]\d+)?\)\/$/); if (ps) { const n = Number(ps[1]); return n > 0 ? new Date(n).toISOString() : null; }
  const dm = v.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.\d+([+-])(\d{3})$/);
  if (dm) { const t = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(dm[4]), Number(dm[5]), Number(dm[6])) - (dm[7] === "+" ? 1 : -1) * Number(dm[8]) * 60000; return t > 0 ? new Date(t).toISOString() : null; }
  const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString();
}
const macOf = (v: string | undefined) => { const t = v?.toLowerCase().replace(/[^0-9a-f]/g, ""); return t && t.length === 12 ? t.match(/../g)!.join(":") : null; };
const SEV: Record<string, Severity> = { critical: "critical", important: "high", moderate: "medium", low: "low" };

/**
 * Current, non-obsolete systems are assets. RAMP's client check: a system with no Configuration Manager client, or one
 * the client health tools mark inactive, is an open configuration finding. Each update a computer requires (Status 2) is
 * an open vulnerability; installed (3) is not open; not required (1) and unknown (0) are counted only.
 */
export function fromMecm(systems: Record<string, unknown>[], compliance: Record<string, unknown>[], updates: Record<string, unknown>[], label: string, now = new Date()): Batch {
  const assets = new Map<string, AssetObs>(), names = new Map<string, string>(), obs: Obs[] = [], warn: string[] = [], nowIso = now.toISOString();
  let gone = 0, noClient = 0, inactive = 0, notReq = 0, unknown = 0, orphan = 0, installed = 0;
  for (const r of systems) {
    const id = s(r.ResourceID); if (!id) continue;
    if (Number(r.Obsolete) === 1 || Number(r.Decommissioned) === 1) { gone++; continue; }
    const nb = (s(r.NetbiosName) ?? s(r.Name))?.toLowerCase() ?? null;
    const fq = arr(r.ResourceNames).map((x) => x.toLowerCase()).find((x) => x.includes(".") && !isIp(x)) ?? null;
    const ref = `mecm:${id}`;
    assets.set(ref, emptyAsset({ ref, hostname: nb, netbios: nb, fqdn: fq, ip: arr(r.IPAddresses).find((x) => /^(\d{1,3}\.){3}\d{1,3}$/.test(x) && !x.startsWith("169.254.")) ?? null, mac: macOf(arr(r.MACAddresses)[0]), agentId: s(r.SMSUniqueIdentifier), os: s(r.OperatingSystemNameandVersion) }));
    names.set(id, s(r.Name) ?? nb ?? id);
    const client = r.Client == null ? null : Number(r.Client), active = r.Active == null ? null : Number(r.Active);
    if (client === 0) noClient++; else if (client === 1 && active === 0) inactive++;
    const open = client === 0 || (client === 1 && active === 0);
    if (client == null) continue;
    obs.push(emptyObs({
      type: "configuration", assetRef: ref, sourceId: `${id}|client`, title: `Configuration Manager client on ${names.get(id)}`,
      description: [client === 0 ? "No Configuration Manager client is installed." : active === 0 ? "The client health tools mark this client inactive." : "Client installed and active.", s(r.ClientVersion) ? `Client ${r.ClientVersion}.` : "", "RAMP's check: managed systems have a healthy Configuration Manager client."].filter(Boolean).join(" "),
      severity: open ? "medium" : "info", statusOrig: `Client=${client}; Active=${active ?? "?"}`, open, detectedAt: nowIso, observedAt: nowIso, lastSeen: mecmTime(r.LastLogonTimestamp),
      raw: { benchmark: "mecm-client", resource_id: id, client, active, client_version: s(r.ClientVersion), domain: s(r.ResourceDomainORWorkgroup) },
    }));
  }
  const upd = new Map<string, Record<string, unknown>>(); for (const u of updates) { const ci = s(u.CI_ID); if (ci) upd.set(ci, u); }
  for (const c of compliance) {
    const mid = s(c.MachineID), ci = s(c.CI_ID), st = Number(c.Status); if (!mid || !ci) continue;
    if (st === 1) { notReq++; continue; } if (st !== 2 && st !== 3) { unknown++; continue; }
    const ref = `mecm:${mid}`; if (!assets.has(ref)) { orphan++; continue; }
    const u = upd.get(ci) ?? {}, kb = s(u.ArticleID) ?? s(c.ArticleID), bull = s(u.BulletinID) ?? s(c.BulletinID);
    const name = s(u.LocalizedDisplayName) ?? s(c.LocalizedDisplayName) ?? (kb ? `KB${kb}` : `Update ${ci}`);
    const sevName = s(u.SeverityName);
    if (st === 3) installed++;
    obs.push(emptyObs({
      type: "vulnerability", assetRef: ref, sourceId: `${mid}|${kb ? `kb:${kb}` : `ci:${ci}`}`, title: `Missing update: ${name}`.slice(0, 300),
      description: [`On ${names.get(mid)}.`, s(u.LocalizedDescription) ?? "", bull && bull !== "None" ? `Bulletin ${bull}.` : "", s(u.LocalizedInformativeURL) ?? s(c.LocalizedInformativeURL) ?? ""].filter(Boolean).join(" ").slice(0, 4000),
      severityOrig: sevName, severity: SEV[(sevName ?? "").toLowerCase()] ?? null, pluginId: kb ? `KB${kb}` : null,
      remediation: kb ? `Deploy KB${kb}.` : null, statusOrig: st === 2 ? "Update is required" : "Update is installed", open: st === 2,
      observedAt: mecmTime(c.LastStatusCheckTime), lastSeen: mecmTime(c.LastStatusCheckTime), detectedAt: mecmTime(c.LastStatusChangeTime),
      raw: { machine_id: mid, ci_id: ci, article_id: kb, bulletin_id: bull, status: st, date_posted: mecmTime(u.DatePosted) },
    }));
  }
  if (gone) warn.push(`${gone} obsolete or decommissioned record(s) left out.`);
  if (noClient) warn.push(`${noClient} system(s) with no Configuration Manager client.`);
  if (inactive) warn.push(`${inactive} client(s) the client health tools mark inactive.`);
  if (notReq || unknown) warn.push(`${notReq} "not required" and ${unknown} "detection state unknown" compliance row(s) counted only.`);
  if (installed) warn.push(`${installed} update(s) reported installed, recorded as not open.`);
  if (orphan) warn.push(`${orphan} compliance row(s) for computers not in the SMS_R_System file, left out: import the systems with them.`);
  if (compliance.length && !updates.length) warn.push("No SMS_SoftwareUpdate file: updates are titled from the compliance rows and have no severity.");
  if (obs.some((o) => o.type === "vulnerability" && o.severity)) warn.push("Severity is read from SeverityName (Microsoft's Critical, Important, Moderate, Low); Microsoft's class reference doesn't list the values.");
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
