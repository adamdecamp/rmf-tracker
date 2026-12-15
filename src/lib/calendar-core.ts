// The calendar of due dates: which dated records become events, and the iCalendar text a calendar program reads
// (RFC 5545). Pure: the server module reads the rows.
//
// An event names the record (the system, "POA&M #57", an activity's title), never what is wrong: a weakness or an ATO
// condition's wording stays in RAMP, because calendars are shared, delegated and copied to phones. Each event links back
// to the record instead.
import { isOneOf } from "./guards-core.ts";
import { nextDue, type ReviewRow } from "./reviews-core.ts";
import { DONE as DIRECTIVE_DONE, NOT_MET as DIRECTIVE_NOT_MET } from "./directives-core.ts";
import { lifecycle, target, addYears, type AssessmentDates, type Affirmed } from "./frameworks-core.ts";

/** The kinds of event, in the order they are offered. `module` is the optional module a kind belongs to. */
export const CAL_KINDS = [
  { id: "authorization", label: "Authorization expiry" },
  { id: "condition", label: "ATO conditions" },
  { id: "poam", label: "POA&M items" },
  { id: "milestone", label: "POA&M milestones" },
  { id: "acceptance", label: "Risk acceptance expiry" },
  { id: "review", label: "Recurring reviews" },
  { id: "schedule", label: "RMF schedule milestones" },
  { id: "agreement", label: "Interconnection agreements" },
  { id: "cmmc", label: "CMMC and SP 800-171", module: "frameworks" },
  { id: "certificate", label: "PKI certificates", module: "pki" },
  { id: "directive", label: "Security directives", module: "directives" },
] as const;
export type CalKind = (typeof CAL_KINDS)[number]["id"];
export const CAL_KIND_IDS = CAL_KINDS.map((k) => k.id) as readonly CalKind[];
const LABEL = new Map<string, string>(CAL_KINDS.map((k) => [k.id, k.label]));

/** An all-day event on `date` (YYYY-MM-DD). `uid` is stable for the record, so a calendar updates the event in place. */
export type CalEvent = { uid: string; date: string; kind: CalKind | "notice"; title: string; system: string; path: string; note?: string };

/**
 * The kinds asked for with ?kinds=, given once with commas or repeated. Null means every kind: kinds was left out.
 * An unknown name is an error rather than a silently shorter calendar, and kinds given but empty (every box unticked
 * on My work) is an error rather than a calendar of everything.
 */
export function parseKinds(values: string[]): { kinds: Set<CalKind> | null; problem?: string } {
  const asked = values.flatMap((v) => v.split(",")).map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!asked.length) return values.length ? { kinds: null, problem: "Choose at least one kind of date." } : { kinds: null };
  const unknown = asked.filter((k) => !isOneOf(CAL_KIND_IDS, k));
  if (unknown.length) return { kinds: null, problem: `Unknown kind: ${[...new Set(unknown)].slice(0, 5).join(", ").slice(0, 100)}. The kinds are ${CAL_KIND_IDS.join(", ")}.` };
  const kinds = new Set(asked as CalKind[]);
  return { kinds: kinds.size === CAL_KIND_IDS.length ? null : kinds };
}

type Sys = { system_id: number; system: string; acronym: string | null };
const short = (s: Sys) => (s.acronym || s.system).trim();
/** The YYYY-MM-DD at the start of a stored date or time, if it is a real day (not 2027-02-30, which Date would roll into March). */
function day(d: string | null | undefined): string | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return null;
  const ms = Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === d.slice(0, 10) ? d.slice(0, 10) : null;
}
const clip = (t: string, n = 80) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };

/* ---------------- one builder per kind ---------------- */

const AUTHORIZED = ["ATO", "ATO with Conditions", "IATT"];
/** When each authorized system's authorization ends (R-4): the date reauthorization must be done by. */
export function authorizationEvents(rows: (Sys & { ato_status: string; ato_expiration: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.ato_expiration);
    return d && AUTHORIZED.includes(r.ato_status) ? [{ uid: `authorization-${r.system_id}`, date: d, kind: "authorization" as const, title: `${short(r)}: ${r.ato_status} expires`, system: r.system, path: `/systems/${r.system_id}/authorize` }] : [];
  });
}

/** Open ATO conditions with a due date. The condition's wording is left out. */
export function conditionEvents(rows: (Sys & { id: number; status: string; due_date: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.due_date);
    return d && r.status === "Open" ? [{ uid: `condition-${r.id}`, date: d, kind: "condition" as const, title: `${short(r)}: ATO condition due`, system: r.system, path: `/systems/${r.system_id}/authorize#conditions` }] : [];
  });
}

const POAM_OPEN = ["Open", "Ongoing"];
/** Open and ongoing POA&M items on their scheduled completion date. The weakness is left out. */
export function poamEvents(rows: (Sys & { id: number; status: string; scheduled_completion: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.scheduled_completion);
    return d && POAM_OPEN.includes(r.status) ? [{ uid: `poam-${r.id}`, date: d, kind: "poam" as const, title: `${short(r)}: POA&M #${r.id} due`, system: r.system, path: `/systems/${r.system_id}/poam/${r.id}` }] : [];
  });
}

/** Milestones not yet complete on open and ongoing POA&M items (CA-5). */
export function milestoneEvents(rows: (Sys & { id: number; poam_id: number; status: string; item_status: string; due_date: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.due_date);
    return d && r.status !== "Complete" && POAM_OPEN.includes(r.item_status) ? [{ uid: `milestone-${r.id}`, date: d, kind: "milestone" as const, title: `${short(r)}: POA&M #${r.poam_id} milestone due`, system: r.system, path: `/systems/${r.system_id}/poam/${r.poam_id}` }] : [];
  });
}

/** When the AO's acceptance of the risk on a POA&M item expires (RA-3, PM-9). */
export function acceptanceEvents(rows: (Sys & { id: number; status: string; acceptance_expires: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.acceptance_expires);
    return d && r.status === "Risk Accepted" ? [{ uid: `acceptance-${r.id}`, date: d, kind: "acceptance" as const, title: `${short(r)}: risk acceptance for POA&M #${r.id} expires`, system: r.system, path: `/systems/${r.system_id}/poam/${r.id}` }] : [];
  });
}

/** Active recurring reviews on their next due date; one never done and with no first due date is due today. */
export function reviewEvents(rows: (Sys & ReviewRow)[], today: string): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(nextDue(r, today));
    return d && r.active ? [{ uid: `review-${r.id}`, date: d, kind: "review" as const, title: `${short(r)}: ${clip(r.title)} due`, system: r.system, path: `/systems/${r.system_id}/reviews`, note: `Every ${r.months} month${r.months === 1 ? "" : "s"}. Owner role: ${r.owner_role}.` }] : [];
  });
}

/** RMF schedule milestones planned and not yet done. */
export function scheduleEvents(rows: (Sys & { id: number; title: string; planned: string | null; actual: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.planned);
    return d && !r.actual ? [{ uid: `schedule-${r.id}`, date: d, kind: "schedule" as const, title: `${short(r)}: ${clip(r.title)} (planned)`, system: r.system, path: `/systems/${r.system_id}/schedule` }] : [];
  });
}

/** Agreements on active interconnections, on the day they expire (CA-3). */
export function agreementEvents(rows: (Sys & { id: number; name: string; status: string; expiration_date: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.expiration_date);
    return d && r.status === "Active" ? [{ uid: `agreement-${r.id}`, date: d, kind: "agreement" as const, title: `${short(r)}: agreement for ${clip(r.name, 60)} expires`, system: r.system, path: `/systems/${r.system_id}/interconnections` }] : [];
  });
}

/** Certificates in use, on the day they expire (SC-12, SC-17). */
export function certificateEvents(rows: (Sys & { id: number; name: string; status: string; not_after: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.not_after);
    return d && r.status === "In use" ? [{ uid: `certificate-${r.id}`, date: d, kind: "certificate" as const, title: `${short(r)}: certificate ${clip(r.name, 60)} expires`, system: r.system, path: `/systems/${r.system_id}/crypto/certificates` }] : [];
  });
}

export type CmmcRow = Sys & { id: number; target: string; dates: AssessmentDates; affirmed: Affirmed[] };
/**
 * A completed CMMC assessment's dates (32 CFR 170.21, 170.22): the POA&M closeout that keeps a Conditional status, the
 * day a Final status stops being valid, and the next affirmation. A lapsed status has no date left to plan for.
 */
export function cmmcEvents(rows: CmmcRow[], today: string): CalEvent[] {
  return rows.flatMap((r) => {
    const t = target(r.target);
    if (!t?.level) return [];
    const l = lifecycle(t, r.dates, r.affirmed, today);
    const base = { kind: "cmmc" as const, system: r.system, path: `/systems/${r.system_id}/frameworks/${r.id}` };
    const out: CalEvent[] = [];
    if (l.state === "Conditional" && day(l.closeoutDue)) out.push({ ...base, uid: `cmmc-${r.id}-closeout`, date: l.closeoutDue!, title: `${short(r)}: ${t.label} POA&M closeout due`, note: "The Conditional status expires if the POA&M is not closed out within 180 days (32 CFR 170.21(b))." });
    if (l.state === "Final" && day(l.validUntil)) out.push({ ...base, uid: `cmmc-${r.id}-valid`, date: l.validUntil!, title: `${short(r)}: ${t.label} status ends; new assessment due`, note: `The status is valid for ${t.years} year${t.years === 1 ? "" : "s"} from the CMMC Status Date (${t.cite}).` });
    if ((l.state === "Final" || l.state === "Conditional") && day(l.affirmDue)) out.push({ ...base, uid: `cmmc-${r.id}-affirm`, date: l.affirmDue!, title: `${short(r)}: ${t.label} affirmation due`, note: "The Affirming Official affirms continuing compliance in SPRS (32 CFR 170.22)." });
    return out;
  });
}

/** The yearly update of a published SP 800-171 system security plan (3.12.4; CMMC CA.L2-3.12.4). */
export function sspEvents(rows: (Sys & { rev: string; published_on: string | null })[]): CalEvent[] {
  return rows.flatMap((r) => {
    const p = day(r.published_on);
    return p ? [{ uid: `ssp171-${r.system_id}-${r.rev}`, date: addYears(p, 1), kind: "cmmc" as const, title: `${short(r)}: SP 800-171 system security plan update due`, system: r.system, path: `/systems/${r.system_id}/frameworks/ssp?rev=${r.rev}`, note: `Published ${p}; updated at least once a year.` }] : [];
  });
}

export type DirectiveRow = Sys & { directive_id: number; number: string; directive_status: string; comply_due: string | null; status: string; extension_to: string | null };
/**
 * An open directive's compliance date for each system still to respond: the extension the issuer granted, else the
 * directive's own date. A response recorded as done, or as not met, has no date left to plan for. The directive's
 * title is left out; its number names it.
 */
export function directiveEvents(rows: DirectiveRow[]): CalEvent[] {
  return rows.flatMap((r) => {
    const d = day(r.extension_to) ?? day(r.comply_due);
    return d && r.directive_status === "Open" && !DIRECTIVE_DONE.has(r.status) && r.status !== DIRECTIVE_NOT_MET
      ? [{ uid: `directive-${r.directive_id}-${r.system_id}`, date: d, kind: "directive" as const, title: `${short(r)}: ${clip(r.number, 60)} compliance due`, system: r.system, path: `/directives/${r.directive_id}#s${r.system_id}` }] : [];
  });
}

/** Two notices for a subscription link that will stop working: a week before its token expires, and on the day. */
export function expiryNotices(tokenId: number, expires: string): CalEvent[] {
  const d = day(expires);
  if (!d) return [];
  const before = new Date(Date.parse(`${d}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: "notice" as const, system: "", path: "/account#api", note: "Create a new calendar link on your Account page under API tokens, and subscribe to it in place of this one." };
  return [
    { ...base, uid: `feed-expiry-${tokenId}-week`, date: before, title: `RAMP calendar link expires on ${d}` },
    { ...base, uid: `feed-expiry-${tokenId}`, date: d, title: "RAMP calendar link expires today" },
  ];
}

/**
 * The site's address for the links in a calendar: the address the administrator set, else the one this request came to.
 * The Host header is the caller's own, so a strange one is not echoed into the file; the links are then left out.
 */
export function siteOrigin(configured: string, host: string | null, https: boolean): string {
  const set = configured.trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/i.test(set)) return set;
  if (!host || !/^(?:[A-Za-z0-9.-]{1,253}|\[[0-9A-Fa-f:.]{2,45}\])(?::\d{1,5})?$/.test(host)) return "";
  return `${https ? "https" : "http"}://${host}`;
}

/* ---------------- iCalendar text ---------------- */

/** A TEXT value (RFC 5545 3.3.11): backslash, semicolon and comma escaped, line breaks as \n, other control characters dropped. */
export const icsText = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** How many octets a character takes in UTF-8. */
const octets = (ch: string) => { const c = ch.codePointAt(0)!; return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };

/** A content line folded to 75 octets (RFC 5545 3.1): each continuation starts with one space, and no character is split. */
export function foldLine(line: string): string {
  // Most lines are short and plain ASCII, where a character is an octet: nothing to count.
  if (line.length <= 75 && !/[^\x00-\x7F]/.test(line)) return line;
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const b = octets(ch), limit = out.length ? 74 : 75; // a continuation line spends one octet on its leading space
    if (bytes + b > limit) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const compact = (d: string) => d.replace(/-/g, "");
/** Plain ordering by code unit: the same on every server, and much quicker than a locale's over thousands of events. */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export type CalendarOptions = {
  /** The calendar's name as the program shows it. */
  name: string;
  /** The site's address (https://ramp.example.mil), to link each event to its record. Empty leaves the links out. */
  baseUrl: string;
  /** The classification or handling banner, repeated at the top and bottom of every event's description. */
  banner: string;
  /** When the file is made (an ISO time). */
  now: string;
};

/**
 * The events as one iCalendar file: all-day events that do not block time, sorted by date. Two events with the same
 * uid would overwrite each other in a calendar, so a repeat is dropped. An event without a real date is left out.
 * TRANSP:TRANSPARENT is what keeps the day free; Outlook and Exchange read it as "Free" too (MS-OXCICAL 2.1.3.1.1.20.25).
 */
export function renderCalendar(events: CalEvent[], o: CalendarOptions): string {
  const host = (() => { try { return new URL(o.baseUrl).host || "ramp"; } catch { return "ramp"; } })();
  const base = o.baseUrl.replace(/\/+$/, "");
  const stamp = o.now.replace(/[-:]/g, "").replace(/\.\d+/, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RAMP//Due dates//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(o.name)}`,
    `X-WR-CALDESC:${icsText(`${o.banner ? `${o.banner}. ` : ""}Due dates from RAMP. Events name each record; open the link for the details.`)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
  ];
  const seen = new Set<string>();
  const sorted = [...events].filter((e) => day(e.date) === e.date).sort((a, b) => cmp(a.date, b.date) || cmp(a.title, b.title) || cmp(a.uid, b.uid));
  for (const e of sorted) {
    if (seen.has(e.uid)) continue;
    seen.add(e.uid);
    const url = base && e.path.startsWith("/") ? `${base}${e.path}` : "";
    const body = [e.system ? `System: ${e.system}` : "", e.note ?? "", url ? `Open in RAMP: ${url}` : "Open RAMP for the details."].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT", `UID:${icsText(e.uid)}@${host}`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`,
      `SUMMARY:${icsText(e.title)}`,
      `DESCRIPTION:${icsText(o.banner ? `${o.banner}\n\n${body}\n\n${o.banner}` : body)}`,
      ...(url ? [`URL:${url.replace(/[\r\n]/g, "")}`] : []),
      `CATEGORIES:${icsText(LABEL.get(e.kind) ?? "RAMP")}`, "TRANSP:TRANSPARENT", "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
