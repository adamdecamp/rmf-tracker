// The offline assessment workbook (CA-2): what the app exports reads back in, filled-in results are recorded,
// a result changed in the app after export is kept unless the import overwrites, and a bad row imports nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { workbook, importWorkbook, SHEET, META_SHEET } from "../../src/lib/assess-workbook.ts";
import { xlsx } from "../../src/lib/xlsx.ts";
import { readXlsx } from "../../src/lib/xlsx-read-core.ts";
import { user, system, role } from "./fixtures.ts";

run("INSERT OR IGNORE INTO control_families(id, title) VALUES ('zz', 'Workbook Test')");
const objectives = JSON.stringify([
  { id: "zz-1_obj.a", label: "ZZ-1a", prose: "the thing is {{ insert: param, zz-1_prm_1 }};", depth: 1 },
  { id: "zz-1_obj.b", label: "ZZ-1b", prose: "the other thing is reviewed;", depth: 1 },
  { id: "zz-1_obj.c", label: "", prose: "", depth: 1 },
]);
const params = JSON.stringify([{ id: "zz-1_prm_1", label: "organization-defined thing" }]);
run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, objectives, params) VALUES ('zz-1', 'rev5', 'zz', 'ZZ-1', 'Workbook Control', 'zz-01', ?, ?)", objectives, params);

const sca = user(), viewer = user();
const sid = system("Workbook Test System");
role(sca, sid, "SCA"); role(viewer, sid, "VIEW");
run("INSERT INTO system_controls(system_id, control_id, param_values) VALUES (?, 'zz-1', ?)", sid, JSON.stringify({ "zz-1_prm_1": "documented" }));
const aid = Number(run("INSERT INTO assessments(system_id, name, control_ids) VALUES (?, 'Workbook test', ?)", sid, JSON.stringify(["zz-1"])).lastInsertRowid);

const results = () => all<{ objective_id: string; result: string; finding: string; severity: string | null }>("SELECT objective_id, result, finding, severity FROM assessment_results WHERE assessment_id = ? ORDER BY objective_id", aid).map((r) => ({ ...r }));
const sheetsOf = (buf: Buffer) => readXlsx(buf);
/** Rebuild the workbook with the Results rows changed by `edit`, as a person would after filling it in. */
function fill(buf: Buffer, edit: (rows: string[][]) => void) {
  const sheets = sheetsOf(buf);
  const res = sheets.find((s) => s.name === SHEET)!, meta = sheets.find((s) => s.name === META_SHEET)!;
  const rows = res.rows.map((r) => [...r]);
  edit(rows);
  return xlsx([{ name: SHEET, rows }, { name: META_SHEET, rows: meta.rows }]);
}
const row = (rows: string[][], k: string) => rows.find((r) => r[0] === k)!;

test("the exported workbook lists the whole control and each objective with a statement, parameters filled in", () => {
  const { body, name } = workbook(sca, aid);
  assert.equal(name, `Workbook_Test_System_assessment_${aid}.xlsx`);
  const rows = sheetsOf(body).find((s) => s.name === SHEET)!.rows;
  assert.deepEqual(rows.slice(1).map((r) => r[0]), ["zz-1|", "zz-1|zz-1_obj.a", "zz-1|zz-1_obj.b"]);
  assert.match(row(rows, "zz-1|zz-1_obj.a")[3], /the thing is «documented»/);
  const meta = sheetsOf(body).find((s) => s.name === META_SHEET)!.rows;
  assert.ok(meta.some((r) => r[0] === "Assessment ID:" && r[1] === String(aid)));
});

test("only the assessor can import, and a bad row imports nothing", () => {
  const { body } = workbook(sca, aid);
  const filled = fill(body, (rows) => { row(rows, "zz-1|zz-1_obj.a")[4] = "Satisfied"; });
  assert.throws(() => importWorkbook(viewer, aid, filled, false), /You need one of these roles/);
  const bad = fill(body, (rows) => { row(rows, "zz-1|zz-1_obj.a")[4] = "Satisfied"; row(rows, "zz-1|zz-1_obj.b")[4] = "OTS"; });
  assert.throws(() => importWorkbook(sca, aid, bad, false), /Nothing was imported. 1 problem\(s\): .*Other Than Satisfied but has no finding/);
  assert.deepEqual(results(), []);
});

test("filled-in results are recorded and the assessment moves to In Progress", () => {
  const { body } = workbook(sca, aid);
  const filled = fill(body, (rows) => {
    Object.assign(row(rows, "zz-1|zz-1_obj.a"), { 4: "pass", 5: "examine, Test", 6: "Policy v2" });
    Object.assign(row(rows, "zz-1|zz-1_obj.b"), { 4: "OTS", 5: "Interview", 7: "No review record.", 8: "moderate" });
  });
  assert.match(importWorkbook(sca, aid, filled, false), /^2 result\(s\) added, 0 updated, 0 cleared, 0 unchanged\.$/);
  assert.deepEqual(results(), [
    { objective_id: "zz-1_obj.a", result: "Satisfied", finding: "", severity: null },
    { objective_id: "zz-1_obj.b", result: "Other Than Satisfied", finding: "No review record.", severity: "Moderate" },
  ]);
  assert.equal(get<{ status: string }>("SELECT status FROM assessments WHERE id = ?", aid)!.status, "In Progress");
  // Importing the same file again changes nothing.
  assert.match(importWorkbook(sca, aid, filled, false), /^0 result\(s\) added, 0 updated, 0 cleared, 2 unchanged\.$/);
});

test("a result changed in the app after export is kept unless the import overwrites it", () => {
  const { body } = workbook(sca, aid);
  // Someone edits the finding in the app after the workbook went out.
  run("UPDATE assessment_results SET finding = 'Edited in app.', assessed_at = datetime('now', '+1 minute') WHERE assessment_id = ? AND objective_id = 'zz-1_obj.b'", aid);
  const filled = fill(body, (rows) => { Object.assign(row(rows, "zz-1|zz-1_obj.b"), { 4: "Satisfied", 7: "" }); row(rows, "zz-1|zz-1_obj.a")[4] = "Clear"; });
  const msg = importWorkbook(sca, aid, filled, false);
  assert.match(msg, /^0 result\(s\) added, 0 updated, 1 cleared, 0 unchanged\. 1 skipped because they changed in the app after export: ZZ-1 ZZ-1b: edited in the app/);
  assert.deepEqual(results().map((r) => `${r.objective_id}:${r.result}:${r.finding}`), ["zz-1_obj.b:Other Than Satisfied:Edited in app."]);
  assert.match(importWorkbook(sca, aid, filled, true), /^0 result\(s\) added, 1 updated, 0 cleared/);
  assert.deepEqual(results().map((r) => `${r.objective_id}:${r.result}`), ["zz-1_obj.b:Satisfied"]);
});

test("a workbook for another assessment, or a complete assessment, is refused", () => {
  const other = Number(run("INSERT INTO assessments(system_id, name, control_ids) VALUES (?, 'Other', ?)", sid, JSON.stringify(["zz-1"])).lastInsertRowid);
  const { body } = workbook(sca, aid);
  assert.throws(() => importWorkbook(sca, other, body, false), new RegExp(`for assessment ${aid}, not this one`));
  assert.throws(() => importWorkbook(sca, aid, xlsx([{ name: "Sheet1", rows: [["x"]] }]), false), /not an assessment workbook/);
  run("UPDATE assessments SET status = 'Complete' WHERE id = ?", aid);
  assert.throws(() => importWorkbook(sca, aid, body, false), /complete; reopen it/);
});
