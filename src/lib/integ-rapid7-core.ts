// Rapid7 InsightVM / Nexpose Security Console API v3. Pure. Built from Rapid7's published OpenAPI specification
// (help.rapid7.com/insightvm/en-us/api, "Rapid7 VM API (3)"): HTTP Basic authentication (with an optional Token header
// for two-factor), page / size paging (zero-based, at most 500), Asset (id, hostName, hostNames, ip, mac, addresses,
// os, vulnerabilities counts), VulnerabilityFinding (id, status vulnerable / invulnerable / no-results, since,
// results[] with port, protocol, proof, status) and Vulnerability (title, severity Moderate / Severe / Critical,
// cvss.v3.score, cvss.v2.score, cves, description.text, exploits, malwareKits). Not run against a live console.

import { isObjectLike, dig } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) || t <= 0 ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
/** Rapid7's three severities, read as medium, high and critical (RAMP's reading) when there is no CVSS score. */
const SEV: Record<string, Severity> = { Moderate: "medium", Severe: "high", Critical: "critical" };

export function r7Page(d: unknown): { resources: Record<string, unknown>[]; totalPages: number } {
  const o = d as { resources?: unknown; page?: { totalPages?: number } };
  if (!o || typeof o !== "object" || !Array.isArray(o.resources)) throw new Error("Expecting a Rapid7 API v3 page ({ \"resources\": [...], \"page\": {...} }).");
  return { resources: o.resources.filter(isObjectLike) as Record<string, unknown>[], totalPages: Number(o.page?.totalPages) || 1 };
}

/** One asset and its findings; `complete` when every page of its findings was read (only then does it count as re-checked). */
export type R7Input = { asset: Record<string, unknown>; findings: Record<string, unknown>[]; complete?: boolean };

/**
 * Each finding result (vulnerability, asset, port) as a vulnerability. A finding "vulnerable" is open, "invulnerable"
 * closed, "no-results" left unknown; the per-result status (including exceptions applied) is kept. Severity comes
 * from the CVSS score (v3, else v2), else Rapid7's severity.
 */
export function fromRapid7(items: R7Input[], defs: Map<string, Record<string, unknown>>, label: string): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let noDef = 0;
  for (const { asset: a, findings } of items) {
    const id = s(a.id); if (!id) continue;
    const ref = `r7:${id}`, host = s(a.hostName);
    assets.push(emptyAsset({ ref, hostname: normHost(host?.split(".")[0] ?? null), fqdn: host?.includes(".") ? normHost(host) : null, ip: s(a.ip) ?? s(dig(a.addresses, 0, "ip")), mac: (s(a.mac) ?? s(dig(a.addresses, 0, "mac")))?.toLowerCase() ?? null, os: s(a.os) }));
    for (const f of findings) {
      const vid = s(f.id); if (!vid) continue;
      const def = defs.get(vid); if (!def) noDef++;
      const v3 = Number(dig(def?.cvss, "v3", "score")), v2 = Number(dig(def?.cvss, "v2", "score")), score = Number.isFinite(v3) && v3 > 0 ? v3 : Number.isFinite(v2) && v2 > 0 ? v2 : null;
      const status = s(f.status), results: Record<string, unknown>[] = Array.isArray(f.results) && f.results.length ? f.results : [{}];
      for (const r of results) {
        const port = Number(r.port) || null, proto = s(r.protocol);
        obs.push(emptyObs({
          type: "vulnerability", assetRef: ref, sourceId: `${id}|${vid}|${port ?? 0}|${proto ?? ""}|${s(r.key) ?? ""}`, title: cap(s(def?.title) ?? vid, 300),
          description: cap([s(dig(def?.description, "text")), s(r.proof) ? `Proof: ${String(r.proof).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}` : ""].filter(Boolean).join("\n\n"), 4000),
          severityOrig: s(def?.severity), severity: score != null ? sevFromCvss(score) : SEV[String(def?.severity)] ?? null, cvss: score, cvssVersion: Number.isFinite(v3) && v3 > 0 ? "3" : score != null ? "2" : null,
          cves: Array.isArray(def?.cves) ? def.cves.map(String).filter((c: string) => /^CVE-\d{4}-\d{4,}$/i.test(c)).map((c: string) => c.toUpperCase()) : [],
          pluginId: vid, port, protocol: proto, exploit: Number(def?.exploits) > 0 ? true : def ? false : null,
          detectedAt: iso(r.since) ?? iso(f.since), firstSeen: iso(r.since) ?? iso(f.since), statusOrig: [status, s(r.status)].filter(Boolean).join(", ") || null,
          open: status === "vulnerable" ? true : status === "invulnerable" ? false : null,
          raw: { asset_id: Number(id), vulnerability: vid, result_status: s(r.status), malware_kits: def?.malwareKits ?? null, risk_score: def?.riskScore ?? null, rapid7_severity: s(def?.severity) },
        }));
      }
    }
  }
  if (noDef) warn.push(`${noDef} finding(s) without the vulnerability's details (titled by its ID, no severity).`);
  if (obs.length) warn.push("Severity is from the CVSS score; without one, Rapid7's Moderate, Severe and Critical read as medium, high and critical (RAMP's reading).");
  // Assets read completely count as re-checked: an open finding no longer reported is "not detected" (pending verification), never closed.
  const covered = items.filter((x) => x.complete !== false && s(x.asset.id)).map((x) => `r7:${x.asset.id}`);
  return { assets, identities: [], obs, coverage: covered.length ? [{ assetRefs: covered, scope: "vuln" }] : [], warnings: warn, sourceLabel: label };
}
