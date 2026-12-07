// Work whose named owner can no longer own it, and serious POA&M items nobody owns. An owner needs an active account and a
// working role (not read-only) on the system; losing either leaves the work off everyone's My work. Pure.
import type { Reminder } from "./reminder-core.ts";

export type OwnerGap = "Owner disabled" | "Owner has no role" | "No owner";
/** One open POA&M item or one control with an owner, and the owner's standing on the system. */
export type OwnRow = { key: string; label: string; severity?: string | null; owner_id: number | null; owner: string | null; owner_active: number | null; owner_roles: number };

/** Why the owner can't own the work, or "No owner" for an unowned open High or Very High POA&M item; null when it is fine. */
export function ownerGap(r: OwnRow): OwnerGap | null {
  if (!r.owner_id) return r.severity === "High" || r.severity === "Very High" ? "No owner" : null;
  if (!r.owner_active) return "Owner disabled";
  return r.owner_roles > 0 ? null : "Owner has no role";
}

export type GapItem = { key: string; label: string; owner: string | null; gap: OwnerGap };
export type OwnerSummary = { poam: GapItem[]; controls: GapItem[] };
const gaps = (rows: OwnRow[]) => rows.flatMap((r) => { const g = ownerGap(r); return g ? [{ key: r.key, label: r.label, owner: r.owner, gap: g }] : []; });
export const ownerSummary = (poams: OwnRow[], controls: OwnRow[]): OwnerSummary => ({ poam: gaps(poams), controls: gaps(controls) });
export const ownerGapCount = (s: OwnerSummary) => s.poam.length + s.controls.length;

const names = (xs: GapItem[], n: number) => xs.slice(0, n).map((x) => x.owner ? `${x.label} (${x.owner})` : x.label).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");

/** Sentences for next actions and reminders: orphaned work first, then serious POA&M items with no owner. */
export function ownerLines(s: OwnerSummary, n = 3): string[] {
  const out: string[] = [];
  const orphan = (xs: GapItem[]) => xs.filter((x) => x.gap !== "No owner");
  const op = orphan(s.poam), oc = orphan(s.controls), none = s.poam.filter((x) => x.gap === "No owner");
  if (op.length) out.push(`${op.length} open POA&M item${op.length === 1 ? " is" : "s are"} owned by someone who can no longer own ${op.length === 1 ? "it" : "them"} here (${names(op, n)})`);
  if (oc.length) out.push(`${oc.length} control${oc.length === 1 ? " is" : "s are"} owned by someone who can no longer own ${oc.length === 1 ? "it" : "them"} here (${names(oc, n)})`);
  if (none.length) out.push(`${none.length} open High or Very High POA&M item${none.length === 1 ? " has" : "s have"} no owner (${names(none, n)})`);
  return out;
}

/** A digest reminder for the ISSM and ISSO when work needs a new owner. */
export function ownerReminder(sys: { id: number; name: string }, s: OwnerSummary): Reminder | null {
  if (!ownerGapCount(s)) return null;
  return {
    system_id: sys.id, system: sys.name, kind: "Review", urgency: "Waiting", due: null, path: `/systems/${sys.id}/poam?own=gap`, roles: ["ISSM", "ISSO"],
    title: `${ownerLines(s, 3).join("; ")}. Assign an owner with a role on the system.`,
  };
}
