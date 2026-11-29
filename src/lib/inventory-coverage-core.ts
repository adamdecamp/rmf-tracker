// Inventory reconciliation (CM-8, CM-8(3)): hosts seen by scans and security tools, compared with the hardware inventory
// in both directions. Pure, so it is unit-tested directly.
import { componentMatches, type Component, type HostRef } from "./inventory-core.ts";

/** Coverage kinds: a vulnerability scan (RA-5), a configuration check (CM-6, STIG/SCAP), an endpoint agent (SI-3, SI-4). */
export const COVERAGE = [
  { key: "vuln", label: "Vulnerability scan", control: "RA-5" },
  { key: "config", label: "Configuration check", control: "CM-6" },
  { key: "endpoint", label: "Endpoint agent", control: "SI-4" },
] as const;
export type CoverageKey = (typeof COVERAGE)[number]["key"];

/** A host as seen by one or more tools, with the latest date each kind of coverage reported it. */
export type SeenHost = HostRef & { via: string[]; vuln: string | null; config: string | null; endpoint: string | null; credentialed: boolean | null };

const low = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const short = (s: string) => low(s).split(".")[0];
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a.slice(0, 19) >= b.slice(0, 19) ? a : b);
const names = (h: HostRef) => [h.fqdn, h.netbios, h.name].map(short).filter((n) => n && !/^\d+$/.test(n));

/**
 * The same host reported by several tools becomes one entry. Hosts join on a shared FQDN or host name; a shared IP joins
 * them only when neither carries a conflicting name, because addresses are reassigned.
 */
export function mergeSeen(list: SeenHost[]): SeenHost[] {
  const out: SeenHost[] = [];
  for (const h of list) {
    const hn = names(h);
    const m = out.find((o) => {
      const on = names(o);
      if (low(h.fqdn) && low(h.fqdn) === low(o.fqdn)) return true;
      if (hn.length && on.length) return hn.some((n) => on.includes(n));
      return !!low(h.ip) && low(h.ip) === low(o.ip);
    });
    if (!m) { out.push({ ...h, via: [...h.via] }); continue; }
    m.fqdn ||= h.fqdn; m.netbios ||= h.netbios; m.name ||= h.name; m.ip ||= h.ip; m.os ||= h.os; m.component_id ??= h.component_id;
    m.via = [...new Set([...m.via, ...h.via])];
    m.credentialed = m.vuln && h.vuln ? (later(m.vuln, h.vuln) === h.vuln ? h.credentialed : m.credentialed) : m.credentialed ?? h.credentialed;
    m.vuln = later(m.vuln, h.vuln); m.config = later(m.config, h.config); m.endpoint = later(m.endpoint, h.endpoint);
  }
  return out;
}

export type CoverageState = "Current" | "Stale" | "Missing";
export const stateOf = (date: string | null, today: string, staleDays: number): CoverageState =>
  !date ? "Missing" : Date.parse(today) - Date.parse(date.slice(0, 10)) > staleDays * 86_400_000 ? "Stale" : "Current";

/** For each hardware component: the hosts that stand for it and how recently each kind of coverage saw it. */
export function hardwareCoverage(comps: Pick<Component, "id" | "name" | "ip_or_fqdn" | "kind">[], hosts: SeenHost[], today: string, staleDays: number) {
  return comps.filter((c) => c.kind === "Hardware").map((c) => {
    const seen = hosts.filter((h) => componentMatches(c, h));
    const latest = (k: CoverageKey) => seen.reduce<string | null>((d, h) => later(d, h[k]), null);
    const vuln = latest("vuln");
    const cred = seen.filter((h) => h.vuln && h.vuln === vuln).map((h) => h.credentialed);
    return {
      c, hosts: seen.map((h) => h.key), via: [...new Set(seen.flatMap((h) => h.via))],
      dates: { vuln, config: latest("config"), endpoint: latest("endpoint") } as Record<CoverageKey, string | null>,
      state: Object.fromEntries(COVERAGE.map((k) => [k.key, stateOf(latest(k.key), today, staleDays)])) as Record<CoverageKey, CoverageState>,
      credentialed: cred.includes(true) ? true : cred.includes(false) ? false : null,
    };
  });
}

/** Counts per kind for the summary line and the CM-8 evidence. */
export function coverageSummary(rows: ReturnType<typeof hardwareCoverage>) {
  return Object.fromEntries(COVERAGE.map((k) => [k.key, { current: rows.filter((r) => r.state[k.key] === "Current").length, stale: rows.filter((r) => r.state[k.key] === "Stale").length, missing: rows.filter((r) => r.state[k.key] === "Missing").length }])) as Record<CoverageKey, Record<Lowercase<CoverageState>, number>>;
}

/**
 * Exposure and criticality of a security tool asset from the inventory components that stand for it (hardware and
 * services, matched by name, FQDN or IP like the coverage view): null when nothing matches, so unknown stays unknown.
 */
export function exposureOf(asset: { name: string | null; hostname: string | null; fqdn: string | null; ip: string | null },
  comps: Pick<Component, "id" | "name" | "ip_or_fqdn" | "kind" | "public_facing" | "critical_asset">[]) {
  const host = { key: asset.fqdn || asset.hostname || asset.ip || asset.name || "", ip: asset.ip ?? "", fqdn: asset.fqdn ?? "", netbios: "", name: asset.hostname ?? asset.name ?? "", os: "", component_id: null };
  if (!host.key) return { publicFacing: null, critical: null, components: [] as string[] };
  const m = comps.filter((c) => (c.kind === "Hardware" || c.kind === "Service") && componentMatches(c, host));
  if (!m.length) return { publicFacing: null, critical: null, components: [] as string[] };
  return { publicFacing: m.some((c) => !!c.public_facing), critical: m.some((c) => !!c.critical_asset), components: m.map((c) => c.name) };
}
