// Media sanitization log (MP-6, MP-6(1); SP 800-171 3.8.3 and CMMC MP.L1-b.1.vii): each piece of media sanitized or
// destroyed, how, by whom, who verified it, and where it went, as an SP 800-88 certificate of sanitization records it.
// Pure: checks, summary and CSV rows. Sources: NIST SP 800-88 Rev. 1 (Clear, Purge and Destroy; degaussing does not
// sanitize flash memory; validation of the result), NSA/CSS Policy Manual 9-12 for classified storage devices.

import type { Reminder } from "./reminder-core.ts";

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
