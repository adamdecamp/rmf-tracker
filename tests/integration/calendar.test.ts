// The calendar of due dates against a real database: which records land in each person's calendar, and the feed a
// calendar program reads with a calendar token in its address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { createToken, revokeToken } from "../../src/lib/api.ts";
import { calendarEvents, calendarFile, type CalKind } from "../../src/lib/calendar.ts";
import { reqs, createFwAssessment, fwAssessment, saveQuick, completeFwAssessment, setRequired } from "../../src/lib/frameworks.ts";
import { user, system, role, unit, unitRole } from "./fixtures.ts";
import * as feedRoute from "../../src/app/api/v1/calendar.ics/route.ts";
import * as systemsRoute from "../../src/app/api/v1/systems/route.ts";

const TODAY = "2027-01-15";
const ids = (u: Parameters<typeof calendarEvents>[0], kinds: CalKind[] | null = null, today = TODAY) => calendarEvents(u, kinds ? new Set(kinds) : null, today).map((e) => e.uid).sort();
const id = (sql: string, ...args: (string | number | null)[]) => Number(run(sql, ...args).lastInsertRowid);
const poam = (sid: number, status: string, due: string | null, extra = "") => id(`INSERT INTO poam_items(system_id, weakness, status, scheduled_completion${extra ? ", acceptance_expires" : ""}) VALUES (?, 'TEST SECRET weakness wording', ?, ?${extra ? ", ?" : ""})`, ...[sid, status, due, ...(extra ? [extra] : [])]);

test("a calendar holds the dated, still-open records of every kind, and nothing that is closed", () => {
  const admin = user({ admin: true }), isso = user();
  const a = system("TEST Calendar A");
  run("UPDATE systems SET acronym = 'TCA', ato_status = 'ATO', ato_expiration = '2028-03-01' WHERE id = ?", a);
  role(isso, a, "ISSO");

  const cond = id("INSERT INTO ato_conditions(system_id, text, due_date, status) VALUES (?, 'TEST SECRET condition wording', '2027-02-01', 'Open')", a);
  run("INSERT INTO ato_conditions(system_id, text, due_date, status) VALUES (?, 'TEST met', '2027-02-02', 'Met'), (?, 'TEST no date', NULL, 'Open')", a, a);

  const open = poam(a, "Open", "2027-03-10"), ongoing = poam(a, "Ongoing", "2027-03-11");
  const closed = poam(a, "Completed", "2027-03-12");
  poam(a, "Open", null);
  const accepted = poam(a, "Risk Accepted", "2027-03-13", "2027-09-30");
  const ms = id("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, 'TEST SECRET step', '2027-02-20')", open);
  run("INSERT INTO poam_milestones(poam_id, description, due_date, status) VALUES (?, 'TEST done step', '2027-02-21', 'Complete'), (?, 'TEST step on a closed item', '2027-02-22', 'Pending'), (?, 'TEST step on an accepted item', '2027-02-23', 'Pending')", open, closed, accepted);

  const never = id("INSERT INTO recurring_reviews(system_id, title, months, owner_role) VALUES (?, 'TEST never done review', 12, 'ISSO')", a);
  const first = id("INSERT INTO recurring_reviews(system_id, title, months, owner_role, first_due) VALUES (?, 'TEST first review', 6, 'ISSM', '2027-04-01')", a);
  const done = id("INSERT INTO recurring_reviews(system_id, title, months, owner_role, last_done) VALUES (?, 'TEST yearly review', 12, 'ISSO', '2026-11-30')", a);
  run("INSERT INTO recurring_reviews(system_id, title, months, owner_role, first_due, active) VALUES (?, 'TEST paused review', 12, 'ISSO', '2027-04-02', 0)", a);

  const sched = id("INSERT INTO schedule_milestones(system_id, key, title, planned) VALUES (?, 'ssp', 'TEST plan approved', '2027-05-01')", a);
  run("INSERT INTO schedule_milestones(system_id, key, title, planned, actual) VALUES (?, 'sar', 'TEST done milestone', '2027-05-02', '2027-04-30'), (?, 'ato', 'TEST unplanned milestone', NULL, NULL)", a, a);

  const ic = id("INSERT INTO interconnections(system_id, name, status, expiration_date) VALUES (?, 'TEST partner feed', 'Active', '2027-06-01')", a);
  run("INSERT INTO interconnections(system_id, name, status, expiration_date) VALUES (?, 'TEST gone', 'Disconnected', '2027-06-02'), (?, 'TEST planned', 'Planned', '2027-06-03')", a, a);

  const cert = id("INSERT INTO certificates(system_id, name, not_after) VALUES (?, 'TEST portal TLS', '2027-07-01T12:00:00.000Z')", a);
  run("INSERT INTO certificates(system_id, name, not_after, status) VALUES (?, 'TEST retired', '2027-07-02', 'Retired')", a);

  const dir = id("INSERT INTO directives(number, title, comply_due) VALUES ('TEST-ORD 27-001', 'TEST SECRET directive title', '2027-08-01')");
  const extended = id("INSERT INTO directives(number, title, comply_due) VALUES ('TEST-ORD 27-002', 'TEST extended', '2027-08-02')");
  const complied = id("INSERT INTO directives(number, title, comply_due) VALUES ('TEST-ORD 27-003', 'TEST complied', '2027-08-03')");
  const shut = id("INSERT INTO directives(number, title, comply_due, status) VALUES ('TEST-ORD 27-004', 'TEST closed', '2027-08-04', 'Closed')");
  run("INSERT INTO directive_systems(directive_id, system_id, status, extension_to) VALUES (?, ?, 'Not started', NULL), (?, ?, 'Extension requested', '2027-10-15'), (?, ?, 'Compliant', NULL), (?, ?, 'In progress', NULL)", dir, a, extended, a, complied, a, shut, a);

  const expected = [
    `authorization-${a}`, `condition-${cond}`, `poam-${open}`, `poam-${ongoing}`, `milestone-${ms}`, `acceptance-${accepted}`,
    `review-${never}`, `review-${first}`, `review-${done}`, `schedule-${sched}`, `agreement-${ic}`, `certificate-${cert}`,
    `directive-${dir}-${a}`, `directive-${extended}-${a}`,
  ].sort();
  assert.deepEqual(ids(isso), expected);
  assert.deepEqual(ids(admin), expected, "an administrator sees every system");

  const by = new Map(calendarEvents(isso, null, TODAY).map((e) => [e.uid, e]));
  assert.deepEqual([by.get(`authorization-${a}`)!.date, by.get(`authorization-${a}`)!.title], ["2028-03-01", "TCA: ATO expires"]);
  assert.equal(by.get(`review-${never}`)!.date, TODAY, "never done and no first due date: due today");
  assert.equal(by.get(`review-${first}`)!.date, "2027-04-01");
  assert.equal(by.get(`review-${done}`)!.date, "2027-11-30", "a year after it was last done");
  assert.equal(by.get(`certificate-${cert}`)!.date, "2027-07-01", "a stored time becomes its day");
  assert.equal(by.get(`directive-${extended}-${a}`)!.date, "2027-10-15", "the extension the issuer granted, not the directive's own date");
  assert.equal(by.get(`acceptance-${accepted}`)!.date, "2027-09-30");
  assert.equal(by.get(`poam-${open}`)!.path, `/systems/${a}/poam/${open}`);

  // One kind, several kinds, and a kind whose module is off.
  assert.deepEqual(ids(isso, ["poam"]), [`poam-${open}`, `poam-${ongoing}`].sort());
  assert.deepEqual(ids(isso, ["authorization", "agreement"]), [`agreement-${ic}`, `authorization-${a}`]);
  setSetting("modules_off", JSON.stringify(["pki", "directives"]));
  try {
    assert.deepEqual(ids(isso), expected.filter((x) => !/^(certificate|directive)-/.test(x)));
    assert.deepEqual(ids(isso, ["certificate", "directive"]), [], "asking for a kind by name does not bring back a module that is off");
  } finally { setSetting("modules_off", ""); }

  // The file: the banner on every event, links to the site, and no weakness, condition or directive wording.
  setSetting("classification_banner", "TEST UNCLASSIFIED//FOUO"); setSetting("org_name", "TEST Org; East, West");
  try {
    const f = calendarFile(isso, null, { baseUrl: "https://ramp.example.test", now: new Date(`${TODAY}T08:00:00Z`) });
    assert.equal(f.events, expected.length);
    const text = f.body.replace(/\r\n /g, "");
    assert.equal((text.match(/BEGIN:VEVENT/g) ?? []).length, expected.length);
    assert.doesNotMatch(text, /SECRET/, "what is wrong stays in the app");
    assert.match(text, /X-WR-CALNAME:RAMP due dates \(TEST Org\\; East\\, West\)/);
    assert.equal((text.match(/DESCRIPTION:TEST UNCLASSIFIED\/\/FOUO\\n\\n/g) ?? []).length, expected.length);
    assert.match(text, new RegExp(`URL:https://ramp\\.example\\.test/systems/${a}/poam/${open}\r\n`));
    assert.match(text, /SUMMARY:TCA: TEST-ORD 27-001 compliance due\r\n/);
    assert.ok(f.body.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "every line is folded to 75 octets");
  } finally { setSetting("classification_banner", ""); setSetting("org_name", ""); }
});

test("a calendar covers only the live systems its owner can see", () => {
  const admin = user({ admin: true }), isso = user(), lead = user(), nobody = user(), assessor = user();
  const u1 = unit("TEST Calendar unit");
  const mine = system("TEST Calendar mine"), theirs = system("TEST Calendar theirs"), inUnit = system("TEST Calendar in unit", u1), gone = system("TEST Calendar gone");
  role(isso, mine, "ISSO"); role(isso, gone, "ISSO"); unitRole(lead, u1, "ISSM");
  const p = Object.fromEntries([mine, theirs, inUnit, gone].map((s) => [s, poam(s, "Open", "2027-03-10")]));
  run("UPDATE systems SET ato_status = 'ATO', ato_expiration = '2028-01-01', disposed_at = datetime('now') WHERE id = ?", gone);
  // The app gives an external assessor no system role; even an account that held one before has no calendar.
  role(assessor, mine, "SCA");
  run("UPDATE users SET external_org = 'TEST C3PAO LLC' WHERE id = ?", assessor.id);

  const only = (u: typeof isso) => ids(u, ["poam", "authorization"]).filter((x) => Object.values(p).some((n) => x === `poam-${n}`) || x === `authorization-${gone}`);
  assert.deepEqual(only(isso), [`poam-${p[mine]}`], "their own system; the decommissioned one is left out");
  assert.deepEqual(only(lead), [`poam-${p[inUnit]}`], "a role held through the organization unit");
  assert.deepEqual(only(admin), [`poam-${p[mine]}`, `poam-${p[theirs]}`, `poam-${p[inUnit]}`].sort());
  assert.deepEqual(ids(nobody), [], "no roles, no calendar");
  assert.deepEqual(ids({ ...assessor, external_org: "TEST C3PAO LLC" }), [], "an external assessor has no calendar");
});

test("CMMC dates: a Final status's end and yearly affirmation, a Conditional status's closeout, and the plan's yearly update", () => {
  const admin = user({ admin: true });
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const plus = (d: string, years: number, days = 0) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCFullYear(x.getUTCFullYear() + years); return new Date(x.getTime() + days * 86400000).toISOString().slice(0, 10); };
  const m = (name: string) => ({ name, scope: "", cage_codes: "", assessor: "", assessment_uid: "", ssp_ref: "" });
  const all2 = reqs("l2").map((r) => r.id);
  const results = (notMet: string[]) => all2.map((r) => ({ req: r, result: notMet.includes(r) ? "NOT MET" : "MET", partial: false }));

  const fin = system("TEST Calendar CMMC final"), con = system("TEST Calendar CMMC conditional"), plain = system("TEST Calendar no CMMC");
  const status = day(-40);
  const f = createFwAssessment(admin, fin, "cmmc-l2-self", m("TEST final L2"));
  saveQuick(admin, fwAssessment(f)!, results([]));
  completeFwAssessment(admin, fwAssessment(f)!, day(-41), status);
  assert.equal(fwAssessment(f)!.outcome, "Final");
  const c = createFwAssessment(admin, con, "cmmc-l2-self", m("TEST conditional L2"));
  saveQuick(admin, fwAssessment(c)!, results(["AC.L2-3.1.3"]));
  completeFwAssessment(admin, fwAssessment(c)!, day(-41), status);
  assert.equal(fwAssessment(c)!.outcome, "Conditional");
  // An assessment still in progress has no dates yet.
  const wip = createFwAssessment(admin, plain, "cmmc-l2-self", m("TEST in progress L2"));

  // The SP 800-171 plan's yearly update shows once a framework that calls for a plan is required of the system.
  run("INSERT INTO fw_ssp_versions(system_id, rev, version, title, published_on, snapshot, sha256) VALUES (?, 'r2', '1.0', 'TEST plan', ?, '{}', '00')", fin, day(-100));
  const cm = () => calendarEvents(admin, new Set<CalKind>(["cmmc"])).filter((e) => [fin, con, plain].includes(Number(e.path.split("/")[2])));
  const dates = () => Object.fromEntries(cm().map((e) => [e.uid, e.date]));
  assert.deepEqual(dates(), {
    [`cmmc-${f}-valid`]: plus(status, 3), [`cmmc-${f}-affirm`]: status,
    [`cmmc-${c}-closeout`]: plus(status, 0, 180), [`cmmc-${c}-affirm`]: status,
  }, "no affirmation recorded yet, so the first is due on the status date");
  setRequired(admin, fin, "cmmc-l2-self", "TEST contract clause");
  assert.equal(dates()[`ssp171-${fin}-r2`], plus(day(-100), 1));
  assert.ok(!Object.keys(dates()).some((k) => k.startsWith(`cmmc-${wip}-`)));

  setSetting("modules_off", JSON.stringify(["frameworks"]));
  try { assert.deepEqual(cm(), [], "the module is off"); } finally { setSetting("modules_off", ""); }
});

const feed = async (query: string, header?: string) => {
  const r = await feedRoute.GET(new Request(`https://ramp.example.test/api/v1/calendar.ics${query}`, { headers: header ? { authorization: `Bearer ${header}` } : {} }));
  const text = await r.text();
  return { status: r.status, type: r.headers.get("content-type") ?? "", cache: r.headers.get("cache-control") ?? "", text: text.replace(/\r\n /g, ""), error: r.status === 200 ? "" : String(JSON.parse(text).error) };
};
const audited = (action: string, like = "%") => get<{ n: number }>("SELECT COUNT(*) n FROM audit_log WHERE action = ? AND COALESCE(details, '') LIKE ?", action, like)!.n;

test("the feed: a calendar token in the address, other tokens in the header only, and nothing else for a calendar token", async () => {
  setSetting("api_enabled", "1");
  const isso = user(), other = user();
  const mine = system("TEST Feed mine"), theirs = system("TEST Feed theirs");
  role(isso, mine, "ISSO"); role(other, theirs, "ISSO");
  const pMine = poam(mine, "Open", "2027-03-10"), pTheirs = poam(theirs, "Open", "2027-03-11");
  run("UPDATE systems SET ato_status = 'ATO', ato_expiration = '2028-01-01' WHERE id = ?", mine);
  const cal = createToken(isso, "TEST calendar link", "calendar", 30), read = createToken(isso, "TEST read", "read", 30);
  const calId = get<{ id: number }>("SELECT id FROM api_tokens WHERE name = 'TEST calendar link'")!.id;
  const expires = get<{ expires_at: string }>("SELECT expires_at FROM api_tokens WHERE id = ?", calId)!.expires_at.slice(0, 10).replace(/-/g, "");

  // No token, or something that is not one.
  assert.equal((await feed("")).status, 401);
  const junk = await feed("?token=not-a-token");
  assert.deepEqual([junk.status, /calendar token in the address/.test(junk.error)], [401, true]);
  assert.equal((await feed(`?token=rmft_${"x".repeat(44)}`)).error, "Unknown token.");

  // The calendar token in the address: the owner's events, links to the site asked, and the two expiry notices.
  const before = audited("API: read the calendar feed");
  const ok = await feed(`?token=${cal}`);
  assert.deepEqual([ok.status, ok.type, ok.cache], [200, "text/calendar; charset=utf-8", "private, no-store"]);
  assert.match(ok.text, /^BEGIN:VCALENDAR\r\n/); assert.match(ok.text, /END:VCALENDAR\r\n$/);
  assert.match(ok.text, new RegExp(`UID:poam-${pMine}@ramp\\.example\\.test\r\n`));
  assert.doesNotMatch(ok.text, new RegExp(`UID:poam-${pTheirs}@`), "not a system the owner has no role on");
  assert.match(ok.text, new RegExp(`URL:https://ramp\\.example\\.test/systems/${mine}/poam/${pMine}\r\n`));
  assert.match(ok.text, new RegExp(`UID:feed-expiry-${calId}@ramp\\.example\\.test\r\nDTSTAMP:\\d{8}T\\d{6}Z\r\nDTSTART;VALUE=DATE:${expires}\r\n`));
  assert.match(ok.text, new RegExp(`UID:feed-expiry-${calId}-week@`));
  assert.doesNotMatch(ok.text, new RegExp(cal), "the token is not repeated in the file");

  // Audited on the token's first use of the day, not on every refresh.
  assert.equal(audited("API: read the calendar feed"), before + 1);
  await feed(`?token=${cal}`); await feed(`?token=${cal}&kinds=poam`);
  assert.equal(audited("API: read the calendar feed"), before + 1);
  assert.ok(get<{ last_used_at: string | null }>("SELECT last_used_at FROM api_tokens WHERE id = ?", calId)!.last_used_at);

  // ?kinds= narrows it; an unknown kind is an error, not a shorter calendar.
  const narrowed = await feed(`?token=${cal}&kinds=authorization`);
  assert.match(narrowed.text, new RegExp(`UID:authorization-${mine}@`)); assert.doesNotMatch(narrowed.text, /UID:poam-/);
  assert.match(narrowed.text, /UID:feed-expiry-/, "the notices stay in a narrowed calendar");
  const bad = await feed(`?token=${cal}&kinds=poam,everything`);
  assert.deepEqual([bad.status, /Unknown kind: everything/.test(bad.error)], [400, true]);
  assert.deepEqual([(await feed(`?token=${cal}&kinds=`)).status, (await feed(`?token=${cal}&kinds=`)).error], [400, "Choose at least one kind of date."]);

  // A read token is refused in the address and works in the header, without the link's expiry notices.
  const exposed = audited("API request refused", "%A read token was sent in the address%");
  const inAddress = await feed(`?token=${read}`);
  assert.deepEqual([inAddress.status, /Only a token with the calendar scope can be sent in the address/.test(inAddress.error)], [403, true]);
  await feed(`?token=${read}`);
  assert.equal(audited("API request refused", "%A read token was sent in the address%"), exposed + 1, "the audit log says the token was in an address, once a day");
  const inHeader = await feed("", read);
  assert.equal(inHeader.status, 200); assert.match(inHeader.text, new RegExp(`UID:poam-${pMine}@`)); assert.doesNotMatch(inHeader.text, /feed-expiry/);
  assert.equal((await feed("", cal)).status, 200, "a calendar token works in the header too");
  // A read token is a script's, not a calendar program's: each use is audited, as on the other endpoints.
  const reads = audited("API: read the calendar feed");
  await feed("", read); await feed("", read);
  assert.equal(audited("API: read the calendar feed"), reads + 2);
  // The header wins when both are sent: the token in the address is not looked at.
  assert.equal((await feed(`?token=${read}`, cal)).status, 200);

  // A calendar token opens nothing else.
  const sys = await systemsRoute.GET(new Request("https://ramp.example.test/api/v1/systems", { headers: { authorization: `Bearer ${cal}` } }));
  assert.equal(sys.status, 403); assert.match((await sys.json()).error, /calendar scope; this request needs read/);
  const viaAddress = await systemsRoute.GET(new Request(`https://ramp.example.test/api/v1/systems?token=${read}`));
  assert.equal(viaAddress.status, 401, "no other endpoint reads a token from the address");
});

test("the feed stops with its token, its owner's account and the API switch, and a refusal is audited once a day", async () => {
  setSetting("api_enabled", "1");
  const isso = user(), assessor = user(), leaver = user();
  const sid = system("TEST Feed stops");
  for (const u of [isso, assessor, leaver]) role(u, sid, "ISSO");
  poam(sid, "Open", "2027-03-10");
  const t = createToken(isso, "TEST stops", "calendar", 30), tAssessor = createToken(assessor, "TEST assessor", "calendar", 30), tLeaver = createToken(leaver, "TEST leaver", "calendar", 30);
  const tid = get<{ id: number }>("SELECT id FROM api_tokens WHERE name = 'TEST stops'")!.id;
  assert.equal((await feed(`?token=${t}`)).status, 200);

  // The administrator turns the API off: every link stops, and comes back when it is turned on again.
  setSetting("api_enabled", "0");
  try { assert.deepEqual([(await feed(`?token=${t}`)).status, (await feed(`?token=${t}`)).error], [401, "API access is turned off."]); } finally { setSetting("api_enabled", "1"); }
  assert.equal((await feed(`?token=${t}`)).status, 200);

  // An external assessor's account and a disabled account.
  run("UPDATE users SET external_org = 'TEST C3PAO LLC' WHERE id = ?", assessor.id);
  const ext = await feed(`?token=${tAssessor}`);
  assert.deepEqual([ext.status, /external assessor/.test(ext.error)], [403, true]);
  run("UPDATE users SET active = 0 WHERE id = ?", leaver.id);
  assert.deepEqual([(await feed(`?token=${tLeaver}`)).status, (await feed(`?token=${tLeaver}`)).error], [401, "The account that owns this token is disabled."]);

  // Expired, then revoked. A calendar program keeps asking; the refusal is written to the audit log once a day.
  const prefix = t.slice(0, 12);
  run("UPDATE api_tokens SET expires_at = '2020-01-01 00:00:00' WHERE id = ?", tid);
  const before = audited("API request refused", `%${prefix}%`);
  for (let i = 0; i < 3; i++) assert.deepEqual([(await feed(`?token=${t}`)).status, (await feed(`?token=${t}`)).error], [401, "This token has expired."]);
  assert.equal(audited("API request refused", `%${prefix}%`), before + 1);
  run("UPDATE api_tokens SET expires_at = datetime('now', '+5 days') WHERE id = ?", tid);
  revokeToken(isso, tid);
  for (let i = 0; i < 2; i++) assert.equal((await feed(`?token=${t}`)).error, "This token was revoked.");
  assert.equal(audited("API request refused", `%${prefix}%`), before + 2, "a different reason is its own entry");
});
