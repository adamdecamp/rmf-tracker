// ACAS / Tenable.sc "Vulnerability Detail List" CSV exports, and Nessus CSV exports, read into the same Scan shape as
// .nessus files. Columns are found by heading. Info-severity rows count as informational and contribute ports.
import { catFor, type Scan, type ScanHost, type Vuln } from "./scan-core.ts";

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9?]+/g, " ").trim();
const COLS: Record<string, RegExp> = {
  plugin: /^(plugin|plugin id)$/, name: /^(plugin name|name)$/, family: /^family$/, severity: /^(severity|risk)$/, stig: /^stig severity$/,
  ip: /^(ip address|ip|host)$/, dns: /^(dns name|fqdn|dns)$/, netbios: /^netbios name$/, mac: /^mac address$/, os: /^(os|operating system)$/,
  protocol: /^protocol$/, port: /^port$/, output: /^(plugin text|plugin output|output)$/, synopsis: /^synopsis$/, solution: /^solution$/,
  cve: /^cves?$/, xref: /^cross references?$/, cvss3: /^cvss v3( 0| 1)? base score$/, vpr: /^(vpr|vpr score)$/, exploit: /^(exploit\?|exploitable\?|exploit available)$/,
  first: /^first discovered$/, last: /^last observed$/, patch: /^patch publication date$/, check: /^check type$/,
};

const SEV: Record<string, number> = { info: 0, informational: 0, none: 0, low: 1, medium: 2, high: 3, critical: 4 };

const iso = (v: string) => { const d = Date.parse(v.replace(/\s+(EST|EDT|CST|CDT|MST|MDT|PST|PDT|UTC|GMT|Z)$/, (m) => ` ${m.trim().replace("Z", "UTC")}`)); return Number.isFinite(d) ? new Date(d).toISOString() : null; };

/** True when the rows look like a vulnerability export (a plugin column and a host address column). */
export function isScanCsv(header: string[]) {
  const h = header.map(norm);
  return h.some((x) => COLS.plugin?.test(x)) && h.some((x) => COLS.ip?.test(x) || COLS.dns?.test(x));
}

export function parseScanCsv(rows: string[][], reportName: string): Scan & { warnings: string[] } {
  const hi = rows.slice(0, 30).findIndex((r) => r && isScanCsv(r));
  if (hi < 0) throw new Error('Not a vulnerability export: the CSV needs a "Plugin" (or "Plugin ID") column and an "IP Address" (or "Host") column.');
  const head = (rows[hi] ?? []).map(norm);
  const c: Record<string, number> = {};
  for (const [k, re] of Object.entries(COLS)) { const i = head.findIndex((x) => re.test(x)); if (i >= 0) c[k] = i; }
  const g = (r: string[], k: string) => (c[k] != null ? (r[c[k]] ?? "").trim() : "");
  const hosts = new Map<string, ScanHost & { checks: Set<string>; hasInfo19506: boolean }>();
  const seen = new Map<string, Set<string>>();
  const seenFinding = new Map<string, Set<string>>();
  for (const r of rows.slice(hi + 1)) {
    const ip = g(r, "ip"), dns = g(r, "dns"), nb = g(r, "netbios");
    if (!ip && !dns && !nb) continue;
    const key = `${ip}|${dns.toLowerCase()}|${nb.toLowerCase()}`;
    let h = hosts.get(key);
    if (!h) { h = { name: dns || ip || nb, ip, fqdn: dns, netbios: nb, os: g(r, "os"), mac: g(r, "mac"), credentialed: false, start: null, end: null, vulns: [], compliance: 0, info: 0, ports: [], checks: new Set(), hasInfo19506: false }; hosts.set(key, h); seen.set(key, new Set()); seenFinding.set(key, new Set()); }
    const pid = Number(g(r, "plugin")) || 0;
    const sevText = g(r, "severity").toLowerCase();
    const sev = /^\d$/.test(sevText) ? Number(sevText) : SEV[sevText] ?? 0;
    const port = Number(g(r, "port")) || 0, proto = g(r, "protocol").toUpperCase();
    if (port > 0 && port <= 65535 && (proto === "TCP" || proto === "UDP") && !seen.get(key)!.has(`${proto}/${port}`)) { seen.get(key)!.add(`${proto}/${port}`); h.ports.push({ port, protocol: proto, service: "" }); }
    const first = iso(g(r, "first")), last = iso(g(r, "last"));
    if (last && (!h.end || last > h.end)) h.end = last;
    if (first && (!h.start || first < h.start)) h.start = first;
    const check = g(r, "check").toLowerCase();
    if (check) h.checks.add(check);
    if (pid === 19506) { h.hasInfo19506 = true; h.credentialed = /Credentialed checks\s*:\s*yes/i.test(g(r, "output")); }
    // Nessus writes one row per CVE: the same plugin on the same port is one finding, its CVEs merged.
    const cves = [...new Set(g(r, "cve").split(/[\s,;]+/).filter((x) => /^CVE-\d{4}-\d+$/i.test(x)).map((x) => x.toUpperCase()))];
    const xref = g(r, "xref"), iavm = [...new Set([...xref.matchAll(/IAV[ABT]\s*#?\s*:?\s*(\d{4}-[ABT]-\d{4})/gi)].map((m) => (m[1] ?? "").toUpperCase()))];
    const fk = `${pid}|${proto}|${port}`, again = pid > 0 && seenFinding.get(key)!.has(fk);
    if (pid > 0) seenFinding.get(key)!.add(fk);
    if (/compliance/i.test(g(r, "family"))) { if (!again) h.compliance++; continue; }
    if (!(sev >= 1 && sev <= 4)) { if (!again) h.info++; continue; }
    if (again) {
      const v = h.vulns.find((x) => x.pluginId === pid && x.port === port && x.protocol === proto.toLowerCase());
      if (v) { v.cves = [...new Set([...v.cves, ...cves])]; v.iavm = [...new Set([...v.iavm, ...iavm])]; continue; }
    }
    const num = (k: string) => { const v = parseFloat(g(r, k)); return Number.isFinite(v) ? v : null; };
    h.vulns.push({
      pluginId: pid, pluginName: g(r, "name"), family: g(r, "family"), severity: sev as Vuln["severity"], cat: catFor(sev, g(r, "stig")),
      port, protocol: proto.toLowerCase(), service: "",
      cves, iavm,
      cvss3: num("cvss3"), vpr: num("vpr"), exploit: /^(yes|true)$/i.test(g(r, "exploit")),
      synopsis: g(r, "synopsis"), solution: g(r, "solution"), output: g(r, "output").slice(0, 4000), patchPublished: g(r, "patch"),
    });
  }
  if (!hosts.size) throw new Error("The CSV has no host rows.");
  const warnings: string[] = [];
  const list: ScanHost[] = [...hosts.values()].map(({ checks, hasInfo19506, ...h }) => {
    // Without plugin 19506, a local check result means credentials worked.
    if (!hasInfo19506 && checks.has("local")) h.credentialed = true;
    return h;
  });
  const unknown = [...hosts.values()].filter((h) => !h.hasInfo19506 && !h.checks.has("local")).length;
  if (unknown) warnings.push(`${unknown} host(s) have no Nessus Scan Information (plugin 19506) row and no local checks, so they are treated as uncredentialed. Include informational results in the export to record credentialed scanning.`);
  if (c.last == null) warnings.push('The CSV has no "Last Observed" column, so the import time is used as each host\'s scan date.');
  return { reportName, policyName: "", hosts: list, warnings };
}
