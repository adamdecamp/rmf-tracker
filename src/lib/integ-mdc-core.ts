// Microsoft Defender for Cloud recommendations (security assessments), Azure Resource Manager, api-version 2020-01-01.
// Pure. Built from Microsoft Learn: Assessments - List (value, nextLink; properties.status.code Healthy, Unhealthy,
// NotApplicable; resourceDetails Azure (id), OnPremise (machineName ...) or OnPremiseSql) and Assessments Metadata -
// List By Subscription (displayName, severity Low / Medium / High, description, remediationDescription, categories),
// joined by the assessment's name. Not run against a live subscription.

import { isObjectLike, asRecord, dig, asArray, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const SEV: Record<string, Severity> = { Low: "low", Medium: "medium", High: "high" };

export function armValues(d: unknown): Record<string, unknown>[] {
  const list = Array.isArray(d) ? d : arrayOrNull(dig(d, "value"));
  if (!list) throw new Error("Expecting an Azure Resource Manager list response ({ \"value\": [...] }).");
  return list.filter(isObjectLike);
}

/** The resource an assessment is about, as an asset: an Azure resource by its ID, an on-premises machine by its name. */
function assetOf(v: unknown): AssetObs | null {
  if (!v) return null;
  const rd = asRecord(v);
  if (rd.source === "Azure" && s(rd.id)) {
    const id = String(rd.id), name = id.split("/").filter(Boolean).pop() ?? id;
    return emptyAsset({ ref: id.toLowerCase(), kind: /\/virtualmachines\//i.test(id) ? "host" : "cloud", cloudId: id, hostname: /\/virtualmachines\//i.test(id) ? normHost(name) : null });
  }
  if ((rd.source === "OnPremise" || rd.source === "OnPremiseSql") && s(rd.machineName)) {
    return emptyAsset({ ref: `onprem:${String(rd.sourceComputerId ?? rd.machineName).toLowerCase()}`, hostname: normHost(String(rd.machineName)), agentId: s(rd.sourceComputerId) ?? s(rd.vmuuid) });
  }
  return null;
}

/**
 * Assessments as configuration findings on their resources: Unhealthy open, Healthy closed; NotApplicable (not
 * assessed for this resource) records nothing. Title, severity and remediation come from the recommendation's
 * metadata when it is listed.
 */
export function fromMdcAssessments(list: Record<string, unknown>[], metadata: Record<string, unknown>[], label: string): Batch {
  const meta = new Map(metadata.map((m) => [String(m.name ?? "").toLowerCase(), asRecord(m.properties)]));
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warn: string[] = [];
  let skipped = 0, na = 0, noMeta = 0;
  for (const a of list) {
    const p = asRecord(a.properties), code = s(dig(p.status, "code")), key = String(a.name ?? "").toLowerCase();
    if (!s(a.id) || !key) { skipped++; continue; }
    if (code === "NotApplicable") { na++; continue; }
    const m = meta.get(key) ?? p.metadata ?? null; if (!m) noMeta++;
    const asset = assetOf(p.resourceDetails);
    if (asset && !assets.has(asset.ref)) assets.set(asset.ref, asset);
    obs.push(emptyObs({
      type: "configuration", assetRef: asset?.ref ?? null, sourceId: String(a.id).toLowerCase(), sourceRef: s(dig(p.links, "azurePortalUri")),
      title: cap(`${s(dig(m, "displayName")) ?? s(p.displayName) ?? key}${asset?.cloudId ? ` (${asset.cloudId.split("/").filter(Boolean).pop()})` : asset?.hostname ? ` (${asset.hostname})` : ""}`, 300),
      description: cap([s(dig(m, "description")), s(dig(p.status, "description")) ?? (s(dig(p.status, "cause")) ? `Cause: ${dig(p.status, "cause")}` : null), Array.isArray(dig(m, "categories")) && dig(m, "categories", "length") ? `Categories: ${asArray(dig(m, "categories")).join(", ")}` : ""].filter(Boolean).join("\n"), 4000),
      severityOrig: s(dig(m, "severity")), severity: code === "Healthy" ? "info" : SEV[String(dig(m, "severity"))] ?? null,
      remediation: s(dig(m, "remediationDescription")), statusOrig: [code, s(dig(p.status, "cause"))].filter(Boolean).join(", ") || null,
      open: code === "Unhealthy" ? true : code === "Healthy" ? false : null, confidence: asset ? "high" : "medium", reviewNeeded: !asset || (code !== "Healthy" && code !== "Unhealthy"),
      raw: { assessment: key, resource: s(dig(p.resourceDetails, "id")) ?? s(dig(p.resourceDetails, "machineName")), source: s(dig(p.resourceDetails, "source")), policy: s(dig(m, "policyDefinitionId")), categories: dig(m, "categories") ?? [] },
    }));
  }
  if (skipped) warn.push(`${skipped} assessment(s) without an id or name were skipped.`);
  if (na) warn.push(`${na} assessment(s) were NotApplicable (not assessed for their resource) and record nothing.`);
  if (noMeta) warn.push(`${noMeta} assessment(s) had no recommendation metadata, so they carry no severity.`);
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
