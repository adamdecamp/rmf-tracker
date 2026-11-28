// Synthetic .nessus (NessusClientData_v2) scans for tests and demos. Plugin IDs and names are fictional.

export type FVuln = { id: number; sev: 0 | 1 | 2 | 3 | 4; name: string; port?: number; cves?: string[]; iava?: string; stig?: string; exploit?: boolean; output?: string; compliance?: boolean };
export type FHost = { name: string; ip: string; fqdn?: string; os?: string; credentialed?: boolean | "legacy-yes" | "legacy-no"; end?: Date; vulns: FVuln[] };

export const VULNS: FVuln[] = [
  { id: 990001, sev: 4, name: "TEST Browser < 120.0 Multiple Vulnerabilities", port: 0, cves: ["CVE-2026-0001", "CVE-2026-0002"], iava: "2026-A-0001", exploit: true, output: "Installed version : 118.0\nFixed version : 120.0" },
  { id: 990002, sev: 3, name: "TEST SMB Signing not required", port: 445 },
  { id: 990003, sev: 2, name: "TEST TLS Version 1.0 Protocol Detection", port: 443, stig: "II" },
  { id: 990004, sev: 1, name: "TEST ICMP Timestamp Request Remote Date Disclosure", port: 0 },
  { id: 990005, sev: 2, name: "TEST Weak SSH Algorithms", port: 22, stig: "I" },
  { id: 19506, sev: 0, name: "Nessus Scan Information", output: "Credentialed checks : yes" },
  { id: 990006, sev: 3, name: "TEST Compliance check", compliance: true },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ctime = (d: Date) => d.toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, "$1 $3 $2 $5 $4");

function item(v: FVuln, cred: FHost["credentialed"]) {
  const out = v.id === 19506 && typeof cred === "string" ? (cred === "legacy-yes" ? "Credentialed checks : yes" : "Credentialed checks : no") : v.output;
  return `<ReportItem port="${v.port ?? 0}" svc_name="general" protocol="tcp" severity="${v.sev}" pluginID="${v.id}" pluginName="${esc(v.name)}" pluginFamily="${v.compliance ? "Policy Compliance" : "General"}">
<description>${esc(v.name)} description &amp; detail.</description><synopsis>The remote host is affected by ${esc(v.name)}.</synopsis>
<solution>Upgrade &lt;product&gt; to the latest version.</solution><risk_factor>High</risk_factor><cvss3_base_score>${v.sev * 2}.5</cvss3_base_score>
${(v.cves ?? []).map((c) => `<cve>${c}</cve>`).join("")}${v.iava ? `<iava>${v.iava}</iava>` : ""}${v.stig ? `<stig_severity>${v.stig}</stig_severity>` : ""}
<exploit_available>${v.exploit ? "true" : "false"}</exploit_available>${v.compliance ? "<compliance>true</compliance>" : ""}${out ? `<plugin_output>${esc(out)}</plugin_output>` : ""}
</ReportItem>`;
}

export function makeNessus(hosts: FHost[], name = "TEST Weekly Credentialed Scan") {
  return `<?xml version="1.0" ?>
<NessusClientData_v2>
<Policy><policyName>TEST ACAS Policy</policyName><Preferences></Preferences></Policy>
<Report name="${esc(name)}" xmlns:cm="http://www.nessus.org/cm">
${hosts.map((h) => {
  const end = h.end ?? new Date();
  const legacy = typeof h.credentialed === "string";
  return `<ReportHost name="${h.ip}"><HostProperties>
<tag name="HOST_END">${ctime(end)}</tag>${legacy ? "" : `<tag name="HOST_END_TIMESTAMP">${Math.floor(end.getTime() / 1000)}</tag>`}
${legacy ? "" : `<tag name="Credentialed_Scan">${h.credentialed === false ? "false" : "true"}</tag>`}
<tag name="host-ip">${h.ip}</tag>${h.fqdn ? `<tag name="host-fqdn">${h.fqdn}</tag>` : ""}<tag name="operating-system">${esc(h.os ?? "Microsoft Windows Server 2022")}</tag>
<tag name="HOST_START">${ctime(new Date(end.getTime() - 3600_000))}</tag>
</HostProperties>
${h.vulns.map((v) => item(v, h.credentialed)).join("\n")}
</ReportHost>`;
}).join("\n")}
</Report>
</NessusClientData_v2>`;
}
