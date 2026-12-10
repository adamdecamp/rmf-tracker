// Security directives (SI-5): orders and directives from outside the system, such as JFHQ-DODIN TASKORDs and FRAGORDs,
// CISA emergency and binding operational directives, and agency memos, and each system's response to them. SI-5 d asks
// that security directives be implemented within their time frames, or that the issuing organization be told the degree
// of noncompliance. Pure.
import { isDate } from "./accred-core.ts";
import { ORG, type Reminder } from "./reminder-core.ts";
import { parsePackageQuery } from "./packages-core.ts";
import { parseRange } from "./versions-core.ts";

export const KINDS = ["TASKORD", "FRAGORD", "OPORD", "EXORD", "WARNORD", "CTO", "CISA Emergency Directive", "CISA Binding Operational Directive", "Agency directive or memo", "Other"] as const;
export const RESPONSES = ["Not started", "Acknowledged", "In progress", "Extension requested", "Compliant", "Mitigated", "Not applicable", "Non-compliant"] as const;
/** Carried out, covered another way, or not applicable to the system. */
export const DONE: ReadonlySet<string> = new Set(["Compliant", "Mitigated", "Not applicable"]);
/** Reported to the issuer as not met (SI-5 d), with a POA&M item tracking the gap. */
export const NOT_MET = "Non-compliant";
/** Responses that need an explanation in the notes, and what it is. */
export const NEEDS_NOTE: Record<string, string> = {
  "Not applicable": "why it doesn't apply", Mitigated: "what covers it instead", "Non-compliant": "the degree of noncompliance reported to the issuer",
  "Extension requested": "the extension asked for, and why",
};
export const DUE_SOON_DAYS = 7;

export type Directive = {
  id: number; number: string; kind: string; title: string; issuer: string;
  issued_on: string | null; ack_due: string | null; comply_due: string | null; report_due: string | null;
  actions: string; reference: string; controls: string; pkg_query: string; pkg_versions: string;
  status: string; closed_note: string;
  /** When the compliance report went to the issuer, and its reference (SI-5 d). */
  reported_on: string | null; report_ref: string;
  /** The organization above whose RAMP it was pulled from, and when it last came or changed (v127). */
  received_from?: string | null; received_at?: string | null;
  /** The organization above closed or rescinded it (v128); closing it here stays a person's decision. */
  closed_above_at?: string | null; closed_above_note?: string;
};
export type DirectiveInput = Omit<Directive, "id" | "status" | "closed_note" | "reported_on" | "report_ref" | "received_from" | "received_at" | "closed_above_at" | "closed_above_note">;

/** The e-mail to directive managers after the daily pull brought new or changed directives from the organization above. */
export function receivedNotice(from: string, added: string[], changed: { number: string; fields: string[] }[], closed: { number: string; note: string }[] = [], via = "this installation's daily pull") {
  const n = added.length + changed.length + closed.length;
  const subject = added.length && !changed.length && !closed.length ? `${added.length} new security directive${added.length === 1 ? "" : "s"} from ${from}`
    : changed.length && !added.length && !closed.length ? `${changed.length} security directive${changed.length === 1 ? "" : "s"} changed by ${from}`
    : closed.length && !added.length && !changed.length ? `${closed.length} security directive${closed.length === 1 ? "" : "s"} closed by ${from}`
    : `${n} security directives new, changed or closed from ${from}`;
  const lines = [
    ...(added.length ? [`New (add the systems each applies to):`, ...added.slice(0, 20).map((x) => `  ${x}`), ...(added.length > 20 ? [`  and ${added.length - 20} more`] : [])] : []),
    ...(changed.length ? [`Changed:`, ...changed.slice(0, 20).map((c) => `  ${c.number}: ${c.fields.join(", ")}`), ...(changed.length > 20 ? [`  and ${changed.length - 20} more`] : [])] : []),
    ...(closed.length ? [`Closed by them (close each here once your systems are done, or if it was rescinded):`, ...closed.slice(0, 20).map((c) => `  ${c.number}${c.note ? `: ${c.note.slice(0, 200)}` : ""}`), ...(closed.length > 20 ? [`  and ${closed.length - 20} more`] : [])] : []),
  ];
  return { subject, body: `${from} ${added.length || changed.length ? "passed on security directives" : "closed security directives it had passed on"}, and ${via} recorded ${added.length || changed.length ? "them" : "that"}.\n\n${lines.join("\n")}` };
}
export type DirResponse = {
  directive_id: number; system_id: number; status: string;
  acknowledged_on: string | null; completed_on: string | null; extension_to: string | null;
  notes: string; artifact_id: number | null; poam_id: number | null;
};
export type ResponseInput = Pick<DirResponse, "status" | "acknowledged_on" | "completed_on" | "extension_to" | "notes" | "artifact_id">;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** What is wrong with a directive as entered, or null. */
export function directiveProblem(d: DirectiveInput): string | null {
  if (!d.number.trim()) return "Give the directive's number, such as TASKORD 26-0042.";
  if (!d.title.trim()) return "Give the directive a title.";
  if (!(KINDS as readonly string[]).includes(d.kind)) return "Choose the kind of directive.";
  const dates = [["issued_on", "date issued"], ["ack_due", "acknowledge-by date"], ["comply_due", "compliance date"], ["report_due", "report-by date"]] as const;
  for (const [k, label] of dates) { const v = d[k]; if (v && !isDate(v)) return `The ${label} isn't a date.`; }
  if (d.issued_on && d.comply_due && d.comply_due < d.issued_on) return "The compliance date is before the date issued.";
  if (d.ack_due && d.comply_due && d.ack_due > d.comply_due) return "The acknowledge-by date is after the compliance date.";
  if (d.pkg_query.trim() && !parsePackageQuery(d.pkg_query)) return "The package to look for isn't a name, package URL or CPE that can be read.";
  if (!d.pkg_query.trim() && d.pkg_versions.trim()) return "Give the package the affected versions are for.";
  const r = parseRange(d.pkg_versions);
  if (r.error) return `Affected versions: ${r.error}`;
  return null;
}

/** What is wrong with a system's response as entered, or null. */
export function responseProblem(d: Pick<Directive, "comply_due">, r: ResponseInput, today: string): string | null {
  if (!(RESPONSES as readonly string[]).includes(r.status)) return "Choose a response.";
  const dates = [["acknowledged_on", "acknowledged"], ["completed_on", "completed"], ["extension_to", "extension"]] as const;
  for (const [k, label] of dates) { const v = r[k]; if (v && !isDate(v)) return `The ${label} date isn't a date.`; }
  if (r.acknowledged_on && r.acknowledged_on > today) return "The acknowledged date is in the future.";
  if (r.completed_on && r.completed_on > today) return "The completed date is in the future.";
  if (r.extension_to && d.comply_due && r.extension_to <= d.comply_due) return `An extension has to run past the compliance date (${d.comply_due}).`;
  const why = NEEDS_NOTE[r.status];
  if (why && !r.notes.trim()) return `Record ${why} in the notes.`;
  return null;
}

/**
 * A response as it will be saved. Recording progress dates the acknowledgment and recording completion dates itself, unless
 * a date was given; only done responses keep a completion date. With `keep` (several systems at once), a blank field keeps
 * each system's own value, and each keeps its own evidence.
 */
export function mergeResponse(prev: Omit<ResponseInput, "status"> & { status: string }, input: ResponseInput, day: string, keep = false): ResponseInput {
  const r: ResponseInput = keep
    ? { status: input.status, acknowledged_on: input.acknowledged_on || prev.acknowledged_on, completed_on: input.completed_on || (DONE.has(prev.status) ? prev.completed_on : null),
        extension_to: input.extension_to || prev.extension_to, notes: input.notes.trim() || prev.notes, artifact_id: prev.artifact_id }
    : { ...input };
  r.notes = r.notes.trim().slice(0, 4000);
  if (r.status !== "Not started" && !r.acknowledged_on) r.acknowledged_on = day;
  if (!DONE.has(r.status)) r.completed_on = null;
  else if (!r.completed_on) r.completed_on = day;
  return r;
}

export type RespState = { state: "Done" | "Not met" | "Closed" | "Overdue" | "Not acknowledged" | "Due soon" | "Open"; due: string | null; tone: "ok" | "bad" | "warn" | "" };

/**
 * Where one system's response stands. An open response falls due on the extension granted, if any, else on the
 * directive's compliance date. It is "Not acknowledged" while nothing has been recorded past the acknowledge-by date.
 * Once a directive is closed (finished, rescinded or superseded), responses still open show as Closed, not overdue.
 */
export function responseState(d: Pick<Directive, "ack_due" | "comply_due" | "status">, r: Pick<DirResponse, "status" | "extension_to" | "acknowledged_on">, today: string): RespState {
  if (DONE.has(r.status)) return { state: "Done", due: null, tone: "ok" };
  if (r.status === NOT_MET) return { state: "Not met", due: null, tone: "bad" };
  if (d.status === "Closed") return { state: "Closed", due: null, tone: "" };
  const due = r.extension_to || d.comply_due || null;
  if (due && due < today) return { state: "Overdue", due, tone: "bad" };
  if (r.status === "Not started" && !r.acknowledged_on && d.ack_due && d.ack_due < today) return { state: "Not acknowledged", due: d.ack_due, tone: "bad" };
  if (due && daysBetween(today, due) <= DUE_SOON_DAYS) return { state: "Due soon", due, tone: "warn" };
  return { state: "Open", due, tone: "" };
}

/** The compliance report to the issuer: sent, or due by the report-by date. Null when no report is asked for, or the directive closed unreported. */
export function reportState(d: Pick<Directive, "report_due" | "reported_on" | "status">, today: string): { state: "Reported" | "Overdue" | "Due soon" | "Due"; tone: "ok" | "bad" | "warn" | "" } | null {
  if (d.reported_on) return { state: "Reported", tone: "ok" };
  if (!d.report_due || d.status === "Closed") return null;
  if (d.report_due < today) return { state: "Overdue", tone: "bad" };
  return daysBetween(today, d.report_due) <= 3 ? { state: "Due soon", tone: "warn" } : { state: "Due", tone: "" };
}

export function directiveSummary(d: Pick<Directive, "ack_due" | "comply_due" | "status">, rs: Pick<DirResponse, "status" | "extension_to" | "acknowledged_on">[], today: string) {
  const st = rs.map((r) => responseState(d, r, today).state);
  const c = (s: RespState["state"]) => st.filter((x) => x === s).length;
  const done = c("Done"), notMet = c("Not met");
  return { systems: rs.length, done, notMet, open: rs.length - done - notMet, overdue: c("Overdue"), notAcknowledged: c("Not acknowledged"), dueSoon: c("Due soon"), pct: rs.length ? Math.round((100 * done) / rs.length) : null };
}

/** The first control named in a directive's related controls ("SI-2, CM-6"), for its POA&M items; SI-5 otherwise. */
export function firstControl(controls: string): string {
  return (controls.match(/\b[a-z]{2}-\d+(\s*\(\d+\)|\.\d+)?/i)?.[0] ?? "si-5").replace(/\s+/g, "");
}

/** Digest reminders for the system teams: new, unacknowledged, due soon and overdue responses to open directives. */
export function directiveReminders(d: Directive, rs: (Pick<DirResponse, "system_id" | "status" | "extension_to" | "acknowledged_on"> & { system: string })[], today: string): Reminder[] {
  if (d.status === "Closed") return [];
  const out: Reminder[] = [];
  for (const r of rs) {
    const k = responseState(d, r, today);
    const base = { system_id: r.system_id, system: r.system, kind: "Directive" as const, path: `/directives/${d.id}#s${r.system_id}`, roles: ["SO", "ISSM", "ISSO"] };
    if (k.state === "Overdue") out.push({ ...base, urgency: "Overdue", due: k.due, title: `${d.number}: compliance was due ${k.due}${r.extension_to ? " (extended)" : ""}. Carry it out, or report the degree of noncompliance to ${d.issuer || "the issuer"} (SI-5).` });
    else if (k.state === "Not acknowledged") out.push({ ...base, urgency: "Overdue", due: k.due, title: `${d.number}: acknowledge receipt (due ${k.due}).` });
    else if (k.state === "Due soon") out.push({ ...base, urgency: "Due soon", due: k.due, title: `${d.number}: compliance due ${k.due}. ${d.title}` });
    else if (k.state === "Open" && r.status === "Not started") out.push({ ...base, urgency: "Waiting", due: d.ack_due ?? k.due, title: `${d.number} applies to this system: ${d.title}${d.ack_due ? `. Acknowledge by ${d.ack_due}` : ""}${k.due ? `; comply by ${k.due}` : ""}.` });
  }
  return out;
}

/** The organization's reminder about a compliance report due to the issuer: to administrators, who record directives. */
export function directiveReportReminder(d: Directive, today: string): Reminder | null {
  const r = reportState(d, today);
  if (!r || (r.state !== "Overdue" && r.state !== "Due soon")) return null;
  return { ...ORG, kind: "Directive", urgency: r.state === "Overdue" ? "Overdue" : "Due soon", due: d.report_due, path: `/directives/${d.id}#report`, roles: ["ADMIN"],
    title: `${d.number}: the compliance report to ${d.issuer || "the issuer"} ${r.state === "Overdue" ? "was" : "is"} due ${d.report_due} (SI-5).` };
}

export const DIRECTIVE_CSV_HEAD = ["Directive", "Kind", "Title", "Issuer", "Issued", "Acknowledge By", "Comply By", "Report By", "Report Sent", "System", "Response", "State", "Due",
  "Acknowledged", "Completed", "Extension To", "POA&M", "Notes", "Received From", "Closed Above"];
const csvHead = (d: Directive) => [d.number, d.kind, d.title, d.issuer, d.issued_on ?? "", d.ack_due ?? "", d.comply_due ?? "", d.report_due ?? "", d.reported_on ?? ""];
const csvTail = (d: Directive) => [d.received_from ?? "", d.closed_above_at ?? ""];
export function directiveCsvRow(d: Directive, r: DirResponse & { system: string }, today: string): string[] {
  const k = responseState(d, r, today);
  return [...csvHead(d), r.system, r.status, k.state, k.due ?? "",
    r.acknowledged_on ?? "", r.completed_on ?? "", r.extension_to ?? "", r.poam_id ? `#${r.poam_id}` : "", r.notes, ...csvTail(d)];
}
/** A directive with no systems yet (or none the user can see), as one CSV row with the response columns blank. */
export const directiveCsvBare = (d: Directive): string[] => [...csvHead(d), ...Array(DIRECTIVE_CSV_HEAD.length - 11).fill(""), ...csvTail(d)];

/** Days a directive may stay open here after the organization above closed it before the reminder says overdue. */
export const CLOSED_ABOVE_DAYS = 14;
/** Directive managers: an open directive the organization above closed or rescinded, until someone closes it here. */
export function closedAboveReminder(d: Directive, users: number[], today: string): Reminder | null {
  if (d.status === "Closed" || !d.closed_above_at || !users.length) return null;
  const due = addDays(d.closed_above_at, CLOSED_ABOVE_DAYS);
  return { ...ORG, kind: "Directive", urgency: due < today ? "Overdue" : "Due soon", due, path: `/directives/${d.id}#close`, roles: [], users,
    title: `${d.number}: closed by ${d.received_from || "the organization above"} on ${d.closed_above_at}, still open here. Close it once your systems are done, or now if it was rescinded.` };
}

/**
 * Directives to pass on to the organizations below, one row each, in the columns directivesFromRows reads, so their RAMP
 * imports the file as it is: each then records its systems' responses, and its posture report carries them back up.
 */
export const PASS_ON_HEAD = ["Number", "Kind", "Title", "Issuer", "Issued", "Acknowledge by", "Comply by", "Report by", "Required actions", "Reference", "Related controls"];
export const passOnRow = (d: DirectiveInput): string[] =>
  [d.number, d.kind, d.title, d.issuer, d.issued_on ?? "", d.ack_due ?? "", d.comply_due ?? "", d.report_due ?? "", d.actions, d.reference, d.controls];

/** The fields a re-import may change, and how each is named. */
export const UPDATABLE = { kind: "kind", title: "title", issuer: "issuer", issued_on: "date issued", ack_due: "acknowledge-by date", comply_due: "compliance date", report_due: "report-by date", actions: "required actions", reference: "reference", controls: "related controls" } as const;
export type DirectiveUpdate = Partial<Pick<DirectiveInput, keyof typeof UPDATABLE>>;
/**
 * What a re-imported row would change on a directive already recorded: each field the file gives (a blank cell keeps
 * what is recorded) that differs. A kind the file doesn't name (read as "Other") is never a change.
 */
export function directiveUpdate(have: DirectiveInput, row: DirectiveInput): DirectiveUpdate {
  const out: DirectiveUpdate = {};
  for (const k of Object.keys(UPDATABLE) as (keyof typeof UPDATABLE)[]) {
    const v = row[k];
    if (v === null || v === "" || v === have[k] || (k === "kind" && v === "Other")) continue;
    (out as Record<string, string>)[k] = v;
  }
  return out;
}

/** The kind a tracker's own words or the order's number name ("FRAGORD 26-0107", "ED 24-01", "BOD 22-01"). */
export function kindOf(kind: string, number: string): string {
  const exact = (KINDS as readonly string[]).find((k) => k.toLowerCase() === kind.trim().toLowerCase());
  if (exact) return exact;
  const t = `${kind} ${number}`;
  if (/\bTASKORD\b/i.test(t)) return "TASKORD";
  if (/\bFRAGORD\b|\bFRAGO\b/i.test(t)) return "FRAGORD";
  if (/\bOPORD\b/i.test(t)) return "OPORD";
  if (/\bEXORD\b/i.test(t)) return "EXORD";
  if (/\bWARNORD\b/i.test(t)) return "WARNORD";
  if (/\bCTO\b/i.test(t)) return "CTO";
  if (/emergency directive|\bED\s*\d/i.test(t)) return "CISA Emergency Directive";
  if (/binding operational|\bBOD\s*\d/i.test(t)) return "CISA Binding Operational Directive";
  if (/memo|directive/i.test(kind)) return "Agency directive or memo";
  return "Other";
}

/**
 * Directives from a spreadsheet whose first row is its header, such as a cyber operations center's TASKORD tracker:
 * Number and Title are required; Kind, Issuer, Issued, Acknowledge by, Comply by (or Suspense), Report by, Required
 * actions, Reference and Related controls are read when present. A row that would be refused is reported, not guessed.
 */
export function directivesFromRows(rows: string[][], isoDate: (v: string) => string | null): { items: DirectiveInput[]; errors: string[] } {
  const [head, ...body] = rows;
  if (!head) return { items: [], errors: ["The file is empty."] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    number: col(/^(number|no\.?|id|order( number)?|directive( number)?|taskord)$/, /number|taskord/), kind: col(/^(kind|type)$/), title: col(/^(title|subject)$/, /title|subject/),
    issuer: col(/^(issuer|issued by|from|originator)$/), issued: col(/^(issued|issued on|date issued|dtg)$/), ack: col(/acknowledge/),
    comply: col(/^(comply by|compliance date|suspense|due|due date)$/, /comply|compliance|suspense/), report: col(/report/), actions: col(/action|requirement/),
    reference: col(/^(reference|link|location)$/), controls: col(/control/),
  };
  if (c.number < 0 || c.title < 0) return { items: [], errors: ['Need a "Number" and a "Title" column in the first row.'] };
  const items: DirectiveInput[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const g = (k: number, max = 300) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const row = i + 2;
    if (!g(c.number) && !g(c.title)) return; // blank line
    const date = (k: number) => { try { return isoDate(g(k)); } catch { return "bad"; } };
    const d: DirectiveInput = {
      number: g(c.number, 100), kind: kindOf(g(c.kind), g(c.number)), title: g(c.title), issuer: g(c.issuer, 200),
      issued_on: date(c.issued), ack_due: date(c.ack), comply_due: date(c.comply), report_due: date(c.report),
      actions: g(c.actions, 8000), reference: g(c.reference, 500), controls: g(c.controls), pkg_query: "", pkg_versions: "",
    };
    const bad = (["issued_on", "ack_due", "comply_due", "report_due"] as const).filter((k) => d[k] === "bad");
    if (bad.length) { errors.push(`Row ${row}: ${bad.map((k) => ({ issued_on: "issued", ack_due: "acknowledge-by", comply_due: "comply-by", report_due: "report-by" })[k]).join(", ")} isn't a date.`); return; }
    const p = directiveProblem(d);
    if (p) { errors.push(`Row ${row}: ${p}`); return; }
    items.push(d);
  });
  return { items, errors };
}
