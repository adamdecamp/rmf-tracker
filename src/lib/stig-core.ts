// DISA STIG checklists (.ckl from STIG Viewer 2, .cklb from STIG Viewer 3), ZIP archives of them,
// and the DISA CCI list that maps each CCI to SP 800-53 Rev 4/Rev 5 controls.
// Pure functions. The XML handling is deliberately minimal: no DTDs, no entity expansion beyond
// the five predefined entities and numeric references.
import zlib from "node:zlib";

const MAX = 100 * 1024 * 1024;

export function xmlDecode(s: string) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "amp") return "&"; if (k === "quot") return '"'; if (k === "apos") return "'";
    const n = k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  });
}
const tag = (s: string, t: string) => { const m = s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`)); return m ? xmlDecode(m[1]).trim() : ""; };
const tags = (s: string, t: string) => [...s.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "g"))].map((m) => m[1]);

/* ---------- CCI list ---------- */

export type CciMap = { version: string; items: Record<string, { d: string; r4: string[]; r5: string[] }> };

/** "AC-2 (1)", "AC-17 (2) (a)", "CM-6 b" -> "ac-2.1", "ac-17.2", "cm-6" */
export function cciIndexToControl(index: string): string | null {
  const m = index.trim().match(/^([A-Z]{2})-(\d+)(?:\s*\((\d+)\))?/);
  return m ? `${m[1].toLowerCase()}-${Number(m[2])}${m[3] ? "." + Number(m[3]) : ""}` : null;
}

export function parseCciList(xml: string): CciMap {
  if (xml.length > MAX) throw new Error("CCI list is too large.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("DTDs are not allowed in the CCI list.");
  if (!/<cci_list[\s>]/.test(xml)) throw new Error("Not a DISA CCI list (missing <cci_list>).");
  const version = tag(xml, "version") || tag(xml, "publishdate");
  const items: CciMap["items"] = {};
  for (const m of xml.matchAll(/<cci_item id="(CCI-\d+)">([\s\S]*?)<\/cci_item>/g)) {
    const body = m[2];
    const r4 = new Set<string>(), r5 = new Set<string>();
    for (const r of body.matchAll(/<reference [^>]*title="([^"]+)"[^>]*index="([^"]+)"/g)) {
      const c = cciIndexToControl(xmlDecode(r[2]));
      if (!c) continue;
      if (r[1] === "NIST SP 800-53 Revision 4") r4.add(c);
      else if (r[1] === "NIST SP 800-53 Revision 5") r5.add(c);
    }
    items[m[1]] = { d: tag(body, "definition"), r4: [...r4], r5: [...r5] };
  }
  if (!Object.keys(items).length) throw new Error("No CCI items found.");
  return { version, items };
}

/* ---------- checklists ---------- */

export type FindingStatus = "Open" | "NotAFinding" | "Not_Applicable" | "Not_Reviewed";
export type Finding = {
  vulnId: string; ruleId: string; ruleVer: string; groupTitle: string; ruleTitle: string; severity: "high" | "medium" | "low";
  status: FindingStatus; findingDetails: string; comments: string; severityOverride: string; severityJustification: string; ccis: string[]; fixText: string;
};
export type ChecklistStig = { stigId: string; title: string; version: string; release: string; findings: Finding[] };
export type Checklist = { format: "ckl" | "cklb"; host: { name: string; ip: string; fqdn: string; mac: string; role: string; techArea: string; webOrDb: boolean; webDbSite: string; webDbInstance: string }; stigs: ChecklistStig[] };

const sev = (s: string): Finding["severity"] => { const v = s.toLowerCase(); return v === "high" || v === "cat i" ? "high" : v === "low" || v === "cat iii" ? "low" : "medium"; };
/**
 * A severity override as high, medium or low, or "" for none. Checklists from other tools write "High" or "CAT I"; stored
 * as written, those sorted and exported as CAT II, since every reader compares the lowercase words.
 */
export function normOverride(s: string): Finding["severity"] | "" {
  const v = s.trim().toLowerCase().replace(/\s+/g, " ");
  return v === "high" || v === "cat i" ? "high" : v === "medium" || v === "cat ii" ? "medium" : v === "low" || v === "cat iii" ? "low" : "";
}
export function normStatus(s: string): FindingStatus {
  const v = s.toLowerCase().replace(/[\s_/-]/g, "");
  // Tools that write checklists also use pass/fail wording; a failed check must stay open, never become unreviewed.
  if (v === "open" || v === "fail" || v === "failed" || v === "finding") return "Open";
  if (v === "notafinding" || v === "nf" || v === "pass" || v === "passed") return "NotAFinding";
  if (v === "notapplicable" || v === "na") return "Not_Applicable";
  return "Not_Reviewed";
}
export const catOf = (s: string) => (s === "high" ? "CAT I" : s === "low" ? "CAT III" : "CAT II");

export function parseCkl(xml: string): Checklist {
  if (xml.length > MAX) throw new Error("Checklist is too large.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("DTDs are not allowed in checklists.");
  if (!/<CHECKLIST[\s>]/.test(xml)) throw new Error("Not a STIG Viewer .ckl checklist (missing <CHECKLIST>).");
  const asset = tags(xml, "ASSET")[0] ?? "";
  const stigs = tags(xml, "iSTIG").map((is) => {
    const info: Record<string, string> = {};
    for (const si of tags(is, "SI_DATA")) info[tag(si, "SID_NAME")] = tag(si, "SID_DATA");
    const findings = tags(is, "VULN").map((v) => {
      const a: Record<string, string> = {}; const ccis: string[] = [];
      for (const sd of tags(v, "STIG_DATA")) {
        const k = tag(sd, "VULN_ATTRIBUTE"), val = tag(sd, "ATTRIBUTE_DATA");
        if (k === "CCI_REF") { if (val) ccis.push(val); } else a[k] = val;
      }
      return {
        vulnId: a.Vuln_Num ?? "", ruleId: a.Rule_ID ?? "", ruleVer: a.Rule_Ver ?? "", groupTitle: a.Group_Title ?? "", ruleTitle: a.Rule_Title ?? "",
        severity: sev(a.Severity ?? "medium"), status: normStatus(tag(v, "STATUS")), findingDetails: tag(v, "FINDING_DETAILS"), comments: tag(v, "COMMENTS"),
        severityOverride: normOverride(tag(v, "SEVERITY_OVERRIDE")), severityJustification: tag(v, "SEVERITY_JUSTIFICATION"), ccis, fixText: a.Fix_Text ?? "",
      } satisfies Finding;
    });
    return { stigId: info.stigid ?? "", title: info.title ?? info.stigid ?? "STIG", version: info.version ?? "", release: info.releaseinfo ?? "", findings };
  });
  if (!stigs.length) throw new Error("The checklist contains no STIGs.");
  return {
    format: "ckl",
    host: { name: tag(asset, "HOST_NAME"), ip: tag(asset, "HOST_IP"), fqdn: tag(asset, "HOST_FQDN"), mac: tag(asset, "HOST_MAC"), role: tag(asset, "ROLE"), techArea: tag(asset, "TECH_AREA"), webOrDb: tag(asset, "WEB_OR_DATABASE") === "true", webDbSite: tag(asset, "WEB_DB_SITE"), webDbInstance: tag(asset, "WEB_DB_INSTANCE") },
    stigs,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseCklb(json: string): Checklist {
  if (json.length > MAX) throw new Error("Checklist is too large.");
  let d: any;
  try { d = JSON.parse(json); } catch { throw new Error("The .cklb file is not valid JSON."); }
  if (!Array.isArray(d?.stigs)) throw new Error("Not a STIG Viewer 3 .cklb checklist (missing stigs).");
  const t = d.target_data ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  const stigs = d.stigs.map((s: any) => ({
    stigId: str(s.stig_id), title: str(s.display_name || s.stig_name || s.stig_id), version: str(s.version), release: str(s.release_info),
    findings: (Array.isArray(s.rules) ? s.rules : []).map((r: any): Finding => {
      const ov = r.overrides?.severity ?? {};
      return {
        vulnId: str(r.group_id), ruleId: str(r.rule_id), ruleVer: str(r.rule_version), groupTitle: str(r.group_title), ruleTitle: str(r.rule_title),
        severity: sev(str(r.severity)), status: normStatus(str(r.status)), findingDetails: str(r.finding_details), comments: str(r.comments),
        severityOverride: normOverride(str(ov.severity)), severityJustification: str(ov.reason), ccis: Array.isArray(r.ccis) ? r.ccis.map(str).filter((x: string) => /^CCI-\d+$/.test(x)) : [], fixText: str(r.fix_text),
      };
    }),
  }));
  if (!stigs.length) throw new Error("The checklist contains no STIGs.");
  return { format: "cklb", host: { name: str(t.host_name), ip: str(t.ip_address), fqdn: str(t.fqdn), mac: str(t.mac_address), role: str(t.role), techArea: str(t.technology_area), webOrDb: !!t.is_web_database, webDbSite: str(t.web_db_site), webDbInstance: str(t.web_db_instance) }, stigs };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function parseChecklist(name: string, data: Buffer): Checklist {
  const text = data.toString("utf8").replace(/^﻿/, "");
  if (/\.cklb$/i.test(name) || text.trimStart().startsWith("{")) return parseCklb(text);
  return parseCkl(text);
}

/** Read .ckl/.cklb entries from a ZIP (stored or deflated), with size and count limits. */
export function unzipChecklists(zip: Buffer): { name: string; data: Buffer }[] {
  const out = unzipEntries(zip, /\.cklb?$/i);
  if (!out.length) throw new Error("The ZIP contains no .ckl or .cklb files.");
  return out;
}

/**
 * One entry's content, which must be exactly the size the central directory records: the limits above are checked on
 * that size, so an entry that says it is small can't expand to more (a ZIP bomb with understated sizes).
 */
export function inflateEntry(name: string, method: number, raw: Buffer, usize: number): Buffer {
  let data: Buffer;
  if (method === 0) data = Buffer.from(raw);
  else if (method === 8) {
    try { data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, usize) }); }
    catch (e) { throw new Error(e instanceof RangeError ? `${name} expands beyond its recorded size.` : `${name} is corrupt in the ZIP.`); }
  } else throw new Error(`${name} uses an unsupported ZIP compression method.`);
  if (data.length !== usize) throw new Error(`${name} doesn't match its recorded size in the ZIP.`);
  return data;
}

/** Entries of a ZIP whose names match `want` (stored or deflated), with size, ratio and count limits. */
export function unzipEntries(zip: Buffer, want: RegExp, max = MAX): { name: string; data: Buffer }[] {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("Not a ZIP file.");
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  if (count > 5000) throw new Error("The ZIP holds too many files (limit 5,000).");
  const out: { name: string; data: Buffer }[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt ZIP central directory.");
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20), usize = zip.readUInt32LE(p + 24);
    const nlen = zip.readUInt16LE(p + 28), elen = zip.readUInt16LE(p + 30), clen = zip.readUInt16LE(p + 32), local = zip.readUInt32LE(p + 42);
    const flags = zip.readUInt16LE(p + 8);
    const name = zip.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (!want.test(name) || name.endsWith("/")) continue;
    if (flags & 1) throw new Error(`${name} is encrypted; extract it first.`);
    if (usize > max || (csize > 0 && usize / csize > 200)) throw new Error(`${name} exceeds the decompression safety limit.`);
    total += usize;
    if (total > 4 * max) throw new Error(`The ZIP expands beyond the ${Math.round((4 * max) / 1048576)} MB safety limit.`);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + csize);
    out.push({ name: name.split("/").pop()!, data: inflateEntry(name, method, raw, usize) });
  }
  return out;
}

/* ---------- mapping and roll-up ---------- */

export type FindingRow = { status: string; severity: string; ccis: string[] };

/** Controls a finding maps to, through its CCIs, for the system's 800-53 revision. */
export function controlsForCcis(ccis: string[], map: CciMap, rev: "rev4" | "rev5") {
  const out = new Set<string>();
  for (const c of ccis) for (const k of map.items[c]?.[rev === "rev4" ? "r4" : "r5"] ?? []) out.add(k);
  return [...out];
}

/** Control result from its STIG findings: any open → Other Than Satisfied; all closed and reviewed → Satisfied. */
export function controlStigResult(rows: FindingRow[]): "Satisfied" | "Other Than Satisfied" | "Not Applicable" | null {
  if (!rows.length) return null;
  if (rows.some((r) => r.status === "Open")) return "Other Than Satisfied";
  if (rows.some((r) => r.status === "Not_Reviewed")) return null;
  if (rows.every((r) => r.status === "Not_Applicable")) return "Not Applicable";
  return "Satisfied";
}

/* ---------- a system's checklists summed, and the same across systems ---------- */

export type ChecklistCounts = { host_name: string; open_cat1: number; open_cat2: number; open_cat3: number; naf: number; na: number; not_reviewed: number; total: number; imported_at: string };

/** A system's current checklists summed: open findings by category, reviewed share and compliance (Not a Finding of the applicable reviewed). */
export function summarizeChecklists(cls: ChecklistCounts[]) {
  const sum = (k: keyof Omit<ChecklistCounts, "host_name" | "imported_at">) => cls.reduce((a, c) => a + Number(c[k]), 0);
  const total = sum("total"), reviewed = total - sum("not_reviewed");
  const open = sum("open_cat1") + sum("open_cat2") + sum("open_cat3");
  return {
    checklists: cls.length, hosts: new Set(cls.map((c) => c.host_name.toLowerCase())).size, total, cat1: sum("open_cat1"), cat2: sum("open_cat2"), cat3: sum("open_cat3"),
    open, naf: sum("naf"), na: sum("na"), notReviewed: sum("not_reviewed"),
    compliance: reviewed - sum("na") > 0 ? Math.round((sum("naf") / (reviewed - sum("na"))) * 1000) / 10 : null,
    oldest: cls.reduce<string | null>((m, c) => (!m || c.imported_at < m ? c.imported_at : m), null),
  };
}
export type StigSummary = ReturnType<typeof summarizeChecklists>;

export const STIG_FILTERS = [["attention", "Need attention"], ["cat1", "Open CAT I"], ["open", "Any open finding"], ["notreviewed", "Not reviewed"], ["none", "No checklists"], ["all", "All systems"]] as const;
export type StigFilter = (typeof STIG_FILTERS)[number][0];
export const stigFilterOf = (v: string | null | undefined): StigFilter => (STIG_FILTERS.some(([k]) => k === v) ? v as StigFilter : "attention");

/** Whether a system's summary shows under a filter. Need attention: an open CAT I, or findings not yet reviewed. */
export function stigMatches(s: StigSummary, f: StigFilter): boolean {
  if (f === "all") return true;
  if (f === "cat1") return s.cat1 > 0;
  if (f === "open") return s.open > 0;
  if (f === "notreviewed") return s.notReviewed > 0;
  if (f === "none") return s.checklists === 0;
  return s.cat1 > 0 || s.notReviewed > 0;
}

const stigRank = (s: StigSummary) => (s.cat1 ? 0 : s.notReviewed ? 1 : s.open ? 2 : s.checklists ? 3 : 4);
/** Open CAT I first, then not reviewed, then other open findings, then clean, then no checklists; most first within each. */
export const stigOrder = (a: StigSummary, b: StigSummary) => stigRank(a) - stigRank(b) || b.cat1 - a.cat1 || b.notReviewed - a.notReviewed || b.cat2 - a.cat2 || b.cat3 - a.cat3;

export const STIG_CSV_HEAD = ["Checklists", "Hosts", "Open CAT I", "Open CAT II", "Open CAT III", "Not a Finding", "Not Applicable", "Not reviewed", "Compliance (%)", "Oldest import"];
export const stigCsvRow = (s: StigSummary) => [s.checklists, s.hosts, s.cat1, s.cat2, s.cat3, s.naf, s.na, s.notReviewed].map(String).concat([s.compliance == null ? "" : String(s.compliance), s.oldest ?? ""]);
