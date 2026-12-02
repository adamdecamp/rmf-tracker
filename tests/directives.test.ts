import { test } from "node:test";
import assert from "node:assert/strict";
import { directiveProblem, responseProblem, responseState, directiveSummary, directiveReminders, firstControl, directiveCsvRow, mergeResponse, reportState, directiveReportReminder, type Directive, type DirResponse } from "../src/lib/directives-core.ts";

const D = (o: Partial<Directive> = {}): Directive => ({
  id: 7, number: "TASKORD 26-0042", kind: "TASKORD", title: "Patch the VPN concentrators", issuer: "JFHQ-DODIN", issued_on: "2026-11-01", ack_due: "2026-11-03", comply_due: "2026-11-30",
  report_due: "2026-12-02", actions: "Apply the vendor fix.", reference: "", controls: "SI-2, CM-6", pkg_query: "", pkg_versions: "", status: "Open", closed_note: "", reported_on: null, report_ref: "", ...o,
});
const R = (o: Partial<DirResponse> = {}): DirResponse => ({ directive_id: 7, system_id: 1, status: "Not started", acknowledged_on: null, completed_on: null, extension_to: null, notes: "", artifact_id: null, poam_id: null, ...o });
const { id: _id, status: _s, closed_note: _c, reported_on: _r, report_ref: _rr, ...INPUT } = D();

test("a directive needs a number, title, kind and dates in order", () => {
  assert.equal(directiveProblem(INPUT), null);
  assert.match(directiveProblem({ ...INPUT, number: " " })!, /number/);
  assert.match(directiveProblem({ ...INPUT, kind: "Rumor" })!, /kind/);
  assert.match(directiveProblem({ ...INPUT, comply_due: "2026-10-01" })!, /before the date issued/);
  assert.match(directiveProblem({ ...INPUT, ack_due: "2026-12-05" })!, /acknowledge-by date is after/);
  assert.match(directiveProblem({ ...INPUT, report_due: "12/02/2026" })!, /isn't a date/);
  assert.equal(directiveProblem({ ...INPUT, pkg_query: "pkg:maven/org.apache.logging.log4j/log4j-core", pkg_versions: ">=2.0-beta9 <2.15.0" }), null);
  assert.match(directiveProblem({ ...INPUT, pkg_versions: "<2.15.0" })!, /Give the package/);
  assert.match(directiveProblem({ ...INPUT, pkg_query: "log4j-core", pkg_versions: "latest" })!, /not a version/);
});

test("a response explains anything short of compliance", () => {
  const today = "2026-11-20";
  assert.equal(responseProblem(D(), { status: "Compliant", acknowledged_on: "2026-11-02", completed_on: "2026-11-19", extension_to: null, notes: "", artifact_id: null }, today), null);
  for (const status of ["Not applicable", "Mitigated", "Non-compliant", "Extension requested"]) assert.match(responseProblem(D(), { status, acknowledged_on: null, completed_on: null, extension_to: null, notes: " ", artifact_id: null }, today)!, /in the notes/, status);
  assert.match(responseProblem(D(), { status: "Compliant", acknowledged_on: null, completed_on: "2026-11-21", extension_to: null, notes: "", artifact_id: null }, today)!, /future/);
  assert.match(responseProblem(D(), { status: "In progress", acknowledged_on: null, completed_on: null, extension_to: "2026-11-15", notes: "", artifact_id: null }, today)!, /past the compliance date/);
  assert.match(responseProblem(D(), { status: "Done-ish", acknowledged_on: null, completed_on: null, extension_to: null, notes: "", artifact_id: null }, today)!, /Choose a response/);
});

test("where each system's response stands", () => {
  const st = (r: Partial<DirResponse>, today: string, d = D()) => { const k = responseState(d, R(r), today); return `${k.state}${k.due ? ` ${k.due}` : ""}`; };
  assert.equal(st({}, "2026-11-02"), "Open 2026-11-30");
  assert.equal(st({}, "2026-11-04"), "Not acknowledged 2026-11-03");
  assert.equal(st({ acknowledged_on: "2026-11-02" }, "2026-11-04"), "Open 2026-11-30");
  assert.equal(st({ status: "In progress" }, "2026-11-25"), "Due soon 2026-11-30");
  assert.equal(st({ status: "In progress" }, "2026-12-01"), "Overdue 2026-11-30");
  assert.equal(st({ status: "In progress", extension_to: "2026-12-15" }, "2026-12-01"), "Open 2026-12-15", "an extension moves the due date");
  assert.equal(st({ status: "Compliant" }, "2026-12-01"), "Done");
  assert.equal(st({ status: "Non-compliant" }, "2026-12-01"), "Not met");
  assert.equal(st({ status: "In progress" }, "2026-12-01", D({ status: "Closed" })), "Closed", "a closed directive leaves nothing overdue");
  assert.equal(st({}, "2026-11-04", D({ ack_due: null, comply_due: null })), "Open");
  const sum = directiveSummary(D(), [R({ status: "Compliant" }), R({ status: "Not applicable" }), R({ status: "Non-compliant" }), R({ status: "In progress" }), R({})], "2026-12-01");
  assert.deepEqual(sum, { systems: 5, done: 2, notMet: 1, open: 2, overdue: 2, notAcknowledged: 0, dueSoon: 0, pct: 40 });
  assert.equal(directiveSummary(D(), [], "2026-12-01").pct, null);
});

test("digest reminders reach the system team", () => {
  const rows = [R({ system_id: 1 }), R({ system_id: 2, status: "In progress" }), R({ system_id: 3, status: "Compliant" })].map((r) => ({ ...r, system: `S${r.system_id}` }));
  const at = (today: string) => directiveReminders(D(), rows, today).map((x) => `${x.system} ${x.urgency} ${x.due}: ${x.title}`);
  assert.deepEqual(at("2026-11-02"), [
    "S1 Waiting 2026-11-03: TASKORD 26-0042 applies to this system: Patch the VPN concentrators. Acknowledge by 2026-11-03; comply by 2026-11-30.",
  ]);
  assert.deepEqual(at("2026-11-24"), [
    "S1 Overdue 2026-11-03: TASKORD 26-0042: acknowledge receipt (due 2026-11-03).", // still unacknowledged: that comes first
    "S2 Due soon 2026-11-30: TASKORD 26-0042: compliance due 2026-11-30. Patch the VPN concentrators",
  ]);
  assert.equal(at("2026-11-05")[0], "S1 Overdue 2026-11-03: TASKORD 26-0042: acknowledge receipt (due 2026-11-03).");
  assert.match(at("2026-12-01")[1], /^S2 Overdue 2026-11-30: TASKORD 26-0042: compliance was due 2026-11-30\. Carry it out, or report the degree of noncompliance to JFHQ-DODIN \(SI-5\)\.$/);
  assert.deepEqual(directiveReminders(D({ status: "Closed" }), rows, "2026-12-01"), []);
  for (const x of directiveReminders(D(), rows, "2026-12-01")) { assert.equal(x.kind, "Directive"); assert.deepEqual(x.roles, ["SO", "ISSM", "ISSO"]); assert.equal(x.path, `/directives/7#s${x.system_id}`); }
});

test("related controls and the CSV row", () => {
  assert.equal(firstControl("SI-2, CM-6"), "SI-2");
  assert.equal(firstControl("see AC-2 (7) and AU-6"), "AC-2(7)");
  assert.equal(firstControl(""), "si-5");
  assert.deepEqual(directiveCsvRow(D(), { ...R({ status: "Non-compliant", poam_id: 12, notes: "Two appliances wait on a vendor fix." }), system: "DMA" }, "2026-12-01"),
    ["TASKORD 26-0042", "TASKORD", "Patch the VPN concentrators", "JFHQ-DODIN", "2026-11-01", "2026-11-03", "2026-11-30", "2026-12-02", "", "DMA", "Non-compliant", "Not met", "", "", "", "", "#12", "Two appliances wait on a vendor fix.", "", ""]);
});

test("what a response saves, alone or for several systems at once", () => {
  const day = "2026-11-29";
  const prev = { status: "In progress", acknowledged_on: "2026-11-02", completed_on: null, extension_to: "2026-12-15", notes: "Waiting on the vendor.", artifact_id: 9 };
  const blank = { status: "Compliant", acknowledged_on: null, completed_on: null, extension_to: null, notes: " ", artifact_id: null };
  assert.deepEqual(mergeResponse(prev, blank, day), { status: "Compliant", acknowledged_on: day, completed_on: day, extension_to: null, notes: "", artifact_id: null }, "one system: the form holds every value");
  assert.deepEqual(mergeResponse(prev, blank, day, true), { status: "Compliant", acknowledged_on: "2026-11-02", completed_on: day, extension_to: "2026-12-15", notes: "Waiting on the vendor.", artifact_id: 9 }, "several: blanks keep each system's own");
  assert.deepEqual(mergeResponse(prev, { ...blank, status: "In progress", completed_on: "2026-11-20", notes: "Patched 3 of 5." }, day, true),
    { status: "In progress", acknowledged_on: "2026-11-02", completed_on: null, extension_to: "2026-12-15", notes: "Patched 3 of 5.", artifact_id: 9 }, "only done responses keep a completion date");
  assert.equal(mergeResponse({ ...prev, status: "Compliant", completed_on: "2026-11-20" }, { ...blank, status: "Mitigated", notes: "Compensating ACL." }, day, true).completed_on, "2026-11-20", "a done system keeps its completion date");
  assert.equal(mergeResponse(prev, { ...blank, status: "Not started" }, day).acknowledged_on, null, "nothing recorded: not acknowledged");
});

test("the compliance report to the issuer (SI-5 d)", () => {
  const rs = (o: Partial<Directive>, today: string) => reportState(D(o), today)?.state ?? null;
  assert.equal(rs({}, "2026-11-20"), "Due");
  assert.equal(rs({}, "2026-11-30"), "Due soon");
  assert.equal(rs({}, "2026-12-03"), "Overdue");
  assert.equal(rs({ reported_on: "2026-12-01" }, "2026-12-03"), "Reported");
  assert.equal(rs({ report_due: null }, "2026-12-03"), null, "no report asked for");
  assert.equal(rs({ status: "Closed" }, "2026-12-03"), null, "closed unreported: nothing due");
});

test("directives from a TASKORD tracker spreadsheet", async () => {
  const { directivesFromRows, kindOf } = await import("../src/lib/directives-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const { items, errors } = directivesFromRows([
    ["Number", "Title", "Issued By", "Issued", "Suspense", "Report By", "Required Actions", "Related Controls"],
    ["TASKORD 26-0042", "Patch VPN concentrators", "JFHQ-DODIN", "11/01/2026", "2026-11-30", "2026-12-02", "Apply the fix.", "SI-2"],
    ["ED 24-01", "Mitigate gateway vulnerabilities", "CISA", "2024-01-19", "2024-01-22", "", "", ""],
    ["", "", "", "", "", "", "", ""],
    ["FRAGORD 26-0107", "", "", "", "", "", "", ""],
    ["CTO 10-084", "Old order", "", "yesterday", "", "", "", ""],
    ["X-1", "Comply before issue", "", "2026-12-01", "2026-11-01", "", "", ""],
  ], isoDate);
  assert.deepEqual(items.map((d) => [d.number, d.kind, d.issued_on, d.comply_due, d.report_due, d.controls]), [
    ["TASKORD 26-0042", "TASKORD", "2026-11-01", "2026-11-30", "2026-12-02", "SI-2"],
    ["ED 24-01", "CISA Emergency Directive", "2024-01-19", "2024-01-22", null, ""],
  ]);
  assert.deepEqual(errors, ["Row 5: Give the directive a title.", "Row 6: issued isn't a date.", "Row 7: The compliance date is before the date issued."]);
  assert.deepEqual([kindOf("", "BOD 22-01"), kindOf("Fragmentary order", "FRAGO 3"), kindOf("taskord", ""), kindOf("Agency memo", "M-24-01"), kindOf("", "Q-1")],
    ["CISA Binding Operational Directive", "FRAGORD", "TASKORD", "Agency directive or memo", "Other"]);
  assert.deepEqual(directivesFromRows([["Order", "Due"]], isoDate).errors, ['Need a "Number" and a "Title" column in the first row.']);
});

test("administrators are reminded of a compliance report coming due", () => {
  assert.equal(directiveReportReminder(D(), "2026-11-20"), null, "not yet near");
  const soon = directiveReportReminder(D(), "2026-11-30")!;
  assert.deepEqual([soon.system_id, soon.urgency, soon.roles, soon.path, soon.title], [0, "Due soon", ["ADMIN"], "/directives/7#report", "TASKORD 26-0042: the compliance report to JFHQ-DODIN is due 2026-12-02 (SI-5)."]);
  assert.equal(directiveReportReminder(D(), "2026-12-03")!.urgency, "Overdue");
  assert.equal(directiveReportReminder(D({ reported_on: "2026-12-01" }), "2026-12-03"), null, "sent");
});

test("directives passed on to the organizations below import there as they are, through the spreadsheet guard and a banner", async () => {
  const { passOnRow, PASS_ON_HEAD, directivesFromRows } = await import("../src/lib/directives-core.ts");
  const { csv, bannerCsv, readTable, hasColumns } = await import("../src/lib/table-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const a = { ...INPUT, actions: "- Apply the vendor fix.\n- Report \"done\", with evidence.", reference: "=HYPERLINK(x)", controls: "SI-2, CM-6" };
  const b = { ...INPUT, number: "FRAGORD 26-0107", kind: "FRAGORD", title: "Change the date", issued_on: null, ack_due: null, report_due: null, actions: "", controls: "" };
  const file = bannerCsv("CUI", csv([PASS_ON_HEAD, passOnRow(a), passOnRow(b)]));
  const { items, errors } = directivesFromRows(readTable("x.csv", Buffer.from(file, "utf8"), hasColumns(/number|taskord|^id$/i, /title|subject/i)).rows, isoDate);
  assert.deepEqual(errors, []);
  assert.deepEqual(items, [a, b]);
});

test("a re-imported row changes only what the file gives and differs", async () => {
  const { directiveUpdate } = await import("../src/lib/directives-core.ts");
  assert.deepEqual(directiveUpdate(INPUT, INPUT), {});
  assert.deepEqual(directiveUpdate(INPUT, { ...INPUT, comply_due: "2026-12-15", actions: "", reference: "", issued_on: null, kind: "Other", title: "Patch the VPN concentrators (amended)" }),
    { comply_due: "2026-12-15", title: "Patch the VPN concentrators (amended)" });
  assert.deepEqual(directiveUpdate(INPUT, { ...INPUT, kind: "FRAGORD" }), { kind: "FRAGORD" });
});

test("receivedNotice names what the pull added and what changed", async () => {
  const { receivedNotice } = await import("../src/lib/directives-core.ts");
  assert.equal(receivedNotice("HQ", ["T 1: One"], []).subject, "1 new security directive from HQ");
  assert.equal(receivedNotice("HQ", [], [{ number: "T 2", fields: ["title"] }, { number: "T 3", fields: ["compliance date"] }]).subject, "2 security directives changed by HQ");
  const m = receivedNotice("HQ", ["T 1: One"], [{ number: "T 2", fields: ["title", "compliance date"] }]);
  assert.equal(m.subject, "2 security directives new, changed or closed from HQ");
  assert.match(m.body, /New \(add the systems each applies to\):\n  T 1: One\nChanged:\n  T 2: title, compliance date/);
  const c = receivedNotice("HQ", [], [], [{ number: "T 4", note: "Rescinded" }]);
  assert.equal(c.subject, "1 security directive closed by HQ");
  assert.match(c.body, /Closed by them .*:\n  T 4: Rescinded/);
  assert.match(c.body, /^HQ closed security directives it had passed on/);
  assert.equal(receivedNotice("HQ", ["T 1"], [], [{ number: "T 4", note: "" }]).subject, "2 security directives new, changed or closed from HQ");
  assert.match(receivedNotice("HQ", Array.from({ length: 25 }, (_, i) => `T ${i}`), []).body, /and 5 more/);
  assert.match(receivedNotice("HQ", ["T 1"], []).body, /^HQ passed on security directives, and this installation's daily pull recorded them\./);
  assert.match(receivedNotice("HQ", ["T 1"], [], [], "Pat's import of their file").body, /and Pat's import of their file recorded them\./, "a file import says so");
});

test("closedAboveReminder: due soon within the grace days, then overdue; none once closed here or with no managers", async () => {
  const { closedAboveReminder, CLOSED_ABOVE_DAYS } = await import("../src/lib/directives-core.ts");
  const d = D({ id: 7, number: "T 9", closed_above_at: "2026-12-01", received_from: "HQ" });
  const r = closedAboveReminder(d, [1, 2], "2026-12-05")!;
  assert.deepEqual([r.urgency, r.due, r.path, r.users], ["Due soon", "2026-12-15", "/directives/7#close", [1, 2]]);
  assert.match(r.title, /T 9: closed by HQ on 2026-12-01, still open here/);
  assert.equal(CLOSED_ABOVE_DAYS, 14);
  assert.equal(closedAboveReminder(d, [1], "2026-12-16")!.urgency, "Overdue");
  assert.equal(closedAboveReminder({ ...d, status: "Closed" }, [1], "2026-12-05"), null);
  assert.equal(closedAboveReminder({ ...d, closed_above_at: null }, [1], "2026-12-05"), null);
  assert.equal(closedAboveReminder(d, [], "2026-12-05"), null);
});

test("directive CSV rows carry where a directive came from and when the organization above closed it", async () => {
  const { directiveCsvBare, DIRECTIVE_CSV_HEAD } = await import("../src/lib/directives-core.ts");
  const d = D({ number: "T 9", reported_on: "2026-11-30", received_from: "HQ", closed_above_at: "2026-12-01" });
  const bare = directiveCsvBare(d);
  assert.equal(bare.length, DIRECTIVE_CSV_HEAD.length);
  assert.deepEqual([bare[0], bare[8], bare.at(-2), bare.at(-1)], ["T 9", "2026-11-30", "HQ", "2026-12-01"]);
  const row = directiveCsvRow(d, { directive_id: 1, system_id: 1, status: "Open", acknowledged_on: null, completed_on: null, extension_to: null, notes: "", artifact_id: null, poam_id: null, system: "Sys" } as unknown as DirResponse & { system: string }, "2026-12-02");
  assert.equal(row.length, DIRECTIVE_CSV_HEAD.length);
  assert.deepEqual([row[9], row.at(-2), row.at(-1)], ["Sys", "HQ", "2026-12-01"]);
});
