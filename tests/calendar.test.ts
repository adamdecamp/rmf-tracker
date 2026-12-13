// The calendar of due dates: which records become events, what an event says, and the iCalendar text.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseKinds, CAL_KIND_IDS, authorizationEvents, conditionEvents, poamEvents, milestoneEvents, acceptanceEvents, reviewEvents, scheduleEvents,
  agreementEvents, certificateEvents, cmmcEvents, sspEvents, directiveEvents, expiryNotices, renderCalendar, foldLine, icsText, siteOrigin, type CalEvent,
} from "../src/lib/calendar-core.ts";

const today = "2026-12-13";
const sys = { system_id: 4, system: "TEST Mission Application", acronym: "TMA" as string | null };
const noAcr = { system_id: 5, system: "TEST Enclave", acronym: null };

test("kinds: nothing asked for is every kind; names may be repeated or comma-separated; an unknown name is refused", () => {
  assert.deepEqual(parseKinds([]), { kinds: null });
  assert.deepEqual(parseKinds(["", " , "]), { kinds: null, problem: "Choose at least one kind of date." }, "kinds given but empty is not a calendar of everything");
  assert.deepEqual([...parseKinds(["", "poam"]).kinds!], ["poam"], "the form's empty marker beside a ticked kind");
  assert.deepEqual([...parseKinds(["poam,review"]).kinds!], ["poam", "review"]);
  assert.deepEqual([...parseKinds(["poam", "Review", "poam"]).kinds!], ["poam", "review"]);
  assert.equal(parseKinds([CAL_KIND_IDS.join(",")]).kinds, null, "all of them is the same as none asked for");
  const bad = parseKinds(["poam,everything"]);
  assert.equal(bad.kinds, null);
  assert.match(bad.problem!, /^Unknown kind: everything\. The kinds are authorization, /);
  assert.ok(parseKinds(["x".repeat(5000)]).problem!.length < 400, "a long unknown name is not echoed back whole");
});

test("authorization: only a system that is authorized, on the day the authorization ends", () => {
  const rows = [
    { ...sys, ato_status: "ATO", ato_expiration: "2028-06-30" },
    { ...noAcr, ato_status: "IATT", ato_expiration: "2027-01-15T00:00:00Z" },
    { system_id: 6, system: "TEST Denied", acronym: "TD", ato_status: "DATO", ato_expiration: "2027-01-15" },
    { system_id: 7, system: "TEST No date", acronym: null, ato_status: "ATO", ato_expiration: null },
    { system_id: 8, system: "TEST Bad date", acronym: null, ato_status: "ATO", ato_expiration: "soon" },
  ];
  assert.deepEqual(authorizationEvents(rows), [
    { uid: "authorization-4", date: "2028-06-30", kind: "authorization", title: "TMA: ATO expires", system: "TEST Mission Application", path: "/systems/4/authorize" },
    { uid: "authorization-5", date: "2027-01-15", kind: "authorization", title: "TEST Enclave: IATT expires", system: "TEST Enclave", path: "/systems/5/authorize" },
  ]);
});

test("POA&M items, milestones, risk acceptances and ATO conditions: open ones with a date, and never their wording", () => {
  assert.deepEqual(poamEvents([
    { ...sys, id: 57, status: "Open", scheduled_completion: "2027-03-01" },
    { ...sys, id: 58, status: "Ongoing", scheduled_completion: "2027-04-01" },
    { ...sys, id: 59, status: "Completed", scheduled_completion: "2027-04-01" },
    { ...sys, id: 60, status: "Risk Accepted", scheduled_completion: "2027-04-01" },
    { ...sys, id: 61, status: "Open", scheduled_completion: null },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["poam-57", "2027-03-01", "TMA: POA&M #57 due", "/systems/4/poam/57"], ["poam-58", "2027-04-01", "TMA: POA&M #58 due", "/systems/4/poam/58"]]);
  assert.deepEqual(milestoneEvents([
    { ...sys, id: 1, poam_id: 57, status: "Pending", item_status: "Open", due_date: "2027-02-01" },
    { ...sys, id: 2, poam_id: 57, status: "Complete", item_status: "Open", due_date: "2027-02-10" },
    { ...sys, id: 3, poam_id: 59, status: "Pending", item_status: "Completed", due_date: "2027-02-10" },
    { ...sys, id: 4, poam_id: 57, status: "Pending", item_status: "Ongoing", due_date: null },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["milestone-1", "2027-02-01", "TMA: POA&M #57 milestone due", "/systems/4/poam/57"]]);
  assert.deepEqual(acceptanceEvents([
    { ...sys, id: 60, status: "Risk Accepted", acceptance_expires: "2027-06-01" },
    { ...sys, id: 57, status: "Open", acceptance_expires: "2027-06-01" },
    { ...sys, id: 62, status: "Risk Accepted", acceptance_expires: null },
  ]).map((e) => [e.uid, e.date, e.title]), [["acceptance-60", "2027-06-01", "TMA: risk acceptance for POA&M #60 expires"]]);
  assert.deepEqual(conditionEvents([
    { ...sys, id: 9, status: "Open", due_date: "2027-01-31" },
    { ...sys, id: 10, status: "Met", due_date: "2027-01-31" },
    { ...sys, id: 11, status: "Waived", due_date: "2027-01-31" },
    { ...sys, id: 12, status: "Open", due_date: null },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["condition-9", "2027-01-31", "TMA: ATO condition due", "/systems/4/authorize#conditions"]]);
});

test("recurring reviews fall on their next due date: after the last time, else the first due date, else today", () => {
  const r = (id: number, o: object) => ({ ...sys, id, title: "Contingency plan test or exercise", control_id: "cp-4", months: 12, owner_role: "SO", last_done: null, first_due: null, active: 1, ...o });
  const ev = reviewEvents([r(1, { last_done: "2026-03-31" }), r(2, { first_due: "2027-02-15", months: 1 }), r(3, {}), r(4, { active: 0, last_done: "2026-03-31" }), r(5, { last_done: "2026-01-31", months: 1 })], today);
  assert.deepEqual(ev.map((e) => [e.uid, e.date]), [["review-1", "2027-03-31"], ["review-2", "2027-02-15"], ["review-3", today], ["review-5", "2026-02-28"]]);
  assert.equal(ev[0].title, "TMA: Contingency plan test or exercise due");
  assert.equal(ev[0].note, "Every 12 months. Owner role: SO.");
  assert.equal(ev[1].note, "Every 1 month. Owner role: SO.");
  assert.equal(reviewEvents([r(6, { title: `A ${"very ".repeat(40)}long title`, last_done: "2026-03-31" })], today)[0].title.length, "TMA: ".length + 80 + " due".length, "a long title is cut");
});

test("schedule milestones not yet done, agreements on active connections and certificates in use", () => {
  assert.deepEqual(scheduleEvents([
    { ...sys, id: 1, title: "Security plan approved", planned: "2027-05-01", actual: null },
    { ...sys, id: 2, title: "Categorized", planned: "2026-11-01", actual: "2026-11-03" },
    { ...sys, id: 3, title: "Assessed", planned: null, actual: null },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["schedule-1", "2027-05-01", "TMA: Security plan approved (planned)", "/systems/4/schedule"]]);
  assert.deepEqual(agreementEvents([
    { ...sys, id: 1, name: "TEST mail relay", status: "Active", expiration_date: "2027-09-30" },
    { ...sys, id: 2, name: "TEST old link", status: "Disconnected", expiration_date: "2027-09-30" },
    { ...sys, id: 3, name: "TEST planned link", status: "Planned", expiration_date: "2027-09-30" },
    { ...sys, id: 4, name: "TEST no agreement", status: "Active", expiration_date: null },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["agreement-1", "2027-09-30", "TMA: agreement for TEST mail relay expires", "/systems/4/interconnections"]]);
  assert.deepEqual(certificateEvents([
    { ...sys, id: 1, name: "Portal (external TLS)", status: "In use", not_after: "2027-08-14T23:59:59Z" },
    { ...sys, id: 2, name: "Old portal", status: "Retired", not_after: "2027-08-14" },
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [["certificate-1", "2027-08-14", "TMA: certificate Portal (external TLS) expires", "/systems/4/crypto/certificates"]]);
});

test("CMMC: closeout for a Conditional status, validity and affirmation for a Final one, nothing once lapsed or without a status", () => {
  const a = (id: number, target: string, dates: object, affirmed: { on: string; occasion: string }[] = []) => ({ ...sys, id, target, dates: { status: "Completed", outcome: "Final", status_date: "2026-06-01", closeout_on: null, ...dates }, affirmed });
  // Final Level 2, affirmed at the status date: valid three years, next affirmation a year after the last.
  assert.deepEqual(cmmcEvents([a(1, "cmmc-l2-c3pao", {}, [{ on: "2026-06-01", occasion: "Final status" }])], today).map((e) => [e.uid, e.date, e.title, e.path]), [
    ["cmmc-1-valid", "2029-06-01", "TMA: CMMC Level 2 (C3PAO) status ends; new assessment due", "/systems/4/frameworks/1"],
    ["cmmc-1-affirm", "2027-06-01", "TMA: CMMC Level 2 (C3PAO) affirmation due", "/systems/4/frameworks/1"],
  ]);
  // Final Level 1: a year. Not yet affirmed: the affirmation is due at the status date.
  assert.deepEqual(cmmcEvents([a(2, "cmmc-l1", {})], today).map((e) => [e.uid, e.date]), [["cmmc-2-valid", "2027-06-01"], ["cmmc-2-affirm", "2026-06-01"]]);
  // Conditional: the POA&M closeout 180 days after the status date, and no validity date yet.
  assert.deepEqual(cmmcEvents([a(3, "cmmc-l2-self", { outcome: "Conditional", status_date: "2026-10-01" }, [{ on: "2026-10-01", occasion: "Conditional status" }])], today).map((e) => [e.uid, e.date, e.title]),
    [["cmmc-3-closeout", "2027-03-30", "TMA: CMMC Level 2 (Self) POA&M closeout due"]]);
  // Conditional and past the 180 days, a lapsed Final status, no status, still in progress, no status date, a plain SP 800-171 assessment: no dates.
  assert.deepEqual(cmmcEvents([
    a(4, "cmmc-l2-self", { outcome: "Conditional", status_date: "2026-01-01" }),
    a(5, "cmmc-l1", { status_date: "2025-06-01" }),
    a(6, "cmmc-l2-c3pao", { outcome: "None" }),
    a(7, "cmmc-l2-c3pao", { status: "In progress" }),
    a(8, "cmmc-l2-c3pao", { status_date: null }),
    a(9, "nist-171r2", {}),
    a(10, "not-a-target", {}),
  ], today), []);
});

test("the SP 800-171 plan's yearly update, and each system's open response to an open directive", () => {
  assert.deepEqual(sspEvents([{ ...sys, rev: "r2", published_on: "2026-02-28" }, { ...noAcr, rev: "r3", published_on: null }]).map((e) => [e.uid, e.date, e.kind, e.title, e.path]),
    [["ssp171-4-r2", "2027-02-28", "cmmc", "TMA: SP 800-171 system security plan update due", "/systems/4/frameworks/ssp?rev=r2"]]);
  const d = (o: object) => ({ ...sys, directive_id: 3, number: "TEST TASKORD 26-0042", directive_status: "Open", comply_due: "2027-01-31", status: "In progress", extension_to: null, ...o });
  assert.deepEqual(directiveEvents([
    d({}),
    d({ system_id: 5, system: "TEST Enclave", acronym: null, extension_to: "2027-03-15", status: "Extension requested" }),
    d({ system_id: 6, status: "Compliant" }), d({ system_id: 7, status: "Mitigated" }), d({ system_id: 8, status: "Not applicable" }), d({ system_id: 9, status: "Non-compliant" }),
    d({ system_id: 10, directive_status: "Closed" }), d({ system_id: 11, comply_due: null }),
  ]).map((e) => [e.uid, e.date, e.title, e.path]), [
    ["directive-3-4", "2027-01-31", "TMA: TEST TASKORD 26-0042 compliance due", "/directives/3#s4"],
    ["directive-3-5", "2027-03-15", "TEST Enclave: TEST TASKORD 26-0042 compliance due", "/directives/3#s5"],
  ]);
});

test("a subscription link's expiry: a notice a week before and on the day", () => {
  assert.deepEqual(expiryNotices(12, "2027-03-10 08:00:00").map((e) => [e.uid, e.date, e.title, e.path]), [
    ["feed-expiry-12-week", "2027-03-03", "RAMP calendar link expires on 2027-03-10", "/account#api"],
    ["feed-expiry-12", "2027-03-10", "RAMP calendar link expires today", "/account#api"],
  ]);
  assert.deepEqual(expiryNotices(12, ""), []);
});

test("text values are escaped, and long lines are folded at 75 octets without splitting a character", () => {
  assert.equal(icsText("a;b,c\\d\r\ne\nf\tg\u0007"), "a\\;b\\,c\\\\d\\ne\\nfg");
  assert.equal(foldLine("SUMMARY:short"), "SUMMARY:short");
  const exact = "X".repeat(75);
  assert.equal(foldLine(exact), exact);
  const folded = foldLine("SUMMARY:" + "é".repeat(100)); // two octets each
  const parts = folded.split("\r\n");
  assert.ok(parts.length > 2);
  const enc = new TextEncoder();
  for (const [i, p] of parts.entries()) {
    assert.ok(enc.encode(p).length <= 75, `line ${i} is ${enc.encode(p).length} octets`);
    if (i) assert.ok(p.startsWith(" "), "a continuation starts with a space");
  }
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(""), "SUMMARY:" + "é".repeat(100), "unfolding gives the line back");
  // Characters of three and four octets, and lines right at the limit.
  for (const text of ["…".repeat(40), "😀".repeat(30), "日本語".repeat(20), "A".repeat(200), "mixed é … 😀 ".repeat(12)]) {
    const f = foldLine(text).split("\r\n");
    for (const [i, p] of f.entries()) assert.ok(enc.encode(p).length <= 75 && (i === 0 || p.startsWith(" ")), `${text.slice(0, 8)} line ${i}`);
    assert.equal(f.map((p, i) => (i ? p.slice(1) : p)).join(""), text);
  }
  assert.equal(foldLine("A".repeat(76)), "A".repeat(75) + "\r\n A");
  assert.equal(foldLine("é".repeat(37)), "é".repeat(37), "74 octets in 37 characters fit on one line");
  assert.equal(foldLine("é".repeat(38)), "é".repeat(37) + "\r\n é", "76 octets in 38 characters do not");
});

const opts = { name: "RAMP due dates (TEST Org)", baseUrl: "https://ramp.example.test/", banner: "CUI", now: "2026-12-13T06:30:15.123Z" };
const lines = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

test("the calendar file: all-day events in date order, with the banner, a link and a stable uid", () => {
  const events: CalEvent[] = [
    { uid: "poam-57", date: "2027-03-01", kind: "poam", title: "TMA: POA&M #57 due", system: "TEST Mission Application", path: "/systems/4/poam/57" },
    { uid: "authorization-4", date: "2027-01-15", kind: "authorization", title: "TMA: ATO expires", system: "TEST Mission Application", path: "/systems/4/authorize", note: "A note; with, punctuation" },
  ];
  const ics = renderCalendar(events, opts);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "every line ends with CRLF");
  for (const l of ics.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, `too long: ${l}`);
  const ls = lines(ics);
  assert.deepEqual(ls.slice(0, 9), ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RAMP//Due dates//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:RAMP due dates (TEST Org)",
    "X-WR-CALDESC:CUI. Due dates from RAMP. Events name each record\\; open the link for the details.", "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"]);
  assert.deepEqual(ls.slice(9, 20), [
    "BEGIN:VEVENT", "UID:authorization-4@ramp.example.test", "DTSTAMP:20261213T063015Z", "DTSTART;VALUE=DATE:20270115", "DTEND;VALUE=DATE:20270116", "SUMMARY:TMA: ATO expires",
    "DESCRIPTION:CUI\\n\\nSystem: TEST Mission Application\\nA note\\; with\\, punctuation\\nOpen in RAMP: https://ramp.example.test/systems/4/authorize\\n\\nCUI",
    "URL:https://ramp.example.test/systems/4/authorize", "CATEGORIES:Authorization expiry", "TRANSP:TRANSPARENT", "END:VEVENT",
  ]);
  assert.equal(ls.filter((l) => l === "BEGIN:VEVENT").length, 2);
  assert.ok(ls.indexOf("UID:authorization-4@ramp.example.test") < ls.indexOf("UID:poam-57@ramp.example.test"), "earlier date first");
  assert.equal(ls.at(-2), "END:VCALENDAR");
});

test("the calendar file: no base address or banner, a month end, a repeated uid, a bad date and an empty calendar", () => {
  const e = (uid: string, date: string): CalEvent => ({ uid, date, kind: "review", title: "T", system: "", path: "/systems/4/reviews" });
  const ls = lines(renderCalendar([e("review-1", "2027-12-31"), e("review-1", "2028-01-05"), e("review-2", "2027-02-30"), e("review-3", "not a date"), e("review-4", "2027-02-28T10:00:00Z")], { ...opts, baseUrl: "", banner: "" }));
  assert.deepEqual(ls.filter((l) => l.startsWith("UID:")), ["UID:review-1@ramp"], "the repeat and the three without a real date are left out");
  assert.ok(ls.includes("DTSTART;VALUE=DATE:20271231") && ls.includes("DTEND;VALUE=DATE:20280101"), "the end is the next day, across the year");
  assert.ok(ls.includes("DESCRIPTION:Open RAMP for the details."));
  assert.ok(!ls.some((l) => l.startsWith("URL:")));
  assert.ok(ls.includes("X-WR-CALDESC:Due dates from RAMP. Events name each record\\; open the link for the details."));
  assert.deepEqual(lines(renderCalendar([], opts)).filter((l) => /VEVENT/.test(l)), []);
  // A notice has no kind of its own and no system line.
  const n = lines(renderCalendar(expiryNotices(1, "2027-03-10"), opts));
  assert.ok(n.includes("CATEGORIES:RAMP") && !n.some((l) => /System:/.test(l)));
  assert.ok(n.some((l) => l === "URL:https://ramp.example.test/account#api"));
});

test("the site address for links: the configured one, else the address the request came to, and never a strange host", () => {
  assert.equal(siteOrigin("https://ramp.example.test/", "other.example.test", false), "https://ramp.example.test");
  assert.equal(siteOrigin("  https://ramp.example.test/app//  ", null, false), "https://ramp.example.test/app");
  assert.equal(siteOrigin("", "ramp.example.test", true), "https://ramp.example.test");
  assert.equal(siteOrigin("", "localhost:3100", false), "http://localhost:3100");
  assert.equal(siteOrigin("", "[::1]:3100", false), "http://[::1]:3100");
  assert.equal(siteOrigin("not an address", "ramp.example.test:8443", true), "https://ramp.example.test:8443", "a setting that isn't an address is passed over");
  for (const bad of [null, "", "evil.example/path", "a b", "ramp.example.test:99999999", "x\r\nX-Injected: 1", "user@host", "host?x=1"]) assert.equal(siteOrigin("", bad, true), "", String(bad));
});
