// Unified cybersecurity integration layer: the common data model, normalization, asset resolution, finding
// correlation, risk scoring and status lifecycle. Pure; the server module stores what these functions decide.
import { isOneOf } from "./guards-core.ts";
import { isDate } from "./accred-core.ts";

/* ---------- common data model ---------- */

/** Separate record types: a vulnerability is not a configuration failure, an alert is not a confirmed incident. */
export const RECORD_TYPES = ["vulnerability", "configuration", "alert", "incident", "control", "evidence"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
/** Kinds of evidence reference an analyst records (files kept elsewhere, referenced by location and hash). */
export const EVIDENCE_KINDS = ["Packet capture", "Memory image", "Disk image", "Malware sample", "Tool report", "Log export", "Other"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Provenance = "api" | "file" | "analyst";
export type Confidence = "high" | "medium" | "low";

/** An asset as one source described it. Unknown values are null, never "" or 0. */
export type AssetObs = {
  ref: string; kind: "host" | "application" | "cloud" | "network";
  hostname: string | null; fqdn: string | null; netbios: string | null; ip: string | null; mac: string | null;
  cloudId: string | null; agentId: string | null; appId: string | null; os: string | null;
  /** Open services seen by a discovery scan (Nmap); kept on the asset, not as findings. */
  ports?: { port: number; protocol: string; service: string | null; product: string | null }[];
};
export type IdentityObs = { ref: string; account: string; domain: string | null; upn: string | null };

/** One observation from one source, with the original values kept beside the normalized ones. */
export type Obs = {
  type: RecordType; assetRef: string | null; identityRef: string | null;
  sourceId: string; sourceRef: string | null; title: string; description: string;
  severityOrig: string | null; severity: Severity | null; cvss: number | null; cvssVersion: string | null;
  cves: string[]; cwes: string[]; stigRule: string | null; stigVulnId: string | null; ccis: string[]; controls: string[];
  pluginId: string | null; port: number | null; protocol: string | null; exploit: boolean | null;
  detectedAt: string | null; observedAt: string | null; firstSeen: string | null; lastSeen: string | null;
  statusOrig: string | null; open: boolean | null; remediation: string | null;
  provenance: Provenance; confidence: Confidence; reviewNeeded: boolean; raw: Record<string, unknown>;
};

/**
 * What one import or sync contained. `coverage` names what the batch re-checked, so an observation that was checked
 * and not reported can be marked "not detected" (never closed). Scope "vuln" re-checks every vulnerability from the
 * same source family on the listed assets; "config:<benchmark>" re-checks that benchmark's rules on them.
 */
export type Batch = {
  assets: AssetObs[]; identities: IdentityObs[]; obs: Obs[];
  coverage: { assetRefs: string[]; scope: string }[];
  warnings: string[]; sourceLabel: string;
};

export const emptyObs = (o: Partial<Obs> & Pick<Obs, "type" | "sourceId" | "title">): Obs => ({
  assetRef: null, identityRef: null, sourceRef: null, description: "", severityOrig: null, severity: null, cvss: null, cvssVersion: null,
  cves: [], cwes: [], stigRule: null, stigVulnId: null, ccis: [], controls: [], pluginId: null, port: null, protocol: null, exploit: null,
  detectedAt: null, observedAt: null, firstSeen: null, lastSeen: null, statusOrig: null, open: null, remediation: null,
  provenance: "file", confidence: "high", reviewNeeded: false, raw: {}, ...o,
});
export const emptyAsset = (o: Partial<AssetObs> & Pick<AssetObs, "ref">): AssetObs => ({
  kind: "host", hostname: null, fqdn: null, netbios: null, ip: null, mac: null, cloudId: null, agentId: null, appId: null, os: null, ...o,
});

/* ---------- normalization ---------- */

const RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
export const sevRank = (s: Severity | null) => (s ? RANK[s] : -1);
export const maxSeverity = (xs: (Severity | null)[]) => xs.reduce<Severity | null>((m, s) => (sevRank(s) > sevRank(m) ? s : m), null);

/** Nessus / Tenable.sc severity ids 0-4. */
export const sevFromTenable = (n: number | null): Severity | null => (n == null || Number.isNaN(n) ? null : ((["info", "low", "medium", "high", "critical"] as const)[Math.max(0, Math.min(4, n))] ?? null));
/** Defender alert severity: UnSpecified, Informational, Low, Medium, High. UnSpecified stays unknown. */
export const sevFromDefender = (s: string | null): Severity | null => ({ informational: "info", low: "low", medium: "medium", high: "high" } as Record<string, Severity>)[(s ?? "").toLowerCase()] ?? null;
/** STIG categories: CAT I high, CAT II medium, CAT III low. */
export const sevFromStig = (s: string | null): Severity | null => ({ high: "high", medium: "medium", low: "low", "cat i": "high", "cat ii": "medium", "cat iii": "low" } as Record<string, Severity>)[(s ?? "").toLowerCase()] ?? null;
/** CVSS v3 qualitative ratings. */
export function sevFromCvss(score: number | null): Severity | null {
  if (score == null || Number.isNaN(score)) return null;
  return score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : score > 0 ? "low" : "info";
}

export const normHost = (s: string | null | undefined) => { const t = (s ?? "").trim().toLowerCase().replace(/\.$/, ""); return t || null; };
export const normMac = (s: string | null | undefined) => { const t = (s ?? "").toLowerCase().replace(/[^0-9a-f]/g, ""); return t.length === 12 ? t.match(/../g)!.join(":") : null; };
export const isIp = (s: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) || /^[0-9a-f:]+:[0-9a-f:]*$/i.test(s);
/** STIG rule base without revision, so SV-12345r1_rule (checklist) and xccdf_mil.disa.stig_rule_SV-12345r2_rule (SCC) match. */
export const stigBase = (rule: string | null | undefined) => (rule ?? "").match(/SV-\d+/)?.[0] ?? null;
/** ISO 8601 from epoch seconds (as strings or numbers) or a parseable date; null when unknown. */
export function isoTime(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d{9,11}$/.test(String(v))) { const n = Number(v); return n > 0 ? new Date(n * 1000).toISOString() : null; }
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/* ---------- asset resolution ---------- */

export type Ident = { kind: "agent" | "cloud" | "app" | "fqdn" | "netbios" | "hostname" | "mac" | "ip"; value: string };
/** Stable identifiers first; an IP is the weakest because addresses are reassigned. */
export const STRENGTH: Record<Ident["kind"], number> = { agent: 5, cloud: 5, app: 5, fqdn: 4, mac: 3, netbios: 2, hostname: 2, ip: 1 };

export function identsOf(a: AssetObs, product: string): Ident[] {
  const out: Ident[] = [];
  if (a.agentId) out.push({ kind: "agent", value: `${product}:${a.agentId}` });
  if (a.cloudId) out.push({ kind: "cloud", value: a.cloudId.toLowerCase() });
  if (a.appId) out.push({ kind: "app", value: a.appId.toLowerCase() });
  const fqdn = normHost(a.fqdn);
  if (fqdn && fqdn.includes(".") && !isIp(fqdn)) out.push({ kind: "fqdn", value: fqdn });
  const nb = normHost(a.netbios);
  if (nb) out.push({ kind: "netbios", value: nb });
  const hn = normHost(a.hostname) ?? (fqdn ? (fqdn.split(".")[0] ?? null) : null);
  if (hn && !isIp(hn)) out.push({ kind: "hostname", value: hn.split(".")[0] ?? hn });
  const mac = normMac(a.mac);
  if (mac) out.push({ kind: "mac", value: mac });
  if (a.ip && isIp(a.ip.trim())) out.push({ kind: "ip", value: a.ip.trim().toLowerCase() });
  return out;
}

export type Match = { assetId: number | null; confidence: Confidence; reason: string; review: boolean };

/**
 * Pick the existing asset for an observed one, within one environment. `lookup` returns the assets already holding
 * an identifier. The strongest identifier wins; disagreements between strong identifiers, and matches on an IP or
 * short hostname alone, are flagged for review. An IP match is not used when the names on the two records differ.
 */
export function matchAsset(ids: Ident[], lookup: (i: Ident) => { id: number; names: string[] }[]): Match {
  const sorted = [...ids].sort((a, b) => STRENGTH[b.kind] - STRENGTH[a.kind]);
  const names = ids.filter((i) => i.kind === "fqdn" || i.kind === "hostname" || i.kind === "netbios").map((i) => i.value);
  const hits = sorted.map((i) => ({ i, assets: lookup(i) })).filter((h) => h.assets.length);
  const best = hits[0];
  if (!best) return { assetId: null, confidence: "high", reason: "New asset: no identifier matched an existing one.", review: false };
  if (best.i.kind === "ip") {
    const named = best.assets.filter((a) => !names.length || !a.names.length || a.names.some((n) => names.includes(n) || names.includes(n.split(".")[0] ?? n)));
    const first = named[0];
    if (!first) return { assetId: null, confidence: "medium", reason: `IP ${best.i.value} is in use by an asset with a different name; treated as a separate asset because addresses are reassigned.`, review: true };
    // Two records known only by the same address join nothing new, so re-seeing one is not re-flagged on every sync.
    if (!names.length && !first.names.length) return { assetId: first.id, confidence: "low", reason: `Matched on IP ${best.i.value} only; neither record has a host name.`, review: false };
    return { assetId: first.id, confidence: "low", reason: `Matched on IP ${best.i.value} only.`, review: true };
  }
  const id = best.assets[0]?.id ?? null; // hits keeps only identifiers with assets
  const conflict = hits.some((h) => STRENGTH[h.i.kind] >= 3 && h.i.kind !== "ip" && !h.assets.some((a) => a.id === id));
  const dupes = best.assets.length > 1;
  const strong = STRENGTH[best.i.kind] >= 4;
  return {
    assetId: id, confidence: conflict || dupes ? "medium" : strong ? "high" : "medium",
    reason: `Matched on ${best.i.kind} ${best.i.value}${dupes ? ` (${best.assets.length} assets share it; picked the one that reported it most recently)` : ""}${conflict ? "; another strong identifier points to a different asset" : ""}.`,
    review: conflict || dupes || !strong,
  };
}

/* ---------- correlation ---------- */

/** Related products whose reports describe the same observations (counted once). */
export const FAMILIES: Record<string, string> = { nessus: "acas", tenable_sc: "acas", nessus_agent: "acas", tenable_nnm: "acas", acas_app: "acas", trellix_epo: "ess", ess_hbss: "ess" };
export const familyOf = (product: string) => FAMILIES[product] ?? product;

/** Key that makes the same observation from related sources one record (e.g. a Nessus file and Tenable.sc). */
export function obsKey(product: string, assetId: number | null, o: Obs) {
  const fam = familyOf(product), a = assetId ?? "none";
  if (fam === "acas" && o.pluginId) return `acas|${a}|${o.pluginId}|${o.port ?? ""}|${o.protocol ?? ""}`;
  if (o.type === "configuration" && o.stigRule) return `${fam}|cfg|${a}|${o.stigRule}`;
  return `${fam}|${o.type}|${a}|${o.sourceId}`;
}

/**
 * Swap the asset id inside an observation key (from obsKey) or finding key (from findingKey) after two assets merge.
 * Keys without an asset (alerts, incidents) are returned unchanged.
 */
export function rekeyAsset(key: string, from: number, into: number, kind: "obs" | "finding") {
  const p = key.split("|");
  const i = kind === "finding" ? (p[0] === "vuln" || p[0] === "cfg" ? 1 : -1) : /^(\d+|none)$/.test(p[1] ?? "") ? 1 : 2;
  if (i < 0 || p[i] !== String(from)) return key;
  p[i] = String(into);
  return p.join("|");
}

/**
 * The key a record gets when it moves to another asset: re-keyed onto the new asset, or, if a record with that key is
 * already there, kept unique with a suffix (both records stay, as evidence from different reports).
 */
export function movedKey(key: string, from: number, to: number, kind: "obs" | "finding", taken: (k: string) => boolean, id: number) {
  const k = rekeyAsset(key, from, to, kind);
  return k !== key && !taken(k) ? k : k === key ? key : `${k}|moved:${id}`;
}

/**
 * Which finding an observation belongs to. Vulnerabilities on the same asset group by CVE across tools (a scanner
 * plugin and an EDR finding for the same CVE), else by the source's own id; configuration failures group by STIG rule;
 * alerts, incidents and analyst entries stay one finding per source record.
 */
export function findingKey(o: Obs, assetId: number | null, product: string, existingCveKeys: (cve: string) => string | null) {
  const a = assetId ?? "none";
  if (o.type === "vulnerability") {
    for (const c of o.cves) { const k = existingCveKeys(c); if (k) return { key: k, why: `Same asset and ${c} as an existing finding.` }; }
    if (o.cves.length) return { key: `vuln|${a}|${[...o.cves].sort()[0]}`, why: `Grouped by asset and ${[...o.cves].sort()[0]}.` };
    return { key: `vuln|${a}|${familyOf(product)}|${o.pluginId ?? o.sourceId}`, why: "No CVE given; grouped by asset and the source's identifier." };
  }
  if (o.type === "configuration" && o.stigRule) return { key: `cfg|${a}|${o.stigRule}`, why: `Grouped by asset and STIG rule ${o.stigRule} (checklists and SCAP results match on it).` };
  return { key: `${o.type}|${familyOf(product)}|${o.sourceId}`, why: `One ${o.type} per source record; ${o.type}s are not merged across tools.` };
}

/* ---------- risk (separate from source severity and compliance status) ---------- */

export function riskScore(x: { severity: Severity | null; kev: boolean; exploit: boolean | null; systemImpact: string | null; internetFacing: boolean | null; criticalAsset?: boolean | null; overdueDays: number | null; type: RecordType }) {
  const why: string[] = [];
  const base: Record<Severity, number> = { critical: 70, high: 55, medium: 35, low: 15, info: 0 };
  let s = x.severity ? base[x.severity] : 25;
  why.push(x.severity ? `${x.severity} severity: ${base[x.severity]}` : "Severity unknown: 25");
  if (x.kev) { s += 20; why.push("Known exploited (CISA KEV): +20"); }
  else if (x.exploit) { s += 10; why.push("Exploit available: +10"); }
  if (x.systemImpact === "High") { s += 10; why.push("High-impact system: +10"); }
  else if (x.systemImpact === "Moderate") { s += 5; why.push("Moderate-impact system: +5"); }
  // Exposure and criticality come from the system's inventory; unknown is said, not scored as "not public-facing".
  if (x.internetFacing) { s += 10; why.push("Public-facing asset (inventory): +10"); }
  else if (x.internetFacing === false) why.push("Not public-facing (inventory): +0");
  else if (x.type === "vulnerability" || x.type === "configuration") why.push("Exposure unknown: the asset matches no inventory component");
  if (x.criticalAsset) { s += 5; why.push("Critical asset (inventory): +5"); }
  if (x.overdueDays && x.overdueDays > 0) { const d = Math.min(10, Math.ceil(x.overdueDays / 30) * 2); s += d; why.push(`Past due ${x.overdueDays} days: +${d}`); }
  if (x.type === "alert") why.push("Alert: scored on its source severity; triage decides whether it is an incident.");
  return { score: Math.max(0, Math.min(100, s)), why };
}

/* ---------- status lifecycle ---------- */

export const FINDING_STATUSES = ["Open", "Fixed - pending verification", "Closed - verified", "Exception", "False positive", "Not a finding"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export type ObsState = "open" | "not detected" | "resolved at source" | "unknown";

/** Observation state after a batch: never closed just because a source stopped reporting or a connection failed. */
export function obsState(o: { open: boolean | null }): ObsState {
  return o.open === true ? "open" : o.open === false ? "resolved at source" : "unknown";
}

/**
 * A finding's status from its observations and what people decided. Fixed only when every observation was re-checked
 * and not found (or the source resolved it); closing always needs a person to verify. A finding that is detected again
 * after being fixed or closed reopens. `neverOpen` (configuration checks only): every source reports the check as passed or
 * not applicable and none ever reported it failing, so it is "Not a finding", never something fixed or to verify.
 */
export function nextStatus(cur: FindingStatus | null, states: ObsState[], exceptionActive: boolean, neverOpen = false): FindingStatus {
  const anyOpen = states.some((s) => s === "open");
  if (neverOpen && !anyOpen && states.length > 0 && states.every((s) => s === "resolved at source") && cur !== "False positive" && !(cur === "Exception" && exceptionActive)) return "Not a finding";
  if (cur === "False positive") return anyOpen ? "False positive" : cur;
  if (cur === "Exception" && exceptionActive) return "Exception";
  if (anyOpen) return "Open";
  const settled = states.length > 0 && states.every((s) => s === "not detected" || s === "resolved at source");
  if (cur === "Closed - verified") return cur;
  return settled ? "Fixed - pending verification" : cur && cur !== "Exception" ? cur : "Open";
}

/* ---------- list filters ---------- */

export type FindingFilter = { type?: string | undefined; severity?: string | undefined; status?: string | undefined; source?: string | undefined; system?: number | undefined; asset?: number | undefined; owner?: number | undefined; q?: string | undefined; since?: string | undefined; until?: string | undefined;
  env?: string | undefined; unit?: number | undefined; profile?: number | undefined; control?: number | undefined; identity?: number | undefined; limit?: number | undefined };

/**
 * The findings filters from a query string, checked, for the page and its CSV alike (so an export holds exactly what
 * the page shows). Status defaults to open or pending verification; "all" removes it.
 */
export function parseFindingFilter(q: (k: string) => string | null | undefined, userId: number): FindingFilter {
  const v = (k: string) => (q(k) ?? "").trim(), num = (k: string) => Number(v(k)) || undefined;
  const status = v("status") || "active";
  return {
    type: ["vulnerability", "configuration", "alert", "incident"].includes(v("type")) ? v("type") : undefined,
    severity: isOneOf(SEVERITIES, v("severity")) ? v("severity") : undefined,
    status: status === "all" ? undefined : status === "active" || isOneOf(FINDING_STATUSES, status) ? status : "active",
    source: v("source").slice(0, 60) || undefined, system: num("system"), asset: num("asset"),
    owner: v("owner") === "me" ? userId : num("owner"), q: v("q").slice(0, 100) || undefined,
    since: isDate(v("since")) ? v("since") : undefined, until: isDate(v("until")) ? v("until") : undefined,
    env: v("env").slice(0, 60) || undefined, unit: num("unit"), profile: num("profile"), control: num("control"), identity: num("identity"),
  };
}

