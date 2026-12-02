import { test } from "node:test";
import assert from "node:assert/strict";
import { personnelControlLine, type PersonnelCounts } from "../src/lib/personnel-core.ts";
import { certControlLine } from "../src/lib/certs-core.ts";
import { facilityControlLine, checkFacility, facilityProblems, type Facility } from "../src/lib/facility-core.ts";

const c = (o: Partial<PersonnelCounts> = {}): PersonnelCounts => ({ classified: true, holders: 5, notCleared: 2, unscreened: 1, noSf312: 3, disabledRoles: 0, ...o });

test("personnel lines for PS-3, PS-4 and PS-6 give counts only", () => {
  assert.equal(personnelControlLine("ps-3", c()), "5 role holders; 2 not cleared at the system's level, 1 with no investigation recorded.");
  assert.equal(personnelControlLine("ps-3", c({ classified: false })), "5 role holders; 1 with no investigation (screening) recorded.");
  assert.equal(personnelControlLine("ps-3", c({ holders: 0 })), "No one holds a role on the system yet.");
  assert.equal(personnelControlLine("ps-4", c({ disabledRoles: 1 })), "1 role on the system held by disabled accounts.");
  assert.equal(personnelControlLine("ps-5", c()), "No disabled account holds a role on the system.");
  assert.equal(personnelControlLine("ps-6", c()), "3 role holders without a recorded SF 312.");
  assert.equal(personnelControlLine("ps-6", c({ noSf312: 0 })), "Every role holder (5) has a recorded SF 312.");
  assert.equal(personnelControlLine("ps-6", c({ classified: false })), "The system is not classified, so SF 312s are not checked here.");
});

test("certificate line for SC-12 and SC-17", () => {
  assert.equal(certControlLine({ inUse: 0, expired: 0, expiring: 0, attention: 0 }), "No PKI certificates recorded in use.");
  assert.equal(certControlLine({ inUse: 3, expired: 1, expiring: 1, attention: 2 }), "3 certificates in use; 1 expired, 1 expiring within 60 days, 2 needing attention.");
});

test("facility line for PE-2, PE-3 and PE-18", () => {
  const today = "2026-11-29";
  const f = (o: Partial<Facility> = {}): Facility => ({ name: "Room 104", location: "", kind: "Open storage area", status: "In use", approved_level: "Secret", approval_ref: "OSA-1", approved_by: "", approved_on: null, review_due: null, notes: "", ...o });
  const pic = (cls: string, fs: Facility[]) => { const rows = fs.map((x) => ({ f: x, k: checkFacility(x, cls, today) })); return facilityControlLine(cls, rows, facilityProblems(cls, rows)); };
  assert.equal(pic("Secret", [f()]), "1 facility in use, each approved for Secret or higher.");
  assert.equal(pic("Secret", [f(), f({ name: "Annex", approved_level: "Confidential" })]), "2 facilities in use; 1 not approved for Secret or missing an approval.");
  assert.match(pic("Secret", []), /no facility recorded/);
  assert.equal(pic("CUI", []), "No facilities recorded.");
  assert.equal(pic("CUI", [f()]), "1 facility in use; the system is not classified, so approvals for classified processing are not checked.");
});
