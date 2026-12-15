// What format, and which version of it, an imported file is: recorded on the import run so the source record's
// format version is preserved beside what was parsed from it. Read from the content, not trusted from the file name.
// Pure; looks at the first part of the file only.

const HEAD = 256 * 1024;

export function detectFormat(name: string, data: Buffer): string {
  if (data.length >= 4 && data.readUInt32LE(0) === 0x04034b50) return "ZIP archive";
  const t = data.subarray(0, HEAD).toString("utf8").replace(/^﻿/, "");
  const s = t.trimStart();
  const attr = (re: RegExp) => t.match(re)?.[1] ?? null;
  // Before XML: a syslog line starts with "<PRI>", and may carry a timestamp and host before CEF: or LEEF:.
  if (/^(?:<\d{1,3}>)?(?:(?:CEF|LEEF):\d|[^<{[\n][^\n]*?\b(?:CEF|LEEF):\d)/m.test(t)) {
    const v = [...new Set([...t.matchAll(/(CEF:\d+|LEEF:\d(?:\.\d)?)/g)].map((m) => m[1]))].sort();
    return `${v.join(", ")} event log`;
  }
  if (s.startsWith("<") || s.startsWith("<?xml")) {
    if (/<NessusClientData_v2\b/.test(t)) return "Nessus v2 (.nessus)";
    if (/<CHECKLIST\b/.test(t)) return "STIG Viewer checklist (CKL)";
    const x = attr(/xmlns(?::\w+)?="http:\/\/checklists\.nist\.gov\/xccdf\/(1\.[12])"/);
    if (x) return `XCCDF ${x}${/<(?:\w+:)?TestResult\b/.test(t) ? " results" : ""}`;
    if (/<nmaprun\b/.test(t)) { const v = attr(/<nmaprun\b[^>]*\bversion="([^"]+)"/); return `Nmap XML${v ? ` (Nmap ${v})` : ""}`; }
    if (/<issues\b[^>]*burpVersion/.test(t)) return `Burp Suite XML (${attr(/burpVersion="([^"]+)"/)})`;
    return "XML (unrecognized)";
  }
  if (/^#fields\t/m.test(t)) return `Zeek tab-separated log${attr(/^#path\t(\S+)/m) ? ` (${attr(/^#path\t(\S+)/m)})` : ""}`;
  if (s.startsWith("{") || s.startsWith("[")) {
    let j: any = null;
    try { j = JSON.parse(data.toString("utf8").replace(/^﻿/, "")); } catch { /* JSON lines, or larger than read */ }
    if (j && !Array.isArray(j)) {
      if (Array.isArray(j.runs) && j.version) return `SARIF ${j.version}`;
      if (j.type === "bundle" && Array.isArray(j.objects)) return `STIX ${j.objects.find((o: any) => o?.spec_version)?.spec_version ?? "2.x"} bundle`;
      if (j.bomFormat === "CycloneDX") return `CycloneDX ${j.specVersion ?? ""}`.trim();
      if (typeof j.spdxVersion === "string") return j.spdxVersion;
      if (Array.isArray(j.Findings)) return `AWS Security Finding Format ${j.Findings[0]?.SchemaVersion ?? ""}`.trim();
      if (j.SchemaVersion && j.ProductArn) return `AWS Security Finding Format ${j.SchemaVersion}`;
      if (j["@programName"] === "ZAP" || (Array.isArray(j.site) && j["@version"])) return `OWASP ZAP JSON report ${j["@version"] ?? ""}`.trim();
      if (j.target_data && Array.isArray(j.stigs)) return "STIG Viewer checklist (CKLB)";
      if (j.MetaData?.Tool === "ScubaGoggles") return `ScubaGoggles results ${j.MetaData?.ToolVersion ?? ""}`.trim();
      if (j.MetaData?.Tool === "ScubaGear" || (j.Results && j.MetaData?.ReportUUID)) return `ScubaGear results ${j.MetaData?.ToolVersion ?? ""}`.trim();
      if (j.pkt_gen || (j.rule && /^\d+:\d+:\d+$/.test(String(j.rule)))) return "Snort alert_json";
      if (Array.isArray(j.value)) return "JSON API response (value list)";
      if (j.response?.results) return "Tenable.sc analysis response";
      return "JSON (unrecognized)";
    }
    if (Array.isArray(j)) return j[0]?.SchemaVersion ? `AWS Security Finding Format ${j[0].SchemaVersion}` : "JSON array";
    const first = s.split(/\r?\n/, 1)[0] ?? "";
    try { const o = JSON.parse(first); if (o?.event_type) return "Suricata EVE JSON lines"; if (o?.pkt_gen || (o?.rule && /^\d+:\d+:\d+$/.test(String(o.rule)))) return "Snort alert_json"; if (o?.note || o?.["id.orig_h"]) return "Zeek JSON log"; return "JSON lines"; } catch { /* fall through */ }
  }
  if (/\.(csv|tsv)$/i.test(name) || /^[^\n]*,[^\n]*\n/.test(t)) return "CSV";
  return "Unrecognized";
}
