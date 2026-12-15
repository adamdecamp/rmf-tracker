// IBM QRadar offenses. Pure. Built from IBM's QRadar REST API 29.0 reference (ibmsecuritydocs.github.io/qradar_api_29.0,
// GET /siem/offenses, /siem/source_addresses, /siem/local_destination_addresses, /siem/offense_types,
// /siem/offense_closing_reasons) and IBM's REST API overview on ibm.com (SEC token header, Range paging, filter syntax).
// Times are milliseconds since the epoch; status is one of OPEN, HIDDEN or CLOSED; offense_type is an id looked up in
// /siem/offense_types. Not run against a live QRadar.

import { isObjectLike, dig, arrayOrNull } from "./guards-core.ts";
import { emptyObs, emptyAsset, isIp, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const ms = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null; };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/**
 * QRadar's offense severity is a number from 1 to 10. IBM doesn't give bands; RAMP reads 8 to 10 as high, 5 to 7 as
 * medium, 3 and 4 as low, and 1 and 2 as informational, and keeps the number (with magnitude and credibility).
 */
export function qradarSeverity(n: unknown): Severity | null {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 1) return null;
  return v >= 8 ? "high" : v >= 5 ? "medium" : v >= 3 ? "low" : "info";
}

/** The offenses list: a JSON array, or an object wrapping one (as some saved exports do). */
export function qradarOffenses(d: unknown): Record<string, unknown>[] {
  const list = Array.isArray(d) ? d : arrayOrNull(dig(d, "offenses"));
  if (!list) throw new Error("Expecting a JSON array of offenses, as GET /api/siem/offenses returns.");
  return list.filter(isObjectLike);
}

export type QRadarLookups = { sources: Map<number, string>; destinations: Map<number, string>; types: Map<number, string>; closing: Map<number, string> };
export const noLookups = (): QRadarLookups => ({ sources: new Map(), destinations: new Map(), types: new Map(), closing: new Map() });

/**
 * Offenses as alerts. The asset is the offense's first local destination address, else its first source address,
 * when the addresses were looked up (a saved list carries only their IDs). OPEN is open, CLOSED is closed, HIDDEN is
 * left unknown; the status and closing reason are kept as reported.
 */
export function fromQRadarOffenses(list: Record<string, unknown>[], label: string, lk: QRadarLookups = noLookups()): Batch {
  const obs: Obs[] = [], assets = new Map<string, AssetObs>(), warn: string[] = [];
  let skipped = 0, unresolved = 0;
  for (const o of list) {
    const id = s(o.id);
    if (!id) { skipped++; continue; }
    const ids = (k: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]).map(Number).filter(Number.isFinite) : []);
    const dst = ids("local_destination_address_ids").map((x) => lk.destinations.get(x)).filter((x): x is string => !!x);
    const src = ids("source_address_ids").map((x) => lk.sources.get(x)).filter((x): x is string => !!x);
    if ((ids("local_destination_address_ids").length || ids("source_address_ids").length) && !dst.length && !src.length) unresolved++;
    const ip = dst[0] ?? src[0] ?? null;
    if (ip && !assets.has(ip)) assets.set(ip, emptyAsset({ ref: ip, ip: isIp(ip) ? ip : null }));
    const status = s(o.status)?.toUpperCase() ?? null;
    const type = lk.types.get(Number(o.offense_type)) ?? (o.offense_type != null ? `type ${o.offense_type}` : null);
    const reason = o.closing_reason_id != null ? lk.closing.get(Number(o.closing_reason_id)) ?? `closing reason ${o.closing_reason_id}` : null;
    const desc = (s(o.description) ?? "").replace(/\s+$/, "");
    obs.push(emptyObs({
      type: "alert", assetRef: ip, sourceId: `offense:${id}`, title: cap(`Offense ${id}: ${desc || type || "offense"}`, 300),
      description: cap([desc, type ? `Offense type: ${type}${o.offense_source ? ` (${o.offense_source})` : ""}` : "", Array.isArray(o.categories) && o.categories.length ? `Categories: ${o.categories.slice(0, 10).join(", ")}` : "",
        src.length ? `Sources: ${src.slice(0, 10).join(", ")}` : "", dst.length ? `Local destinations: ${dst.slice(0, 10).join(", ")}` : "", o.event_count != null ? `${o.event_count} event(s)` : ""].filter(Boolean).join("\n"), 4000),
      severityOrig: o.severity != null ? `severity ${o.severity}, magnitude ${o.magnitude ?? "?"}, credibility ${o.credibility ?? "?"}, relevance ${o.relevance ?? "?"}` : null,
      severity: qradarSeverity(o.severity),
      detectedAt: ms(o.start_time), firstSeen: ms(o.start_time), lastSeen: ms(o.last_updated_time), observedAt: ms(o.last_updated_time),
      statusOrig: [status, reason, o.assigned_to ? `assigned to ${o.assigned_to}` : "", o.follow_up ? "follow-up" : "", o.protected ? "protected" : ""].filter(Boolean).join(", ") || null,
      open: status === "OPEN" ? true : status === "CLOSED" ? false : null,
      confidence: ip ? "medium" : "low", reviewNeeded: !ip,
      raw: { offense_id: Number(id), offense_type: type, offense_source: s(o.offense_source), magnitude: o.magnitude ?? null, credibility: o.credibility ?? null, relevance: o.relevance ?? null,
        event_count: o.event_count ?? null, close_time: ms(o.close_time), domain_id: o.domain_id ?? null, sources: src.slice(0, 20), destinations: dst.slice(0, 20), rules: Array.isArray(o.rules) ? o.rules.slice(0, 20) : [] },
    }));
  }
  if (skipped) warn.push(`${skipped} offense(s) without an id were skipped.`);
  if (unresolved) warn.push(`${unresolved} offense(s) name addresses only by QRadar ID (a saved list doesn't carry the IPs), so they aren't tied to an asset; the API connector looks the addresses up.`);
  if (obs.length) warn.push("Severity is RAMP's reading of QRadar's 1 to 10 severity: 8 to 10 high, 5 to 7 medium, 3 and 4 low, 1 and 2 informational. The number is kept.");
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/** The filter for offenses changed since a time (QRadar's filter syntax; the caller URL-encodes it). */
export const qradarSince = (sinceMs: number, includeClosed: boolean) => `last_updated_time > ${Math.floor(sinceMs)}${includeClosed ? "" : " and status != CLOSED"}`;

/** IDs in chunks for "id in (...)" lookups. */
export function chunks<T>(xs: T[], n: number): T[][] { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; }
