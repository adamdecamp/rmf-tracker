// More file formats for the integration layer. Pure. Each is an openly documented format; none was verified with a
// product's own output, only with sanitized hand-written files shaped per the format's documentation.
//
//  - Zeek notice.log, in Zeek's JSON (one object per line) or tab-separated (#fields header) log format.
//  - AWS Security Finding Format (ASFF), as returned by Security Hub GetFindings ({"Findings": [...]}) or a list of
//    findings: Security Hub controls, GuardDuty, Inspector, Config and other integrated products.
//  - OWASP ZAP traditional JSON report ({"site": [{"@name", "alerts": [...]}]}).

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
export function asffProduct(f: Record<string, any>) {
  const name = `${f.ProductName ?? ""} ${f.ProductFields?.["aws/securityhub/ProductName"] ?? ""} ${f.ProductArn ?? ""}`;
  return ASFF_PRODUCTS.find(([re]) => re.test(name))?.[1] ?? "aws_security_hub";
}

/** NIST SP 800-53 Rev. 5 controls named in a finding's related requirements, such as "NIST.800-53.r5 AC-4(21)". */
export function asffControls(reqs: unknown): string[] {
  if (!Array.isArray(reqs)) return [];
  const out = new Set<string>();
  for (const r of reqs) { const m = /^NIST\.800-53\.r5\s+([A-Z]{2})-(\d{1,2})(\((\d{1,2})\))?$/.exec(String(r).trim()); if (m) out.add(`${m[1].toLowerCase()}-${Number(m[2])}${m[4] ? `.${Number(m[4])}` : ""}`); }
  return [...out];
}

function asffType(f: Record<string, any>): RecordType {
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
  const list = Array.isArray(doc) ? doc : Array.isArray((doc as any)?.Findings) ? (doc as any).Findings : (doc as any)?.SchemaVersion ? [doc] : null;
  if (!list) throw new Error("No ASFF findings: expecting the GetFindings response ({\"Findings\": [...]}), a list of findings, or one finding.");
  const by = new Map<string, { assets: Map<string, AssetObs>; obs: Obs[]; warn: string[] }>();
  let skipped = 0;
  for (const f of list as Record<string, any>[]) {
    if (!f || typeof f !== "object" || !f.Id || !f.Title) { skipped++; continue; }
    const product = asffProduct(f);
    const b = by.get(product) ?? { assets: new Map<string, AssetObs>(), obs: [] as Obs[], warn: [] as string[] }; by.set(product, b);
    const res = Array.isArray(f.Resources) ? f.Resources[0] : null;
    const rid = s(res?.Id), ec2 = res?.Details?.AwsEc2Instance;
    if (rid && !b.assets.has(rid)) b.assets.set(rid, emptyAsset({ ref: rid, kind: /Ec2Instance/i.test(res?.Type ?? "") ? "host" : "cloud", cloudId: rid,
      ip: Array.isArray(ec2?.IpV4Addresses) ? s(ec2.IpV4Addresses[0]) : null, hostname: normHost(ec2?.PrivateDnsName?.split(".")[0] ?? null), fqdn: normHost(ec2?.PrivateDnsName ?? null) }));
    const vulns: Record<string, any>[] = Array.isArray(f.Vulnerabilities) ? f.Vulnerabilities : [];
    const cves = [...new Set(vulns.map((v) => String(v.Id ?? "")).filter((x) => /^CVE-\d{4}-\d{4,}$/.test(x)))];
    const cvss = vulns.flatMap((v) => (Array.isArray(v.Cvss) ? v.Cvss : [])).map((c: any) => ({ score: Number(c.BaseScore), version: s(c.Version) })).filter((c) => Number.isFinite(c.score)).sort((a, z) => z.score - a.score)[0] ?? null;
    const label0 = s(f.Severity?.Label)?.toUpperCase() ?? null;
    const sev = (label0 ? ASFF_SEV[label0] : undefined) ?? (cvss ? sevFromCvss(cvss.score) : null);
    const comp = s(f.Compliance?.Status)?.toUpperCase() ?? null, state = s(f.RecordState)?.toUpperCase() ?? null;
    const open = state === "ARCHIVED" ? false : comp === "PASSED" ? false : state === "ACTIVE" ? true : null;
    const rec = f.Remediation?.Recommendation;
    b.obs.push(emptyObs({
      type: asffType(f), assetRef: rid, sourceId: String(f.Id), sourceRef: s(f.Id), title: cap(String(f.Title), 300), description: cap(String(f.Description ?? ""), 4000),
      severityOrig: label0 ? `ASFF ${label0}${f.Severity?.Original ? ` (${f.Severity.Original})` : ""}` : null, severity: sev,
      cvss: cvss?.score ?? null, cvssVersion: cvss?.version ?? null, cves, controls: asffControls(f.Compliance?.RelatedRequirements),
      firstSeen: iso(f.FirstObservedAt) ?? iso(f.CreatedAt), lastSeen: iso(f.LastObservedAt) ?? iso(f.UpdatedAt), detectedAt: iso(f.CreatedAt), observedAt: iso(f.UpdatedAt),
      statusOrig: [state, comp && `compliance ${comp}`, f.Workflow?.Status && `workflow ${f.Workflow.Status}`].filter(Boolean).join(", ") || null, open,
      remediation: rec ? cap([rec.Text, rec.Url].filter(Boolean).join(" "), 2000) : null, confidence: rid ? "high" : "low", reviewNeeded: !rid,
      raw: { productArn: f.ProductArn ?? null, generatorId: f.GeneratorId ?? null, account: f.AwsAccountId ?? null, region: res?.Region ?? f.Region ?? null, resourceType: res?.Type ?? null, types: f.Types ?? [],
        securityControlId: f.Compliance?.SecurityControlId ?? null, workflow: f.Workflow?.Status ?? null },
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
  let doc: any;
  try { doc = JSON.parse(json); } catch { throw new Error("That file is not valid JSON."); }
  const sites: any[] = Array.isArray(doc?.site) ? doc.site : doc?.site ? [doc.site] : [];
  if (!sites.length) throw new Error("No \"site\" list: expecting ZAP's traditional JSON report.");
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  const gen = iso(doc["@generated"]) ?? (typeof doc["@generated"] === "string" && !Number.isNaN(Date.parse(doc["@generated"].replace(/^\w{3}, /, ""))) ? new Date(Date.parse(doc["@generated"].replace(/^\w{3}, /, ""))).toISOString() : null);
  let fp = 0;
  sites.forEach((site, i) => {
    const name = s(site?.["@name"]) ?? `site ${i + 1}`, ref = `site${i}`;
    assets.push(emptyAsset({ ref, kind: "application", appId: name.toLowerCase(), hostname: normHost(site?.["@host"] ?? null) }));
    for (const a of (Array.isArray(site?.alerts) ? site.alerts : []) as Record<string, any>[]) {
      const conf = Number(a.confidence);
      if (conf === 0) { fp++; continue; } // marked a false positive in ZAP
      const risk = Number(a.riskcode), inst: any[] = Array.isArray(a.instances) ? a.instances : [];
      const cwe = Number(a.cweid);
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${a.alertRef ?? a.pluginid}|${name}`, pluginId: s(a.pluginid), title: cap(String(a.alert ?? a.name ?? `ZAP alert ${a.pluginid}`), 300),
        description: cap([stripHtml(a.desc), inst.length ? `Affected: ${inst.slice(0, 5).map((x) => `${x.method ?? ""} ${x.uri ?? ""}${x.param ? ` (${x.param})` : ""}`.trim()).join("; ")}${inst.length > 5 ? ` and ${inst.length - 5} more` : ""}` : ""].filter(Boolean).join(" "), 4000),
        severityOrig: s(a.riskdesc) ?? (Number.isInteger(risk) ? `ZAP risk ${risk}` : null), severity: Number.isInteger(risk) && risk >= 0 && risk <= 3 ? ZAP_RISK[risk] : null,
        cwes: cwe > 0 ? [`CWE-${cwe}`] : [], remediation: stripHtml(a.solution) || null, firstSeen: gen, lastSeen: gen, detectedAt: gen, open: true,
        confidence: conf >= 3 ? "high" : conf === 2 ? "medium" : "low",
        raw: { site: name, wasc: s(a.wascid), zapConfidence: ZAP_CONF[conf] ?? null, count: Number(a.count) || inst.length, references: stripHtml(a.reference).slice(0, 1000), instances: inst.slice(0, 20).map((x) => ({ uri: x.uri, method: x.method, param: x.param })) },
      }));
    }
  });
  if (fp) warn.push(`${fp} alert(s) marked false positive in ZAP were skipped.`);
  // No coverage: what a ZAP scan checks depends on its policy, so an alert missing from a later report is not taken as gone.
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
