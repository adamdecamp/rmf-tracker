// Synthetic STIG checklists for tests and demos. Rules are fictional; CCIs are real DISA CCIs.
import zlib from "node:zlib";

type Rule = { v: string; sev: "high" | "medium" | "low"; title: string; ccis: string[]; status: string; details?: string; override?: string };

export const RULES: Rule[] = [
  { v: "V-900001", sev: "high", title: "The server must use FIPS-validated cryptography.", ccis: ["CCI-002450"], status: "Open", details: "FIPS mode disabled in registry." },
  { v: "V-900002", sev: "medium", title: "Security configuration settings must be applied.", ccis: ["CCI-000366"], status: "Open", details: "3 settings out of baseline." },
  { v: "V-900003", sev: "medium", title: "Accounts must be disabled after 35 days of inactivity.", ccis: ["CCI-000795"], status: "NotAFinding" },
  { v: "V-900004", sev: "low", title: "Audit records must contain the source of the event.", ccis: ["CCI-000133"], status: "Not_Applicable" },
  { v: "V-900005", sev: "medium", title: "Data at rest must be encrypted.", ccis: ["CCI-001199"], status: "Not_Reviewed" },
  { v: "V-900006", sev: "low", title: "Account management must be automated.", ccis: ["CCI-000015"], status: "Open", override: "medium" },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sd = (k: string, v: string) => `<STIG_DATA><VULN_ATTRIBUTE>${k}</VULN_ATTRIBUTE><ATTRIBUTE_DATA>${esc(v)}</ATTRIBUTE_DATA></STIG_DATA>`;

export function makeCkl(host: string, rules = RULES, stigId = "TEST_Windows_Server_STIG") {
  const vulns = rules.map((r, i) => `<VULN>${sd("Vuln_Num", r.v)}${sd("Severity", r.sev)}${sd("Group_Title", "SRG-OS-" + i)}${sd("Rule_ID", `SV-${r.v.slice(2)}r1_rule`)}${sd("Rule_Ver", `TEST-00-${String(i).padStart(6, "0")}`)}${sd("Rule_Title", r.title)}${sd("Fix_Text", "Configure the setting per vendor guidance & policy.")}${r.ccis.map((c) => sd("CCI_REF", c)).join("")}<STATUS>${r.status}</STATUS><FINDING_DETAILS>${esc(r.details ?? "")}</FINDING_DETAILS><COMMENTS></COMMENTS><SEVERITY_OVERRIDE>${r.override ?? ""}</SEVERITY_OVERRIDE><SEVERITY_JUSTIFICATION>${r.override ? "Compensating control absent" : ""}</SEVERITY_JUSTIFICATION></VULN>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!--DISA STIG Viewer :: 2.18-->
<CHECKLIST><ASSET><ROLE>Member Server</ROLE><ASSET_TYPE>Computing</ASSET_TYPE><HOST_NAME>${host}</HOST_NAME><HOST_IP>10.0.0.${host.length}</HOST_IP><HOST_MAC></HOST_MAC><HOST_FQDN>${host}.example.test</HOST_FQDN><TECH_AREA></TECH_AREA><TARGET_KEY>1</TARGET_KEY><WEB_OR_DATABASE>false</WEB_OR_DATABASE><WEB_DB_SITE></WEB_DB_SITE><WEB_DB_INSTANCE></WEB_DB_INSTANCE></ASSET>
<STIGS><iSTIG><STIG_INFO><SI_DATA><SID_NAME>version</SID_NAME><SID_DATA>2</SID_DATA></SI_DATA><SI_DATA><SID_NAME>stigid</SID_NAME><SID_DATA>${stigId}</SID_DATA></SI_DATA><SI_DATA><SID_NAME>releaseinfo</SID_NAME><SID_DATA>Release: 3 Benchmark Date: 01 Oct 2026</SID_DATA></SI_DATA><SI_DATA><SID_NAME>title</SID_NAME><SID_DATA>TEST Windows Server Security Technical Implementation Guide</SID_DATA></SI_DATA></STIG_INFO>${vulns}</iSTIG></STIGS></CHECKLIST>`;
}

export function makeCklb(host: string, rules = RULES) {
  const st: Record<string, string> = { Open: "open", NotAFinding: "not_a_finding", Not_Applicable: "not_applicable", Not_Reviewed: "not_reviewed" };
  return JSON.stringify({
    title: host, id: "00000000-0000-0000-0000-000000000001",
    target_data: { target_type: "Computing", host_name: host, ip_address: "10.0.1.1", mac_address: "", fqdn: `${host}.example.test`, role: "Database", is_web_database: false },
    stigs: [{ stig_name: "TEST Database STIG", display_name: "TEST Database Security Technical Implementation Guide", stig_id: "TEST_DB_STIG", release_info: "Release: 1 Benchmark Date: 01 Oct 2026", version: "1",
      rules: rules.map((r, i) => ({ group_id: r.v, rule_id: `SV-${r.v.slice(2)}r2_rule`, rule_version: `TESTDB-00-${i}`, rule_title: r.title, severity: r.sev, status: st[r.status], finding_details: r.details ?? "", comments: "", ccis: r.ccis, fix_text: "Fix it.", overrides: r.override ? { severity: { severity: r.override, reason: "Raised by ISSM" } } : {} })) }],
  });
}

/** Minimal ZIP writer (deflate) so tests do not depend on external tools. */
export function makeZip(files: { name: string; data: Buffer }[]) {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const comp = zlib.deflateRawSync(f.data), name = Buffer.from(f.name);
    const crc = zlib.crc32(f.data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp); centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
