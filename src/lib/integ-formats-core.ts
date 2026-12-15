// More file formats for the integration layer. Pure. Each is an openly documented format; none was verified with a
// product's own output, only with sanitized hand-written files shaped per the format's documentation.
//
//  - Zeek notice.log, in Zeek's JSON (one object per line) or tab-separated (#fields header) log format.
//  - AWS Security Finding Format (ASFF), as returned by Security Hub GetFindings ({"Findings": [...]}) or a list of
//    findings: Security Hub controls, GuardDuty, Inspector, Config and other integrated products.
//  - OWASP ZAP traditional JSON report ({"site": [{"@name", "alerts": [...]}]}).

import { asRecord, dig, isObjectLike, asArray } from "./guards-core.ts";
import { emptyObs, emptyAsset, normHost, isIp, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity, type RecordType } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" || v === "-" || v === "(empty)" ? null : String(v));
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const privateIp = (ip: string | null) => !!ip && (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(ip) || /^(fc|fd|fe80)/i.test(ip));
const epoch = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null; };
const iso = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const stripHtml = (v: unknown) => String(v ?? "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
type G = { o: Obs; n: number };
const group = (m: Map<string, G>, key: string, t: string | null, make: () => Obs) => {
  const g = m.get(key);
  if (g) { g.n++; if (t && (!g.o.lastSeen || t > g.o.lastSeen)) g.o.lastSeen = t; if (t && (!g.o.firstSeen || t < g.o.firstSeen)) g.o.firstSeen = t; return; }
  m.set(key, { o: make(), n: 1 });
};
const counted = (m: Map<string, G>) => [...m.values()].map(({ o, n }) => ({ ...o, raw: { ...o.raw, occurrences: n } }));

/* ---------- Zeek notice.log ---------- */

/** Zeek log lines as records: JSON lines, or the tab-separated format with its #separator and #fields headers. */
export function zeekRecords(text: string): { rows: Record<string, string | null>[]; bad: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const rows: Record<string, string | null>[] = []; let bad = 0;
  if (lines[0]?.trim().startsWith("{")) {
    for (const l of lines) { try { const j = JSON.parse(l) as Record<string, unknown>; rows.push(Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : s(v)]))); } catch { bad++; } }
    return { rows, bad };
  }
  let sep = "\t", fields: string[] = [];
  for (const l of lines) {
    if (l.startsWith("#separator")) { const v = l.slice(10).trim(); sep = /^\\x[0-9a-f]{2}$/i.test(v) ? String.fromCharCode(parseInt(v.slice(2), 16)) : v || "\t"; continue; }
    if (l.startsWith("#fields")) { fields = l.split(sep).slice(1); continue; }
    if (l.startsWith("#")) continue;
    if (!fields.length) { bad++; continue; }
    const cells = l.split(sep);
    if (cells.length !== fields.length) { bad++; continue; }
    rows.push(Object.fromEntries(fields.map((f, i) => [f, s(cells[i])])));
  }
  return { rows, bad };
}

/** Zeek notices as alerts, one per notice type, source and destination, with occurrence counts. Zeek gives no severity. */
export function fromZeekNotice(text: string, label: string): Batch {
  const { rows, bad } = zeekRecords(text);
  if (!rows.length) throw new Error(bad ? `No line could be read as a Zeek log record (${bad} skipped). Expecting notice.log in Zeek's JSON or tab-separated format.` : "The file has no Zeek log records.");
  const notices = rows.filter((r) => r.note);
  if (!notices.length) throw new Error("No record has a \"note\" field, so this is not a Zeek notice.log.");
  const groups = new Map<string, G>(), assets = new Map<string, AssetObs>();
  for (const r of notices) {
    const src = r.src ?? r["id.orig_h"] ?? null, dst = r.dst ?? r["id.resp_h"] ?? null;
    const ip = dst && (privateIp(dst) || !privateIp(src)) ? dst : src;
    if (ip && !assets.has(ip)) assets.set(ip, emptyAsset({ ref: ip, ip: isIp(ip) ? ip : null }));
    const t = epoch(r.ts), port = Number(r.p ?? r["id.resp_p"]) || null;
    group(groups, `${r.note}|${src ?? ""}|${dst ?? ""}`, t, () => emptyObs({
      type: "alert", assetRef: ip, sourceId: `${r.note}|${src ?? ""}|${dst ?? ""}`, title: cap(`${r.note}${r.msg ? `: ${r.msg}` : ""}`, 300),
      description: cap([r.msg, r.sub, src || dst ? `${src ?? "?"} → ${dst ?? "?"}${port ? `:${port}` : ""}` : ""].filter(Boolean).join(" · "), 2000),
      severityOrig: null, severity: null, port, protocol: r.proto ? r.proto.toLowerCase() : null, detectedAt: t, firstSeen: t, lastSeen: t, observedAt: t,
      statusOrig: r.actions ?? null, open: null, confidence: ip ? "medium" : "low", reviewNeeded: !ip,
      raw: { note: r.note, uid: r.uid ?? null, src: src ?? null, dst: dst ?? null, port, actions: r.actions ?? null, peer: r.peer_descr ?? null },
    }));
  }
  const warn = [bad ? `${bad} line(s) could not be read and were skipped.` : "", rows.length > notices.length ? `${rows.length - notices.length} record(s) without a note were skipped.` : "",
    "Zeek notices carry no severity; set it per finding where it matters."].filter(Boolean);
  return { assets: [...assets.values()], identities: [], obs: counted(groups), coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- AWS Security Finding Format ---------- */

const ASFF_SEV: Record<string, Severity> = { INFORMATIONAL: "info", LOW: "low", MEDIUM: "medium", HIGH: "high", CRITICAL: "critical" };
const ASFF_PRODUCTS: [RegExp, string][] = [[/guardduty/i, "aws_guardduty"], [/inspector/i, "aws_inspector"], [/\bconfig\b/i, "aws_config"]];

/** The catalog product a finding came from: GuardDuty, Inspector or Config by name, otherwise Security Hub. */
export function asffProduct(f: Record<string, unknown>) {
  const name = `${f.ProductName ?? ""} ${dig(f.ProductFields, "aws/securityhub/ProductName") ?? ""} ${f.ProductArn ?? ""}`;
  return ASFF_PRODUCTS.find(([re]) => re.test(name))?.[1] ?? "aws_security_hub";
}

/** NIST SP 800-53 Rev. 5 controls named in a finding's related requirements, such as "NIST.800-53.r5 AC-4(21)". */
export function asffControls(reqs: unknown): string[] {
  if (!Array.isArray(reqs)) return [];
  const out = new Set<string>();
  for (const r of reqs) { const m = /^NIST\.800-53\.r5\s+([A-Z]{2})-(\d{1,2})(\((\d{1,2})\))?$/.exec(String(r).trim()); if (m) out.add(`${(m[1] ?? "").toLowerCase()}-${Number(m[2])}${m[4] ? `.${Number(m[4])}` : ""}`); }
  return [...out];
}

function asffType(f: Record<string, unknown>): RecordType {
  if (Array.isArray(f.Vulnerabilities) && f.Vulnerabilities.length) return "vulnerability";
  const types: string[] = Array.isArray(f.Types) ? f.Types.map(String) : [];
  if (f.Compliance || types.some((t) => /^Software and Configuration Checks\/(Industry and Regulatory Standards|AWS Security Best Practices)/i.test(t))) return "configuration";
  if (types.some((t) => /Vulnerabilities\/CVE/i.test(t))) return "vulnerability";
  return "alert";
}

/**
 * ASFF findings, one batch per product. A finding is open while its RecordState is ACTIVE and, for a control check,
 * its compliance status is not PASSED; ARCHIVED or PASSED is recorded as not open, as the source reported it. The
 * workflow status (NEW, NOTIFIED, RESOLVED, SUPPRESSED) is a person's decision in Security Hub and is kept, not used.
 */
export function fromAsff(json: string, label: string): { product: string; batch: Batch }[] {
  let doc: unknown;
  try { doc = JSON.parse(json); } catch { throw new Error("That file is not valid JSON."); }
  const list = Array.isArray(doc) ? doc : Array.isArray(dig(doc, "Findings")) ? dig(doc, "Findings") : dig(doc, "SchemaVersion") ? [doc] : null;
  if (!list) throw new Error("No ASFF findings: expecting the GetFindings response ({\"Findings\": [...]}), a list of findings, or one finding.");
  const by = new Map<string, { assets: Map<string, AssetObs>; obs: Obs[]; warn: string[] }>();
  let skipped = 0;
  for (const f of list as Record<string, unknown>[]) {
    if (!f || typeof f !== "object" || !f.Id || !f.Title) { skipped++; continue; }
    const product = asffProduct(f);
    const b = by.get(product) ?? { assets: new Map<string, AssetObs>(), obs: [] as Obs[], warn: [] as string[] }; by.set(product, b);
    const res = Array.isArray(f.Resources) ? f.Resources[0] : null;
    const rid = s(res?.Id), ec2 = res?.Details?.AwsEc2Instance;
    if (rid && !b.assets.has(rid)) b.assets.set(rid, emptyAsset({ ref: rid, kind: /Ec2Instance/i.test(res?.Type ?? "") ? "host" : "cloud", cloudId: rid,
      ip: Array.isArray(ec2?.IpV4Addresses) ? s(ec2.IpV4Addresses[0]) : null, hostname: normHost(ec2?.PrivateDnsName?.split(".")[0] ?? null), fqdn: normHost(ec2?.PrivateDnsName ?? null) }));
    const vulns: Record<string, unknown>[] = Array.isArray(f.Vulnerabilities) ? f.Vulnerabilities : [];
    const cves = [...new Set(vulns.map((v) => String(v.Id ?? "")).filter((x) => /^CVE-\d{4}-\d{4,}$/.test(x)))];
    const cvss = vulns.flatMap((v) => (Array.isArray(v.Cvss) ? v.Cvss : [])).map((c: unknown) => ({ score: Number(dig(c, "BaseScore")), version: s(dig(c, "Version")) })).filter((c) => Number.isFinite(c.score)).sort((a, z) => z.score - a.score)[0] ?? null;
    const label0 = s(dig(f.Severity, "Label"))?.toUpperCase() ?? null;
    const sev = (label0 ? ASFF_SEV[label0] : undefined) ?? (cvss ? sevFromCvss(cvss.score) : null);
    const comp = s(dig(f.Compliance, "Status"))?.toUpperCase() ?? null, state = s(f.RecordState)?.toUpperCase() ?? null;
    const open = state === "ARCHIVED" ? false : comp === "PASSED" ? false : state === "ACTIVE" ? true : null;
    const rec = dig(f.Remediation, "Recommendation");
    b.obs.push(emptyObs({
      type: asffType(f), assetRef: rid, sourceId: String(f.Id), sourceRef: s(f.Id), title: cap(String(f.Title), 300), description: cap(String(f.Description ?? ""), 4000),
      severityOrig: label0 ? `ASFF ${label0}${dig(f.Severity, "Original") ? ` (${dig(f.Severity, "Original")})` : ""}` : null, severity: sev,
      cvss: cvss?.score ?? null, cvssVersion: cvss?.version ?? null, cves, controls: asffControls(dig(f.Compliance, "RelatedRequirements")),
      firstSeen: iso(f.FirstObservedAt) ?? iso(f.CreatedAt), lastSeen: iso(f.LastObservedAt) ?? iso(f.UpdatedAt), detectedAt: iso(f.CreatedAt), observedAt: iso(f.UpdatedAt),
      statusOrig: [state, comp && `compliance ${comp}`, dig(f.Workflow, "Status") && `workflow ${dig(f.Workflow, "Status")}`].filter(Boolean).join(", ") || null, open,
      remediation: rec ? cap([dig(rec, "Text"), dig(rec, "Url")].filter(Boolean).join(" "), 2000) : null, confidence: rid ? "high" : "low", reviewNeeded: !rid,
      raw: { productArn: f.ProductArn ?? null, generatorId: f.GeneratorId ?? null, account: f.AwsAccountId ?? null, region: res?.Region ?? f.Region ?? null, resourceType: res?.Type ?? null, types: f.Types ?? [],
        securityControlId: dig(f.Compliance, "SecurityControlId") ?? null, workflow: dig(f.Workflow, "Status") ?? null },
    }));
  }
  if (!by.size) throw new Error(`No finding could be read${skipped ? ` (${skipped} without an Id or Title)` : ""}.`);
  return [...by.entries()].map(([product, b]) => ({ product, batch: { assets: [...b.assets.values()], identities: [], obs: b.obs, coverage: [],
    warnings: skipped ? [`${skipped} finding(s) without an Id or Title were skipped.`] : [], sourceLabel: `${label} (${product})` } }));
}

/* ---------- OWASP ZAP JSON report ---------- */

const ZAP_RISK: Severity[] = ["info", "low", "medium", "high"];
const ZAP_CONF = ["false positive", "low", "medium", "high", "confirmed"];

/** ZAP alerts, one per alert and site, with the affected URLs. Risk 0 to 3 is informational to high. */
export function fromZapJson(json: string, label: string): Batch {
  let doc: unknown;
  try { doc = JSON.parse(json); } catch { throw new Error("That file is not valid JSON."); }
  const site0 = dig(doc, "site"), sites: unknown[] = Array.isArray(site0) ? site0 : site0 ? [site0] : [];
  if (!sites.length) throw new Error("No \"site\" list: expecting ZAP's traditional JSON report.");
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  const genRaw = dig(doc, "@generated");
  const gen = iso(genRaw) ?? (typeof genRaw === "string" && !Number.isNaN(Date.parse(genRaw.replace(/^\w{3}, /, ""))) ? new Date(Date.parse(genRaw.replace(/^\w{3}, /, ""))).toISOString() : null);
  let fp = 0;
  sites.forEach((site, i) => {
    const name = s(dig(site, "@name")) ?? `site ${i + 1}`, ref = `site${i}`;
    assets.push(emptyAsset({ ref, kind: "application", appId: name.toLowerCase(), hostname: normHost(s(dig(site, "@host"))) }));
    for (const a of asArray(dig(site, "alerts")) as Record<string, unknown>[]) {
      const conf = Number(a.confidence);
      if (conf === 0) { fp++; continue; } // marked a false positive in ZAP
      const risk = Number(a.riskcode), inst = asArray(a.instances);
      const cwe = Number(a.cweid);
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${a.alertRef ?? a.pluginid}|${name}`, pluginId: s(a.pluginid), title: cap(String(a.alert ?? a.name ?? `ZAP alert ${a.pluginid}`), 300),
        description: cap([stripHtml(a.desc), inst.length ? `Affected: ${inst.slice(0, 5).map((x) => `${dig(x, "method") ?? ""} ${dig(x, "uri") ?? ""}${dig(x, "param") ? ` (${dig(x, "param")})` : ""}`.trim()).join("; ")}${inst.length > 5 ? ` and ${inst.length - 5} more` : ""}` : ""].filter(Boolean).join(" "), 4000),
        severityOrig: s(a.riskdesc) ?? (Number.isInteger(risk) ? `ZAP risk ${risk}` : null), severity: Number.isInteger(risk) && risk >= 0 && risk <= 3 ? (ZAP_RISK[risk] ?? null) : null,
        cwes: cwe > 0 ? [`CWE-${cwe}`] : [], remediation: stripHtml(a.solution) || null, firstSeen: gen, lastSeen: gen, detectedAt: gen, open: true,
        confidence: conf >= 3 ? "high" : conf === 2 ? "medium" : "low",
        raw: { site: name, wasc: s(a.wascid), zapConfidence: ZAP_CONF[conf] ?? null, count: Number(a.count) || inst.length, references: stripHtml(a.reference).slice(0, 1000), instances: inst.slice(0, 20).map((x) => ({ uri: dig(x, "uri"), method: dig(x, "method"), param: dig(x, "param") })) },
      }));
    }
  });
  if (fp) warn.push(`${fp} alert(s) marked false positive in ZAP were skipped.`);
  // No coverage: what a ZAP scan checks depends on its policy, so an alert missing from a later report is not taken as gone.
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- Snort 3 alert_json ---------- */

/** JSON objects one after another (JSON lines, or objects not separated by new lines), or a JSON array of them. */
export function jsonObjects(text: string): { objects: Record<string, unknown>[]; bad: number } {
  const t = text.replace(/^﻿/, "").trim();
  if (t.startsWith("[")) { try { const j = JSON.parse(t); if (Array.isArray(j)) return { objects: j.filter((o) => isObjectLike(o) && !Array.isArray(o)), bad: 0 }; } catch { /* scanned below */ } }
  const objects: Record<string, unknown>[] = []; let bad = 0, depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === "\"") inStr = false; continue; }
    if (c === "\"") { inStr = true; continue; }
    if (c === "{") { if (depth === 0) start = i; depth++; }
    else if (c === "}" && depth > 0 && --depth === 0) { try { objects.push(JSON.parse(t.slice(start, i + 1))); } catch { bad++; } }
  }
  return { objects, bad };
}

/** Snort's documented timestamp, "MM/DD-HH:MM:SS.######", which has no year: the year is the import's, or the one before when that would be in the future. */
export function snortTime(v: unknown, now: Date): string | null {
  const m = /^(\d{2})\/(\d{2})-(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const at = (y: number) => Date.UTC(y, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Math.floor(Number((m[6] ?? "0").padEnd(6, "0")) / 1000));
  let t = at(now.getUTCFullYear());
  if (Number.isNaN(t)) return null;
  if (t > now.getTime() + 86400000) t = at(now.getUTCFullYear() - 1);
  return new Date(t).toISOString();
}

const hostPort = (ap: unknown) => { const v = s(ap); if (!v) return { ip: null, port: null }; const m = /^(.*):(\d+)$/.exec(v); return m ? { ip: (m[1] ?? "").replace(/^\[|\]$/g, ""), port: Number(m[2]) } : { ip: v, port: null }; };
/** Snort classification priority: 1 is the highest. Mapped as 1 high, 2 medium, 3 low, 4 and above informational. */
const SNORT_PRI: Severity[] = ["high", "medium", "low", "info"];

/**
 * Snort 3 alert_json events (logger alert_json, written to alert_json.txt with file = true) as alerts, one per rule,
 * source and destination with occurrence counts. Reads the documented field names only where present: the default
 * fields (timestamp, pkt_num, proto, pkt_gen, pkt_len, dir, src_ap, dst_ap, rule, action) carry no message, so add
 * msg, class and priority to the logger's fields for readable titles and a severity.
 */
export function fromSnortJson(text: string, label: string, now = new Date()): Batch {
  const { objects, bad } = jsonObjects(text);
  const events = objects.filter((o) => o.rule || o.sid || o.msg);
  if (!events.length) throw new Error(objects.length ? "No object has rule, sid or msg, so this is not Snort alert_json output." : `No JSON object could be read${bad ? ` (${bad} malformed)` : ""}. Expecting Snort 3 alert_json output.`);
  const groups = new Map<string, G>(), assets = new Map<string, AssetObs>();
  let noYear = 0, noPri = 0;
  for (const e of events) {
    const src = hostPort(e.src_ap), dst = hostPort(e.dst_ap);
    const sip = s(e.src_addr) ?? src.ip, dip = s(e.dst_addr) ?? dst.ip, dport = Number(e.dst_port ?? dst.port) || null;
    const rule = s(e.rule) ?? (e.sid ? `${e.gid ?? 1}:${e.sid}:${e.rev ?? 0}` : null);
    const ip = dip && (privateIp(dip) || !privateIp(sip)) ? dip : sip;
    if (ip && !assets.has(ip)) assets.set(ip, emptyAsset({ ref: ip, ip: isIp(ip) ? ip : null }));
    const t = snortTime(e.timestamp, now); if (e.timestamp && t) noYear++;
    const pri = Number(e.priority); const sev = Number.isInteger(pri) && pri >= 1 ? (SNORT_PRI[Math.min(pri, 4) - 1] ?? null) : null; if (!sev) noPri++;
    const key = `${rule ?? s(e.msg)}|${sip ?? ""}|${dip ?? ""}`;
    group(groups, key, t, () => emptyObs({
      type: "alert", assetRef: ip, sourceId: key, title: cap(s(e.msg) ?? `Snort rule ${rule ?? "?"}`, 300),
      description: cap([s(e.class), rule ? `rule ${rule}` : "", sip || dip ? `${sip ?? "?"} → ${dip ?? "?"}${dport ? `:${dport}` : ""}` : "", s(e.action) ? `action ${e.action}` : "", s(e.service) ? `service ${e.service}` : ""].filter(Boolean).join(" · "), 2000),
      severityOrig: Number.isInteger(pri) ? `priority ${pri}` : null, severity: sev, port: dport, protocol: s(e.proto)?.toLowerCase() ?? null,
      detectedAt: t, firstSeen: t, lastSeen: t, observedAt: t, statusOrig: s(e.action), open: null, confidence: ip ? "medium" : "low", reviewNeeded: !ip,
      raw: { rule, gid: e.gid ?? null, sid: e.sid ?? null, rev: e.rev ?? null, class: e.class ?? null, action: e.action ?? null, dir: e.dir ?? null, pkt_gen: e.pkt_gen ?? null, src: sip, dst: dip, timestamp: e.timestamp ?? null },
    }));
  }
  const warn = [bad ? `${bad} object(s) could not be read and were skipped.` : "", objects.length > events.length ? `${objects.length - events.length} object(s) without rule, sid or msg were skipped.` : "",
    noYear ? `Snort's timestamp has no year: ${now.getUTCFullYear()} (or the year before, for dates after today) was assumed.` : "",
    noPri ? `${noPri} event(s) had no priority, so no severity (add priority to alert_json's fields).` : "Severity is from the rule's priority: 1 high, 2 medium, 3 low, 4 or more informational."].filter(Boolean);
  return { assets: [...assets.values()], identities: [], obs: counted(groups), coverage: [], warnings: warn, sourceLabel: label };
}

/* ---------- CISA ScubaGear results ---------- */

const SCUBA_OPEN: Record<string, boolean | null> = { fail: true, warning: true, pass: false };

/**
 * ScubaGear's and ScubaGoggles' ScubaResults JSON (the same layout; ScubaGoggles, for Google Workspace, says so in
 * MetaData.Tool and adds result values such as "No events found", "Error" and "Omitted", kept for review): MetaData
 * (tenant, tool version, time), and Results keyed by product, each a list of
 * groups whose Controls carry "Control ID", "Requirement", "Result" and "Criticality". Shaped from the sample results
 * file CISA publishes in the ScubaGear repository (ToolVersion 2.0.0). One configuration finding per control on the
 * tenant: Fail and Warning open, Pass closed; N/A is skipped; anything else is kept for review. ScubaGear gives no
 * severity: Shall reads as high and Should as medium.
 */
export function fromScubaResults(text: string, label: string): Batch {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text.replace(/^﻿/, "")); } catch { throw new Error("The file is not valid JSON."); }
  if (!j || typeof j !== "object" || !j.Results || typeof j.Results !== "object") throw new Error("No Results section, so this is not a ScubaGear or ScubaGoggles ScubaResults file.");
  const md = asRecord(j.MetaData), goggles = md.Tool === "ScubaGoggles" || /google workspace/i.test(String(md.ProductSuite ?? ""));
  const tenant = s(md.DomainName) ?? s(md.TenantId) ?? s(md.DisplayName) ?? (goggles ? "Google Workspace" : "Microsoft 365 tenant");
  const t = iso(md.TimestampZulu);
  const asset = emptyAsset({ ref: `${goggles ? "gws" : "m365"}:${tenant}`, kind: "cloud", cloudId: s(md.TenantId), fqdn: s(md.DomainName) ? normHost(s(md.DomainName)) : null, hostname: s(md.DisplayName) });
  const obs: Obs[] = []; let na = 0, odd = 0;
  for (const [product, groups] of Object.entries(j.Results as Record<string, unknown>)) {
    for (const g of Array.isArray(groups) ? groups as Record<string, unknown>[] : []) {
      for (const c of Array.isArray(g?.Controls) ? g.Controls as Record<string, unknown>[] : []) {
        const id = s(c["Control ID"]); if (!id) continue;
        const result = s(c.Result) ?? "", r = result.toLowerCase();
        if (r === "n/a") { na++; continue; }
        const open = r in SCUBA_OPEN ? (SCUBA_OPEN[r] ?? null) : null; if (open === null) odd++;
        const crit = s(c.Criticality) ?? "";
        const sev: Severity | null = open === false ? "info" : /^shall/i.test(crit) ? "high" : /^should/i.test(crit) ? "medium" : null;
        obs.push(emptyObs({
          type: "configuration", assetRef: asset.ref, sourceId: id, title: cap(`${id}: ${stripHtml(c.Requirement)}`, 300),
          description: cap([stripHtml(c.Details), g?.GroupName ? `${product} · ${g.GroupName}` : product, crit ? `criticality ${crit}` : ""].filter(Boolean).join(" · "), 2000),
          severityOrig: crit || null, severity: sev, sourceRef: s(g?.GroupReferenceURL), detectedAt: t, firstSeen: t, lastSeen: t, observedAt: t,
          statusOrig: result || null, open, confidence: "high", reviewNeeded: open === null,
          raw: { product, group: g?.GroupName ?? null, control: id, result, criticality: crit || null, omitted: c.OmittedEvaluationResult ?? null, incorrect: c.IncorrectResult ?? null, tool: md.Tool ?? null, toolVersion: md.ToolVersion ?? null, report: md.ReportUUID ?? null },
        }));
      }
    }
  }
  if (!obs.length) throw new Error(na ? `Every control is N/A (${na}); nothing to import.` : "No controls with a Control ID were found under Results.");
  const warn = [na ? `${na} control(s) marked N/A were skipped.` : "", odd ? `${odd} control(s) had a result other than Pass, Fail, Warning or N/A and are marked for review.` : "",
    "ScubaGear gives no severity: Shall controls read as high and Should controls as medium; passing ones as informational.",
    !goggles && md.ToolVersion && md.ToolVersion !== "2.0.0" ? `Read with the layout of ScubaGear 2.0.0's sample; this file is from ${md.ToolVersion}.` : ""].filter(Boolean);
  return { assets: [asset], identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
