// Media sanitization log (MP-6, MP-6(1); SP 800-171 3.8.3 and CMMC MP.L1-b.1.vii): each piece of media sanitized or
// destroyed, how, by whom, who verified it, and where it went, as an SP 800-88 certificate of sanitization records it.
// Pure: checks, summary and CSV rows. Sources: NIST SP 800-88 Rev. 1 (Clear, Purge and Destroy; degaussing does not
// sanitize flash memory; validation of the result), NSA/CSS Policy Manual 9-12 for classified storage devices.

import type { Reminder } from "./reminder-core.ts";
import { componentsByName, matchComponent } from "./component-match-core.ts";

export const MEDIA_TYPES = ["Hard disk drive", "Solid-state drive", "USB flash drive", "Memory card", "Mobile device", "Magnetic tape", "Optical disc", "Paper", "Other"] as const;
export const METHODS = ["Clear", "Purge", "Destroy"] as const;
export const TECHNIQUES = ["Overwrite", "Block erase", "Cryptographic erase", "Firmware secure erase", "Degauss", "Shred", "Disintegrate", "Pulverize", "Incinerate", "Melt", "Other"] as const;
export const VERIFICATIONS = ["Full", "Sampling"] as const;
export const DESTINATIONS = ["Reused within the organization", "Returned to vendor or lessor", "Recycled", "Donated or sold", "Destroyed", "Stored"] as const;
export const CLASSIFICATIONS = ["Unclassified", "CUI", "Secret", "Top Secret"] as const;

/** Media whose storage is flash memory, which degaussing does not sanitize. */
const FLASH = new Set(["Solid-state drive", "USB flash drive", "Memory card", "Mobile device"]);
/** Destinations outside the organization's control. */
const LEAVES = new Set(["Returned to vendor or lessor", "Recycled", "Donated or sold"]);

export type SanitizationRecord = {
  id: number; component_id: number | null; media_type: string; description: string; serial: string; classification: string;
  method: string; technique: string; tool: string; performed_on: string; performed_by: string;
  verified_on: string | null; verified_by: string; verification: string; destination: string; artifact_id: number | null; notes: string;
};
export type SanitizationDraft = Omit<SanitizationRecord, "id">;

const same = (a: string, b: string) => !!a.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();

/** What needs attention in one record. */
export function checkSanitization(r: SanitizationRecord): string[] {
  const out: string[] = [];
  if (!r.verified_by.trim()) out.push("Not verified: record who verified the result and how (MP-6(1); SP 800-88).");
  else if (same(r.verified_by, r.performed_by)) out.push("Verified by the person who performed it; a second person usually validates the result.");
  if (r.method === "Clear" && LEAVES.has(r.destination)) out.push("Clear is for media reused inside the organization; media leaving its control needs Purge or Destroy (SP 800-88).");
  if (r.technique === "Degauss" && FLASH.has(r.media_type)) out.push("Degaussing does not sanitize flash memory; purge with a technique the device supports, or destroy it.");
  if (r.method === "Destroy" && r.destination === "Reused within the organization") out.push("Destroyed media cannot be reused; check the method or the destination.");
  if ((r.classification === "Secret" || r.classification === "Top Secret") && r.method === "Clear") out.push("Classified media need NSA/CSS-approved purge or destruction (NSA/CSS Policy Manual 9-12).");
  return out;
}

export function sanitizationSummary(list: SanitizationRecord[], today: string) {
  const yearAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const recent = list.filter((r) => r.performed_on >= yearAgo);
  return {
    total: list.length, lastYear: recent.length,
    unverified: list.filter((r) => !r.verified_by.trim()).length,
    attention: list.filter((r) => checkSanitization(r).length).length,
    certificates: list.filter((r) => r.artifact_id).length,
    last: list.reduce<string | null>((m, r) => (!m || r.performed_on > m ? r.performed_on : m), null),
    byMethod: Object.fromEntries(METHODS.map((m) => [m, recent.filter((r) => r.method === m).length])) as Record<(typeof METHODS)[number], number>,
  };
}

/** Records still unverified this many days after the work are in the digest (MP-6(1) calls for verifying sanitization). */
export const VERIFY_WITHIN_DAYS = 7;

/** One digest item per system for sanitization records not verified within a week, to the ISSO and ISSM. */
export function sanitizationReminders(s: { id: number; name: string }, list: SanitizationRecord[], today: string): Reminder[] {
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - VERIFY_WITHIN_DAYS * 86_400_000).toISOString().slice(0, 10);
  const late = list.filter((r) => !r.verified_by.trim() && r.performed_on <= cutoff);
  if (!late.length) return [];
  const oldest = late.reduce((m, r) => (r.performed_on < m ? r.performed_on : m), late[0].performed_on);
  return [{ system_id: s.id, system: s.name, kind: "Review", urgency: "Waiting", due: null, path: `/systems/${s.id}/inventory/sanitization`, roles: ["ISSO", "ISSM"],
    title: `${late.length} media sanitization record(s) not verified, the oldest from ${oldest} (MP-6(1)).` }];
}

export const SANITIZE_CSV_HEAD = ["Date", "Media Type", "Description", "Serial or Property Number", "Classification", "Component", "Method", "Technique", "Tool", "Performed By", "Verified On", "Verified By", "Verification", "Destination", "Certificate", "Attention", "Notes"];
export function sanitizeCsvRow(r: SanitizationRecord & { component_name?: string | null; artifact_title?: string | null }): string[] {
  return [r.performed_on, r.media_type, r.description, r.serial, r.classification, r.component_name ?? "", r.method, r.technique, r.tool, r.performed_by, r.verified_on ?? "", r.verified_by, r.verification,
    r.destination, r.artifact_title ?? "", checkSanitization(r).join(" "), r.notes];
}

/* ---------------- import from a spreadsheet (a destruction vendor's list, or the log's own CSV) ---------------- */

const pickOf = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());

/** The words destruction certificates and asset lists use for media and techniques, matched in order. */
const MEDIA_WORDS: [RegExp, (typeof MEDIA_TYPES)[number]][] = [
  [/ssd|solid.?state|nvme|m\.2/i, "Solid-state drive"], [/hdd|hard (disk|drive)|^disk/i, "Hard disk drive"], [/usb|thumb|jump|flash drive/i, "USB flash drive"],
  [/sd card|micro ?sd|memory card|compact ?flash|cf card/i, "Memory card"], [/phone|tablet|mobile|handheld/i, "Mobile device"], [/tape|\blto|\bdlt|cartridge/i, "Magnetic tape"],
  [/\bcd\b|dvd|blu.?ray|optical/i, "Optical disc"], [/paper|document|hard ?copy|printout/i, "Paper"],
];
const TECHNIQUE_WORDS: [RegExp, (typeof TECHNIQUES)[number]][] = [
  [/shred/i, "Shred"], [/disintegrat/i, "Disintegrate"], [/pulveri|crush/i, "Pulverize"], [/incinerat|burn/i, "Incinerate"], [/melt|smelt/i, "Melt"], [/degauss/i, "Degauss"],
  [/crypto/i, "Cryptographic erase"], [/block erase/i, "Block erase"], [/secure erase|sanitize command|firmware/i, "Firmware secure erase"], [/overwrit|wipe/i, "Overwrite"],
];
/** The SP 800-88 method each technique carries out. */
const METHOD_OF: Partial<Record<string, (typeof METHODS)[number]>> = {
  Shred: "Destroy", Disintegrate: "Destroy", Pulverize: "Destroy", Incinerate: "Destroy", Melt: "Destroy",
  Degauss: "Purge", "Cryptographic erase": "Purge", "Block erase": "Purge", "Firmware secure erase": "Purge", Overwrite: "Clear",
};
const wordOf = <T extends string>(words: [RegExp, T][], v: string): T | undefined => (v.trim() ? words.find(([re]) => re.test(v))?.[1] : undefined);

/**
 * Records from a spreadsheet whose first row is its header: the columns this log exports, or the obvious variants a
 * destruction certificate uses (Serial, Date destroyed, Method). Date and method are required on each row; the media type
 * defaults to Other. Components are matched by name to the system's inventory; an unknown name is left unlinked and noted.
 */
export function sanitizationFromRows(rows: string[][], components: { id: number; name: string }[], isoDate: (v: string) => string | null): { items: SanitizationDraft[]; errors: string[]; notes: string[] } {
  const [head, ...body] = rows;
  if (!head) return { items: [], errors: ["The file is empty."], notes: [] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    date: col(/^date$/, /^date (destroyed|sanitized|of destruction)/, /^performed on/, /^date/), type: col(/^media type/, /^type$/, /^media$/), desc: col(/^description/, /make|model/),
    serial: col(/serial/, /property/, /asset tag/), cls: col(/classification/), comp: col(/^component/, /^host/), method: col(/^method$/, /sanitization method/, /^method/),
    tech: col(/technique/), tool: col(/^tool/, /vendor/, /service/), by: col(/performed by/, /^technician/), vby: col(/verified by/, /witness/), von: col(/verified on/),
    ver: col(/^verification$/), dest: col(/destination/, /disposition/), notes: col(/^notes?$/, /comment/),
  };
  if (c.date < 0 || c.method < 0) return { items: [], errors: ['Need a "Date" column and a "Method" (Clear, Purge or Destroy) column in the first row.'], notes: [] };
  const byName = componentsByName(components);
  const items: SanitizationDraft[] = [], errors: string[] = [], notes: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  body.forEach((r, i) => {
    const g = (k: number, max = 300) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const row = i + 2;
    let date: string | null = null;
    try { date = isoDate(g(c.date)); } catch { /* reported below */ }
    // The method as written, or the one the named technique carries out ("Shredded" is Destroy); then from the technique column.
    const mw = g(c.method);
    const technique = pickOf(TECHNIQUES, g(c.tech)) ?? wordOf(TECHNIQUE_WORDS, g(c.tech)) ?? wordOf(TECHNIQUE_WORDS, mw) ?? "";
    const method = pickOf(METHODS, mw) ?? (/destr|pulp/i.test(mw) ? "Destroy" : /purge/i.test(mw) ? "Purge" : /clear/i.test(mw) ? "Clear" : METHOD_OF[wordOf(TECHNIQUE_WORDS, mw) ?? ""] ?? (mw ? "" : METHOD_OF[technique] ?? ""));
    if (!date || date > today) { errors.push(`Row ${row}: no usable date.`); return; }
    if (!method) { errors.push(`Row ${row}: the method must be Clear, Purge or Destroy.`); return; }
    let verified_on: string | null = null;
    try { verified_on = isoDate(g(c.von)); } catch { notes.push(`Row ${row}: verified-on date "${g(c.von)}" is not a date; left blank.`); }
    const compName = g(c.comp);
    const hit = compName ? matchComponent(byName, compName) : null;
    const component_id = hit && "id" in hit ? hit.id : null;
    if (hit && "why" in hit) notes.push(`Row ${row}: component "${compName}" ${hit.why === "ambiguous" ? "matches more than one component in the inventory" : "is not in the inventory"}; left unlinked.`);
    items.push({
      component_id, media_type: pickOf(MEDIA_TYPES, g(c.type)) ?? wordOf(MEDIA_WORDS, g(c.type)) ?? wordOf(MEDIA_WORDS, g(c.desc)) ?? "Other", description: g(c.desc), serial: g(c.serial, 200), classification: pickOf(CLASSIFICATIONS, g(c.cls)) ?? "",
      method, technique, tool: g(c.tool), performed_on: date, performed_by: g(c.by, 200),
      verified_on, verified_by: g(c.vby, 200), verification: pickOf(VERIFICATIONS, g(c.ver)) ?? "", destination: pickOf(DESTINATIONS, g(c.dest)) ?? "", artifact_id: null, notes: g(c.notes, 4000),
    });
  });
  return { items, errors, notes };
}

type KeyFields = Pick<SanitizationDraft, "serial" | "performed_on" | "media_type" | "method" | "description" | "tool">;
const lc = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
/** What identifies a record on import: its serial and date when it has a serial, otherwise its date, media, method, description and vendor. */
const importKey = (r: KeyFields) => (lc(r.serial) ? `s|${lc(r.serial)}|${r.performed_on}` : `n|${r.performed_on}|${r.media_type}|${r.method}|${lc(r.description)}|${lc(r.tool)}`);

/**
 * The imported records not already in the log. A serial already logged on the same date is the same record (and is taken
 * once per file). Records without a serial are matched one for one, so importing the same file again adds nothing while
 * two identical lines in a new file (two unlabeled drives shredded together) both count.
 */
export function unloggedSanitization<T extends KeyFields>(existing: KeyFields[], items: T[]): { fresh: T[]; skipped: number } {
  const left = new Map<string, number>();
  for (const r of existing) { const k = importKey(r); left.set(k, (left.get(k) ?? 0) + 1); }
  const seen = new Set<string>(), fresh: T[] = [];
  let skipped = 0;
  for (const r of items) {
    const k = importKey(r);
    if (k.startsWith("s|")) {
      if (left.has(k) || seen.has(k)) { skipped++; continue; }
      seen.add(k);
    } else {
      const n = left.get(k) ?? 0;
      if (n > 0) { left.set(k, n - 1); skipped++; continue; }
    }
    fresh.push(r);
  }
  return { fresh, skipped };
}
