// Changing several of a system's controls at once on the Controls tab (S-3, I-1): implementation status, responsible
// role, planned completion, assessment frequency, inheritance from a common control provider, and marking copied
// statements as reviewed. Pure: it turns the
// selected controls and the requested change into the columns to set for each control, and lists the controls it leaves
// alone with the reason. Each control is held to the same rules as on its own page.
import { isOneOf } from "./guards-core.ts";
import { IMPL_STATUSES } from "./rmf.ts";

export type BulkRow = { control_id: string; label: string; control_type: string; inherited_from: number | null; provider_id: number | null; /** Where its statement was copied from, while not reviewed. */ copied_from?: string | null };
/** What to change; a field left out is left as it is on every control. */
export type BulkChange = {
  impl_status?: string;
  responsible_role?: string;
  /** An ISO day. */
  planned_date?: string;
  assess_frequency_days?: number;
  /** "own" makes the controls system-specific; a provider makes them Common or Hybrid, inherited from that system. */
  inherit?: "own" | { type: "Common" | "Hybrid"; provider: number };
  /** The statements copied from another system or the organization's standard ones are right for this system as they stand. */
  reviewed?: true;
};
export type BulkSet = Partial<{ impl_status: string; responsible_role: string; planned_date: string; assess_frequency_days: number; control_type: string; inherited_from: number | null; provider_id: number | null; copied_from: null; copied_at: null }>;
export type BulkPlan = { apply: { control_id: string; label: string; set: BulkSet }[]; skipped: { label: string; reason: string }[] };

export const BULK_MAX_FREQUENCY = 3650;

/** What is wrong with the requested change itself, or null. */
export function bulkProblem(c: BulkChange): string | null {
  if (c.impl_status === undefined && c.responsible_role === undefined && c.planned_date === undefined && c.assess_frequency_days === undefined && c.inherit === undefined && !c.reviewed)
    return "Choose at least one thing to change.";
  if (c.impl_status !== undefined && !isOneOf(IMPL_STATUSES, c.impl_status)) return "Implementation status: choose one of the listed values.";
  if (c.planned_date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(c.planned_date)) return "Planned completion: enter a date.";
  if (c.assess_frequency_days !== undefined && !(Number.isInteger(c.assess_frequency_days) && c.assess_frequency_days >= 1 && c.assess_frequency_days <= BULK_MAX_FREQUENCY))
    return `Assessment frequency: enter a number of days from 1 to ${BULK_MAX_FREQUENCY}.`;
  if (c.responsible_role !== undefined && c.responsible_role.length > 200) return "Responsible role: keep it to 200 characters.";
  return null;
}

/**
 * The columns to set on each selected control. `rows` are the system's controls, `selected` the chosen control ids, and
 * `offered` the controls the chosen provider offers as common (needed only when inheriting from a provider).
 *
 * - A control not on the system is skipped.
 * - Inheriting from a provider applies only to the controls that provider offers as common; the rest are skipped whole,
 *   so a control is never half changed.
 * - A Common control takes its implementation status from its provider (SP 800-37 S-3), so a status asked for on one that
 *   stays Common is left out, and the control is skipped if nothing else was asked for.
 * - Marking as reviewed applies to the controls whose statement is a copy nobody has reviewed yet.
 * - A control that already holds every requested value is skipped as unchanged.
 */
export function planBulk(rows: (BulkRow & Partial<Record<"impl_status" | "responsible_role" | "planned_date", string | null>> & { assess_frequency_days?: number })[], selected: string[], c: BulkChange, offered: ReadonlySet<string> = new Set()): BulkPlan {
  const by = new Map(rows.map((r) => [r.control_id, r]));
  const out: BulkPlan = { apply: [], skipped: [] };
  for (const id of [...new Set(selected)]) {
    const r = by.get(id);
    if (!r) { out.skipped.push({ label: id.toUpperCase(), reason: "not selected for this system" }); continue; }
    const set: BulkSet = {};
    let type = r.control_type;
    if (c.inherit === "own") {
      if (r.control_type !== "System-Specific" || r.inherited_from || r.provider_id) { set.control_type = "System-Specific"; set.inherited_from = null; set.provider_id = null; }
      type = "System-Specific";
    } else if (c.inherit) {
      if (!offered.has(id)) { out.skipped.push({ label: r.label, reason: "the provider does not offer it as a common control" }); continue; }
      if (r.control_type !== c.inherit.type || r.inherited_from !== c.inherit.provider || r.provider_id) { set.control_type = c.inherit.type; set.inherited_from = c.inherit.provider; set.provider_id = null; }
      type = c.inherit.type;
    }
    let statusLeftOut = false;
    if (c.impl_status !== undefined) {
      if (type === "Common") statusLeftOut = true;
      else if (r.impl_status !== c.impl_status) set.impl_status = c.impl_status;
    }
    if (c.responsible_role !== undefined && (r.responsible_role ?? "") !== c.responsible_role) set.responsible_role = c.responsible_role;
    if (c.planned_date !== undefined && (r.planned_date ?? "").slice(0, 10) !== c.planned_date) set.planned_date = c.planned_date;
    if (c.assess_frequency_days !== undefined && r.assess_frequency_days !== c.assess_frequency_days) set.assess_frequency_days = c.assess_frequency_days;
    if (c.reviewed && r.copied_from) { set.copied_from = null; set.copied_at = null; }
    const onlyReview = !!c.reviewed && c.impl_status === undefined && c.responsible_role === undefined && c.planned_date === undefined && c.assess_frequency_days === undefined && c.inherit === undefined;
    if (Object.keys(set).length) out.apply.push({ control_id: id, label: r.label, set });
    else out.skipped.push({ label: r.label, reason: statusLeftOut ? "inherited: its status comes from the provider" : onlyReview ? "no copied statement waiting for review" : "already as requested" });
  }
  return out;
}

/** The controls left alone, by reason, the first few of each by name: " 3 skipped: AC-2, AC-3 (reason); AC-4 (other reason)." */
export function skippedText(skipped: { label: string; reason: string }[], show = 8): string {
  if (!skipped.length) return "";
  const byReason = new Map<string, string[]>();
  for (const s of skipped) byReason.set(s.reason, [...(byReason.get(s.reason) ?? []), s.label]);
  return ` ${skipped.length} skipped: ` + [...byReason].map(([reason, labels]) => `${labels.slice(0, show).join(", ")}${labels.length > show ? ` and ${labels.length - show} more` : ""} (${reason})`).join("; ") + ".";
}

/** The message shown after a bulk change: how many changed, and which were skipped and why (the first few by name). */
export function bulkMessage(p: BulkPlan, show = 8): string {
  const n = p.apply.length;
  return `${n} control${n === 1 ? "" : "s"} updated.` + skippedText(p.skipped, show);
}

/**
 * Why a system can't be chosen as the common control provider a control inherits from, or null. The same rule on a
 * control's page and in a bulk change: it must be a common control provider and not decommissioned. `current` is the
 * provider the control inherits from now: a control already inheriting from a provider since decommissioned keeps it,
 * so its other fields can still be saved while a new provider is found.
 */
export function providerProblem(p: { is_ccp: number; disposed_at: string | null } | undefined, current: number | null = null, from?: number): string | null {
  if (!p?.is_ccp) return "The selected provider is not a common control provider.";
  if (p.disposed_at && (from === undefined || from !== current)) return "The selected provider has been decommissioned.";
  return null;
}
