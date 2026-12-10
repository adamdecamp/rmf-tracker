// Conditions of authorization: adding, closing as met, waiving, reopening and planning, with the role rules and the
// rule that a closed condition is reopened before it is closed again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("conditions are added, closed by the right roles, and never closed twice", async () => {
  const { addCondition, updateCondition, conditionsFor, ownedConditions, conditionsFromDecision } = await import("../../src/lib/ato-conditions.ts");
  const sid = system("TEST conditions system");
  const issm = user(), isso = user(), ao = user(), viewer = user(), gone = user();
  role(issm, sid, "ISSM"); role(isso, sid, "ISSO"); role(ao, sid, "AO"); role(viewer, sid, "VIEW"); role(gone, sid, "ISSO");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  const blank = { evidence: "", due_date: "", owner_id: null, on: "" };

  assert.throws(() => addCondition(issm, sid, { text: "  ", due_date: "", owner_id: null }), /Describe/);
  assert.throws(() => addCondition(issm, sid, { text: "TEST x", due_date: "soon", owner_id: null }), /date/);
  assert.throws(() => addCondition(issm, sid, { text: "TEST x", due_date: "", owner_id: viewer.id }), /active account and a role/);
  assert.throws(() => addCondition(issm, sid, { text: "TEST x", due_date: "", owner_id: gone.id }), /active account and a role/);
  const id = addCondition(issm, sid, { text: "TEST close items 12 and 14", due_date: "2030-01-01", owner_id: isso.id });
  assert.equal(ownedConditions(isso.id).map((c) => c.id).join(), String(id));

  assert.throws(() => updateCondition(viewer, id, "met", { ...blank, evidence: "done" }), /records a condition as met/);
  assert.throws(() => updateCondition(isso, id, "met", blank), /Say how/);
  assert.throws(() => updateCondition(isso, id, "waive", { ...blank, evidence: "not needed" }), /Only the AO/);
  assert.throws(() => updateCondition(isso, id, "reopen", blank), /already open/);

  updateCondition(ao, id, "waive", { ...blank, evidence: "TEST compensating control in place" });
  let c = conditionsFor(sid).find((x) => x.id === id)!;
  assert.deepEqual([c.status, c.evidence, c.closer], ["Waived", "TEST compensating control in place", ao.display_name]);
  assert.equal(ownedConditions(isso.id).length, 0, "closed conditions leave the owner's list");

  // A stale form must not replace the AO's waiver.
  assert.throws(() => updateCondition(isso, id, "met", { ...blank, evidence: "TEST patched" }), /already waived\. Reopen it first/);
  assert.throws(() => updateCondition(ao, id, "waive", { ...blank, evidence: "TEST other reason" }), /already waived/);
  c = conditionsFor(sid).find((x) => x.id === id)!;
  assert.deepEqual([c.status, c.evidence, c.closer], ["Waived", "TEST compensating control in place", ao.display_name]);

  assert.throws(() => updateCondition(isso, id, "reopen", blank), /reopens a condition/);
  updateCondition(issm, id, "reopen", blank);
  c = conditionsFor(sid).find((x) => x.id === id)!;
  assert.deepEqual([c.status, c.closed_on, c.closer], ["Open", null, null]);

  updateCondition(isso, id, "met", { ...blank, evidence: "TEST patched, see scan 7", on: "2099-01-01" });
  c = conditionsFor(sid).find((x) => x.id === id)!;
  assert.equal(c.status, "Met");
  assert.equal(c.closed_on, new Date().toISOString().slice(0, 10), "a future closure date falls back to today");

  const aid = Number(run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date) VALUES (?, 'ATO with Conditions', 'Low', date('now'))", sid).lastInsertRowid);
  assert.equal(conditionsFromDecision(ao, sid, aid, "1. TEST first\n- TEST second\n\nok"), 2);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM ato_conditions WHERE system_id = ? AND status = 'Open'", sid)!.n, 2);
});

test("planning sets the due date and an active owner, and rejects bad input", async () => {
  const { addCondition, updateCondition, conditionsFor } = await import("../../src/lib/ato-conditions.ts");
  const sid = system("TEST conditions plan system");
  const so = user(), isso = user(), other = user();
  role(so, sid, "SO"); role(isso, sid, "ISSO");
  const id = addCondition(so, sid, { text: "TEST plan me", due_date: "", owner_id: null });
  const plan = (u: typeof so, due: string, owner: number | null) => updateCondition(u, id, "plan", { evidence: "", due_date: due, owner_id: owner, on: "" });
  assert.throws(() => plan(other, "2030-02-02", null), /sets a condition's due date/);
  assert.throws(() => plan(so, "02/02/2030", null), /date/);
  assert.throws(() => plan(so, "2030-02-02", other.id), /active account and a role/);
  plan(so, "2030-02-02", isso.id);
  const c = conditionsFor(sid).find((x) => x.id === id)!;
  assert.deepEqual([c.due_date, c.owner_id, c.owner], ["2030-02-02", isso.id, isso.display_name]);
  assert.throws(() => updateCondition(so, id, "nope", { evidence: "", due_date: "", owner_id: null, on: "" }), /Unknown action/);
});
