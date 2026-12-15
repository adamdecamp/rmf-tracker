// Microsoft Graph security alerts (v1.0, GET /security/alerts_v2). Pure. Built from Microsoft Learn: the alert
// resource and its enums (severity, status, classification, determination, serviceSource), the evidence types
// (deviceEvidence, userEvidence, ipEvidence, told apart by @odata.type), $filter on lastUpdateDateTime / status /
// serviceSource, and @odata.nextLink paging. One connector covers the Defender products that report through it; each
// alert is filed under the product its serviceSource names. Not run against a live tenant.

import { isOneOf, isObjectLike, asRecord, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, isIp, type Batch, type Obs, type AssetObs, type IdentityObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/** serviceSource (Microsoft's enum) to the catalog product it belongs to; the rest go under Defender XDR. */
export const GRAPH_SOURCES: Record<string, string> = {
  microsoftDefenderForEndpoint: "defender_endpoint", microsoftDefenderForOffice365: "defender_o365", microsoftDefenderForCloud: "defender_cloud",
  microsoftSentinel: "sentinel", azureAdIdentityProtection: "entra_id", dataLossPrevention: "purview",
};
export const SERVICE_SOURCES = ["microsoftDefenderForEndpoint", "microsoftDefenderForIdentity", "microsoftDefenderForCloudApps", "microsoftDefenderForOffice365", "microsoft365Defender",
  "azureAdIdentityProtection", "microsoftAppGovernance", "dataLossPrevention", "microsoftDefenderForCloud", "microsoftSentinel", "microsoftThreatIntelligence", "microsoftSecurityForAI"] as const;
const SEV: Record<string, Severity | null> = { informational: "info", low: "low", medium: "medium", high: "high", unknown: null, unknownFutureValue: null };

export function graphAlerts(d: unknown): Record<string, unknown>[] {
  const list = Array.isArray(d) ? d : arrayOrNull(dig(d, "value"));
  if (!list) throw new Error("Expecting a Microsoft Graph alerts_v2 response ({ \"value\": [...] }) or a JSON array of alerts.");
  return list.filter(isObjectLike);
}

/** The filter for alerts updated since a time, optionally for some services (OData; Microsoft lists these properties as filterable). */
export function graphAlertFilter(sinceIso: string, sources: string[]): string {
  const src = sources.filter((x) => isOneOf(SERVICE_SOURCES, x));
  return `lastUpdateDateTime ge ${sinceIso}${src.length ? ` and (${src.map((x) => `serviceSource eq '${x}'`).join(" or ")})` : ""}`;
}

const goodIp = (ip: string) => isIp(ip) && !/^(127\.|169\.254\.|::1$|fe80:)/i.test(ip);

/**
 * Alerts, split by product. A device in the evidence is the asset (its DNS name, Defender and Entra IDs, OS and first
 * usable IP); else an IP in the evidence. A user in the evidence is the identity. new and inProgress are open,
 * resolved closed (with Microsoft's classification and determination kept); severity unknown stays unknown.
 */
export function fromGraphAlerts(list: Record<string, unknown>[], label: string): { product: string; batch: Batch }[] {
  const by = new Map<string, { assets: Map<string, AssetObs>; ids: Map<string, IdentityObs>; obs: Obs[] }>();
  let skipped = 0;
  for (const a of list) {
    const id = s(a.id), title = s(a.title);
    if (!id || !title) { skipped++; continue; }
    const product = GRAPH_SOURCES[String(a.serviceSource)] ?? "defender_xdr";
    const b = by.get(product) ?? { assets: new Map<string, AssetObs>(), ids: new Map<string, IdentityObs>(), obs: [] as Obs[] }; by.set(product, b);
    const ev: Record<string, unknown>[] = Array.isArray(a.evidence) ? a.evidence : [];
    const type = (e: Record<string, unknown>) => String(e?.["@odata.type"] ?? "");
    const dev = ev.find((e) => /deviceEvidence$/.test(type(e)));
    const user = asRecord(ev.find((e) => /userEvidence$/.test(type(e)))?.userAccount);
    const ipEv = ev.find((e) => /ipEvidence$/.test(type(e)));
    let assetRef: string | null = null;
    if (dev) {
      const fqdn = normHost(s(dev.deviceDnsName)), ip = (Array.isArray(dev.ipInterfaces) ? dev.ipInterfaces as string[] : []).map(String).find(goodIp) ?? null;
      assetRef = s(dev.mdeDeviceId) ?? s(dev.azureAdDeviceId) ?? fqdn ?? ip;
      if (assetRef && !b.assets.has(assetRef)) b.assets.set(assetRef, emptyAsset({ ref: assetRef, hostname: normHost(s(dev.hostName) ?? fqdn?.split(".")[0] ?? null), fqdn, ip, agentId: s(dev.mdeDeviceId), cloudId: s(dev.azureAdDeviceId), os: s(dev.osPlatform) }));
    } else if (ipEv && s(ipEv.ipAddress) && isIp(String(ipEv.ipAddress))) {
      assetRef = String(ipEv.ipAddress);
      if (!b.assets.has(assetRef)) b.assets.set(assetRef, emptyAsset({ ref: assetRef, ip: assetRef }));
    }
    let identityRef: string | null = null;
    if (user && (s(user.userPrincipalName) || s(user.accountName))) {
      identityRef = (s(user.userPrincipalName) ?? `${s(user.domainName) ?? ""}\\${s(user.accountName)}`).toLowerCase();
      if (!b.ids.has(identityRef)) b.ids.set(identityRef, { ref: identityRef, account: s(user.accountName) ?? String(user.userPrincipalName).split("@")[0] ?? "", domain: s(user.domainName), upn: s(user.userPrincipalName) });
    }
    const status = s(a.status);
    b.obs.push(emptyObs({
      type: "alert", assetRef, identityRef, sourceId: id, sourceRef: s(a.alertWebUrl), title: cap(title, 300),
      description: cap([s(a.description), s(a.recommendedActions) ? `Recommended: ${a.recommendedActions}` : "", Array.isArray(a.mitreTechniques) && a.mitreTechniques.length ? `MITRE ATT&CK: ${a.mitreTechniques.slice(0, 10).join(", ")}` : ""].filter(Boolean).join("\n"), 4000),
      severityOrig: s(a.severity), severity: SEV[String(a.severity)] ?? null,
      detectedAt: iso(a.createdDateTime), firstSeen: iso(a.firstActivityDateTime) ?? iso(a.createdDateTime), lastSeen: iso(a.lastActivityDateTime) ?? iso(a.lastUpdateDateTime), observedAt: iso(a.lastUpdateDateTime),
      statusOrig: [status, s(a.classification) && a.classification !== "unknown" ? `classified ${a.classification}` : "", s(a.determination) && a.determination !== "unknown" ? `determination ${a.determination}` : ""].filter(Boolean).join(", ") || null,
      open: status === "new" || status === "inProgress" ? true : status === "resolved" ? false : null,
      confidence: assetRef ? "high" : "medium", reviewNeeded: !assetRef && !identityRef,
      raw: { service_source: s(a.serviceSource), detection_source: s(a.detectionSource), product_name: s(a.productName), incident_id: s(a.incidentId), provider_alert_id: s(a.providerAlertId),
        categories: Array.isArray(a.categories) ? a.categories : s(a.category) ? [a.category] : [], mitre: Array.isArray(a.mitreTechniques) ? a.mitreTechniques.slice(0, 20) : [], assigned_to: s(a.assignedTo), resolved: iso(a.resolvedDateTime) },
    }));
  }
  const out = [...by].map(([product, b]) => ({ product, batch: { assets: [...b.assets.values()], identities: [...b.ids.values()], obs: b.obs, coverage: [], warnings: [] as string[], sourceLabel: label } }));
  if (skipped && out[0]) out[0].batch.warnings.push(`${skipped} alert(s) without an id or title were skipped.`);
  return out;
}
