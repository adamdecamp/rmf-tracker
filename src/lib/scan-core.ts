// ACAS / Tenable Nessus vulnerability scans (.nessus v2 XML, or a ZIP of them).
// Pure functions. Like the STIG parser, the XML handling is minimal: DTDs are rejected and only the
// predefined and numeric entities are expanded. Parsing walks the text with indexOf so large
// enclave scans do not go through one giant regular expression.
import { errorMessage } from "./guards-core.ts";
import { xmlDecode, unzipEntries } from "./stig-core.ts";

export const SCAN_MAX = 300 * 1024 * 1024;
/** The POA&M source of items raised from scan findings; each names its plugin as "Plugin <id>:" in the weakness. */
export const SCAN_POAM_SOURCE = "ACAS / Nessus";

/** DoD category in the STIG vocabulary used across the app: high = CAT I, medium = CAT II, low = CAT III. */
export type Cat = "high" | "medium" | "low";

export type Vuln = {
  pluginId: number; pluginName: string; family: string;
  severity: 1 | 2 | 3 | 4; // Nessus: 1 Low, 2 Medium, 3 High, 4 Critical (0 Info is not kept)
  cat: Cat; port: number; protocol: string; service: string;
  cves: string[]; iavm: string[]; cvss3: number | null; vpr: number | null; exploit: boolean;
  synopsis: string; solution: string; output: string; patchPublished: string;
};
export type ScanHost = {
  name: string; ip: string; fqdn: string; netbios: string; os: string; mac: string;
  credentialed: boolean; start: string | null; end: string | null;
  vulns: Vuln[]; compliance: number; info: number;
  /** TCP/UDP ports any plugin reported on (services the scanner saw listening), for the PPSM check. */
  ports: { port: number; protocol: string; service: string }[];
};
export type Scan = { reportName: string; policyName: string; hosts: ScanHost[] };

const attrs = (s: string) => {
  const o: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) o[m[1] ?? ""] = xmlDecode(m[2] ?? "");
  return o;
};
const child = (s: string, t: string) => { const m = s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`)); return m ? xmlDecode(m[1] ?? "").trim() : ""; };
const children = (s: string, t: string) => [...s.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "g"))].map((m) => xmlDecode(m[1] ?? "").trim()).filter(Boolean);

/** Each `<tag ...>...</tag>` block (or self-closing tag) in order, with its opening-tag attributes. */
function* blocks(s: string, t: string, from = 0, to = s.length) {
  const open = `<${t}`, close = `</${t}>`;
  let i = s.indexOf(open, from);
  while (i >= 0 && i < to) {
    const next = s[i + open.length];
    if (next !== " " && next !== ">" && next !== "\t" && next !== "\n" && next !== "\r" && next !== "/") { i = s.indexOf(open, i + 1); continue; }
    const gt = s.indexOf(">", i);
    if (gt < 0) break;
    const head = s.slice(i + open.length, gt);
    if (head.endsWith("/")) { yield { attrs: attrs(head.slice(0, -1)), body: "" }; i = s.indexOf(open, gt); continue; }
    const end = s.indexOf(close, gt);
    if (end < 0) throw new Error(`Unterminated <${t}> element.`);
    yield { attrs: attrs(head), body: s.slice(gt + 1, end) };
    i = s.indexOf(open, end + close.length);
  }
}

const isoTime = (ts: string, text: string) => {
  const n = Number(ts);
  if (ts && Number.isFinite(n) && n > 0) return new Date(n * 1000).toISOString();
  const d = text ? Date.parse(text) : NaN;
  return Number.isFinite(d) ? new Date(d).toISOString() : null;
};

/** DoD category: the plugin's DISA `stig_severity` when present, otherwise Critical/High → CAT I, Medium → CAT II, Low → CAT III. */
export function catFor(severity: number, stigSeverity = ""): Cat {
  const s = stigSeverity.trim().toUpperCase();
  if (s === "I") return "high";
  if (s === "II") return "medium";
  if (s === "III") return "low";
  return severity >= 3 ? "high" : severity === 2 ? "medium" : "low";
}

export function parseNessus(xml: string): Scan {
  if (xml.length > SCAN_MAX) throw new Error("Scan file is too large.");
  if (/<!DOCTYPE/i.test(xml.slice(0, 4096))) throw new Error("Scan files with a DTD are not accepted.");
  if (!xml.includes("<NessusClientData_v2")) throw new Error("Not a .nessus (NessusClientData_v2) file. Export scans from ACAS or Nessus in .nessus format.");
  const policyName = child(xml.slice(0, Math.min(xml.length, 2_000_000)).match(/<Policy>[\s\S]*?<\/policyName>/)?.[0] ?? "", "policyName");
  const ri = xml.indexOf("<Report ");
  const reportName = ri >= 0 ? attrs(xml.slice(ri + 7, xml.indexOf(">", ri))).name ?? "" : "";
  const hosts: ScanHost[] = [];
  for (const h of blocks(xml, "ReportHost", Math.max(ri, 0))) {
    const propsBlock = h.body.match(/<HostProperties>([\s\S]*?)<\/HostProperties>/)?.[1] ?? "";
    const tags: Record<string, string> = {};
    for (const t of blocks(propsBlock, "tag")) if (t.attrs.name) tags[t.attrs.name] = xmlDecode(t.body).trim();
    const host: ScanHost = {
      name: h.attrs.name ?? "", ip: tags["host-ip"] ?? "", fqdn: tags["host-fqdn"] ?? tags["hostname"] ?? "", netbios: tags["netbios-name"] ?? "",
      os: tags["operating-system"] ?? tags["os"] ?? "", mac: tags["mac-address"] ?? "",
      credentialed: /^true$/i.test(tags["Credentialed_Scan"] ?? ""), start: isoTime(tags["HOST_START_TIMESTAMP"] ?? "", tags["HOST_START"] ?? ""),
      end: isoTime(tags["HOST_END_TIMESTAMP"] ?? "", tags["HOST_END"] ?? ""), vulns: [], compliance: 0, info: 0, ports: [],
    };
    const portSeen = new Set<string>();
    for (const it of blocks(h.body, "ReportItem")) {
      const a = it.attrs, sev = Number(a.severity ?? 0), pid = Number(a.pluginID ?? 0);
      const port = Number(a.port ?? 0) || 0, proto = (a.protocol ?? "").toUpperCase();
      if (port > 0 && port <= 65535 && (proto === "TCP" || proto === "UDP") && !portSeen.has(`${proto}/${port}`)) {
        portSeen.add(`${proto}/${port}`); host.ports.push({ port, protocol: proto, service: (a.svc_name ?? "").replace(/\?$/, "") });
      }
      // Nessus Scan Information records whether credentialed checks ran on older scanners without the Credentialed_Scan tag.
      if (pid === 19506 && !("Credentialed_Scan" in tags)) host.credentialed = /Credentialed checks\s*:\s*yes/i.test(child(it.body, "plugin_output"));
      if (/^true$/i.test(child(it.body, "compliance")) || a.pluginFamily === "Policy Compliance") { host.compliance++; continue; }
      if (!(sev >= 1 && sev <= 4)) { host.info++; continue; }
      const num = (t: string) => { const v = parseFloat(child(it.body, t)); return Number.isFinite(v) ? v : null; };
      host.vulns.push({
        pluginId: pid, pluginName: a.pluginName ?? child(it.body, "plugin_name"), family: a.pluginFamily ?? "",
        severity: sev as Vuln["severity"], cat: catFor(sev, child(it.body, "stig_severity")),
        port: Number(a.port ?? 0) || 0, protocol: a.protocol ?? "", service: a.svc_name ?? "",
        cves: children(it.body, "cve"), iavm: [...children(it.body, "iava"), ...children(it.body, "iavb"), ...children(it.body, "iavt")].map((x) => x.replace(/^(IAV[ABT]):?/i, "").trim()).filter(Boolean),
        cvss3: num("cvss3_base_score"), vpr: num("vpr_score"), exploit: /^true$/i.test(child(it.body, "exploit_available")),
        synopsis: child(it.body, "synopsis"), solution: child(it.body, "solution"), output: child(it.body, "plugin_output").slice(0, 4000),
        patchPublished: child(it.body, "patch_publication_date"),
      });
    }
    hosts.push(host);
  }
  if (!hosts.length) throw new Error("The scan contains no hosts.");
  return { reportName, policyName, hosts };
}

/** Expand uploads (.nessus or .zip of them) into parsed scans. */
export function readScanUploads(files: { name: string; data: Buffer }[]) {
  const out: { name: string; data: Buffer; scan: Scan }[] = [];
  for (const f of files) {
    const entries = /\.zip$/i.test(f.name) ? unzipEntries(f.data, /\.nessus$/i, SCAN_MAX) : [f];
    if (!entries.length) throw new Error(`${f.name} contains no .nessus files.`);
    for (const e of entries) {
      try { out.push({ ...e, scan: parseNessus(e.data.toString("utf8").replace(/^﻿/, "")) }); }
      catch (err) { throw new Error(`${e.name}: ${errorMessage(err)}`); }
    }
  }
  return out;
}

/** Stable key for matching a host across scans: FQDN, then NetBIOS name, then IP, then the scan target name. */
export const hostKey = (h: Pick<ScanHost, "fqdn" | "netbios" | "ip" | "name">) => (h.fqdn || h.netbios || h.ip || h.name).trim().toLowerCase();

/** Days allowed to remediate by category when the organization sets none (DoD practice; IAVM notices may set shorter dates). The organization's are in Settings (remediation timelines). */
export const REMEDIATION_DAYS: Record<Cat, number> = { high: 30, medium: 90, low: 180 };

export const dueDate = (firstSeen: string, cat: Cat, days: Record<Cat, number> = REMEDIATION_DAYS) => {
  const d = new Date(firstSeen); d.setUTCDate(d.getUTCDate() + days[cat]); return d.toISOString().slice(0, 10);
};

export const SEVERITY_NAME: Record<number, string> = { 1: "Low", 2: "Medium", 3: "High", 4: "Critical" };

/**
 * Control results from current scan data.
 * RA-5: every in-scope host scanned within `maxAgeDays`, and with credentials.
 * RA-5(5): credentialed (privileged) scanning on every host.
 * SI-2: no vulnerability open past its remediation deadline (the CAT window, or an earlier IAVM compliance date when supplied).
 */
export function scanControlResults(hosts: { key: string; credentialed: boolean; end: string | null }[], vulns: { cat: Cat; firstSeen: string; label: string; due?: string }[], now: Date, maxAgeDays = 30, days: Record<Cat, number> = REMEDIATION_DAYS) {
  const stale = hosts.filter((h) => !h.end || (now.getTime() - Date.parse(h.end)) / 86_400_000 > maxAgeDays);
  const uncred = hosts.filter((h) => !h.credentialed);
  const today = now.toISOString().slice(0, 10);
  const late = vulns.filter((v) => (v.due ?? dueDate(v.firstSeen, v.cat, days)) < today);
  const out: { control: string; result: "Satisfied" | "Other Than Satisfied"; evidence: string; finding: string; severity: string | null }[] = [];
  out.push({
    control: "ra-5", result: stale.length || uncred.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${hosts.length} host(s) in current ACAS/Nessus results; ${hosts.length - stale.length} scanned within ${maxAgeDays} days; ${hosts.length - uncred.length} credentialed.`,
    finding: [stale.length ? `Not scanned within ${maxAgeDays} days: ${stale.map((h) => h.key).slice(0, 40).join(", ")}` : "", uncred.length ? `Scanned without credentials: ${uncred.map((h) => h.key).slice(0, 40).join(", ")}` : ""].filter(Boolean).join("\n"),
    severity: stale.length || uncred.length ? "Moderate" : null,
  });
  out.push({
    control: "ra-5.5", result: uncred.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${hosts.length - uncred.length} of ${hosts.length} host(s) scanned with credentials.`,
    finding: uncred.length ? `Scanned without credentials: ${uncred.map((h) => h.key).slice(0, 40).join(", ")}` : "", severity: uncred.length ? "Moderate" : null,
  });
  out.push({
    control: "si-2", result: late.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${vulns.length} open vulnerability instance(s); remediation windows CAT I ${days.high}, CAT II ${days.medium}, CAT III ${days.low} days from first detection.`,
    finding: late.length ? `${late.length} past the remediation deadline:\n${late.slice(0, 25).map((v) => v.label).join("\n")}${late.length > 25 ? `\n…and ${late.length - 25} more` : ""}` : "",
    severity: late.some((v) => v.cat === "high") ? "High" : late.length ? "Moderate" : null,
  });
  return out;
}

/* ---------- across systems ---------- */

/** The parts of a system's scan summary the org page filters and orders on. */
export type ScanAcross = {
  hosts: number; credentialed: number; stale: number; newest: string | null; cat1: number; cat2: number; cat3: number;
  plugins: number; overdue: number; overdueCat1: number; kev: number; kevOverdue: number; exploitable: number;
};

export const SCAN_FILTERS = [["attention", "Need attention"], ["overdue", "Past remediation date"], ["kev", "Known exploited"], ["cat1", "Open CAT I"], ["stale", "Hosts not scanned lately"], ["uncredentialed", "Hosts without credentials"], ["none", "No scans"], ["all", "All systems"]] as const;
export type ScanFilter = (typeof SCAN_FILTERS)[number][0];
export const scanFilterOf = (v: string | null | undefined): ScanFilter => (SCAN_FILTERS.some(([k]) => k === v) ? v as ScanFilter : "attention");

/** Need attention: a vulnerability past its remediation date (SI-2), or a host not scanned lately (RA-5). */
export const scanNeedsAttention = (s: Pick<ScanAcross, "overdue" | "stale">) => s.overdue > 0 || s.stale > 0;

/** Whether a system's summary shows under a filter (see scanNeedsAttention). */
export function scanMatches(s: ScanAcross, f: ScanFilter): boolean {
  if (f === "all") return true;
  if (f === "overdue") return s.overdue > 0;
  if (f === "kev") return s.kev > 0;
  if (f === "cat1") return s.cat1 > 0;
  if (f === "stale") return s.stale > 0;
  if (f === "uncredentialed") return s.hosts > s.credentialed;
  if (f === "none") return s.hosts === 0;
  return scanNeedsAttention(s);
}

const scanRank = (s: ScanAcross) => (s.kevOverdue ? 0 : s.overdueCat1 ? 1 : s.overdue ? 2 : s.stale ? 3 : s.cat1 ? 4 : s.hosts ? 5 : 6);
/** Known exploited and overdue first, then overdue CAT I, other overdue, hosts not scanned lately, open CAT I, the rest, then no scans. */
export const scanOrder = (a: ScanAcross, b: ScanAcross) =>
  scanRank(a) - scanRank(b) || b.kevOverdue - a.kevOverdue || b.overdueCat1 - a.overdueCat1 || b.overdue - a.overdue || b.stale - a.stale || b.cat1 - a.cat1;

export const SCAN_ACROSS_CSV_HEAD = ["Hosts", "Credentialed", "Not scanned lately", "Newest scan", "Open CAT I", "Open CAT II", "Open CAT III", "Plugins", "Past remediation date", "CAT I past remediation date", "Known exploited", "Known exploited past date", "Exploit available"];
export const scanAcrossCsvRow = (s: ScanAcross) => [String(s.hosts), String(s.credentialed), String(s.stale), s.newest ?? "", ...[s.cat1, s.cat2, s.cat3, s.plugins, s.overdue, s.overdueCat1, s.kev, s.kevOverdue, s.exploitable].map(String)];
