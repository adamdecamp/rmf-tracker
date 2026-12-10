// System responses to a security directive (TASKORDs, OPORDs): adding and removing systems, recording a response
// for one or several systems, and the POA&M item for what isn't met. A closed directive keeps every system's response.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { assignSystems, unassignSystem, saveResponse, saveResponses, responsePoam } from "../../src/lib/directives.ts";
import { user, system, role } from "./fixtures.ts";

const day = "2026-12-01";
const a = system("Directive Resp A"), b = system("Directive Resp B"), c = system("Directive Resp C");
const issm = user(), isso = user(), outsider = user();
role(issm, a, "ISSM"); role(issm, b, "ISSM"); role(isso, a, "ISSO"); role(isso, b, "ISSO"); role(outsider, c, "ISSM");
const directive = (number: string) => Number(run("INSERT INTO directives(number, kind, title, issuer, comply_due, controls) VALUES (?, 'TASKORD', ?, 'TEST Issuer', '2026-12-20', 'SI-2')", number, `Patch ${number}`).lastInsertRowid);
const resp = (id: number, sid: number) => get<{ status: string; acknowledged_on: string | null; completed_on: string | null; notes: string; poam_id: number | null }>("SELECT status, acknowledged_on, completed_on, notes, poam_id FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, sid);
const blank = { status: "In progress", acknowledged_on: null, completed_on: null, extension_to: null, notes: "", artifact_id: null };

test("systems are added by their owner or ISSM, only while the directive is open", () => {
  const id = directive("TEST-DR-1");
  assert.throws(() => assignSystems(isso, id, [a]), /system owner or ISSM of Directive Resp A/);
  assert.throws(() => assignSystems(issm, id, [a, c]), /system owner or ISSM of Directive Resp C/);
  assert.equal(assignSystems(issm, id, [a, b, a]), 2);
  assert.equal(assignSystems(issm, id, [a]), 0, "adding again changes nothing");
  run("UPDATE directives SET status = 'Closed' WHERE id = ?", id);
  assert.throws(() => assignSystems(outsider, id, [c]), /Reopen the directive to add systems/);
});

test("responses: dates fill themselves in, notes are required where the issuer needs them, and only responders save", () => {
  const id = directive("TEST-DR-2");
  assignSystems(issm, id, [a, b]);
  assert.throws(() => saveResponse(outsider, id, a, blank, day), /system owner, ISSM or ISSO/);
  assert.throws(() => saveResponse(isso, id, c, blank, day), /isn't on this directive/);
  saveResponse(isso, id, a, blank, day);
  assert.deepEqual({ ...resp(id, a)! }, { status: "In progress", acknowledged_on: day, completed_on: null, notes: "", poam_id: null });
  assert.throws(() => saveResponse(isso, id, a, { ...blank, status: "Not applicable" }, day), /why it doesn't apply/);
  assert.throws(() => saveResponse(isso, id, a, { ...blank, status: "Compliant", completed_on: "2026-12-31" }, day), /completed date is in the future/);
  saveResponse(isso, id, a, { ...blank, status: "Compliant" }, day);
  assert.equal(resp(id, a)!.completed_on, day);
});

test("one response for several systems is all or nothing, and each keeps its own notes", () => {
  const id = directive("TEST-DR-3");
  assignSystems(issm, id, [a, b]);
  saveResponse(isso, id, a, { ...blank, notes: "A's own note" }, day);
  // The ISSO can't respond for C, which isn't on the directive: nothing is saved for A or B either.
  assert.throws(() => saveResponses(isso, id, [a, b, c], { ...blank, status: "Compliant" }, day), /isn't on this directive/);
  assert.equal(resp(id, b)!.status, "Not started");
  assert.equal(saveResponses(isso, id, [a, b], { status: "Compliant", acknowledged_on: null, completed_on: null, extension_to: null, notes: "" }, day), 2);
  assert.equal(resp(id, a)!.status, "Compliant");
  assert.equal(resp(id, a)!.notes, "A's own note");
  assert.equal(resp(id, b)!.status, "Compliant");
});

test("a POA&M item for an unmet directive is opened once, and not for a done response", () => {
  const id = directive("TEST-DR-4");
  assignSystems(issm, id, [a, b]);
  saveResponse(isso, id, b, { ...blank, status: "Compliant" }, day);
  assert.throws(() => responsePoam(isso, id, b, day), /nothing is left to track/);
  const pid = responsePoam(isso, id, a, day);
  const p = get<{ system_id: number; weakness: string; source: string; scheduled_completion: string; severity: string }>("SELECT system_id, weakness, source, scheduled_completion, severity FROM poam_items WHERE id = ?", pid)!;
  assert.equal(p.system_id, a);
  assert.equal(p.weakness, "Not yet compliant with TEST-DR-4: Patch TEST-DR-4");
  assert.equal(p.source, "Security directive");
  assert.equal(p.scheduled_completion, "2026-12-20");
  assert.equal(p.severity, "Moderate");
  assert.equal(resp(id, a)!.poam_id, pid);
  assert.throws(() => responsePoam(isso, id, a, day), new RegExp(`#${pid} already tracks it`));
});

test("a system is removed only by its owner or ISSM, and not from a closed directive", () => {
  const id = directive("TEST-DR-5");
  assignSystems(issm, id, [a, b]);
  saveResponse(isso, id, a, { ...blank, status: "Non-compliant", notes: "Legacy host can't be patched" }, day);
  assert.throws(() => unassignSystem(isso, id, b), /system owner or ISSM to remove it/);
  unassignSystem(issm, id, b);
  assert.equal(resp(id, b), undefined);
  run("UPDATE directives SET status = 'Closed', closed_at = datetime('now') WHERE id = ?", id);
  assert.throws(() => unassignSystem(issm, id, a), /Reopen the directive to remove systems/);
  assert.equal(resp(id, a)!.status, "Non-compliant", "the closed directive keeps the response");
});
