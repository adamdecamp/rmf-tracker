// Qualys VM / VMDR host detections. Pure. Built from the Qualys API (VM and PA) User Guide, version 10.41.1:
// Host List Detection (/api/2.0/fo/asset/host/vm/detection/?action=list): HOST_LIST_VM_DETECTION_OUTPUT / RESPONSE /
// HOST_LIST / HOST (ID, IP, DNS, DNS_DATA/FQDN, NETBIOS, OS, LAST_SCAN_DATETIME) / DETECTION_LIST / DETECTION (QID,
// TYPE Confirmed / Potential / Info, SEVERITY 1-5, PORT, PROTOCOL, SSL, RESULTS, STATUS New / Active / Re-Opened /
// Fixed, FIRST_FOUND_DATETIME, LAST_FOUND_DATETIME, LAST_FIXED_DATETIME, IS_IGNORED, IS_DISABLED); a WARNING with a
// URL for the next batch when truncation_limit is reached; and the KnowledgeBase (/api/2.0/fo/knowledge_base/vuln/
// ?action=list&ids=...): VULN (QID, TITLE, SEVERITY_LEVEL, CVE_LIST/CVE/ID, CVSS/BASE, CVSS_V3/BASE, DIAGNOSIS,
// SOLUTION). Not run against a live subscription.

import { parseXml, kid, kids, textOf, type XNode } from "./xml-core.ts";
import { emptyObs, emptyAsset, normHost, sevFromCvss, type Batch, type Obs, type AssetObs, type Severity } from "./integ-core.ts";

const iso = (v: string) => { if (!v) return null; const t = Date.parse(v.replace(/\s+/g, "")); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const cap = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
const stripHtml = (v: string) => v.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** Qualys severity levels 1 to 5, read as informational, low, medium, high and critical (RAMP's reading) when no CVSS score is known. */
const SEV: Severity[] = ["info", "low", "medium", "high", "critical"];

/** One page of host detections and, when the list was truncated, the URL of the next batch. */
export function qualysDetections(xml: string): { hosts: XNode[]; next: string | null } {
  const root = parseXml(xml);
  if (root.name !== "HOST_LIST_VM_DETECTION_OUTPUT") {
    const msg = textOf(kid(kid(root, "RESPONSE"), "TEXT"));
    throw new Error(msg ? `Qualys: ${msg.slice(0, 300)}` : "Expecting a Qualys Host List Detection output (HOST_LIST_VM_DETECTION_OUTPUT).");
  }
  const resp = kid(root, "RESPONSE");
  return { hosts: kids(kid(resp, "HOST_LIST"), "HOST"), next: textOf(kid(resp, "WARNING"), "URL") || null };
}

export type QualysKb = { title: string; severity: number | null; cves: string[]; cvss3: number | null; cvss2: number | null; diagnosis: string; solution: string };
export function qualysKnowledgeBase(xml: string): Map<string, QualysKb> {
  const root = parseXml(xml), out = new Map<string, QualysKb>();
  if (root.name !== "KNOWLEDGE_BASE_VULN_LIST_OUTPUT") throw new Error("Expecting a Qualys KnowledgeBase output (KNOWLEDGE_BASE_VULN_LIST_OUTPUT).");
  for (const v of kids(kid(kid(root, "RESPONSE"), "VULN_LIST"), "VULN")) {
    const n = (x: string) => { const f = Number(x); return Number.isFinite(f) && f > 0 ? f : null; };
    out.set(textOf(v, "QID"), { title: textOf(v, "TITLE"), severity: n(textOf(v, "SEVERITY_LEVEL")), cves: kids(kid(v, "CVE_LIST"), "CVE").map((c) => textOf(c, "ID").toUpperCase()).filter((c) => /^CVE-\d{4}-\d{4,}$/.test(c)),
      cvss3: n(textOf(kid(v, "CVSS_V3"), "BASE")), cvss2: n(textOf(kid(v, "CVSS"), "BASE")), diagnosis: stripHtml(textOf(v, "DIAGNOSIS")), solution: stripHtml(textOf(v, "SOLUTION")) });
  }
  return out;
}

/**
 * Hosts and their detections. Information-gathered (Info) detections are left out: they are facts about the host,
 * not weaknesses. New, Active and Re-Opened are open, Fixed closed; a detection Qualys marks ignored or disabled is kept
 * for review. Severity is from the CVSS score (v3, else v2) when the KnowledgeBase gives one, else Qualys' level.
 */
export function fromQualys(hosts: XNode[], kb: Map<string, QualysKb>, label: string): Batch {
  const assets: AssetObs[] = [], obs: Obs[] = [], warn: string[] = [];
  let info = 0, noKb = 0;
  for (const h of hosts) {
    const id = textOf(h, "ID"); if (!id) continue;
    const ref = `qualys:${id}`, dns = kid(h, "DNS_DATA");
    const fqdn = normHost(textOf(dns, "FQDN") || textOf(h, "DNS") || null);
    assets.push(emptyAsset({ ref, ip: textOf(h, "IP") || null, fqdn: fqdn?.includes(".") ? fqdn : null, hostname: normHost(textOf(dns, "HOSTNAME") || fqdn?.split(".")[0] || null), netbios: textOf(h, "NETBIOS") || null, os: textOf(h, "OS") || null }));
    for (const d of kids(kid(h, "DETECTION_LIST"), "DETECTION")) {
      const qid = textOf(d, "QID"), type = textOf(d, "TYPE");
      if (!qid) continue;
      if (type === "Info") { info++; continue; }
      const k = kb.get(qid); if (!k) noKb++;
      const level = Number(textOf(d, "SEVERITY")) || k?.severity || null, score = k?.cvss3 ?? k?.cvss2 ?? null;
      const port = Number(textOf(d, "PORT")) || null, proto = textOf(d, "PROTOCOL").toLowerCase() || null, status = textOf(d, "STATUS");
      const flagged = textOf(d, "IS_IGNORED") === "1" || textOf(d, "IS_DISABLED") === "1";
      obs.push(emptyObs({
        type: "vulnerability", assetRef: ref, sourceId: `${id}|${qid}|${port ?? 0}|${proto ?? ""}|${textOf(d, "SSL")}`, title: cap(k?.title || `QID ${qid}`, 300),
        description: cap([k?.diagnosis, textOf(d, "RESULTS") ? `Results: ${textOf(d, "RESULTS")}` : "", type === "Potential" ? "Qualys reports this as potential (not confirmed)." : ""].filter(Boolean).join("\n\n"), 4000),
        severityOrig: level ? `Qualys level ${level}${type ? ` (${type})` : ""}` : null, severity: score != null ? sevFromCvss(score) : level ? (SEV[Math.min(5, Math.max(1, level)) - 1] ?? null) : null,
        cvss: score, cvssVersion: k?.cvss3 ? "3" : k?.cvss2 ? "2" : null, cves: k?.cves ?? [], pluginId: qid, port, protocol: proto, remediation: k?.solution || null,
        detectedAt: iso(textOf(d, "FIRST_FOUND_DATETIME")), firstSeen: iso(textOf(d, "FIRST_FOUND_DATETIME")), lastSeen: iso(textOf(d, "LAST_FOUND_DATETIME")), observedAt: iso(textOf(d, "LAST_PROCESSED_DATETIME")) ?? iso(textOf(d, "LAST_TEST_DATETIME")),
        statusOrig: [status, flagged ? (textOf(d, "IS_IGNORED") === "1" ? "ignored in Qualys" : "disabled in Qualys") : ""].filter(Boolean).join(", ") || null,
        open: status === "Fixed" ? false : /^(New|Active|Re-Opened)$/.test(status) ? true : null, reviewNeeded: flagged, confidence: type === "Potential" ? "medium" : "high",
        raw: { host_id: Number(id), qid: Number(qid), type, level, last_fixed: iso(textOf(d, "LAST_FIXED_DATETIME")), unique_vuln_id: textOf(d, "UNIQUE_VULN_ID") || null },
      }));
    }
  }
  if (info) warn.push(`${info} information-gathered detection(s) were left out (facts about the host, not weaknesses).`);
  if (noKb) warn.push(`${noKb} detection(s) without KnowledgeBase details: titled by QID, severity from Qualys' level.`);
  if (obs.length) warn.push("Severity is from the CVSS score; without one, Qualys' levels 1 to 5 read as informational, low, medium, high and critical (RAMP's reading).");
  return { assets, identities: [], obs, coverage: [], warnings: warn, sourceLabel: label };
}
