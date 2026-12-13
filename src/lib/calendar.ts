import "server-only";
import { all, getSetting } from "./db";
import { visibleSystemIds, isExternal, type User } from "./auth";
import { enabledModules } from "./modules";
import { orgBatch } from "./org-batch";
import { fwReminderInput } from "./frameworks";
import { metElsewhere } from "./frameworks-core";
import type { ReviewRow } from "./reviews-core";
import {
  CAL_KINDS, authorizationEvents, conditionEvents, poamEvents, milestoneEvents, acceptanceEvents, reviewEvents, scheduleEvents, agreementEvents,
  certificateEvents, cmmcEvents, sspEvents, directiveEvents, renderCalendar, siteOrigin, type CalEvent, type CalKind, type CmmcRow, type DirectiveRow,
} from "./calendar-core";

export * from "./calendar-core";

const SYS = "s.id AS system_id, s.name AS system, s.acronym";
const LIVE = "s.disposed_at IS NULL";

/** The kinds this installation offers: every core kind, and a module's kind while the module is on. */
export function offeredKinds() {
  const on = enabledModules();
  return CAL_KINDS.filter((k) => !("module" in k) || on.has(k.module));
}

/**
 * A person's calendar: every dated record of the chosen kinds on the live systems they can see (their roles, direct or
 * through an organization unit; every system for an administrator). An external assessor's account has no calendar.
 * `kinds` null means every kind offered. One query per kind reads every system; the person's systems are picked after.
 */
export function calendarEvents(u: User, kinds: Set<CalKind> | null, today = new Date().toISOString().slice(0, 10)): CalEvent[] {
  if (isExternal(u)) return [];
  const vis = visibleSystemIds(u);
  const mine = vis === "all" ? null : new Set(vis);
  if (mine && !mine.size) return [];
  const see = <T extends { system_id: number }>(rows: T[]) => (mine ? rows.filter((r) => mine.has(r.system_id)) : rows);
  const want = new Set(offeredKinds().map((k) => k.id).filter((k) => !kinds || kinds.has(k)));
  const out: CalEvent[] = [];
  if (want.has("authorization")) out.push(...authorizationEvents(see(all(`SELECT ${SYS}, s.ato_status, s.ato_expiration FROM systems s WHERE ${LIVE} AND s.ato_expiration IS NOT NULL`))));
  if (want.has("condition")) out.push(...conditionEvents(see(all(`SELECT ${SYS}, c.id, c.status, c.due_date FROM ato_conditions c JOIN systems s ON s.id = c.system_id WHERE ${LIVE} AND c.status = 'Open' AND c.due_date IS NOT NULL`))));
  if (want.has("poam")) out.push(...poamEvents(see(all(`SELECT ${SYS}, p.id, p.status, p.scheduled_completion FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE ${LIVE} AND p.status IN ('Open','Ongoing') AND p.scheduled_completion IS NOT NULL`))));
  if (want.has("milestone")) out.push(...milestoneEvents(see(all(
    `SELECT ${SYS}, m.id, m.poam_id, m.status, p.status AS item_status, m.due_date FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id JOIN systems s ON s.id = p.system_id
     WHERE ${LIVE} AND p.status IN ('Open','Ongoing') AND m.status <> 'Complete' AND m.due_date IS NOT NULL`))));
  if (want.has("acceptance")) out.push(...acceptanceEvents(see(all(`SELECT ${SYS}, p.id, p.status, p.acceptance_expires FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE ${LIVE} AND p.status = 'Risk Accepted' AND p.acceptance_expires IS NOT NULL`))));
  if (want.has("review")) out.push(...reviewEvents(see(all<ReviewRow & { system_id: number; system: string; acronym: string | null }>(`SELECT r.*, s.name AS system, s.acronym FROM recurring_reviews r JOIN systems s ON s.id = r.system_id WHERE ${LIVE} AND r.active = 1`)), today));
  if (want.has("schedule")) out.push(...scheduleEvents(see(all(`SELECT ${SYS}, m.id, m.title, m.planned, m.actual FROM schedule_milestones m JOIN systems s ON s.id = m.system_id WHERE ${LIVE} AND m.planned IS NOT NULL AND m.actual IS NULL`))));
  if (want.has("agreement")) out.push(...agreementEvents(see(all(`SELECT ${SYS}, c.id, c.name, c.status, c.expiration_date FROM interconnections c JOIN systems s ON s.id = c.system_id WHERE ${LIVE} AND c.status = 'Active' AND c.expiration_date IS NOT NULL`))));
  if (want.has("certificate")) out.push(...certificateEvents(see(all(`SELECT ${SYS}, c.id, c.name, c.status, c.not_after FROM certificates c JOIN systems s ON s.id = c.system_id WHERE ${LIVE} AND c.status = 'In use' AND c.not_after IS NOT NULL`))));
  if (want.has("directive")) out.push(...directiveEvents(see(all<DirectiveRow>(
    `SELECT ${SYS}, d.id AS directive_id, d.number, d.status AS directive_status, d.comply_due, r.status, r.extension_to
     FROM directive_systems r JOIN directives d ON d.id = r.directive_id JOIN systems s ON s.id = r.system_id WHERE ${LIVE} AND d.status = 'Open'`))));
  if (want.has("cmmc")) out.push(...cmmcDates(see(all(
    `SELECT DISTINCT ${SYS} FROM systems s WHERE ${LIVE} AND (s.id IN (SELECT system_id FROM fw_assessments WHERE status = 'Completed') OR s.id IN (SELECT system_id FROM fw_ssp_versions))`)), today));
  return out;
}

/**
 * CMMC dates as the reminder digest reads them (fwReminderInput): each system's latest completed assessment of each
 * kind, leaving out one whose level is already met through another assessment, and the SP 800-171 plan's yearly update
 * when a required framework calls for a plan.
 */
function cmmcDates(systems: { system_id: number; system: string; acronym: string | null }[], today: string): CalEvent[] {
  return orgBatch(() => systems.flatMap((s) => {
    const x = fwReminderInput(s.system_id, s.system);
    if (!x) return [];
    const rows: CmmcRow[] = x.assessments.filter((a) => !metElsewhere(x, a)).map((a) => ({ ...s, id: a.id, target: a.target, dates: a.dates, affirmed: a.affirmed }));
    return [...cmmcEvents(rows, today), ...(x.plan ? sspEvents([{ ...s, rev: x.plan.rev, published_on: x.plan.published_on }]) : [])];
  }));
}

/**
 * The address to link events to: the configured site address, else the one this request came to. Behind the TLS front
 * or a proxy the request arrives as plain http, so the proxy's word (X-Forwarded-Proto) or RMF_SECURE_COOKIES=1, which
 * says the site is served over HTTPS, makes the links https.
 */
export function siteAddress(req: Request) {
  const url = new URL(req.url);
  return siteAddressOf(req.headers, url.protocol === "https:", url.host);
}
/** The same from a page's request headers. */
export function siteAddressOf(h: Headers, https = false, fallbackHost: string | null = null) {
  const forwarded = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  return siteOrigin(getSetting("app_base_url") ?? "", h.get("host") ?? fallbackHost, https || forwarded === "https" || process.env.RMF_SECURE_COOKIES === "1");
}

/** The address a calendar program subscribes to, for a calendar token just created. */
export function feedAddress(site: string, secret: string, kinds: Set<CalKind> | null) {
  return `${site}/api/v1/calendar.ics?token=${encodeURIComponent(secret)}${kinds ? `&kinds=${[...kinds].join(",")}` : ""}`;
}

/** The calendar as an .ics file for this person, named after the organization and carrying its banner. */
export function calendarFile(u: User, kinds: Set<CalKind> | null, o: { baseUrl: string; extra?: CalEvent[]; now?: Date }) {
  const now = o.now ?? new Date();
  const events = [...calendarEvents(u, kinds, now.toISOString().slice(0, 10)), ...(o.extra ?? [])];
  const org = (getSetting("org_name") ?? "").trim();
  const body = renderCalendar(events, { name: `RAMP due dates${org ? ` (${org})` : ""}`, baseUrl: o.baseUrl, banner: (getSetting("classification_banner") ?? "").trim(), now: now.toISOString() });
  return { body, events: events.length };
}
