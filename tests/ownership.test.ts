import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerGap, ownerSummary, ownerGapCount, ownerLines, ownerReminder, type OwnRow } from "../src/lib/ownership-core.ts";

const r = (o: Partial<OwnRow>): OwnRow => ({ key: "1", label: "#1 TEST", severity: "Moderate", owner_id: 5, owner: "Pat", owner_active: 1, owner_roles: 1, ...o });

test("an owner needs an active account and a working role; serious items need an owner", () => {
  assert.equal(ownerGap(r({})), null);
  assert.equal(ownerGap(r({ owner_active: 0 })), "Owner disabled");
  assert.equal(ownerGap(r({ owner_roles: 0 })), "Owner has no role");
  assert.equal(ownerGap(r({ owner_active: 0, owner_roles: 0 })), "Owner disabled", "disabled says more than the role");
  assert.equal(ownerGap(r({ owner_id: null, owner: null })), null, "a Moderate item may go unowned");
  assert.equal(ownerGap(r({ owner_id: null, owner: null, severity: "High" })), "No owner");
  assert.equal(ownerGap(r({ owner_id: null, owner: null, severity: "Very High" })), "No owner");
});

test("lines and the reminder", () => {
  const s = ownerSummary(
    [r({ key: "3", label: "#3 Patch", owner_roles: 0 }), r({ key: "4", label: "#4 Scan", owner_id: null, owner: null, severity: "High" }), r({ key: "5" })],
    [r({ key: "ac-2", label: "AC-2", owner: "Lee", owner_active: 0 })]);
  assert.equal(ownerGapCount(s), 3);
  assert.deepEqual(ownerLines(s), [
    "1 open POA&M item is owned by someone who can no longer own it here (#3 Patch (Pat))",
    "1 control is owned by someone who can no longer own it here (AC-2 (Lee))",
    "1 open High or Very High POA&M item has no owner (#4 Scan)",
  ]);
  const rem = ownerReminder({ id: 2, name: "TEST" }, s)!;
  assert.deepEqual([rem.kind, rem.urgency, rem.path, rem.roles], ["Review", "Waiting", "/systems/2/poam?own=gap", ["ISSM", "ISSO"]]);
  assert.match(rem.title, /Assign an owner with a role on the system\.$/);
  assert.equal(ownerReminder({ id: 2, name: "TEST" }, { poam: [], controls: [] }), null);
});
