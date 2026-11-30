// Tanium endpoints, Comply compliance findings and Comply vulnerability findings through Tanium Gateway (GraphQL).
// Pure. Built from Tanium's Gateway User Guide (help.tanium.com, Cloud and On Prem): POST
// /plugin/products/gateway/graphql with the API token in the "session" header; Relay pagination (first, after;
// pageInfo { hasNextPage endCursor }); endpoint fields id, computerID, name, ipAddress, serialNumber, domainName,
// os { name platform }; with Tanium Comply installed, compliance { complianceFindings { category excepted firstFoundDate id
// lastScanDate profile rule ruleId standard standardVersion state } cveFindings { cveId cvssScoreV3 severityV3 excepted
// firstFound lastFound isCisaKev cisaDueDate detectedProducts summary ... } }. The guide's examples show finding
// categories Fail, Error and Health Check, and severities such as High and Unscored; other values are kept for review.
// Not run against a live instance.

import { emptyObs, emptyAsset, normHost, isIp, stigBase, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const s = (v: unknown) => (v == null || v === "" || v === "[no results]" || /^TSE-Error/.test(String(v)) ? null : String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const day = (v: unknown) => { const t = s(v); if (!t) return null; const d = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00Z` : t); return Number.isNaN(d) ? null : new Date(d).toISOString(); };
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? "")).filter(Boolean) : []);

const CVE_FIELDS = "cveId cvssScoreV3 severityV3 excepted firstFound absoluteFirstFoundDate lastFound isCisaKev cisaDueDate cisaRequiredAction detectedProducts scanType summary";
const COMPLY_FIELDS = "category excepted firstFoundDate id lastScanDate profile profileVersion rule ruleId standard standardVersion state";

/** The endpoints query, with Comply's fields only when Comply is installed (Gateway hides them otherwise). */
export function taniumQuery(opts: { compliance: boolean; cves: boolean }): string {
  const comply = opts.compliance || opts.cves ? ` compliance {${opts.compliance ? ` complianceFindings { ${COMPLY_FIELDS} }` : ""}${opts.cves ? ` cveFindings { ${CVE_FIELDS} }` : ""} }` : "";
  return `query rampEndpoints($first: Int, $after: Cursor) {
  endpoints(first: $first, after: $after) {
    edges { node { id computerID name ipAddress serialNumber domainName os { name platform }${comply} } }
    pageInfo { hasNextPage endCursor }
  }
}`;
}

/** One page of the endpoints connection; GraphQL errors are raised. */
export function taniumPage(d: unknown): { nodes: Record<string, any>[]; hasNext: boolean; endCursor: string | null } {
  const o = d as any;
  if (Array.isArray(o?.errors) && o.errors.length) throw new Error(`Tanium Gateway: ${String(o.errors[0]?.message ?? "GraphQL error").slice(0, 300)}`);
  const c = o?.data?.endpoints ?? o?.endpoints;
  if (!c || !Array.isArray(c.edges)) throw new Error("Expecting a Tanium Gateway endpoints response ({ \"data\": { \"endpoints\": { \"edges\": [...] } } }).");
  return { nodes: c.edges.map((e: any) => e?.node).filter((n: unknown) => !!n && typeof n === "object"), hasNext: c.pageInfo?.hasNextPage === true, endCursor: s(c.pageInfo?.endCursor) };
}

const SEV: Record<string, Severity> = { critical: "critical", high: "high", medium: "medium", low: "low", none: "info" };

/**
 * Endpoints are assets. A compliance finding is a configuration record: Fail is open, Error (the rule couldn't be
 * evaluated) and anything excepted in Tanium are kept for review, Health Check entries are counted, not recorded. A CVE
 * finding is a vulnerability: open, or kept for review when excepted in Tanium. Tanium reports findings, not passes, so
 * no coverage is claimed: a finding that stops appearing is never marked not detected from this source.
 */
export function fromTanium(nodes: Record<string, any>[], label: string): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let health = 0, errors = 0, excepted = 0, unscored = 0, kev = 0;
  const odd = new Set<string>();
  for (const n of nodes) {
    const id = s(n.id) ?? s(n.computerID); if (!id) continue;
    const ref = `tanium:${id}`, name = normHost(s(n.name)), dom = normHost(s(n.domainName));
    const fq = name?.includes(".") ? name : name && dom && dom !== "(none)" ? `${name}.${dom}` : null;
    const ip = s(n.ipAddress);
    assets.push(emptyAsset({ ref, hostname: name?.split(".")[0] ?? null, fqdn: fq, ip: ip && isIp(ip) ? ip : null, agentId: s(n.computerID) ?? id, os: s(n.os?.name) }));
    const where = [s(n.name), s(n.os?.name)].filter(Boolean).join(", ");
    for (const f of Array.isArray(n.compliance?.complianceFindings) ? n.compliance.complianceFindings : []) {
      const cat = s(f?.category), rule = s(f?.ruleId), fid = s(f?.id) ?? rule;
      if (!fid) continue;
      if (cat === "Health Check") { health++; continue; }
      const ex = f.excepted === true; if (ex) excepted++;
      const open = ex ? null : cat === "Fail" ? true : null;
      if (cat === "Error") errors++; else if (cat !== "Fail") odd.add(`category ${cat ?? "(none)"}`);
      const bench = [s(f.standard), s(f.standardVersion)].filter(Boolean).join(" ");
      obs.push(emptyObs({
        type: "configuration", assetRef: ref, sourceId: `${id}|${fid}`, sourceRef: rule, title: (s(f.rule) ?? rule ?? "Compliance rule").slice(0, 300),
        description: [where ? `Endpoint: ${where}.` : "", bench ? `Standard: ${bench}${s(f.profile) ? `, profile ${f.profile}` : ""}.` : "", `Tanium Comply ${cat ?? "result"}${ex ? ", excepted in Tanium" : ""}.`].filter(Boolean).join(" "),
        severityOrig: null, severity: open ? "medium" : null, stigRule: stigBase(rule), statusOrig: [cat, s(f.state), ex ? "excepted" : null].filter(Boolean).join(", "),
        open, reviewNeeded: open === null, firstSeen: day(f.firstFoundDate), lastSeen: day(f.lastScanDate), observedAt: day(f.lastScanDate), provenance: "api",
        raw: { endpoint_id: id, computer_id: s(n.computerID), standard: s(f.standard), standard_version: s(f.standardVersion), profile: s(f.profile), profile_version: s(f.profileVersion), rule_id: rule, category: cat, state: s(f.state), excepted: ex },
      }));
    }
    for (const v of Array.isArray(n.compliance?.cveFindings) ? n.compliance.cveFindings : []) {
      const cve = s(v?.cveId)?.toUpperCase(); if (!cve || !/^CVE-\d{4}-\d{4,}$/.test(cve)) continue;
      const ex = v.excepted === true; if (ex) excepted++;
      const sevOrig = s(v.severityV3), score = num(v.cvssScoreV3);
      let sev: Severity | null = SEV[(sevOrig ?? "").toLowerCase()] ?? null;
      if (!sev) { sev = sevFromCvss(score); if (sevOrig && !sev) { if (/^unscored$/i.test(sevOrig)) unscored++; else odd.add(`severity ${sevOrig}`); } }
      if (v.isCisaKev === true) kev++;
      const prods = list(v.detectedProducts);
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${id}|${cve}`, title: `${cve}${prods.length ? ` in ${prods.slice(0, 3).join(", ")}${prods.length > 3 ? " and others" : ""}` : ""}`.slice(0, 300),
        description: [where ? `Endpoint: ${where}.` : "", s(v.summary) ?? "", v.isCisaKev === true ? `In CISA's Known Exploited Vulnerabilities catalog${s(v.cisaDueDate) ? `, due ${v.cisaDueDate}` : ""}.` : "", ex ? "Excepted in Tanium." : ""].filter(Boolean).join(" ").slice(0, 4000),
        severityOrig: sevOrig, severity: sev, cvss: score, cvssVersion: score != null ? "3" : null, cves: [cve], exploit: v.isCisaKev === true ? true : null,
        remediation: s(v.cisaRequiredAction), statusOrig: ex ? "excepted" : "detected", open: ex ? null : true, reviewNeeded: ex,
        firstSeen: day(v.absoluteFirstFoundDate) ?? day(v.firstFound), lastSeen: day(v.lastFound), observedAt: day(v.lastFound), provenance: "api",
        raw: { endpoint_id: id, computer_id: s(n.computerID), scan_type: s(v.scanType), detected_products: prods, cisa_kev: v.isCisaKev === true, cisa_due: s(v.cisaDueDate) },
      }));
    }
  }
  if (errors) warn.push(`${errors} compliance rule(s) that Tanium couldn't evaluate (Error), kept for review.`);
  if (excepted) warn.push(`${excepted} finding(s) excepted in Tanium, kept for review rather than treated as closed.`);
  if (health) warn.push(`${health} Comply health check result(s) counted, not recorded as findings.`);
  if (unscored) warn.push(`${unscored} CVE(s) Tanium reports as Unscored, left without a severity.`);
  if (kev) warn.push(`${kev} CVE finding(s) in CISA's Known Exploited Vulnerabilities catalog.`);
  if (odd.size) warn.push(`Values not in Tanium's examples, kept for review: ${[...odd].slice(0, 8).join("; ")}.`);
  if (obs.some((o) => o.type === "configuration" && o.open)) warn.push("Severity of a failed compliance rule is RAMP's reading (medium): Tanium Gateway gives none.");
  warn.push("Tanium reports findings, not passing results, so nothing is marked not detected from this source.");
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
