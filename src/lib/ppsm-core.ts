// Ports, Protocols, and Services Management (DoDI 8551.01). Pure functions: the registry vocabulary,
// port parsing, CSV import mapping, and the comparison of registered entries with ports seen open in scans.

import { isOneOf, errorMessage } from "./guards-core.ts";

export const PROTOCOLS = ["TCP", "UDP", "ICMP", "SCTP", "ESP", "AH", "GRE", "Other"] as const;
export const DIRECTIONS = ["Inbound", "Outbound", "Bidirectional"] as const;
export const STATUSES = ["Registered", "Pending review", "Removed"] as const;
/** PPSM Category Assurance List (CAL) result for the PPS at the boundary it crosses. Red is banned. */
export const CAL = ["Not checked", "Green", "Yellow", "Orange", "Red", "Not on CAL"] as const;
/** Suggestions only; the field is free text so a Component's own boundary names fit. */
export const BOUNDARIES = ["Internet", "DoD DMZ", "DISN (NIPRNet)", "SIPRNet", "Enclave (internal)", "Mission partner", "Cloud service provider", "Host only"];
export const CLASSIFICATIONS = ["Unclassified", "CUI", "Secret", "Top Secret"];

/** Protocols that carry port numbers. Others (ICMP, ESP, GRE…) are registered without ports. */
export const hasPorts = (protocol: string) => ["TCP", "UDP", "SCTP"].includes(protocol.toUpperCase());

export type PpsEntry = {
  id: number; port_low: number; port_high: number; protocol: string; service: string; direction: string; boundary: string;
  remote: string; hosts: string; purpose: string; data_type: string; classification: string; cal: string; registration: string; status: string; source: string;
};
export type PpsDraft = Omit<PpsEntry, "id">;

/** The registration network each PPSM boundary implies. */
const BOUNDARY_NETWORK: Record<string, string> = { "DISN (NIPRNet)": "NIPRNet", SIPRNet: "SIPRNet", Internet: "Internet (public-facing)" };
const CLASS_RANK: Record<string, number> = { Unclassified: 0, CUI: 1, Confidential: 2, Secret: 3, "Top Secret": 4 };

/**
 * Where an entry in use disagrees with the system's registration profile: a boundary on a network the profile does not
 * list, or data above the classification the system is registered to process. Nothing is asked of a profile left blank.
 */
export function registrationProblems(e: Pick<PpsEntry, "boundary" | "classification" | "status">, reg: { networks: string[]; classification: string }): string[] {
  if (e.status === "Removed") return [];
  const out: string[] = [];
  const net = BOUNDARY_NETWORK[e.boundary];
  if (net && reg.networks.length && !reg.networks.includes(net)) out.push(`Crosses the ${e.boundary} boundary, but the registration profile does not list ${net} among the system's networks.`);
  if (reg.classification in CLASS_RANK && (CLASS_RANK[e.classification] ?? 0) > (CLASS_RANK[reg.classification] ?? 0))
    out.push(`Carries ${e.classification} data, but the system is registered to process at most ${reg.classification}.`);
  return out;
}

export function normProtocol(p: string) {
  const u = p.trim().toUpperCase();
  if (u === "IPSEC" || u === "ESP") return "ESP";
  return isOneOf(PROTOCOLS, u) ? u : u ? "Other" : "";
}

export function normDirection(d: string) {
  const u = d.trim().toLowerCase();
  if (/^(bi|both|two)|^in(bound)?\s*[/&,-]\s*out|^in\s+and\s+out/.test(u)) return "Bidirectional";
  if (/^(in|ingress)/.test(u)) return "Inbound";
  if (/^(out|egress)/.test(u)) return "Outbound";
  return "";
}

/** "443", "8000-8080" or "8000–8080". Several ports or ranges separated by commas, semicolons or spaces. */
export function parsePorts(text: string): [number, number][] {
  // "8000 - 8080" is one range: close up the spaces around a dash before spaces are read as separators.
  const parts = text.replace(/\s*([-–])\s*/g, "$1").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Enter a port or a range such as 8000-8080.");
  return parts.map((p) => {
    const m = p.match(/^(\d{1,5})(?:[-–](\d{1,5}))?$/);
    if (!m) throw new Error(`"${p}" is not a port or port range.`);
    const lo = Number(m[1]), hi = Number(m[2] ?? m[1]);
    if (lo < 0 || hi > 65535 || lo > hi) throw new Error(`"${p}" is outside 0-65535 or reversed.`);
    return [lo, hi];
  });
}

export const portText = (e: Pick<PpsEntry, "port_low" | "port_high" | "protocol">) =>
  !hasPorts(e.protocol) ? "—" : e.port_low === e.port_high ? String(e.port_low) : `${e.port_low}-${e.port_high}`;

/** Well-known cleartext services. Crossing a boundary with these usually needs encryption (SC-8) or a CAL mitigation. */
const CLEARTEXT: [number, string, string][] = [
  [21, "TCP", "FTP"], [23, "TCP", "Telnet"], [69, "UDP", "TFTP"], [80, "TCP", "HTTP"], [110, "TCP", "POP3"], [143, "TCP", "IMAP"],
  [161, "UDP", "SNMP v1/v2c"], [162, "UDP", "SNMP traps"], [389, "TCP", "LDAP"], [512, "TCP", "rexec"], [513, "TCP", "rlogin"], [514, "TCP", "rsh"], [514, "UDP", "syslog"],
  [2049, "TCP", "NFS"], [5900, "TCP", "VNC"],
];
export function cleartext(e: Pick<PpsEntry, "port_low" | "port_high" | "protocol">) {
  if (!hasPorts(e.protocol) || e.port_high - e.port_low > 1024) return [];
  return CLEARTEXT.filter(([p, pr]) => pr === e.protocol && p >= e.port_low && p <= e.port_high).map(([p, , n]) => `${n} (${p})`);
}

/* ---------- comparison with scans ---------- */

export type OpenPort = { port: number; protocol: string; service: string };
export type Observed = { port: number; protocol: string; service: string; hosts: string[] };

/** Host names in an entry's hosts field: blank means every host in the system. A short name matches a FQDN that starts with it. */
export const hostTokens = (hosts: string) => hosts.split(/[\s,;]+/).map((h) => h.trim().toLowerCase()).filter(Boolean);
const hostMatch = (tokens: string[], host: string) => !tokens.length || tokens.some((t) => host === t || host.startsWith(`${t}.`));

/** Does an active entry permit this port to be listening on this host? Outbound-only entries do not cover listening ports. */
export function covers(e: Pick<PpsEntry, "port_low" | "port_high" | "protocol" | "direction" | "status" | "hosts">, host: string, o: OpenPort) {
  if (e.status === "Removed" || e.direction === "Outbound") return false;
  if (e.protocol !== o.protocol.toUpperCase()) return false;
  if (hasPorts(e.protocol) && (o.port < e.port_low || o.port > e.port_high)) return false;
  return hostMatch(hostTokens(e.hosts), host);
}

/**
 * Compare the registry with ports seen listening in current scans.
 * undeclared: open on some host with no active entry covering it (grouped by port and protocol).
 * seen: entry id → hosts where its ports were seen open. unseen: active inbound entries never seen open.
 */
export function comparePps(entries: PpsEntry[], hosts: { key: string; ports: OpenPort[] }[]) {
  const undeclared = new Map<string, Observed>();
  const seen = new Map<number, Set<string>>();
  for (const h of hosts) for (const o of h.ports) {
    const hit = entries.filter((e) => covers(e, h.key, o));
    for (const e of hit) seen.set(e.id, (seen.get(e.id) ?? new Set()).add(h.key));
    if (hit.length) continue;
    const k = `${o.protocol.toUpperCase()}/${o.port}`;
    const u = undeclared.get(k) ?? { port: o.port, protocol: o.protocol.toUpperCase(), service: o.service, hosts: [] };
    if (!u.service && o.service) u.service = o.service;
    if (!u.hosts.includes(h.key)) u.hosts.push(h.key);
    undeclared.set(k, u);
  }
  const unseen = hosts.length ? entries.filter((e) => e.status !== "Removed" && e.direction !== "Outbound" && hasPorts(e.protocol) && !seen.has(e.id)) : [];
  return {
    undeclared: [...undeclared.values()].sort((a, b) => a.protocol.localeCompare(b.protocol) || a.port - b.port),
    seen: new Map([...seen].map(([id, s]) => [id, [...s].sort()])),
    unseen,
  };
}

/** CM-7 from the registry and current scans: every listening port registered, nothing banned (CAL Red) in use, nothing left pending. */
export function ppsmControlResults(entries: PpsEntry[], cmp: ReturnType<typeof comparePps>, scannedHosts: number) {
  const active = entries.filter((e) => e.status !== "Removed");
  const red = active.filter((e) => e.cal === "Red"), pending = active.filter((e) => e.status === "Pending review");
  const label = (e: PpsEntry) => `${e.protocol} ${portText(e)} ${e.service}`.trim();
  const bad = cmp.undeclared.length > 0 || red.length > 0 || pending.length > 0;
  return [{
    control: "cm-7",
    result: (bad ? "Other Than Satisfied" : "Satisfied") as "Satisfied" | "Other Than Satisfied",
    evidence: `PPSM registry: ${active.length} active entr${active.length === 1 ? "y" : "ies"} (${pending.length} pending review). ${scannedHosts ? `Compared with ports seen listening on ${scannedHosts} host(s) in current ACAS/Nessus scans.` : "No current scan data, so listening ports were not verified."}`,
    finding: [
      cmp.undeclared.length ? `Listening but not registered (${cmp.undeclared.length}):\n${cmp.undeclared.slice(0, 30).map((o) => `${o.protocol} ${o.port}${o.service ? ` ${o.service}` : ""} on ${o.hosts.slice(0, 8).join(", ")}${o.hosts.length > 8 ? ` +${o.hosts.length - 8}` : ""}`).join("\n")}` : "",
      red.length ? `Banned by the PPSM CAL (Red) but registered as in use: ${red.map(label).join("; ")}` : "",
      pending.length ? `Pending review: ${pending.slice(0, 20).map(label).join("; ")}` : "",
    ].filter(Boolean).join("\n"),
    severity: cmp.undeclared.length || red.length ? "Moderate" : pending.length ? "Low" : null,
  }];
}

/* ---------- CSV import ---------- */

const COLS: [keyof PpsDraft, RegExp][] = [
  ["port_low", /^ports?\b|port\s*(number|s|\(s\))|^port$/i], ["protocol", /protocol/i], ["service", /service|application/i], ["direction", /direction/i],
  ["boundary", /boundar/i], ["remote", /remote|destination|source|peer|external/i], ["hosts", /host|component|device|server|asset/i],
  ["purpose", /purpose|justification|description|comment|use/i], ["data_type", /data\s*type/i], ["classification", /classif/i],
  ["cal", /\bcal\b|assurance|category/i], ["registration", /registr|ppsm\s*(id|#|number)|reg\s*#/i],
];

/** Rows from a PPSM spreadsheet (first row headers). A cell with several ports becomes one entry per port or range. */
export function ppsFromRows(rows: string[][]): { entries: PpsDraft[]; errors: string[] } {
  const [head, ...body] = rows;
  if (!head) return { entries: [], errors: ["The file is empty."] };
  const idx: Partial<Record<keyof PpsDraft, number>> = {};
  head.forEach((h, i) => { for (const [k, re] of COLS) if (idx[k] == null && re.test(h.trim())) { idx[k] = i; break; } });
  if (idx.port_low == null || idx.protocol == null) return { entries: [], errors: ['Need at least "Port" and "Protocol" columns in the first row.'] };
  const entries: PpsDraft[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const g = (k: keyof PpsDraft) => (idx[k] == null ? "" : (r[idx[k]!] ?? "").trim());
    const protocols = g("protocol").split(/[\s/,&]+|\band\b/i).map(normProtocol).filter(Boolean);
    if (!protocols.length) { errors.push(`Row ${i + 2}: no protocol.`); return; }
    const calRaw = g("cal"), cal = (CAL as readonly string[]).find((c) => c.toLowerCase() === calRaw.toLowerCase()) ?? (calRaw ? "Not on CAL" : "Not checked");
    for (const protocol of [...new Set(protocols)]) {
      let ranges: [number, number][] = [[0, 0]];
      if (hasPorts(protocol)) {
        try { ranges = parsePorts(g("port_low")); } catch (e) { errors.push(`Row ${i + 2}: ${errorMessage(e)}`); continue; }
      }
      for (const [lo, hi] of ranges) entries.push({
        port_low: lo, port_high: hi, protocol, service: g("service").slice(0, 200), direction: normDirection(g("direction")) || "Inbound",
        boundary: g("boundary").slice(0, 200), remote: g("remote").slice(0, 500), hosts: g("hosts").slice(0, 2000), purpose: g("purpose").slice(0, 4000),
        data_type: g("data_type").slice(0, 200), classification: g("classification").slice(0, 60) || "Unclassified", cal, registration: g("registration").slice(0, 100),
        status: "Registered", source: "Imported",
      });
    }
  });
  return { entries, errors };
}

export const PPS_CSV_HEAD = ["Port(s)", "Protocol", "Service", "Direction", "Boundary", "Remote End", "Hosts", "Purpose / Justification", "Data Type", "Classification", "PPSM CAL", "Registration", "Status", "Source", "Seen Listening On", "Cleartext"];
export const ppsCsvRow = (e: PpsEntry, seenOn: string[] = []) => [portText(e), e.protocol, e.service, e.direction, e.boundary, e.remote, e.hosts, e.purpose, e.data_type, e.classification, e.cal, e.registration, e.status, e.source, seenOn.join(" "), cleartext(e).join("; ")];

/* ---------- a system's registry against its scans, and the same across systems ---------- */

/**
 * A system's registry compared with the ports its current scans saw open, and each entry checked against its registration
 * profile: what the PPSM tab shows, from the rows the tab and the org page both read.
 */
export function ppsmOf(entries: PpsEntry[], scan: { hosts: { key: string; ports: OpenPort[] }[]; withoutPorts: number }, reg: { networks: string[]; classification: string }) {
  const cmp = comparePps(entries, scan.hosts);
  const active = entries.filter((e) => e.status !== "Removed");
  const problems = new Map(entries.map((e) => [e.id, registrationProblems(e, reg)]));
  return {
    cmp, problems,
    summary: {
      active: active.length, pending: active.filter((e) => e.status === "Pending review").length,
      red: active.filter((e) => e.cal === "Red").length, unchecked: active.filter((e) => e.cal === "Not checked").length,
      undeclared: cmp.undeclared.length, undeclaredHosts: new Set(cmp.undeclared.flatMap((o) => o.hosts)).size,
      scanned: scan.hosts.length, withoutPorts: scan.withoutPorts, mismatched: active.filter((e) => problems.get(e.id)!.length).length,
    },
  };
}
export type PpsmSummary = ReturnType<typeof ppsmOf>["summary"];

export const PPSM_FILTERS = [["attention", "Need attention"], ["undeclared", "Open ports not registered"], ["red", "CAL Red in use"], ["pending", "Pending review"], ["unchecked", "CAL not checked"], ["mismatched", "Disagrees with registration"], ["none", "No registry"], ["all", "All systems"]] as const;
export type PpsmFilter = (typeof PPSM_FILTERS)[number][0];
export const ppsmFilterOf = (v: string | null | undefined): PpsmFilter => (PPSM_FILTERS.some(([k]) => k === v) ? v as PpsmFilter : "attention");

/** Whether a system's summary shows under a filter. Need attention: ports open but not registered, a CAL Red entry in use, or an entry pending review (CM-7). */
export function ppsmMatches(s: PpsmSummary, f: PpsmFilter): boolean {
  if (f === "all") return true;
  if (f === "undeclared") return s.undeclared > 0;
  if (f === "red") return s.red > 0;
  if (f === "pending") return s.pending > 0;
  if (f === "unchecked") return s.unchecked > 0;
  if (f === "mismatched") return s.mismatched > 0;
  if (f === "none") return s.active === 0;
  return s.undeclared > 0 || s.red > 0 || s.pending > 0;
}

const ppsmRank = (s: PpsmSummary) => (s.red ? 0 : s.undeclared ? 1 : s.pending ? 2 : s.mismatched ? 3 : s.active ? 4 : 5);
/** CAL Red in use first, then ports open but not registered, pending review, disagreeing with the registration, the rest, then no registry. */
export const ppsmOrder = (a: PpsmSummary, b: PpsmSummary) =>
  ppsmRank(a) - ppsmRank(b) || b.red - a.red || b.undeclared - a.undeclared || b.pending - a.pending || b.mismatched - a.mismatched;

export const PPSM_ACROSS_CSV_HEAD = ["Entries in use", "Pending review", "CAL Red", "CAL not checked", "Disagree with registration", "Open ports not registered", "Hosts with unregistered ports", "Hosts scanned with port data", "Hosts without port data"];
export const ppsmAcrossCsvRow = (s: PpsmSummary) => [s.active, s.pending, s.red, s.unchecked, s.mismatched, s.undeclared, s.undeclaredHosts, s.scanned, s.withoutPorts].map(String);
