// Maintenance log (MA-2, MA-3(2), MA-4, MA-5; SP 800-171 3.7.1 to 3.7.6 and Rev. 3 03.07.04 to 03.07.06; CMMC MA.L2-3.7.x):
// each maintenance action on the system, when and what, who did it, who approved it and who escorted anyone without the
// required access, whether it was done on site, remotely or off site, what left the facility and how its media were
// handled, and the check afterward that the security controls still work. Pure: checks, summary, reminders and CSV rows.

import type { Reminder } from "./reminder-core.ts";
import { componentsByName, matchComponent } from "./component-match-core.ts";

export const KINDS = ["Preventive", "Corrective", "Diagnostic", "Upgrade or patch", "Inspection", "Other"] as const;
export const MODES = ["On site", "Nonlocal (remote)", "Off site"] as const;
/** Media holding diagnostic or test programs brought in for the work (MA-3(2); 3.7.4). */
export const DIAG_MEDIA = ["None used", "Scanned before use", "Not scanned"] as const;
/** How storage media were handled before equipment left for off-site maintenance (MA-2d; 3.7.3). */
export const OFFSITE_MEDIA = ["Media removed before it left", "Sanitized before it left", "No storage media"] as const;

export type MaintRecord = {
  id: number; component_id: number | null; performed_on: string; kind: string; mode: string; description: string;
  performed_by: string; organization: string; authorized: number; escort: string; approved_by: string; tools: string;
  diag_media: string; mfa: number; session_ended: number; removed: string; offsite_media: string; sanitization_id: number | null;
  checked_by: string; checked_on: string | null; artifact_id: number | null; notes: string;
};
export type MaintDraft = Omit<MaintRecord, "id">;

/** One entry on the list of authorized maintenance organizations or personnel (MA-5a). A blank name lists the whole organization. */
export type RosterEntry = { id: number; name: string; organization: string; access: string; unescorted: number; authorized_until: string | null; notes: string };

const same = (a: string, b: string) => !!a.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The list entry covering a record's maintainer on its date: the named person first, else their organization listed as a whole. */
export function rosterMatch(r: Pick<MaintRecord, "performed_by" | "organization" | "performed_on">, roster: RosterEntry[]): RosterEntry | null {
  const current = roster.filter((e) => !e.authorized_until || e.authorized_until >= r.performed_on);
  return current.find((e) => e.name.trim() && same(e.name, r.performed_by)) ?? current.find((e) => !e.name.trim() && same(e.organization, r.organization)) ?? null;
}

/**
 * Whether the maintainer could work without an escort. With a list kept, the list decides (an entry allowing unescorted
 * work, current on the date); without one, the record's own "on the authorized list" answer stands.
 */
export const mayWorkAlone = (r: MaintRecord, roster: RosterEntry[] = []) => (roster.length ? !!rosterMatch(r, roster)?.unescorted : !!r.authorized);

export const rosterState = (e: RosterEntry, today: string) => (e.authorized_until && e.authorized_until < today ? "Expired" : "Current");

/** What needs attention in one record. */
export function checkMaintenance(r: MaintRecord, roster: RosterEntry[] = []): string[] {
  const out: string[] = [];
  const offsite = r.mode === "Off site", remote = r.mode === "Nonlocal (remote)";
  const listed = roster.length ? rosterMatch(r, roster) : null;
  if (!r.approved_by.trim()) out.push(offsite ? "Removing equipment for off-site maintenance needs explicit approval; record who approved it (MA-2c)." : "Record who approved the maintenance (MA-2b).");
  if (roster.length && !listed && r.authorized) out.push("Marked as on the authorized list, but no current entry on the list matches the maintainer or their organization (MA-5a).");
  if (!mayWorkAlone(r, roster) && !r.escort.trim()) out.push(listed
    ? (remote ? "On the list only with supervision: record who monitored the session (MA-4a, MA-5b)." : "On the list only with an escort: record who escorted the work (MA-5b, MA-5c).")
    : remote ? "The maintainer is not on the authorized list: record who monitored the session (MA-4a, MA-5c; 3.7.6)."
      : "The maintainer is not on the authorized list: record the escort with the required access who supervised the work (MA-5c; 3.7.6).");
  if (remote && !r.mfa) out.push("Nonlocal maintenance sessions need multifactor authentication (MA-4c; 3.7.5).");
  if (remote && !r.session_ended) out.push("Record that the nonlocal sessions and network connections were ended when the work was done (MA-4e; 3.7.5).");
  if (offsite && !r.offsite_media) out.push("Equipment leaving for off-site maintenance must have its media removed or sanitized first (MA-2d; 3.7.3).");
  if (r.diag_media === "Not scanned") out.push("Media with diagnostic or test programs must be checked for malicious code before use (MA-3(2); 3.7.4).");
  if (!r.checked_by.trim()) out.push("Record who checked that the affected security controls still work afterward (MA-2e).");
  return out;
}

export function maintenanceSummary(list: MaintRecord[], today: string, roster: RosterEntry[] = []) {
  const yearAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const recent = list.filter((r) => r.performed_on >= yearAgo);
  const remote = list.filter((r) => r.mode === "Nonlocal (remote)");
  return {
    total: list.length, lastYear: recent.length,
    attention: list.filter((r) => checkMaintenance(r, roster).length).length,
    nonlocal: recent.filter((r) => r.mode === "Nonlocal (remote)").length,
    offsite: recent.filter((r) => r.mode === "Off site").length,
    noMfa: remote.filter((r) => !r.mfa).length,
    openSession: remote.filter((r) => !r.session_ended).length,
    unescorted: list.filter((r) => !mayWorkAlone(r, roster) && !r.escort.trim()).length,
    unapproved: list.filter((r) => !r.approved_by.trim()).length,
    offsiteMedia: list.filter((r) => r.mode === "Off site" && !r.offsite_media).length,
    unscanned: list.filter((r) => r.diag_media === "Not scanned").length,
    unchecked: list.filter((r) => !r.checked_by.trim()).length,
    last: list.reduce<string | null>((m, r) => (!m || r.performed_on > m ? r.performed_on : m), null),
  };
}
export type MaintSummary = ReturnType<typeof maintenanceSummary>;

/** The controls whose pages show the log, and what each one looks at. */
export const MAINT_CONTROLS = ["ma-2", "ma-2.1", "ma-2.2", "ma-3", "ma-3.2", "ma-4", "ma-5"] as const;

/** One line for a control's page about what the log shows for that control. */
export function maintenanceControlLine(control: string, s: MaintSummary): string {
  const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
  if (!s.total) return "Nothing in the maintenance log yet.";
  switch (control) {
    case "ma-3": case "ma-3.2":
      return s.unscanned ? `${n(s.unscanned, "record")} used diagnostic media not checked for malicious code.` : "No record used diagnostic media without checking it.";
    case "ma-4":
      return s.nonlocal || s.noMfa || s.openSession
        ? `${n(s.nonlocal, "nonlocal session")} in the last year; ${s.noMfa} without multifactor authentication, ${s.openSession} not recorded as ended.`
        : "No nonlocal maintenance recorded in the last year.";
    case "ma-5":
      return s.unescorted ? `${n(s.unescorted, "record")} by personnel not on the authorized list, with no escort recorded.` : "Every record names authorized personnel or an escort.";
    default:
      return `${n(s.lastYear, "record")} in the last year, last ${s.last}; ${s.unapproved} without an approver, ${s.unchecked} without a check of the controls afterward, ${s.offsiteMedia} off site with no media handling recorded.`;
  }
}

/** Entries on the authorized maintenance list are reminded about this many days before they end. */
export const ROSTER_LEAD_DAYS = 30;

/** Records still needing attention this many days after the work go in the digest. */
export const SETTLE_DAYS = 7;

/** One digest item per system for maintenance records still needing attention a week after the work, to the ISSO and ISSM. */
export function maintenanceReminders(s: { id: number; name: string }, list: MaintRecord[], today: string, roster: RosterEntry[] = []): Reminder[] {
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - SETTLE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const late = list.filter((r) => r.performed_on <= cutoff && checkMaintenance(r, roster).length);
  const out: Reminder[] = [];
  if (late.length) {
    const oldest = late.reduce((m, r) => (r.performed_on < m ? r.performed_on : m), late[0].performed_on);
    out.push({ system_id: s.id, system: s.name, kind: "Review", urgency: "Waiting", due: null, path: `/systems/${s.id}/inventory/maintenance`, roles: ["ISSO", "ISSM"],
      title: `${late.length} maintenance record${late.length === 1 ? "" : "s"} need${late.length === 1 ? "s" : ""} attention, the oldest from ${oldest} (MA-2).` });
  }
  // Entries on the authorized maintenance list ending within 30 days, so they are renewed or removed before the next visit.
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + ROSTER_LEAD_DAYS * 86_400_000).toISOString().slice(0, 10);
  const ending = roster.filter((e) => e.authorized_until && e.authorized_until >= today && e.authorized_until <= soon);
  if (ending.length) {
    const first = ending.reduce((m, e) => (e.authorized_until! < m ? e.authorized_until! : m), ending[0].authorized_until!);
    out.push({ system_id: s.id, system: s.name, kind: "Review", urgency: "Due soon", due: first, path: `/systems/${s.id}/inventory/maintenance#personnel`, roles: ["ISSO", "ISSM"],
      title: `${ending.length === 1 ? `${ending[0].name || ending[0].organization}'s maintenance authorization ends` : `${ending.length} maintenance authorizations end`} ${ending.length === 1 ? first : `from ${first}`} (MA-5).` });
  }
  return out;
}

export const MAINT_CSV_HEAD = ["Date", "Kind", "Where", "Component", "Description", "Performed By", "Organization", "On Authorized List", "Escort or Monitor",
  "Approved By", "Tools", "Diagnostic Media", "Multifactor Authentication", "Session Ended", "Removed or Replaced", "Media Before Leaving", "Controls Checked By",
  "Checked On", "Work Order", "Attention", "Notes"];
export function maintCsvRow(r: MaintRecord & { component_name?: string | null; artifact_title?: string | null }, roster: RosterEntry[] = []): string[] {
  const remote = r.mode === "Nonlocal (remote)";
  const yn = (v: number | boolean) => (v ? "Yes" : "No");
  return [r.performed_on, r.kind, r.mode, r.component_name ?? "", r.description, r.performed_by, r.organization, yn(mayWorkAlone(r, roster)), r.escort, r.approved_by, r.tools,
    r.diag_media, remote ? yn(r.mfa) : "", remote ? yn(r.session_ended) : "", r.removed, r.offsite_media, r.checked_by, r.checked_on ?? "", r.artifact_title ?? "",
    checkMaintenance(r, roster).join(" "), r.notes];
}

/* ---------------- import from a spreadsheet (a ticketing or vendor service export, or the log's own CSV) ---------------- */

const pick = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());
/** The kind of work from the words a ticket uses, else Other. */
export function kindOf(text: string): (typeof KINDS)[number] {
  const v = text.toLowerCase();
  return pick(KINDS, text) as (typeof KINDS)[number] | undefined
    ?? (/prevent|scheduled|routine|\bpm\b/.test(v) ? "Preventive" : /upgrade|patch|update|firmware/.test(v) ? "Upgrade or patch" : /diagnos|troubleshoot/.test(v) ? "Diagnostic"
      : /inspect/.test(v) ? "Inspection" : /correct|repair|replace|fail|broke|fix/.test(v) ? "Corrective" : "Other");
}
/** Where the work was done from the words used: remote and nonlocal sessions, depot and RMA returns, else on site. */
export function modeOf(text: string): (typeof MODES)[number] {
  const v = text.toLowerCase();
  return pick(MODES, text) as (typeof MODES)[number] | undefined
    ?? (/remote|nonlocal|non-local|vpn|webex|teams/.test(v) ? "Nonlocal (remote)" : /off.?site|depot|\brma\b|returned to vendor|shipped/.test(v) ? "Off site" : "On site");
}

/**
 * Records from a spreadsheet whose first row is its header: the columns this log exports, or a ticketing export's
 * (Opened, Short description, Assigned to, Company, Configuration item). Each row needs a date and a description. Answers a
 * ticket does not carry (approval, escort, the check afterward) are left blank, so those records show what still needs
 * recording. Components are matched by name; an unknown name is noted and left unlinked.
 */
export function maintFromRows(rows: string[][], components: { id: number; name: string }[], isoDate: (v: string) => string | null): { items: MaintDraft[]; errors: string[]; notes: string[] } {
  const [head, ...body] = rows;
  if (!head) return { items: [], errors: ["The file is empty."], notes: [] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    date: col(/^date$/, /^performed on/, /^(opened|start(ed)?|work date|service date)/, /date/), kind: col(/^kind$/, /^(type|category|work type)$/),
    mode: col(/^where$/, /^(mode|location type|delivery)$/, /remote/), comp: col(/^component$/, /^(configuration item|ci|asset|host(name)?)$/),
    desc: col(/^description$/, /^short description$/, /^(summary|work performed|work notes|details)$/, /description/),
    by: col(/^performed by$/, /^(assigned to|technician|engineer|resolved by)$/), org: col(/^organization$/, /^(company|vendor)$/),
    approved: col(/^approved by$/, /approv/), escort: col(/^escort/, /monitor/), tools: col(/^tools?/), removed: col(/^removed/, /replaced|parts/),
    checked: col(/^controls checked by$/, /^(checked by|verified by)$/), checkedOn: col(/^checked on$/, /^verified on$/), notes: col(/^notes?$/, /^comments?$/),
  };
  if (c.date < 0 || c.desc < 0) return { items: [], errors: ['Need a "Date" column and a "Description" column in the first row.'], notes: [] };
  const byName = componentsByName(components);
  const items: MaintDraft[] = [], errors: string[] = [], notes: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  body.forEach((r, i) => {
    const g = (k: number, max = 200) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const row = i + 2;
    if (r.every((x) => !(x ?? "").trim())) return;
    let date: string | null = null;
    try { date = isoDate(g(c.date)); } catch { /* reported below */ }
    if (!date || date > today) { errors.push("Row " + row + ": no usable date."); return; }
    const description = g(c.desc, 2000);
    if (!description) { errors.push("Row " + row + ": no description."); return; }
    let checked_on: string | null = null;
    try { checked_on = isoDate(g(c.checkedOn)); } catch { notes.push("Row " + row + ": checked-on date is not a date; left blank."); }
    const compName = g(c.comp);
    const hit = compName ? matchComponent(byName, compName) : null;
    const component_id = hit && "id" in hit ? hit.id : null;
    if (hit && "why" in hit) notes.push("Row " + row + ': component "' + compName + (hit.why === "ambiguous" ? '" matches more than one component in the inventory; left unlinked.' : '" is not in the inventory; left unlinked.'));
    const mode = modeOf(g(c.mode) || (c.mode < 0 ? description : ""));
    items.push({
      component_id, performed_on: date, kind: kindOf(g(c.kind) || description), mode, description,
      performed_by: g(c.by), organization: g(c.org), authorized: 0, escort: g(c.escort), approved_by: g(c.approved), tools: g(c.tools, 500),
      diag_media: "", mfa: 0, session_ended: 0, removed: g(c.removed, 1000), offsite_media: "", sanitization_id: null,
      checked_by: g(c.checked), checked_on: checked_on && checked_on >= date ? checked_on : null, artifact_id: null, notes: g(c.notes, 4000),
    });
  });
  return { items, errors, notes };
}

const lc = (v: string) => v.trim().toLowerCase();
/** The imported records not already logged: the same date, description and maintainer is the same record. */
export function unloggedMaintenance<T extends Pick<MaintDraft, "performed_on" | "description" | "performed_by">>(existing: Pick<MaintDraft, "performed_on" | "description" | "performed_by">[], items: T[]): { fresh: T[]; skipped: number } {
  const key = (r: Pick<MaintDraft, "performed_on" | "description" | "performed_by">) => r.performed_on + "|" + lc(r.description) + "|" + lc(r.performed_by);
  const seen = new Set(existing.map(key));
  const fresh: T[] = [];
  let skipped = 0;
  for (const r of items) { const k = key(r); if (seen.has(k)) { skipped++; continue; } seen.add(k); fresh.push(r); }
  return { fresh, skipped };
}

export const ROSTER_CSV_HEAD = ["Name", "Organization", "Access Held", "Without an Escort", "Authorized Until", "State", "Notes"];
export const rosterCsvRow = (e: RosterEntry, today: string): string[] =>
  [e.name, e.organization, e.access, e.unescorted ? "Yes" : "No, escort required", e.authorized_until ?? "", rosterState(e, today), e.notes];
