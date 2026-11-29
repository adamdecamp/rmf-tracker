import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMaintenance, maintenanceSummary, maintenanceControlLine, maintenanceReminders, maintCsvRow, MAINT_CSV_HEAD, type MaintRecord } from "../src/lib/maint-core.ts";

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
