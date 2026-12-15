import "server-only";
import { remediationTimelines } from "./remediation";
import { catDays } from "./remediation-core";
import { iavmNotices, effectiveDue } from "./iavm";
import { kevMap, kevMatches, type KevEntry } from "./kev";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { hostKey, scanControlResults, scanOrder, type Scan, type Cat } from "./scan-core";
import { visibleSystemIds, type User } from "./auth";
import { eolLookup } from "./inventory-core";
import { findHostComponent } from "./host-component";
export * from "./scan-core";

/** Hosts whose latest scan is older than this count as stale for RA-5. */
export const SCAN_MAX_AGE_DAYS = 30;

/** Store a scan. Each host's newest scan (by scan end time) is current; older ones are kept as history. */
export function importScan(systemId: number, name: string, data: Buffer, scan: Scan, userId: number, linkComponents: boolean) {
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  if (get("SELECT 1 AS x FROM scan_imports WHERE system_id = ? AND sha256 = ?", systemId, sha)) return { duplicate: true, hosts: 0, vulns: 0, older: 0, ambiguous: 0 };
  let vulns = 0, older = 0, ambiguous = 0;
  tx(() => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, report_name, policy_name, filename, sha256, hosts, imported_by) VALUES (?,?,?,?,?,?,?)",
      systemId, scan.reportName, scan.policyName, name, sha, scan.hosts.length, userId).lastInsertRowid);
    const now = new Date().toISOString();
    for (const h of scan.hosts) {
      const key = hostKey(h), end = h.end ?? now;
      let componentId: number | null = null;
      if (linkComponents) {
        const label = h.fqdn || h.netbios || h.name || h.ip;
        const found = findHostComponent(systemId, [label, h.netbios], [h.fqdn, h.ip]);
        const c = typeof found === "object" ? found : null;
        const ref = h.os ? eolLookup({ os: h.os, vendor: "", name: "", version: "" }) : null;
        if (found === "ambiguous") ambiguous++;
        else componentId = c?.id ?? Number(run("INSERT INTO components(system_id, name, kind, ip_or_fqdn, notes, os, eol_date, eol_source, source, updated_at) VALUES (?,?,?,?,?,?,?,?,?,datetime('now'))",
          systemId, label, "Hardware", h.fqdn || h.ip, `Created from ACAS/Nessus scan ${name}`, h.os.slice(0, 300), ref?.eol ?? null, ref ? `Built-in reference (${ref.product})` : "", "ACAS scan").lastInsertRowid);
        if (c && h.os) run("UPDATE components SET os = ? WHERE id = ? AND os = ''", h.os.slice(0, 300), c.id);
      }
      const cur = get<{ id: number; scan_end: string | null }>("SELECT id, scan_end FROM scan_hosts WHERE system_id = ? AND host_key = ? AND superseded = 0", systemId, key);
      const isNewer = !cur || end >= (cur.scan_end ?? "");
      // A finding keeps its first-detection date while it stays open from one scan to the next.
      const seen = new Map<number, string>();
      if (cur && isNewer) for (const f of all<{ plugin_id: number; first_seen: string }>("SELECT plugin_id, MIN(first_seen) first_seen FROM scan_findings WHERE host_id = ? GROUP BY plugin_id", cur.id)) seen.set(f.plugin_id, f.first_seen);
      if (cur && isNewer) run("UPDATE scan_hosts SET superseded = 1 WHERE id = ?", cur.id);
      if (!isNewer) older++;
      const n = (s: number) => h.vulns.filter((v) => v.severity === s).length;
      const hid = Number(run(`INSERT INTO scan_hosts(import_id, system_id, component_id, host_key, name, ip, fqdn, netbios, os, credentialed, scan_start, scan_end, crit, high, med, low, superseded, ports)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, imp, systemId, componentId, key, h.name, h.ip, h.fqdn, h.netbios, h.os, h.credentialed ? 1 : 0, h.start, end, n(4), n(3), n(2), n(1), isNewer ? 0 : 1,
        JSON.stringify([...h.ports].sort((x, y) => x.protocol.localeCompare(y.protocol) || x.port - y.port))).lastInsertRowid);
      for (const v of h.vulns) {
        run(`INSERT INTO scan_findings(host_id, plugin_id, plugin_name, family, severity, cat, port, protocol, service, cves, iavm, cvss3, vpr, exploit, synopsis, solution, output, patch_published, first_seen)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, hid, v.pluginId, v.pluginName, v.family, v.severity, v.cat, v.port, v.protocol, v.service,
          JSON.stringify(v.cves), JSON.stringify(v.iavm), v.cvss3, v.vpr, v.exploit ? 1 : 0, v.synopsis.slice(0, 8000), v.solution.slice(0, 8000), v.output, v.patchPublished, seen.get(v.pluginId) ?? end);
        vulns++;
      }
    }
  });
  return { duplicate: false, hosts: scan.hosts.length, vulns, older, ambiguous };
}

export type ScanHostRow = { id: number; import_id: number; host_key: string; name: string; ip: string; fqdn: string; netbios: string; os: string; credentialed: number; scan_start: string | null; scan_end: string | null; crit: number; high: number; med: number; low: number; superseded: number; filename: string; report_name: string; component_id: number | null; ports: string | null };

export const scanHosts = (systemId: number, includeSuperseded = false) => systemRows<ScanHostRow>(`scanHosts ${includeSuperseded}`, systemId, "h.system_id", (where, by) =>
  `SELECT h.*, i.filename, i.report_name FROM scan_hosts h JOIN scan_imports i ON i.id = h.import_id WHERE ${where} ${includeSuperseded ? "" : "AND h.superseded = 0"} ORDER BY ${by}h.host_key, h.scan_end DESC`);

export const scanImports = (systemId: number) => all<{ id: number; filename: string; report_name: string; policy_name: string; hosts: number; imported_at: string; current: number }>(
  "SELECT i.*, (SELECT COUNT(*) FROM scan_hosts h WHERE h.import_id = i.id AND h.superseded = 0) current FROM scan_imports i WHERE i.system_id = ? ORDER BY i.imported_at DESC, i.id DESC", systemId);

export type VulnRow = { id: number; host_id: number; host_key: string; ip: string; plugin_id: number; plugin_name: string; family: string; severity: number; cat: Cat; port: number; protocol: string; cves: string; iavm: string; cvss3: number | null; vpr: number | null; exploit: number; synopsis: string; solution: string; output: string; first_seen: string; scan_end: string };

/** Vulnerabilities on each host's current scan. */
export function currentVulns(systemId: number, opts: { cat?: string | undefined; host?: string | undefined; plugin?: number } = {}) {
  const where = ["h.system_id = ?", "h.superseded = 0"], args: (string | number)[] = [systemId];
  if (opts.cat) { where.push("f.cat = ?"); args.push(opts.cat); }
  if (opts.host) { where.push("h.host_key = ?"); args.push(opts.host); }
  if (opts.plugin) { where.push("f.plugin_id = ?"); args.push(opts.plugin); }
  return all<VulnRow>(`SELECT f.*, h.host_key, h.ip, h.scan_end FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE ${where.join(" AND ")}
    ORDER BY CASE f.cat WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, f.severity DESC, f.plugin_id, h.host_key`, ...args);
}

export type PluginGroup = { plugin_id: number; plugin_name: string; cat: Cat; severity: number; hosts: string[]; first_seen: string; due: string; dueBasis: string; overdue: boolean; exploit: boolean; kev: KevEntry[]; cves: string[]; iavm: string[]; solution: string; synopsis: string; cvss3: number | null; family: string; output: string };

/** The lookups a due date needs (IAVM notices, the KEV catalog, the organization's remediation timelines), read once. */
type DueContext = { today: string; notices: ReturnType<typeof iavmNotices>; kev: ReturnType<typeof kevMap>; days: ReturnType<typeof catDays> };
const dueContext = (): DueContext => ({ today: new Date().toISOString().slice(0, 10), notices: iavmNotices(), kev: kevMap(), days: catDays(remediationTimelines()) });

/** Current vulnerabilities grouped by plugin (one POA&M-ready weakness per plugin). */
export function vulnsByPlugin(systemId: number, opts: { cat?: string | undefined; host?: string | undefined } = {}): PluginGroup[] {
  return groupByPlugin(currentVulns(systemId, opts), dueContext());
}

/** A finding's IAVM or CVE list, stored as JSON; most are empty. */
const ids = (s: string): string[] => (!s || s === "[]" ? [] : JSON.parse(s) as string[]);

/**
 * The finding columns a scan summary needs. The plugin output, synopsis and solution (often kilobytes a finding) are
 * read as empty: summaries count, they don't show them.
 */
const SUMMARY_COLS = "f.id, f.host_id, f.plugin_id, f.plugin_name, f.family, f.severity, f.cat, f.port, f.protocol, f.cves, f.iavm, f.cvss3, f.vpr, f.exploit, f.first_seen, '' AS synopsis, '' AS solution, '' AS output";

/** Vulnerability rows grouped by plugin, each with its due date (CAT window, or an earlier IAVM or KEV date). */
function groupByPlugin(rows: VulnRow[], { today, notices, kev, days }: DueContext): PluginGroup[] {
  const by = new Map<number, VulnRow[]>();
  for (const v of rows) { const xs = by.get(v.plugin_id); if (xs) xs.push(v); else by.set(v.plugin_id, [v]); }
  return [...by.values()].map((list) => {
    const v = list[0], first = list.reduce((m, x) => (x.first_seen < m ? x.first_seen : m), v.first_seen), cat = list.reduce<Cat>((c, x) => (x.cat === "high" || (x.cat === "medium" && c === "low") ? x.cat : c), v.cat);
    const iavm = [...new Set(list.flatMap((x) => ids(x.iavm)))];
    const cves = [...new Set(list.flatMap((x) => ids(x.cves)))];
    const { due, basis } = effectiveDue(first, cat, iavm, notices, cves, kev, days);
    return {
      plugin_id: v.plugin_id, plugin_name: v.plugin_name, cat, severity: Math.max(...list.map((x) => x.severity)), hosts: [...new Set(list.map((x) => x.host_key))], first_seen: first, due, dueBasis: basis, overdue: due < today,
      exploit: list.some((x) => x.exploit), kev: kevMatches(cves, kev), cves, iavm,
      solution: v.solution, synopsis: v.synopsis, cvss3: v.cvss3, family: v.family, output: v.output,
    };
  });
}

export const scanSummary = (systemId: number) => {
  const inst = all<VulnRow>(`SELECT ${SUMMARY_COLS}, h.host_key, h.ip, h.scan_end FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE h.system_id = ? AND h.superseded = 0`, systemId);
  return summarizeScan(scanHosts(systemId), inst, groupByPlugin(inst, dueContext()), Date.now());
};

/**
 * Every live system the user can see, with its current scan picture summed as its Scans tab sums it, in two queries
 * (and the due-date lookups read once).
 */
export function scanAcross(u: User) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const sumOf = scanSummaries();
  return systems.map((s) => ({ s, sum: sumOf(s.id) })).sort((a, b) => scanOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

/** Every system's scan summary, read in two queries: a lookup by system id that gives what scanSummary(id) gives. */
export function scanSummaries() {
  const hosts = new Map<number, HostCounts[]>(), vulns = new Map<number, VulnRow[]>();
  for (const h of all<HostCounts & { system_id: number }>("SELECT system_id, credentialed, scan_end, crit FROM scan_hosts WHERE superseded = 0")) { const xs = hosts.get(h.system_id); if (xs) xs.push(h); else hosts.set(h.system_id, [h]); }
  for (const v of all<VulnRow & { system_id: number }>(`SELECT ${SUMMARY_COLS}, h.host_key, h.ip, h.scan_end, h.system_id FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE h.superseded = 0`)) { const xs = vulns.get(v.system_id); if (xs) xs.push(v); else vulns.set(v.system_id, [v]); }
  const ctx = dueContext(), now = Date.now();
  return (systemId: number) => { const inst = vulns.get(systemId) ?? []; return summarizeScan(hosts.get(systemId) ?? [], inst, groupByPlugin(inst, ctx), now); };
}

type HostCounts = Pick<ScanHostRow, "credentialed" | "scan_end" | "crit">;

/** A host with no scan end time, or one older than SCAN_MAX_AGE_DAYS. */
const isStale = (scanEnd: string | null, now: number) => !scanEnd || (now - Date.parse(scanEnd)) / 86_400_000 > SCAN_MAX_AGE_DAYS;

const CAT_BY_RANK: Cat[] = ["high", "medium", "low"];

/** The scan counts the dashboard, portfolio, metrics and reminders read; each field as scanSummary gives it. */
export type ScanCounts = { hosts: number; stale: number; cat1: number; overdue: number; kev: number; kevOverdue: number };
const NO_SCANS: ScanCounts = { hosts: 0, stale: 0, cat1: 0, overdue: 0, kev: 0, kevOverdue: 0 };

/**
 * Every system's current hosts, hosts not scanned lately, CAT I instances, and plugins past their remediation date, on the
 * KEV list, and both, as scanSummary counts them, without reading each finding: SQLite groups the current findings by
 * system and plugin (earliest first seen, worst category, CAT I instances, the IAVM and CVE lists), and each group's due
 * date and KEV matches are worked out as groupByPlugin works them out.
 */
export function scanCounts() {
  const { today, notices, kev, days } = dueContext(), now = Date.now();
  const list = (s: string | null) => (s ? s.split("|").flatMap((x) => JSON.parse(x) as string[]) : []);
  const by = new Map<number, ScanCounts>();
  const of = (id: number) => { let c = by.get(id); if (!c) by.set(id, c = { ...NO_SCANS }); return c; };
  for (const g of all<{ system_id: number; first_seen: string; catr: number; high: number; iavm: string | null; cves: string | null }>(
    `SELECT h.system_id, MIN(f.first_seen) AS first_seen, MIN(CASE f.cat WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END) AS catr, SUM(f.cat = 'high') AS high,
       string_agg(CASE WHEN f.iavm NOT IN ('', '[]') THEN f.iavm END, '|') AS iavm, string_agg(CASE WHEN f.cves NOT IN ('', '[]') THEN f.cves END, '|') AS cves
     FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE h.superseded = 0 GROUP BY h.system_id, f.plugin_id`)) {
    const iavm = [...new Set(list(g.iavm))], cves = [...new Set(list(g.cves))], c = of(g.system_id);
    const late = effectiveDue(g.first_seen, CAT_BY_RANK[g.catr], iavm, notices, cves, kev, days).due < today, onKev = kevMatches(cves, kev).length > 0;
    c.cat1 += g.high;
    if (late) c.overdue++;
    if (onKev) { c.kev++; if (late) c.kevOverdue++; }
  }
  for (const h of all<{ system_id: number; scan_end: string | null }>("SELECT system_id, scan_end FROM scan_hosts WHERE superseded = 0")) {
    const c = of(h.system_id); c.hosts++;
    if (isStale(h.scan_end, now)) c.stale++;
  }
  return (systemId: number): ScanCounts => by.get(systemId) ?? NO_SCANS;
}

/** Every system's plugins past their remediation date and hosts not scanned lately (scanCounts). Cheap enough for the dashboard. */
export function scanAttention() {
  const of = scanCounts();
  return (systemId: number) => { const c = of(systemId); return { overdue: c.overdue, stale: c.stale }; };
}

/** A system's current hosts, vulnerability instances and plugin groups summed: what its Scans tab and the org page show. */
function summarizeScan(hosts: HostCounts[], inst: Pick<VulnRow, "cat">[], groups: PluginGroup[], now: number) {
  const cnt = (c: Cat) => inst.filter((v) => v.cat === c).length;
  return {
    hosts: hosts.length, credentialed: hosts.filter((h) => h.credentialed).length,
    stale: hosts.filter((h) => isStale(h.scan_end, now)).length,
    oldest: hosts.reduce<string | null>((m, h) => (h.scan_end && (!m || h.scan_end < m) ? h.scan_end : m), null),
    newest: hosts.reduce<string | null>((m, h) => (h.scan_end && (!m || h.scan_end > m) ? h.scan_end : m), null),
    cat1: cnt("high"), cat2: cnt("medium"), cat3: cnt("low"), instances: inst.length,
    plugins: groups.length, overdue: groups.filter((g) => g.overdue).length, iavmTracked: groups.filter((g) => g.dueBasis.startsWith("IAV")).length, iavmOverdue: groups.filter((g) => g.overdue && g.dueBasis.startsWith("IAV")).length, overdueCat1: groups.filter((g) => g.overdue && g.cat === "high").length,
    exploitable: groups.filter((g) => g.exploit).length,
    kev: groups.filter((g) => g.kev.length).length, kevOverdue: groups.filter((g) => g.kev.length && g.overdue).length, kevRansomware: groups.filter((g) => g.kev.some((k) => k.ransomware)).length,
    critical: hosts.reduce((a, h) => a + h.crit, 0),
  };
}

/** RA-5, RA-5(5), SI-2 results from the current scan picture (bare control IDs). */
export function scanResults(systemId: number) {
  const hosts = scanHosts(systemId).map((h) => ({ key: h.host_key, credentialed: !!h.credentialed, end: h.scan_end }));
  if (!hosts.length) return [];
  const notices = iavmNotices(), kev = kevMap(), days = catDays(remediationTimelines());
  const vulns = currentVulns(systemId).map((v) => ({ cat: v.cat, firstSeen: v.first_seen, due: effectiveDue(v.first_seen, v.cat, JSON.parse(v.iavm) as string[], notices, JSON.parse(v.cves) as string[], kev, days).due, label: `${v.cat === "high" ? "CAT I" : v.cat === "medium" ? "CAT II" : "CAT III"} plugin ${v.plugin_id} ${v.plugin_name} (${v.host_key}), first seen ${v.first_seen.slice(0, 10)}` }));
  return scanControlResults(hosts, vulns, new Date(), SCAN_MAX_AGE_DAYS, days);
}

export const PLUGIN_RE = /\bPlugin (\d+):/;
