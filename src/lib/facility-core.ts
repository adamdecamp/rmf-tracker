// Where a system physically sits (PE-2, PE-3, PE-18): its facilities and the approval each holds for classified
// processing. A classified system needs every facility it runs in approved at or above its classification: a SCIF
// (ICD 705), an open storage area (DoDM 5200.01, Volume 3), or a contractor closed area (32 CFR 117.15). Pure.
import type { Reminder } from "./reminder-core.ts";
import { isoDate } from "./inventory-core.ts";

export const FACILITY_KINDS = ["SCIF", "Open storage area", "Closed area", "Controlled area", "Data center", "Cloud provider", "Other"] as const;
export const APPROVED_LEVELS = ["None", "Confidential", "Secret", "Top Secret", "Top Secret/SCI"] as const;
export const FACILITY_STATUSES = ["In use", "Planned", "Retired"] as const;
/** Days before a facility approval's review date when it shows as due. */
export const FACILITY_REVIEW_LEAD_DAYS = 90;

export type Facility = {
  name: string; location: string; kind: string; status: string;
  approved_level: string;          // the highest classification the area is approved for ("" = not recorded)
  approval_ref: string;            // accreditation or approval reference
  approved_by: string;             // the approving authority (for example the cognizant security office)
  approved_on: string | null;
  review_due: string | null;       // when the approval is due for re-inspection or expires
  notes: string;
  owner_id?: number | null;        // who keeps the approval current
  owner_active?: number | null;    // 0 when the owner's account is disabled
  artifact_id?: number | null;     // the approval letter or accreditation record, from the Artifacts tab
  artifact_superseded?: string | null; // set when that document has been replaced by a newer version
};
export type FacilityCheck = { tone: "ok" | "warn" | "bad" | ""; problems: string[]; warnings: string[] };

const RANK: Record<string, number> = { None: 0, Confidential: 1, Secret: 2, "Top Secret": 3, "Top Secret/SCI": 3 };
const NEEDED: Record<string, number> = { Confidential: 1, Secret: 2, "Top Secret": 3 };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Kinds of area that hold an approval for classified processing. */
const APPROVING_KINDS = ["SCIF", "Open storage area", "Closed area"];

/** Where one facility stands for a system of `classification` on `today`. */
export function checkFacility(f: Facility, classification: string, today: string): FacilityCheck {
  const out: FacilityCheck = { tone: "ok", problems: [], warnings: [] };
  if (f.status === "Retired") return { ...out, tone: "" };
  const need = NEEDED[classification];
  const have = RANK[f.approved_level] ?? 0;
  if (need) {
    if (!f.approved_level) out.problems.push(`Approval not recorded; a ${classification} system needs a facility approved for ${classification} (PE-3).`);
    else if (have < need) out.problems.push(`${f.approved_level === "None" ? "Not approved for classified processing" : `Approved for ${f.approved_level}`}; the system is ${classification} (PE-3).`);
    else if (f.kind === "Cloud provider") out.warnings.push(need >= (RANK["Top Secret"] ?? 3)
      ? "A cloud provider for Top Secret: no DoD Cloud Computing SRG impact level covers Top Secret, so check the authorization and record it in the reference."
      : `A cloud provider for ${classification}: it needs a DoD provisional authorization at Impact Level 6 (DoD Cloud Computing SRG); record it in the reference.`);
    else if (!APPROVING_KINDS.includes(f.kind)) out.warnings.push(`A ${f.kind.toLowerCase()} approved for ${f.approved_level}: classified processing is approved for a SCIF, an open storage area or a closed area; check the kind.`);
    if (have >= need && !f.approval_ref.trim()) out.warnings.push("Record the accreditation or approval reference.");
    if (have >= need && !f.approved_on) out.warnings.push("Record when the approval was granted.");
    if (have >= need && !f.review_due) out.warnings.push("Record when the approval is due for re-inspection or expires, so the review is flagged in time.");
    if (have >= need && f.artifact_id && f.artifact_superseded) out.warnings.push("The linked approval document has a newer version on the Artifacts tab; link the current one.");
    if (have >= need && f.artifact_id === null) out.warnings.push("Link the approval letter or accreditation record (upload it on the Artifacts tab).");
  }
  if (have > 0 && f.review_due) {
    const left = days(today, f.review_due);
    if (left < 0) out.problems.push(`Approval review was due ${f.review_due}.`);
    else if (left <= FACILITY_REVIEW_LEAD_DAYS) out.warnings.push(`Approval review due ${f.review_due} (${left} days).`);
  }
  if (f.owner_id && f.owner_active === 0) out.warnings.push("The owner's account is disabled, so its reminders go to the ISSM, ISSO and system owner; choose a new owner.");
  if (f.approved_on && f.approved_on > today) out.warnings.push(`Approval date ${f.approved_on} is in the future.`);
  if (f.approved_on && f.review_due && f.review_due < f.approved_on) out.warnings.push(`The review date ${f.review_due} is before the approval date ${f.approved_on}.`);
  out.tone = out.problems.length ? "bad" : out.warnings.length ? "warn" : "ok";
  return out;
}

/**
 * The system-level picture: a classified system with no facility recorded in use is itself a problem, so an empty list
 * doesn't read as compliant. `facilities` are the system's records with their checks.
 */
export function facilityProblems(classification: string, facilities: { f: Facility; k: FacilityCheck }[]): string[] {
  const live = facilities.filter((x) => x.f.status === "In use");
  if (NEEDED[classification] && !live.length) return [`A ${classification} system with no facility recorded: record where it runs and the area's approval (PE-3).`];
  return live.filter((x) => x.k.problems.length).map((x) => `${x.f.name}: ${x.k.problems.join(" ")}`);
}

export const FACILITY_CSV_HEAD = ["Facility", "Location", "Kind", "Status", "Approved For", "Approval Reference", "Approved By", "Approved On", "Review Due", "Where It Stands", "Problems", "Warnings", "Notes", "Owner", "Approval Document"];
/** One word for where a facility stands: its status when not in use, otherwise OK, Check or Not approved. */
export function facilityState(f: Pick<Facility, "status">, k: FacilityCheck): string {
  return f.status !== "In use" ? f.status : k.tone === "bad" ? "Not approved" : k.tone === "warn" ? "Check" : "OK";
}

export function facilityCsvRow(f: Facility & { owner_name?: string | null; artifact_title?: string | null }, k: FacilityCheck): string[] {
  const state = facilityState(f, k);
  return [f.name, f.location, f.kind, f.status, f.approved_level, f.approval_ref, f.approved_by, f.approved_on ?? "", f.review_due ?? "", state, k.problems.join(" "), k.warnings.join(" "), f.notes, f.owner_name ?? "", f.artifact_title ?? ""];
}

/** Reminder digest entries: approvals of facilities in use whose review is past due or due within the lead time. */
export function facilityReminders(s: { id: number; name: string }, rows: (Facility & { id: number })[], today: string): Reminder[] {
  return rows.filter((f) => f.status === "In use" && (RANK[f.approved_level] ?? 0) > 0 && f.review_due).flatMap((f) => {
    const left = days(today, f.review_due!);
    if (left > FACILITY_REVIEW_LEAD_DAYS) return [];
    // A named owner gets it instead of the system's ISSM, ISSO and SO.
    const owned = !!f.owner_id && f.owner_active !== 0;
    const who = owned ? { roles: [] as string[], users: [f.owner_id!] } : { roles: ["ISSM", "ISSO", "SO"] };
    const pre = owned ? "Assigned to you: " : "";
    return [{ system_id: s.id, system: s.name, kind: "Facility" as const, urgency: left < 0 ? "Overdue" as const : "Due soon" as const, due: f.review_due,
      path: `/systems/${s.id}/inventory/facilities?edit=${f.id}#facility-form`, ...who,
      title: left < 0 ? `${pre}${f.name}: the ${f.approved_level} approval review was due ${f.review_due}.` : `${pre}${f.name}: the ${f.approved_level} approval review is due ${f.review_due}.` }];
  });
}

export const FACILITY_CONTROLS = ["pe-2", "pe-3", "pe-18"] as const;
export function facilityControlLine(classification: string, rows: { f: Facility; k: FacilityCheck }[], problems: string[]): string {
  const live = rows.filter((x) => x.f.status === "In use");
  if (!live.length) return problems[0] ?? "No facilities recorded.";
  const head = `${live.length} facilit${live.length === 1 ? "y" : "ies"} in use`;
  if (!NEEDED[classification]) return `${head}; the system is not classified, so approvals for classified processing are not checked.`;
  return problems.length ? `${head}; ${problems.length} not approved for ${classification} or missing an approval.` : `${head}, each approved for ${classification} or higher.`;
}

/**
 * A facility as an OSCAL metadata location. Address always carries addr-lines (the location text, or the name), and the
 * kind and approval go in remarks rather than invented property names.
 */
export function facilityLocation(f: Facility & { id: number }, uuid: string) {
  const approval = f.approved_level && f.approved_level !== "None"
    ? `Approved for ${f.approved_level}${[f.approval_ref, f.approved_by].filter(Boolean).length ? ` (${[f.approval_ref, f.approved_by].filter(Boolean).join(", ")})` : ""}${f.review_due ? `, review due ${f.review_due}` : ""}.`
    : "No approval for classified processing recorded.";
  return {
    uuid, title: f.name,
    address: { "addr-lines": [f.location.trim() || f.name] },
    remarks: [f.kind ? `Kind: ${f.kind}.` : "", approval, f.status === "Planned" ? "Planned, not yet in use." : ""].filter(Boolean).join(" "),
  };
}

export const FACILITY_FILTERS = [["attention", "Needs attention"], ["review", "Review due within 90 days"], ["unowned", "No owner"], ["all", "All in use"]] as const;
export type FacilityFilter = (typeof FACILITY_FILTERS)[number][0];
export const facilityFilterOf = (v: string | null | undefined): FacilityFilter => (FACILITY_FILTERS.some(([k]) => k === v) ? (v as FacilityFilter) : "attention");
/** Whether a facility in use belongs under the filter. Planned and retired facilities are not listed. */
export function facilityMatches(f: Facility, k: FacilityCheck, filter: FacilityFilter, today: string): boolean {
  if (f.status !== "In use") return false;
  if (filter === "all") return true;
  if (filter === "attention") return k.tone !== "ok";
  if (filter === "unowned") return !f.owner_id || f.owner_active === 0;
  return !!f.review_due && (RANK[f.approved_level] ?? 0) > 0 && days(today, f.review_due) <= FACILITY_REVIEW_LEAD_DAYS;
}

/** Find a column by any of its header names (case and spacing ignored). */
const colOf = (head: string[], ...names: RegExp[]) => head.findIndex((h) => names.some((re) => re.test(h.trim())));

/**
 * Facilities from a spreadsheet, such as a security office's list of approved areas or this app's own CSV. Facility is
 * required; Kind, Status and Approved For must be the listed values when given. The same date rules as the form apply.
 */
export type FacilityImport = Facility & { owner_text: string; document_text: string; line: number };
export function parseFacilityRows(rows: string[][], today: string): { entries: FacilityImport[]; errors: string[] } {
  const errors: string[] = [], entries: FacilityImport[] = [];
  const hi = rows.findIndex((r) => r.some((c) => /^(facility|name|area|room)$/i.test((c ?? "").trim())));
  if (hi < 0) return { entries, errors: ["No header row with a Facility column."] };
  const head = (rows[hi] ?? []).map((c) => (c ?? "").trim());
  const i = {
    name: colOf(head, /^(facility|name|area|room)$/i), location: colOf(head, /^(location|address|building)$/i), kind: colOf(head, /^(kind|type)$/i), status: colOf(head, /^status$/i),
    level: colOf(head, /^(approved for|approval level|level|classification)$/i), ref: colOf(head, /^(approval reference|accreditation|accreditation id|reference)$/i),
    by: colOf(head, /^(approved by|approving authority|authority)$/i), on: colOf(head, /^(approved on|approval date|accredited on)$/i),
    due: colOf(head, /^(review due|re-?inspection due|expires|review date)$/i), notes: colOf(head, /^notes?$/i),
    owner: colOf(head, /^owner$/i), doc: colOf(head, /^(approval document|document)$/i),
  };
  const pick = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());
  const seen = new Set<string>();
  rows.slice(hi + 1).forEach((r, k) => {
    const line = hi + k + 2, cell = (j: number) => (j >= 0 ? (r[j] ?? "").trim() : "");
    if (!r.some((c) => (c ?? "").trim())) return;
    const name = cell(i.name);
    if (!name) { errors.push(`Row ${line}: no Facility.`); return; }
    if (seen.has(name.toLowerCase())) { errors.push(`Row ${line}: ${name} appears more than once.`); return; }
    seen.add(name.toLowerCase());
    const date = (j: number, label: string) => { try { return isoDate(cell(j)); } catch { errors.push(`Row ${line}: ${label} "${cell(j)}" is not a date.`); return null; } };
    const approved_on = date(i.on, "Approved On"), review_due = date(i.due, "Review Due");
    if (approved_on && approved_on > today) errors.push(`Row ${line}: the approval date ${approved_on} is in the future.`);
    if (approved_on && review_due && review_due < approved_on) errors.push(`Row ${line}: the review date is before the approval date.`);
    const kind = cell(i.kind) ? pick(FACILITY_KINDS, cell(i.kind)) : "", status = cell(i.status) ? pick(FACILITY_STATUSES, cell(i.status)) : "In use";
    const level = cell(i.level) ? (/^ts\/sci$/i.test(cell(i.level)) ? "Top Secret/SCI" : /^ts$/i.test(cell(i.level)) ? "Top Secret" : pick(APPROVED_LEVELS, cell(i.level))) : "";
    if (kind === undefined) errors.push(`Row ${line}: kind "${cell(i.kind)}" is not one of ${FACILITY_KINDS.join(", ")}.`);
    if (status === undefined) errors.push(`Row ${line}: status "${cell(i.status)}" is not one of ${FACILITY_STATUSES.join(", ")}.`);
    if (level === undefined) errors.push(`Row ${line}: approved for "${cell(i.level)}" is not one of ${APPROVED_LEVELS.join(", ")}.`);
    entries.push({ name: name.slice(0, 300), location: cell(i.location).slice(0, 300), kind: kind ?? "", status: status ?? "In use", approved_level: level ?? "",
      approval_ref: cell(i.ref).slice(0, 200), approved_by: cell(i.by).slice(0, 200), approved_on, review_due, notes: cell(i.notes).slice(0, 4000), owner_text: cell(i.owner), document_text: cell(i.doc), line });
  });
  if (!entries.length && !errors.length) errors.push("No rows to import.");
  return { entries, errors };
}
