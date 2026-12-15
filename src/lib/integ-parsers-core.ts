// Parsers that turn each supported source format into a normalized Batch. Pure. Each parser keeps the source's
// original values in `raw` and leaves unknown values null.
import { dig, textOrNull, asArray } from "./guards-core.ts";
import { xmlDecode, type Checklist } from "./stig-core.ts";
import type { Scan } from "./scan-core.ts";
import { emptyAsset, emptyObs, sevFromTenable, sevFromDefender, sevFromStig, sevFromCvss, stigBase, isoTime, normHost, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const CVE = /CVE-\d{4}-\d{4,}/gi;
const cves = (s: unknown) => [...new Set((String(s ?? "").match(CVE) ?? []).map((c) => c.toUpperCase()))];
const num = (v: unknown) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const cap = (s: unknown, n = 4000) => String(s ?? "").slice(0, n);

/* ---------- ACAS: Nessus files and Tenable.sc CSV (existing parsers) ---------- */

export function fromNessus(scan: Scan, label: string): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [];
  scan.hosts.forEach((h, i) => {
    const ref = `h${i}`;
    assets.push(emptyAsset({ ref, hostname: normHost(h.name && !/^[\d.:]+$/.test(h.name) ? h.name : null), fqdn: normHost(h.fqdn), netbios: normHost(h.netbios), ip: str(h.ip), mac: str(h.mac?.split(/\s+/)[0]), os: str(h.os) }));
    for (const v of h.vulns) obs.push(emptyObs({
      type: "vulnerability", assetRef: ref, sourceId: `${v.pluginId}|${v.port}|${v.protocol}`, pluginId: String(v.pluginId), port: v.port, protocol: v.protocol,
      title: v.pluginName, description: v.synopsis, severityOrig: `Nessus ${v.severity}`, severity: sevFromTenable(v.severity), cvss: v.cvss3, cvssVersion: v.cvss3 != null ? "3.x" : null,
      cves: v.cves, exploit: v.exploit, observedAt: isoTime(h.end), lastSeen: isoTime(h.end), open: true, remediation: v.solution || null,
      raw: { family: v.family, iavm: v.iavm, vpr: v.vpr, patchPublished: v.patchPublished, output: cap(v.output, 2000), stigSeverity: v.cat },
    }));
  });
  return { assets, identities: [], obs, coverage: [{ assetRefs: assets.map((a) => a.ref), scope: "vuln" }], warnings: [], sourceLabel: label };
}

/* ---------- DISA STIG Viewer checklists (.ckl/.cklb, also Evaluate-STIG output) ---------- */

export function fromChecklist(cl: Checklist, label: string): Batch {
  const a = emptyAsset({ ref: "h0", hostname: normHost(cl.host.name), fqdn: normHost(cl.host.fqdn), ip: str(cl.host.ip), mac: str(cl.host.mac) });
  const obs: Obs[] = [];
  for (const s of cl.stigs) for (const f of s.findings) obs.push(emptyObs({
    type: "configuration", assetRef: "h0", sourceId: `${s.stigId}|${f.ruleId || f.vulnId}`, title: f.ruleTitle || f.groupTitle, description: cap(f.findingDetails),
    severityOrig: f.severityOverride ? `${f.severity} (overridden to ${f.severityOverride})` : f.severity, severity: sevFromStig(f.severityOverride || f.severity),
    stigRule: stigBase(f.ruleId), stigVulnId: str(f.vulnId), ccis: f.ccis, statusOrig: f.status,
    open: f.status === "Open" ? true : f.status === "NotAFinding" || f.status === "Not_Applicable" ? false : null, remediation: f.fixText || null,
    raw: { stig: s.title, stigId: s.stigId, version: s.version, release: s.release, ruleVer: f.ruleVer, comments: cap(f.comments, 2000), justification: f.severityJustification },
  }));
  return { assets: [a], identities: [], obs, coverage: cl.stigs.map((s) => ({ assetRefs: ["h0"], scope: `config:${s.stigId}` })), warnings: [], sourceLabel: label };
}

/* ---------- SCAP Compliance Checker and other XCCDF 1.1/1.2 results ---------- */

const tag = (name: string) => new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>)`, "g");
const attr = (s: string, a: string) => s.match(new RegExp(`\\b${a}\\s*=\\s*"([^"]*)"`))?.[1] ?? null;
const inner = (s: string, name: string) => { const m = [...s.matchAll(tag(name))][0]; return m ? xmlDecode((m[2] ?? "").replace(/<[^>]+>/g, "").trim()) : null; };

/**
 * XCCDF results: each TestResult's target and rule-result elements. pass is closed, fail is open, notapplicable is
 * not applicable; notchecked, notselected, informational, unknown and error are unknown (never counted as passing).
 */
export function fromXccdf(xml: string, label: string): Batch {
  if (!/<(?:[\w-]+:)?TestResult\b/.test(xml)) throw new Error("No XCCDF TestResult found; export the results as XCCDF (SCC: XCCDF results file).");
  const titles = new Map<string, { title: string; fix: string | null }>();
  for (const m of xml.matchAll(tag("Rule"))) { const id = attr(m[1] ?? "", "id"); if (id) titles.set(id, { title: inner(m[2] ?? "", "title") ?? id, fix: inner(m[2] ?? "", "fixtext") }); }
  const bench = attr(xml.match(/<(?:[\w-]+:)?Benchmark\b[^>]*>/)?.[0] ?? "", "id") ?? attr(xml.match(/<(?:[\w-]+:)?benchmark\b[^>]*>/)?.[0] ?? "", "href") ?? "benchmark";
  const assets: AssetObs[] = [], obs: Obs[] = [];
  [...xml.matchAll(tag("TestResult"))].forEach((t, i) => {
    const body = t[2] ?? "", ref = `h${i}`;
    const fact = (n: string) => { const m = body.match(new RegExp(`<(?:[\\w-]+:)?fact\\b[^>]*name="urn:xccdf:fact:asset:identifier:${n}"[^>]*>([^<]*)<`)); return m ? xmlDecode((m[1] ?? "").trim()) : null; };
    const ip = fact("ipv4") ?? [...body.matchAll(tag("target-address"))].map((m) => xmlDecode((m[2] ?? "").trim())).find((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x) && x !== "127.0.0.1") ?? null;
    assets.push(emptyAsset({ ref, hostname: normHost(fact("host_name") ?? inner(body, "target")), fqdn: normHost(fact("fqdn")), ip, mac: fact("mac") }));
    const when = isoTime(attr(t[1] ?? "", "end-time") ?? attr(t[1] ?? "", "start-time"));
    for (const r of body.matchAll(tag("rule-result"))) {
      const idref = attr(r[1] ?? "", "idref") ?? "", res = (inner(r[2] ?? "", "result") ?? "").toLowerCase();
      const ccis = [...(r[2] ?? "").matchAll(/<(?:[\w-]+:)?ident\b[^>]*>(CCI-\d+)</g)].map((m) => m[1] ?? "");
      const sev = attr(r[1] ?? "", "severity");
      obs.push(emptyObs({
        type: "configuration", assetRef: ref, sourceId: `${bench}|${idref}`, title: titles.get(idref)?.title ?? idref, severityOrig: sev, severity: sev === "unknown" ? null : sevFromStig(sev) ?? (sev === "info" ? "info" : null),
        stigRule: stigBase(idref), ccis, statusOrig: res, open: res === "fail" ? true : res === "pass" || res === "notapplicable" || res === "fixed" ? false : null,
        observedAt: isoTime(attr(r[1] ?? "", "time")) ?? when, lastSeen: isoTime(attr(r[1] ?? "", "time")) ?? when, remediation: titles.get(idref)?.fix ?? null,
        raw: { benchmark: bench, idref, result: res, weight: attr(r[1] ?? "", "weight") },
      }));
    }
  });
  return { assets, identities: [], obs, coverage: assets.map((a) => ({ assetRefs: [a.ref], scope: `config:${bench}` })), warnings: [], sourceLabel: label };
}

/* ---------- SARIF 2.1.0 (static analysis, SCA and container scanners) ---------- */

type SarifRule = { id?: string; name?: string; shortDescription?: { text?: string }; fullDescription?: { text?: string }; help?: { text?: string }; properties?: Record<string, unknown> };

/** The product a SARIF run came from, for the catalog and for grouping. Unknown tools keep their own name. */
export function sarifProduct(tool: string) {
  const t = tool.toLowerCase();
  const known: [RegExp, string][] = [[/trivy/, "trivy"], [/snyk/, "snyk"], [/checkmarx|cxsast|cxone/, "checkmarx"], [/fortify/, "fortify"], [/veracode/, "veracode"], [/sonar/, "sonarqube"], [/zap|zed attack proxy/, "owasp_zap"], [/black ?duck/, "black_duck"], [/xray/, "jfrog_xray"], [/grype|anchore/, "anchore"], [/burp/, "burp"], [/codeql/, "codeql"], [/semgrep/, "semgrep"]];
  return known.find(([re]) => re.test(t))?.[1] ?? `sarif:${t.replace(/[^a-z0-9]+/g, "-")}`;
}

/**
 * SARIF results as vulnerability observations on an application asset (the repository, or the run's root).
 * Severity comes from the rule's numeric "security-severity" property when present; otherwise from the result
 * level, which describes urgency rather than security severity, so those are marked medium confidence.
 */
export function fromSarif(json: string, label: string): { product: string; batch: Batch }[] {
  let doc: { runs?: unknown[]; version?: string };
  try { doc = JSON.parse(json); } catch { throw new Error("That file is not valid JSON."); }
  if (!Array.isArray(doc.runs)) throw new Error("No SARIF runs found (expecting SARIF 2.1.0).");
  return (doc.runs as Record<string, unknown>[]).map((run, ri) => {
    const tool = String(dig(run.tool, "driver", "name") ?? "Unknown tool"), product = sarifProduct(tool);
    const rules = (dig(run.tool, "driver", "rules") ?? []) as SarifRule[]; // as before the change: the SARIF file's rules are read as given
    const repo = str(dig(run.versionControlProvenance, 0, "repositoryUri")) ?? str(dig(run.originalUriBaseIds, "SRCROOT", "uri")) ?? `${label} (${tool})`;
    const app = emptyAsset({ ref: `app${ri}`, kind: "application", appId: repo.toLowerCase() });
    const warnings: string[] = [];
    // A result's kind says whether it is a finding at all: "pass" and "notApplicable" record checks that found nothing
    // (ZAP, Checkov and similar tools list them), so they are not vulnerabilities.
    const all: Record<string, unknown>[] = Array.isArray(run.results) ? run.results : [];
    const results = all.filter((r) => r.kind !== "pass" && r.kind !== "notApplicable");
    if (results.length < all.length) warnings.push(`${tool}: ${all.length - results.length} passing or not-applicable result(s) skipped.`);
    const obs: Obs[] = results.map((r: Record<string, unknown>) => {
      const rule: SarifRule = (typeof r.ruleIndex === "number" ? rules[r.ruleIndex] : undefined) ?? rules.find((x) => x.id === r.ruleId) ?? {};
      const ruleId = String(r.ruleId ?? rule.id ?? "rule");
      const loc = dig(r.locations, 0, "physicalLocation"), uri = str(dig(dig(loc, "artifactLocation"), "uri")), line = num(dig(dig(loc, "region"), "startLine"));
      const secSev = num(rule.properties?.["security-severity"] ?? dig(r.properties, "security-severity"));
      const level = String(r.level ?? dig((rule as Record<string, unknown>).defaultConfiguration, "level") ?? "warning");
      const levelSev: Severity = ({ error: "high", warning: "medium", note: "low", none: "info" } as Record<string, Severity>)[level] ?? "medium";
      const tags = ((rule.properties?.tags ?? []) as string[]).map(String);
      const cwes = [...new Set(tags.flatMap((t) => t.match(/cwe[-/](\d+)/i)?.[1] ? [`CWE-${t.match(/cwe[-/](\d+)/i)![1]}`] : []))];
      const fp = r.partialFingerprints ? Object.values(r.partialFingerprints as Record<string, string>)[0] : null;
      return emptyObs({
        type: "vulnerability", assetRef: app.ref, sourceId: `${ruleId}|${fp ?? `${uri ?? ""}:${line ?? ""}`}`, sourceRef: uri ? `${uri}${line ? `#L${line}` : ""}` : null,
        title: cap(rule.shortDescription?.text ?? rule.name ?? ruleId, 300), description: cap(dig(r.message, "text") ?? rule.fullDescription?.text ?? ""),
        severityOrig: secSev != null ? `security-severity ${secSev}` : `level ${level}`, severity: secSev != null ? sevFromCvss(secSev) : levelSev, confidence: secSev != null ? "high" : "medium",
        cves: cves(`${ruleId} ${rule.shortDescription?.text ?? ""}`), cwes, open: r.baselineState === "absent" ? false : true, statusOrig: textOrNull(r.baselineState),
        remediation: cap(rule.help?.text ?? "", 2000) || null, raw: { tool, ruleId, level, file: uri, line, kind: r.kind ?? null },
      });
    });
    if (!obs.length) warnings.push(`${tool}: no results.`);
    return { product, batch: { assets: [app], identities: [], obs, coverage: [{ assetRefs: [app.ref], scope: "vuln" }], warnings, sourceLabel: `${label} (${tool})` } };
  });
}

/* ---------- Nmap XML (authorized discovery): assets and open services, no findings ---------- */

export function fromNmap(xml: string, label: string): Batch {
  if (!/<nmaprun\b/.test(xml)) throw new Error("Not Nmap XML output (expecting <nmaprun>, from nmap -oX).");
  const assets: AssetObs[] = [];
  [...xml.matchAll(/<host\b[^>]*>([\s\S]*?)<\/host>/g)].forEach((m, i) => {
    const h = m[1] ?? "";
    if (/<status\b[^>]*state="down"/.test(h)) return;
    const addr = (t: string) => h.match(new RegExp(`<address\\b[^>]*addr="([^"]+)"[^>]*addrtype="${t}"`))?.[1] ?? h.match(new RegExp(`<address\\b[^>]*addrtype="${t}"[^>]*addr="([^"]+)"`))?.[1] ?? null;
    const name = h.match(/<hostname\b[^>]*name="([^"]+)"/)?.[1] ?? null;
    const os = h.match(/<osmatch\b[^>]*name="([^"]+)"/)?.[1] ?? null;
    const ports = [...h.matchAll(/<port\b[^>]*protocol="(\w+)"[^>]*portid="(\d+)"[^>]*>([\s\S]*?)<\/port>/g)].filter((p) => /<state\b[^>]*state="open"/.test(p[3] ?? ""))
      .map((p) => ({ port: Number(p[2]), protocol: p[1] ?? "", service: (p[3] ?? "").match(/<service\b[^>]*name="([^"]+)"/)?.[1] ?? null, product: (p[3] ?? "").match(/<service\b[^>]*product="([^"]+)"/)?.[1] ?? null }));
    assets.push({ ...emptyAsset({ ref: `h${i}`, hostname: name && !name.includes(".") ? normHost(name) : name ? normHost(name.split(".")[0]) : null, fqdn: name?.includes(".") ? normHost(name) : null, ip: addr("ipv4") ?? addr("ipv6"), mac: addr("mac"), os: os ? xmlDecode(os) : null }), ports } as AssetObs);
  });
  return { assets, identities: [], obs: [], coverage: [], warnings: assets.length ? [] : ["No hosts that were up."], sourceLabel: label };
}

/* ---------- Suricata EVE JSON alerts (also Security Onion / Malcolm exports of EVE) ---------- */

/** Suricata alert severity: 1 is most severe. */
export const sevFromSuricata = (n: number | null): Severity | null => (n == null ? null : n <= 1 ? "high" : n === 2 ? "medium" : n === 3 ? "low" : "info");
const privateIp = (ip: string | null) => !!ip && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fd|fc)/i.test(ip);

/** EVE alerts, one observation per signature, source and destination in the file (with a count), so floods stay readable. */
export function fromSuricata(text: string, label: string): Batch {
  const groups = new Map<string, { o: Obs; n: number }>();
  const assets = new Map<string, AssetObs>();
  let bad = 0, lines = 0, events = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    lines++;
    let e: Record<string, unknown>;
    try { e = JSON.parse(line); } catch { bad++; continue; }
    if (e && typeof e === "object" && typeof e.event_type === "string") events++;
    if (e?.event_type !== "alert" || !e.alert) continue;
    const src = str(e.src_ip), dst = str(e.dest_ip), sid = `${dig(e.alert, "gid") ?? 1}:${dig(e.alert, "signature_id")}`;
    // The affected asset: the internal end of the flow when only one end is internal; otherwise the destination.
    const assetIp = privateIp(dst) || !privateIp(src) ? dst : src;
    if (assetIp && !assets.has(assetIp)) assets.set(assetIp, emptyAsset({ ref: assetIp, ip: assetIp }));
    const key = `${sid}|${src}|${dst}`, t = isoTime(e.timestamp);
    const g = groups.get(key);
    if (g) { g.n++; if (t && (!g.o.lastSeen || t > g.o.lastSeen)) g.o.lastSeen = t; if (t && (!g.o.firstSeen || t < g.o.firstSeen)) g.o.firstSeen = t; continue; }
    groups.set(key, { n: 1, o: emptyObs({
      type: "alert", assetRef: assetIp, sourceId: key, title: cap(dig(e.alert, "signature") ?? `SID ${sid}`, 300), description: `${dig(e.alert, "category") ?? ""} ${src}:${e.src_port ?? ""} → ${dst}:${e.dest_port ?? ""} (${e.proto ?? ""})`.trim(),
      severityOrig: dig(e.alert, "severity") != null ? `Suricata ${dig(e.alert, "severity")}` : null, severity: sevFromSuricata(num(dig(e.alert, "severity"))), detectedAt: t, firstSeen: t, lastSeen: t,
      confidence: assetIp === dst && privateIp(src) && privateIp(dst) ? "medium" : "high", open: null, statusOrig: textOrNull(dig(e.alert, "action")),
      raw: { sid, rev: dig(e.alert, "rev"), category: dig(e.alert, "category"), action: dig(e.alert, "action"), src_ip: src, dest_ip: dst, src_port: e.src_port, dest_port: e.dest_port, proto: e.proto, app_proto: e.app_proto ?? null, flow_id: e.flow_id ?? null },
    }) });
  }
  if (!lines) throw new Error("The file is empty.");
  if (!events) throw new Error("No line in the file is an EVE event (a JSON object with event_type), so it is not a Suricata EVE log.");
  const obs = [...groups.values()].map(({ o, n }) => ({ ...o, raw: { ...o.raw, occurrences: n } }));
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings: bad ? [`${bad} line(s) were not JSON and were skipped.`] : obs.length ? [] : ["No alert events (event_type \"alert\") in the file."], sourceLabel: label };
}

/* ---------- Tenable Security Center analysis API (vulndetails) ---------- */

/** One page of POST /rest/analysis vulndetails results. Field names per the Tenable.sc API documentation. */
export function fromTenableSc(results: Record<string, unknown>[], label: string, fullPull: boolean): Batch {
  const assets = new Map<string, AssetObs>(), obs: Obs[] = [];
  for (const r of results) {
    const ref = String(r.hostUUID || `${dig(r.repository, "id") ?? ""}|${r.ip ?? ""}|${r.dnsName ?? ""}`);
    if (!assets.has(ref)) assets.set(ref, emptyAsset({ ref, agentId: str(r.hostUUID), fqdn: normHost(str(r.dnsName)), netbios: normHost(String(r.netbiosName ?? "").split("\\").pop()), ip: str(r.ip), mac: str(r.macAddress), os: str(r.operatingSystem) }));
    const sevId = num(dig(r.severity, "id") ?? r.severity);
    obs.push(emptyObs({
      type: "vulnerability", assetRef: ref, provenance: "api", sourceId: `${r.pluginID}|${r.port}|${r.protocol}`, pluginId: str(r.pluginID), port: num(r.port), protocol: str(r.protocol)?.toLowerCase() ?? null,
      title: String(r.pluginName ?? r.name ?? `Plugin ${r.pluginID}`), description: cap(r.synopsis ?? r.description), severityOrig: textOrNull(dig(r.severity, "name")) ?? str(r.severity), severity: sevFromTenable(sevId),
      cvss: num(r.cvssV3BaseScore), cvssVersion: num(r.cvssV3BaseScore) != null ? "3.x" : null, cves: cves(r.cve), exploit: r.exploitAvailable == null || r.exploitAvailable === "" ? null : String(r.exploitAvailable).toLowerCase() === "yes",
      firstSeen: isoTime(r.firstSeen), lastSeen: isoTime(r.lastSeen), observedAt: isoTime(r.lastSeen), open: true, remediation: str(r.solution),
      raw: { repository: dig(r.repository, "name") ?? null, vprScore: r.vprScore ?? null, stigSeverity: r.stigSeverity ?? null, family: dig(r.family, "name") ?? null, acceptRisk: r.acceptRisk ?? null, recastRisk: r.recastRisk ?? null, uuid: r.uuid ?? null },
    }));
  }
  const refs = [...assets.keys()];
  return { assets: [...assets.values()], identities: [], obs, coverage: fullPull ? [{ assetRefs: refs, scope: "vuln" }] : [], warnings: [], sourceLabel: label };
}

/* ---------- Microsoft Defender for Endpoint API (alerts, machines, machine vulnerabilities) ---------- */

/** GET /api/machines records as assets. Field names per the Defender for Endpoint API documentation. */
export const defenderMachineAsset = (m: Record<string, unknown>): AssetObs => emptyAsset({
  ref: `mde:${m.id}`, agentId: str(m.id), fqdn: normHost(str(m.computerDnsName)), hostname: normHost(String(m.computerDnsName ?? "").split(".")[0]), ip: str(m.lastIpAddress),
  mac: str(dig(asArray(m.ipAddresses).find((x) => dig(x, "macAddress")), "macAddress")), os: [m.osPlatform, m.version].filter(Boolean).join(" ") || null,
});

export function fromDefenderAlerts(alerts: Record<string, unknown>[], machines: Record<string, unknown>[], label: string): Batch {
  const assets = new Map(machines.map((m) => [`mde:${m.id}`, defenderMachineAsset(m)]));
  const ids = new Map<string, { ref: string; account: string; domain: string | null; upn: string | null }>();
  const obs = alerts.map((a) => {
    let assetRef: string | null = null;
    if (a.machineId) { assetRef = `mde:${a.machineId}`; if (!assets.has(assetRef)) assets.set(assetRef, emptyAsset({ ref: assetRef, agentId: str(a.machineId), fqdn: normHost(str(a.computerDnsName)), hostname: normHost(String(a.computerDnsName ?? "").split(".")[0]) })); }
    const u = a.relatedUser && typeof a.relatedUser === "object" ? a.relatedUser as Record<string, string> : null;
    let identityRef: string | null = null;
    if (u?.userName) { identityRef = `${u.domainName ?? ""}\\${u.userName}`.toLowerCase(); ids.set(identityRef, { ref: identityRef, account: u.userName, domain: u.domainName ?? null, upn: null }); }
    const st = String(a.status ?? "");
    return emptyObs({
      type: "alert", assetRef, identityRef, provenance: "api", sourceId: String(a.id), title: cap(a.title ?? "Defender alert", 300), description: cap(a.description),
      severityOrig: str(a.severity), severity: sevFromDefender(str(a.severity)), detectedAt: isoTime(a.alertCreationTime), firstSeen: isoTime(a.firstEventTime), lastSeen: isoTime(a.lastEventTime ?? a.lastUpdateTime),
      observedAt: isoTime(a.lastUpdateTime), statusOrig: str(a.status), open: st === "New" || st === "InProgress" ? true : st === "Resolved" ? false : null,
      raw: { incidentId: a.incidentId ?? null, category: a.category ?? null, detectionSource: a.detectionSource ?? null, classification: a.classification ?? null, determination: a.determination ?? null, assignedTo: a.assignedTo ?? null, mitreTechniques: a.mitreTechniques ?? null, threatName: a.threatName ?? null },
    });
  });
  return { assets: [...assets.values()], identities: [...ids.values()], obs, coverage: [], warnings: [], sourceLabel: label };
}

/** GET /api/vulnerabilities/machinesVulnerabilities records: one CVE on one machine. */
export function fromDefenderVulns(rows: Record<string, unknown>[], machines: Record<string, unknown>[], label: string, fullPull: boolean): Batch {
  const assets = new Map(machines.map((m) => [`mde:${m.id}`, defenderMachineAsset(m)]));
  const obs = rows.map((v) => {
    const ref = `mde:${v.machineId}`;
    if (!assets.has(ref)) assets.set(ref, emptyAsset({ ref, agentId: str(v.machineId) }));
    return emptyObs({
      type: "vulnerability", assetRef: ref, provenance: "api", sourceId: String(v.id), title: `${v.cveId ?? "Vulnerability"} in ${[v.productVendor, v.productName, v.productVersion].filter(Boolean).join(" ")}`.trim(),
      severityOrig: str(v.severity), severity: ({ critical: "critical", high: "high", medium: "medium", low: "low" } as Record<string, Severity>)[String(v.severity ?? "").toLowerCase()] ?? null,
      cves: cves(v.cveId), open: true, remediation: v.fixingKbId ? `Install ${v.fixingKbId}` : null, raw: { productName: v.productName ?? null, productVendor: v.productVendor ?? null, productVersion: v.productVersion ?? null, fixingKbId: v.fixingKbId ?? null },
    });
  });
  return { assets: [...assets.values()], identities: [], obs, coverage: fullPull ? [{ assetRefs: [...assets.keys()], scope: "vuln" }] : [], warnings: [], sourceLabel: label };
}

/* ---------- analyst entries (forensics, malware analysis, narrative reports) ---------- */

export function fromAnalyst(x: { type: "vulnerability" | "configuration" | "alert" | "incident"; title: string; description: string; severity: Severity | null; host: string | null; ip: string | null; cves: string; tool: string; reference: string | null; narrative: boolean }, label: string): Batch {
  const assets = x.host || x.ip ? [emptyAsset({ ref: "h0", hostname: normHost(x.host?.split(".")[0]), fqdn: x.host?.includes(".") ? normHost(x.host) : null, ip: x.ip })] : [];
  const o = emptyObs({
    type: x.type, assetRef: assets.length ? "h0" : null, provenance: "analyst", sourceId: `analyst|${Date.now()}|${x.title.slice(0, 40)}`, sourceRef: x.reference,
    title: x.title, description: x.description, severityOrig: x.severity, severity: x.severity, cves: cves(x.cves), open: true, confidence: x.narrative ? "low" : "medium",
    reviewNeeded: x.narrative, detectedAt: new Date().toISOString(), raw: { tool: x.tool, narrative: x.narrative },
  });
  return { assets, identities: [], obs: [o], coverage: [], warnings: x.narrative ? ["Extracted from a narrative report: marked for review."] : [], sourceLabel: label };
}
