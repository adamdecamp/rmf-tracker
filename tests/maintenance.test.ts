import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMaintenance, maintenanceSummary, maintenanceControlLine, maintenanceReminders, maintCsvRow, rosterMatch, rosterState, mayWorkAlone, maintFromRows, unloggedMaintenance, kindOf, modeOf, rosterCsvRow, ROSTER_CSV_HEAD, MAINT_CSV_HEAD, type MaintRecord, type RosterEntry } from "../src/lib/maint-core.ts";

const r = (o: Partial<MaintRecord>): MaintRecord => ({
  id: 1, component_id: null, performed_on: "2026-11-02", kind: "Corrective", mode: "On site", description: "Replaced a failed power supply", performed_by: "Pat Lee",
  organization: "Example Field Services", authorized: 1, escort: "", approved_by: "Sam Roe (ISSM)", tools: "", diag_media: "", mfa: 0, session_ended: 0, removed: "PSU SN 7731",
  offsite_media: "", sanitization_id: null, checked_by: "Kim Diaz", checked_on: "2026-11-02", artifact_id: null, notes: "", ...o,
});
const today = "2026-11-29";

test("a complete on-site record needs nothing", () => {
  assert.deepEqual(checkMaintenance(r({})), []);
});

test("approval, escort and the check afterward (MA-2, MA-5)", () => {
  assert.deepEqual(checkMaintenance(r({ approved_by: " " })), ["Record who approved the maintenance (MA-2b)."]);
  assert.deepEqual(checkMaintenance(r({ authorized: 0 })), ["The maintainer is not on the authorized list: record the escort with the required access who supervised the work (MA-5c; 3.7.6)."]);
  assert.deepEqual(checkMaintenance(r({ authorized: 0, escort: "Kim Diaz" })), [], "an escort covers personnel not on the list");
  assert.deepEqual(checkMaintenance(r({ checked_by: "" })), ["Record who checked that the affected security controls still work afterward (MA-2e)."]);
  assert.deepEqual(checkMaintenance(r({ diag_media: "Not scanned" })), ["Media with diagnostic or test programs must be checked for malicious code before use (MA-3(2); 3.7.4)."]);
  assert.deepEqual(checkMaintenance(r({ diag_media: "Scanned before use" })), []);
});

test("nonlocal sessions need multifactor authentication and must be ended (MA-4; 3.7.5)", () => {
  const remote = (o: Partial<MaintRecord>) => r({ mode: "Nonlocal (remote)", mfa: 1, session_ended: 1, ...o });
  assert.deepEqual(checkMaintenance(remote({})), []);
  assert.deepEqual(checkMaintenance(remote({ mfa: 0, session_ended: 0 })), [
    "Nonlocal maintenance sessions need multifactor authentication (MA-4c; 3.7.5).",
    "Record that the nonlocal sessions and network connections were ended when the work was done (MA-4e; 3.7.5).",
  ]);
  assert.deepEqual(checkMaintenance(remote({ authorized: 0 })), ["The maintainer is not on the authorized list: record who monitored the session (MA-4a, MA-5c; 3.7.6)."]);
  assert.deepEqual(checkMaintenance(r({ mfa: 0, session_ended: 0 })), [], "on-site work is not asked about remote sessions");
});

test("equipment leaving for off-site maintenance (MA-2c, MA-2d; 3.7.3)", () => {
  const off = (o: Partial<MaintRecord>) => r({ mode: "Off site", offsite_media: "Sanitized before it left", ...o });
  assert.deepEqual(checkMaintenance(off({})), []);
  assert.deepEqual(checkMaintenance(off({ offsite_media: "" })), ["Equipment leaving for off-site maintenance must have its media removed or sanitized first (MA-2d; 3.7.3)."]);
  assert.deepEqual(checkMaintenance(off({ approved_by: "" })), ["Removing equipment for off-site maintenance needs explicit approval; record who approved it (MA-2c)."]);
});

test("summary, control lines and the digest", () => {
  const list = [
    r({ id: 1 }),
    r({ id: 2, performed_on: "2026-11-25", mode: "Nonlocal (remote)", mfa: 0, session_ended: 1 }),
    r({ id: 3, performed_on: "2026-10-01", mode: "Off site", offsite_media: "", checked_by: "" }),
    r({ id: 4, performed_on: "2025-06-01", authorized: 0, diag_media: "Not scanned" }),
  ];
  const s = maintenanceSummary(list, today);
  assert.deepEqual({ ...s }, { total: 4, lastYear: 3, attention: 3, nonlocal: 1, offsite: 1, noMfa: 1, openSession: 0, unescorted: 1, unapproved: 0, offsiteMedia: 1, unscanned: 1, unchecked: 1, last: "2026-11-25" });
  assert.equal(maintenanceControlLine("ma-4", s), "1 nonlocal session in the last year; 1 without multifactor authentication, 0 not recorded as ended.");
  assert.equal(maintenanceControlLine("ma-5", s), "1 record by personnel not on the authorized list, with no escort recorded.");
  assert.equal(maintenanceControlLine("ma-3.2", s), "1 record used diagnostic media not checked for malicious code.");
  assert.equal(maintenanceControlLine("ma-2", s), "3 records in the last year, last 2026-11-25; 0 without an approver, 1 without a check of the controls afterward, 1 off site with no media handling recorded.");
  assert.equal(maintenanceControlLine("ma-2", maintenanceSummary([], today)), "Nothing in the maintenance log yet.");
  // Record 2 is only four days old, so the digest waits for it; 3 and 4 are past the week.
  assert.deepEqual(maintenanceReminders({ id: 7, name: "DMA" }, list, today).map((x) => `${x.urgency} ${x.path} ${x.title}`),
    ["Waiting /systems/7/inventory/maintenance 2 maintenance records need attention, the oldest from 2025-06-01 (MA-2)."]);
  assert.deepEqual(maintenanceReminders({ id: 7, name: "DMA" }, [r({})], today), []);
});

test("CSV rows line up with the header and leave remote-only columns blank on site", () => {
  const row = maintCsvRow({ ...r({ checked_by: "" }), component_name: "srv01", artifact_title: "Work order 4471" });
  assert.equal(row.length, MAINT_CSV_HEAD.length);
  const at = (h: string) => row[MAINT_CSV_HEAD.indexOf(h)];
  assert.equal(at("Component"), "srv01");
  assert.equal(at("On Authorized List"), "Yes");
  assert.equal(at("Multifactor Authentication"), "");
  assert.equal(at("Work Order"), "Work order 4471");
  assert.match(at("Attention"), /MA-2e/);
  assert.equal(maintCsvRow(r({ mode: "Nonlocal (remote)", mfa: 1 }))[MAINT_CSV_HEAD.indexOf("Session Ended")], "No");
});

test("the authorized maintenance list decides who may work unescorted (MA-5a, MA-5b)", () => {
  const e = (o: Partial<RosterEntry>): RosterEntry => ({ id: 1, name: "", organization: "", access: "", unescorted: 0, authorized_until: null, notes: "", ...o });
  const roster = [
    e({ id: 1, name: "Pat Lee", organization: "Example Field Services", unescorted: 1, authorized_until: "2027-03-31" }),
    e({ id: 2, organization: "Example Storage Co.", unescorted: 0 }),
    e({ id: 3, name: "Lee Park", unescorted: 1, authorized_until: "2026-10-01" }),
  ];
  assert.equal(rosterMatch(r({ performed_by: " pat lee " }), roster)?.id, 1, "names match without case or spaces");
  assert.equal(rosterMatch(r({ performed_by: "Vendor engineer", organization: "Example Storage Co." }), roster)?.id, 2, "an organization listed as a whole");
  assert.equal(rosterMatch(r({ performed_by: "Lee Park", organization: "", performed_on: "2026-11-02" }), roster), null, "an entry that ended before the work");
  assert.equal(rosterMatch(r({ performed_by: "Lee Park", organization: "", performed_on: "2026-09-15" }), roster)?.id, 3);
  assert.equal(rosterState(roster[2], "2026-11-29"), "Expired");
  assert.equal(rosterState(roster[0], "2026-11-29"), "Current");
  // With a list, the list decides; the checkbox no longer does.
  assert.deepEqual(checkMaintenance(r({ authorized: 0 }), roster), [], "Pat Lee is listed for unescorted work");
  assert.ok(mayWorkAlone(r({ authorized: 0 }), roster));
  assert.deepEqual(checkMaintenance(r({ performed_by: "Vendor engineer", organization: "Example Storage Co.", authorized: 1 }), roster),
    ["On the list only with an escort: record who escorted the work (MA-5b, MA-5c)."]);
  assert.deepEqual(checkMaintenance(r({ performed_by: "Vendor engineer", organization: "Example Storage Co.", mode: "Nonlocal (remote)", mfa: 1, session_ended: 1 }), roster),
    ["On the list only with supervision: record who monitored the session (MA-4a, MA-5b)."]);
  assert.deepEqual(checkMaintenance(r({ performed_by: "Sam Unknown", organization: "Other Co.", authorized: 1, escort: "Kim Diaz" }), roster),
    ["Marked as on the authorized list, but no current entry on the list matches the maintainer or their organization (MA-5a)."]);
  assert.deepEqual(checkMaintenance(r({ performed_by: "Sam Unknown", organization: "Other Co.", authorized: 1 }), roster), [
    "Marked as on the authorized list, but no current entry on the list matches the maintainer or their organization (MA-5a).",
    "The maintainer is not on the authorized list: record the escort with the required access who supervised the work (MA-5c; 3.7.6).",
  ]);
  const s = maintenanceSummary([r({ authorized: 0 }), r({ id: 2, performed_by: "Vendor engineer", organization: "Example Storage Co." })], today, roster);
  assert.equal(s.unescorted, 1);
  const row = maintCsvRow(r({ authorized: 0 }), roster);
  assert.equal(row[MAINT_CSV_HEAD.indexOf("On Authorized List")], "Yes", "the CSV reports what the list says");
});

test("importing maintenance from a ticketing export or the log's own CSV", () => {
  const iso = (v: string) => { if (!v) return null; const d = new Date(v); if (Number.isNaN(d.getTime())) throw new Error("bad"); return d.toISOString().slice(0, 10); };
  const rows = [
    ["Number", "Opened", "Short description", "Assigned to", "Company", "Configuration item", "Comments"],
    ["CHG0012", "2026-11-03", "Replace failed fan in db01", "Pat Lee", "Example Field Services", "db01", ""],
    ["CHG0013", "2026-11-05", "Vendor remote session to apply firmware patch", "Vendor engineer", "Example Storage Co.", "storage-array", "via WebEx"],
    ["CHG0014", "2026-11-06", "Array controller sent to depot for RMA", "Depot", "Example Storage Co.", "", ""],
    ["CHG0015", "", "No date", "", "", "", ""],
    ["CHG0016", "2026-11-07", "", "", "", "", ""],
    ["", "", "", "", "", "", ""],
  ];
  const { items, errors, notes } = maintFromRows(rows, [{ id: 4, name: "db01" }], iso);
  assert.deepEqual(items.map((r) => `${r.performed_on} ${r.kind} | ${r.mode} | ${r.component_id ?? "-"} | ${r.performed_by}`), [
    "2026-11-03 Corrective | On site | 4 | Pat Lee",
    "2026-11-05 Upgrade or patch | Nonlocal (remote) | - | Vendor engineer",
    "2026-11-06 Other | Off site | - | Depot",
  ]);
  assert.deepEqual(errors, ["Row 5: no usable date.", "Row 6: no description."]);
  assert.deepEqual(notes, ['Row 3: component "storage-array" is not in the inventory; left unlinked.']);
  assert.ok(items.every((r) => !r.approved_by && !r.authorized && !r.checked_by), "answers a ticket does not carry stay blank");
  assert.match(maintFromRows([["Who", "What"]], [], iso).errors[0], /Need a "Date" column/);
  assert.equal(kindOf("Scheduled PM"), "Preventive");
  assert.equal(kindOf("Upgrade or patch"), "Upgrade or patch", "the log's own values");
  assert.equal(modeOf("Off site"), "Off site");
  const again = unloggedMaintenance([{ performed_on: "2026-11-03", description: "replace failed fan in DB01", performed_by: "pat lee" }], items);
  assert.equal(again.skipped, 1);
  assert.equal(again.fresh.length, 2);
});

test("authorized maintenance list entries ending within 30 days are reminded", () => {
  const e = (o: Partial<RosterEntry>): RosterEntry => ({ id: 1, name: "", organization: "", access: "", unescorted: 1, authorized_until: null, notes: "", ...o });
  const one = maintenanceReminders({ id: 7, name: "DMA" }, [], today, [e({ name: "Pat Lee", authorized_until: "2026-12-15" }), e({ id: 2, name: "Kim", authorized_until: "2027-06-01" })]);
  assert.deepEqual(one.map((x) => `${x.urgency} ${x.due} ${x.path} ${x.title}`), ["Due soon 2026-12-15 /systems/7/inventory/maintenance#personnel Pat Lee's maintenance authorization ends 2026-12-15 (MA-5)."]);
  const two = maintenanceReminders({ id: 7, name: "DMA" }, [], today, [e({ organization: "Example Storage Co.", authorized_until: "2026-12-20" }), e({ id: 2, name: "Kim", authorized_until: "2026-12-05" }), e({ id: 3, name: "Old", authorized_until: "2026-11-01" })]);
  assert.deepEqual(two.map((x) => x.title), ["2 maintenance authorizations end from 2026-12-05 (MA-5)."], "entries already ended are not reminded here");
});

test("the authorized personnel list exports with its state", () => {
  const e: RosterEntry = { id: 1, name: "", organization: "Example Storage Co.", access: "Vendor account", unescorted: 0, authorized_until: "2026-10-01", notes: "" };
  const row = rosterCsvRow(e, "2026-11-29");
  assert.equal(row.length, ROSTER_CSV_HEAD.length);
  assert.deepEqual(row, ["", "Example Storage Co.", "Vendor account", "No, escort required", "2026-10-01", "Expired", ""]);
});
