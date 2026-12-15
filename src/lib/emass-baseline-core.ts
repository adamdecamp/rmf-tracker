// eMASS hardware and software baselines (API v3.22: /api/systems/{id}/hw-baseline and /sw-baseline).
// POST/PUT take arrays; hardware requires assetName (PUT also hardwareId, a GUID); software requires
// softwareVendor, softwareName and version (PUT also softwareId). Dates are Unix time. Pure; no I/O.
import { hash, unixDate } from "./emass-api-core.ts";
import { fromUnix } from "./emass-import-core.ts";

export type BaselineComponent = {
  id: number; kind: string; name: string; vendor: string; version: string; location: string; ip_or_fqdn: string; notes: string;
  component_type: string; model: string; serial: string; os: string; approval_status: string; approval_date: string | null;
  eol_date: string | null; extended_eol_date: string | null; software_type: string; license: string;
  public_facing: number; virtual_asset: number; critical_asset: number; emass_asset_id: string | null; emass_hash: string | null;
};
/** One eMASS hardware or software baseline entry. Fields are read with s()/flag()/fromUnix() and the IDs with String(), so each value stays unchecked. */
export type RemoteAsset = Record<string, unknown>;

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/, IPV6 = /^[0-9a-f:]+:[0-9a-f:]*$/i;
const isIp = (s: string) => IPV4.test(s) || (s.includes(":") && IPV6.test(s));
const t = (s: string) => s.trim() || undefined;
const strip = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function hwBody(c: BaselineComponent) {
  const addr = c.ip_or_fqdn.trim();
  const pub = !!c.public_facing;
  return strip({
    assetName: c.name.trim(), componentType: t(c.component_type), assetIpAddress: addr && isIp(addr) ? addr : undefined,
    publicFacing: pub, publicFacingFqdn: pub && addr && !isIp(addr) ? addr : undefined, publicFacingIpAddress: pub && addr && isIp(addr) ? addr : undefined,
    virtualAsset: !!c.virtual_asset, manufacturer: t(c.vendor), modelNumber: t(c.model), serialNumber: t(c.serial),
    OsIosFwVersion: t(c.os) ?? t(c.version), location: t(c.location), approvalStatus: t(c.approval_status), criticalAsset: !!c.critical_asset,
  });
}

const UNAPPROVED = /^(unapproved|in progress)$/i;
export function swBody(c: BaselineComponent) {
  return strip({
    softwareVendor: c.vendor.trim(), softwareName: c.name.trim(), version: c.version.trim(), softwareType: t(c.software_type),
    approvalStatus: t(c.approval_status), approvalDate: c.approval_date && !UNAPPROVED.test(c.approval_status.trim()) ? unixDate(c.approval_date) : undefined,
    endOfLifeSupportDate: unixDate(c.eol_date), extendedEndOfLifeSupportDate: c.eol_date && c.extended_eol_date && c.extended_eol_date >= c.eol_date ? unixDate(c.extended_eol_date) : undefined,
    licenseOrContract: t(c.license), criticalAsset: !!c.critical_asset, location: t(c.location), purpose: c.notes.trim() ? c.notes.trim().slice(0, 2000) : undefined,
  });
}

export const hwKey = (name: string) => name.trim().toLowerCase();
export const swKey = (vendor: string, name: string, version: string) => [vendor, name, version].map((x) => x.trim().toLowerCase()).join("|");
const remoteKey = (kind: "Hardware" | "Software", r: RemoteAsset) => (kind === "Hardware" ? hwKey(String(r.assetName ?? "")) : swKey(String(r.softwareVendor ?? ""), String(r.softwareName ?? ""), String(r.version ?? "")));
const remoteId = (kind: "Hardware" | "Software", r: RemoteAsset) => String((kind === "Hardware" ? r.hardwareId : r.softwareId) ?? "");

export type BaselineAction = { kind: "Hardware" | "Software"; item: BaselineComponent; action: "Create" | "Update" | "Unchanged" | "Blocked"; remoteId?: string; body?: Record<string, unknown>; hash?: string; problem?: string };
export type BaselinePlan = { actions: BaselineAction[]; remoteOnly: { kind: "Hardware" | "Software"; remote: RemoteAsset }[] };

/** Match local components to eMASS assets (by stored GUID, else by name for hardware and vendor/name/version for software). */
export function planBaseline(local: BaselineComponent[], hw: RemoteAsset[], sw: RemoteAsset[]): BaselinePlan {
  const actions: BaselineAction[] = [];
  const used = new Set<string>();
  for (const kind of ["Hardware", "Software"] as const) {
    const remote = kind === "Hardware" ? hw : sw;
    const byId = new Map(remote.map((r) => [remoteId(kind, r), r]));
    const byKey = new Map<string, RemoteAsset>();
    for (const r of remote) if (!byKey.has(remoteKey(kind, r))) byKey.set(remoteKey(kind, r), r);
    // An asset already linked to a component belongs to it, whatever the order: a same-named component met first must not
    // claim it by name. Each remote asset goes to one component (the first linked to it).
    const linkedTo = new Map<string, number>();
    for (const c of local) if (c.kind === kind && c.emass_asset_id && byId.has(c.emass_asset_id) && !linkedTo.has(c.emass_asset_id)) linkedTo.set(c.emass_asset_id, c.id);
    for (const c of local.filter((x) => x.kind === kind)) {
      if (kind === "Hardware" && !c.name.trim()) { actions.push({ kind, item: c, action: "Blocked", problem: "No asset name." }); continue; }
      if (kind === "Software" && (!c.vendor.trim() || !c.name.trim() || !c.version.trim())) { actions.push({ kind, item: c, action: "Blocked", problem: "eMASS needs vendor, name and version for software." }); continue; }
      const key = kind === "Hardware" ? hwKey(c.name) : swKey(c.vendor, c.name, c.version);
      let r = c.emass_asset_id && linkedTo.get(c.emass_asset_id) === c.id ? byId.get(c.emass_asset_id) : undefined;
      if (!r) { const k = byKey.get(key); if (k && !used.has(remoteId(kind, k)) && !linkedTo.has(remoteId(kind, k))) r = k; }
      const body = kind === "Hardware" ? hwBody(c) : swBody(c);
      const h = hash(body);
      if (!r) { actions.push({ kind, item: c, action: "Create", body, hash: h }); continue; }
      const rid = remoteId(kind, r);
      used.add(rid);
      actions.push({ kind, item: c, action: h === c.emass_hash && c.emass_asset_id === rid ? "Unchanged" : "Update", remoteId: rid, body: { ...body, [kind === "Hardware" ? "hardwareId" : "softwareId"]: rid }, hash: h });
    }
  }
  const remoteOnly = [
    ...hw.filter((r) => !used.has(remoteId("Hardware", r))).map((remote) => ({ kind: "Hardware" as const, remote })),
    ...sw.filter((r) => !used.has(remoteId("Software", r))).map((remote) => ({ kind: "Software" as const, remote })),
  ];
  return { actions, remoteOnly };
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const flag = (v: unknown) => (v === true ? 1 : 0);

/** An eMASS asset as a new inventory component. */
export function componentFromRemote(kind: "Hardware" | "Software", r: RemoteAsset) {
  const pub = r.publicFacing === true;
  const addr = s(r.assetIpAddress) || (pub ? s(r.publicFacingIpAddress) || s(r.publicFacingFqdn) : "");
  return kind === "Hardware" ? {
    kind, name: s(r.assetName).slice(0, 300), vendor: s(r.manufacturer).slice(0, 200), version: "", location: s(r.location).slice(0, 300), ip_or_fqdn: addr.slice(0, 300), notes: s(r.nickname) ? `eMASS nickname: ${s(r.nickname)}` : "",
    component_type: s(r.componentType).slice(0, 100), model: s(r.modelNumber).slice(0, 200), serial: s(r.serialNumber).slice(0, 200), os: s(r.OsIosFwVersion).slice(0, 300),
    approval_status: s(r.approvalStatus).slice(0, 100), approval_date: null, eol_date: null, extended_eol_date: null, eol_source: "", support_note: "", software_type: "", license: "",
    public_facing: flag(r.publicFacing), virtual_asset: flag(r.virtualAsset), critical_asset: flag(r.criticalAsset), source: "eMASS",
  } : {
    kind, name: s(r.softwareName).slice(0, 300), vendor: s(r.softwareVendor).slice(0, 200), version: s(r.version).slice(0, 100), location: s(r.location).slice(0, 300), ip_or_fqdn: "", notes: s(r.purpose).slice(0, 4000),
    component_type: "", model: "", serial: "", os: "", approval_status: s(r.approvalStatus).slice(0, 100), approval_date: fromUnix(r.approvalDate),
    eol_date: fromUnix(r.endOfLifeSupportDate), extended_eol_date: fromUnix(r.extendedEndOfLifeSupportDate), eol_source: fromUnix(r.endOfLifeSupportDate) ? "eMASS" : "", support_note: "",
    software_type: s(r.softwareType).slice(0, 100), license: s(r.licenseOrContract).slice(0, 300), public_facing: 0, virtual_asset: 0, critical_asset: flag(r.criticalAsset), source: "eMASS",
  };
}
