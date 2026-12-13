// A directive's own lifecycle: closing (once, with a reason) and reopening, the compliance report to the issuer,
// deleting (administrators only, with its responses), and the "My work" list of responses waiting on a user.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { closeDirective, recordDirectiveReport, deleteDirective, myDirectiveWork, assignSystems, saveResponse } from "../../src/lib/directives.ts";
import { user, system, unit, role, unitRole, count } from "./fixtures.ts";

const day = "2026-12-01";
const admin = user({ admin: true }), issm = user(), isso = user(), outsider = user();
const a = system("Directive Life A"), b = system("Directive Life B");
role(issm, a, "ISSM"); role(issm, b, "ISSM"); role(isso, a, "ISSO");
const directive = (number: string) => Number(run("INSERT INTO directives(number, kind, title, issuer, comply_due, controls) VALUES (?, 'TASKORD', ?, 'TEST Issuer', '2026-12-20', 'SI-2')", number, `Patch ${number}`).lastInsertRowid);
const row = (id: number) => get<{ status: string; closed_note: string; closed_at: string | null; reported_on: string | null; reported_by: number | null; report_ref: string }>("SELECT status, closed_note, closed_at, reported_on, reported_by, report_ref FROM directives WHERE id = ?", id)!;
const blank = { status: "In progress", acknowledged_on: null, completed_on: null, extension_to: null, notes: "", artifact_id: null };

test("a directive is closed once, with a reason, and reopened only when closed", () => {
  const id = directive("TEST-DL-1");
  assert.throws(() => closeDirective(isso, id, true, "done"), /Only administrators and ISSMs close/);
  assert.throws(() => closeDirective(issm, id, true, "  "), /Say why it is closed/);
  assert.throws(() => closeDirective(issm, id, false, ""), /already open/);
  closeDirective(issm, id, true, "Finished");
  const first = row(id);
  assert.equal(first.status, "Closed");
  assert.equal(first.closed_note, "Finished");
  // Closing again would replace when and why it was closed.
  run("UPDATE directives SET closed_at = '2026-01-01T00:00:00.000Z' WHERE id = ?", id);
  assert.throws(() => closeDirective(admin, id, true, "Rescinded"), /already closed/);
  assert.deepEqual([row(id).closed_note, row(id).closed_at], ["Finished", "2026-01-01T00:00:00.000Z"]);
  closeDirective(issm, id, false, "");
  assert.deepEqual([row(id).status, row(id).closed_note, row(id).closed_at], ["Open", "", null]);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Reopened security directive' AND entity_id = ?", String(id)), 1);
});

test("the report to the issuer: a real past date, cleared with no date, by managers only", () => {
  const id = directive("TEST-DL-2");
  assert.throws(() => recordDirectiveReport(isso, id, "2026-11-30", "ref", day), /Only administrators and ISSMs/);
  assert.throws(() => recordDirectiveReport(issm, id, "2026-12-02", "ref", day), /not in the future/);
  assert.throws(() => recordDirectiveReport(issm, id, "2026-02-30", "ref", day), /not in the future/);
  assert.throws(() => recordDirectiveReport(issm, 999999, "2026-11-30", "ref", day), /Directive not found/);
  recordDirectiveReport(issm, id, "2026-11-30", "  MSG 123  ", day);
  const sent = row(id);
  assert.deepEqual([sent.reported_on, sent.reported_by, sent.report_ref], ["2026-11-30", issm.id, "MSG 123"]);
  recordDirectiveReport(issm, id, "", "ignored", day);
  const r = row(id);
  assert.deepEqual([r.reported_on, r.reported_by, r.report_ref], [null, null, ""]);
});

test("only administrators delete a directive, and its responses go with it", () => {
  const id = directive("TEST-DL-3");
  assignSystems(issm, id, [a, b]);
  assert.throws(() => deleteDirective(issm, id), /Only administrators delete/);
  assert.throws(() => deleteDirective(admin, 999999), /Directive not found/);
  assert.equal(deleteDirective(admin, id), "TEST-DL-3");
  assert.equal(count("SELECT 1 FROM directives WHERE id = ?", id), 0);
  assert.equal(count("SELECT 1 FROM directive_systems WHERE directive_id = ?", id), 0);
  const audit = get<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Deleted security directive' AND entity_id = ?", String(id))!;
  assert.equal(JSON.parse(audit.details).responses, 2);
});

test("My work lists open responses for systems the user answers for, not done, closed or decommissioned ones", () => {
  const u = unit("Directive Life Unit"), c = system("Directive Life C", u), d = system("Directive Life D");
  const unitIssm = user();
  unitRole(unitIssm, u, "ISSM");
  role(isso, d, "ISSO");
  const open = directive("TEST-DL-4"), done = directive("TEST-DL-5"), closed = directive("TEST-DL-6");
  assignSystems(admin, open, [a, c, d]);
  assignSystems(admin, done, [a]);
  assignSystems(admin, closed, [a]);
  saveResponse(isso, done, a, { ...blank, status: "Compliant" }, day);
  closeDirective(admin, closed, true, "Superseded");
  run("UPDATE systems SET disposed_at = '2026-11-01' WHERE id = ?", d);
  const mine = (x: typeof isso) => myDirectiveWork(x, day).map((w) => `${w.d.number}/${w.system}`).filter((s) => s.startsWith("TEST-DL-"));
  assert.deepEqual(mine(isso), ["TEST-DL-4/Directive Life A"]);
  assert.deepEqual(mine(unitIssm), ["TEST-DL-4/Directive Life C"], "a unit-level ISSM answers for the unit's systems");
  assert.deepEqual(mine(outsider), []);
});
