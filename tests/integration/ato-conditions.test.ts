// Conditions of authorization against the database: who adds, plans, closes, waives and reopens, and in what order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { addCondition, updateCondition, conditionsFor, ownedConditions, conditionsFromDecision } from "../../src/lib/ato-conditions.ts";
import { count, role, system, user } from "./fixtures.ts";

const blank = { evidence: "", due_date: "", owner_id: null, on: "" };
const status = (id: number) => get<{ status: string; evidence: string; closed_by: number | null; closed_on: string | null }>("SELECT status, evidence, closed_by, closed_on FROM ato_conditions WHERE id = ?", id)!;

function setup(name: string) {
  const sys = system(`TEST ${name}`);
  const issm = user({ name: "issm" }), isso = user({ name: "isso" }), ao = user({ name: "ao" }), sca = user({ name: "sca" }), outsider = user({ name: "outsider" });
  role(issm, sys, "ISSM"); role(isso, sys, "ISSO"); role(ao, sys, "AO"); role(sca, sys, "SCA");
  return { sys, issm, isso, ao, sca, outsider };
}

test("adding a condition checks the text, the due date and the owner", () => {
  const { sys, issm, isso, outsider } = setup("add");
  assert.throws(() => addCondition(issm, sys, { text: "  ", due_date: "", owner_id: null }), /Describe the condition/);
  assert.throws(() => addCondition(issm, sys, { text: "Patch", due_date: "2027-02-30", owner_id: null }), /due date as a date/, "not a real day");
  assert.throws(() => addCondition(issm, sys, { text: "Patch", due_date: "", owner_id: outsider.id }), /role on this system/);
  run("UPDATE users SET active = 0 WHERE id = ?", isso.id);
  assert.throws(() => addCondition(issm, sys, { text: "Patch", due_date: "", owner_id: isso.id }), /active account/);
  run("UPDATE users SET active = 1 WHERE id = ?", isso.id);
  const id = addCondition(issm, sys, { text: "  Patch the web tier  ", due_date: "2027-01-31", owner_id: isso.id });
  const c = conditionsFor(sys).find((x) => x.id === id)!;
  assert.deepEqual([c.text, c.due_date, c.status, c.owner_id], ["Patch the web tier", "2027-01-31", "Open", isso.id]);
  assert.deepEqual(ownedConditions(isso.id).map((x) => x.id), [id]);
});

test("met needs evidence and an editor or the AO; waive needs the AO and a reason; plan checks dates and owners", () => {
  const { sys, issm, isso, ao, sca, outsider } = setup("close");
  const a = addCondition(issm, sys, { text: "Encrypt backups", due_date: "", owner_id: null });
  assert.throws(() => updateCondition(sca, a, "met", { ...blank, evidence: "done" }), /records a condition as met/, "the assessor doesn't close conditions");
  assert.throws(() => updateCondition(isso, a, "met", blank), /Say how the condition was met/);
  assert.throws(() => updateCondition(isso, a, "waive", { ...blank, evidence: "risk accepted" }), /Only the AO or AODR/);
  assert.throws(() => updateCondition(ao, a, "waive", blank), /reason for waiving/);
  assert.throws(() => updateCondition(isso, a, "plan", { ...blank, due_date: "next week" }), /due date as a date/);
  assert.throws(() => updateCondition(isso, a, "plan", { ...blank, owner_id: outsider.id }), /role on this system/);
  assert.throws(() => updateCondition(isso, a, "explode", blank), /Unknown action/);

  updateCondition(isso, a, "met", { ...blank, evidence: "Backups use AES-256; see SSP 4.2", on: "2099-01-01" });
  const m = status(a);
  assert.deepEqual([m.status, m.closed_by], ["Met", isso.id]);
  assert.equal(m.closed_on, new Date().toISOString().slice(0, 10), "a future close date is read as today");

  const b = addCondition(issm, sys, { text: "Quarterly scans", due_date: "", owner_id: null });
  updateCondition(ao, b, "waive", { ...blank, evidence: "Covered by enterprise scanning", on: "2026-01-15" });
  assert.deepEqual([status(b).status, status(b).closed_on], ["Waived", "2026-01-15"]);
  assert.equal(count("SELECT 1 FROM audit_log WHERE entity = 'ato_condition' AND entity_id IN (?, ?)", String(a), String(b)), 4);
});

test("a closed condition is reopened before it is closed another way", () => {
  const { sys, issm, isso, ao } = setup("reopen");
  const id = addCondition(issm, sys, { text: "Remove default accounts", due_date: "", owner_id: null });
  updateCondition(ao, id, "waive", { ...blank, evidence: "Compensating control in place" });

  assert.throws(() => updateCondition(isso, id, "met", { ...blank, evidence: "done after all" }), /already waived; reopen it first/, "an editor can't overwrite the AO's waiver");
  assert.throws(() => updateCondition(ao, id, "waive", { ...blank, evidence: "another reason" }), /already waived/);
  assert.deepEqual([status(id).status, status(id).evidence, status(id).closed_by], ["Waived", "Compensating control in place", ao.id], "unchanged");

  assert.throws(() => updateCondition(isso, id, "reopen", blank), /The ISSM, AO or AODR reopens/);
  updateCondition(issm, id, "reopen", blank);
  assert.deepEqual([status(id).status, status(id).closed_by, status(id).closed_on], ["Open", null, null]);
  assert.throws(() => updateCondition(issm, id, "reopen", blank), /already open/);

  updateCondition(isso, id, "met", { ...blank, evidence: "Accounts removed; see ticket 42" });
  assert.throws(() => updateCondition(ao, id, "waive", { ...blank, evidence: "x" }), /already met; reopen it first/);
  assert.equal(status(id).status, "Met");
});

test("conditions written into a decision are listed one per line", () => {
  const { sys, ao } = setup("decision");
  const auth = Number(run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date) VALUES (?, 'ATO with Conditions', 'Moderate', '2026-01-01')", sys).lastInsertRowid);
  const n = conditionsFromDecision(ao, sys, auth, "1. Patch monthly\n2. Review logs weekly\n");
  assert.ok(n >= 2);
  assert.equal(conditionsFor(sys).filter((c) => c.authorization_id === auth).length, n);
  assert.equal(conditionsFromDecision(ao, sys, auth, "   "), 0);
});
