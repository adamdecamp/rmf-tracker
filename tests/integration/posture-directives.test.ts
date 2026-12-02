// Security directives in posture reports: where each system stands, produced from the records, carried up, and rolled up at headquarters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("a posture report carries where the reported systems stand on each directive, and headquarters sees who is behind", async () => {
  const { buildPostureReport, importPostureReport, latestPostureReports, reportedDirectives, ourOpenDirectives, deletePostureReport } = await import("../../src/lib/posture-report.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  setSetting("org_name", "TEST Dir Sub");
  const isso = user(), admin = user({ admin: true });
  const a = system("TEST dir A"), b = system("TEST dir B"), hidden = system("TEST dir hidden");
  role(isso, a, "ISSO"); role(isso, b, "ISSO");
  const dir = (number: string, o: Record<string, string | null> = {}) => {
    run("INSERT INTO directives(number, kind, title, issuer, comply_due, ack_due, status, closed_at) VALUES (?,?,?,?,?,?,?,?)", number, "TASKORD", `Title ${number}`, "TEST Issuer", o.comply_due ?? "2026-11-01", o.ack_due ?? null, o.status ?? "Open", o.closed_at ?? null);
    return get<{ id: number }>("SELECT MAX(id) AS id FROM directives")!.id;
  };
  const resp = (d: number, s: number, status: string) => run("INSERT INTO directive_systems(directive_id, system_id, status) VALUES (?,?,?)", d, s, status);
  const d1 = dir("TEST TASKORD 1"), d2 = dir("TEST TASKORD 2", { comply_due: "2099-01-01" }), d3 = dir("TEST TASKORD 3", { status: "Closed", closed_at: "2020-01-01 00:00:00" });
  const un = dir("TEST TASKORD unassigned");
  dir("TEST TASKORD ours only");
  run("UPDATE directives SET passed_on_at = datetime('now') WHERE id = ?", un);
  resp(d1, a, "Compliant"); resp(d1, b, "In progress"); resp(d1, hidden, "Non-compliant");
  resp(d2, a, "Acknowledged");
  resp(d3, a, "Compliant");
  const now = new Date("2026-11-30T00:00:00Z");
  const r = buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false, directives: true }, now);
  const got = r.directives!.filter((x) => x.number.startsWith("TEST "));
  assert.deepEqual(got.map((x) => x.number), ["TEST TASKORD 1", "TEST TASKORD ours only", "TEST TASKORD unassigned", "TEST TASKORD 2"], "directives on reported systems and open ones on no system yet, not ones closed long ago");
  assert.deepEqual([got[2].systems, got[2].closed], [0, false], "recorded but on no system yet");
  const onOther = dir("TEST TASKORD other unit only"), other = system("TEST dir other");
  resp(onOther, other, "Acknowledged");
  assert.ok(!buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false, directives: true }, now).directives!.some((x) => x.number === "TEST TASKORD other unit only"), "one on systems outside the report is left out");
  run("DELETE FROM directives WHERE id = ?", onOther);
  assert.deepEqual(got[0], { number: "TEST TASKORD 1", kind: "TASKORD", title: "Title TEST TASKORD 1", issuer: "TEST Issuer", issued_on: null, comply_due: "2026-11-01", closed: false,
    systems: 2, done: 1, not_met: 0, open: 1, overdue: 1, not_acknowledged: 0, reported_on: null }, "the hidden system's response isn't counted");
  assert.equal(buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false }, now).directives, undefined, "only when chosen");
  setModules(null, MODULE_IDS.filter((x) => x !== "directives"));
  try { assert.equal(buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false, directives: true }, now).directives, undefined, "not with the module off"); }
  finally { setModules(null, [...MODULE_IDS]); }
  const imp = importPostureReport(admin, JSON.stringify(r), "dir.json");
  const mine = latestPostureReports().map((o) => o.latest).filter((x) => x.organization === "TEST Dir Sub");
  const { directives } = reportedDirectives(mine, ourOpenDirectives().filter((x) => x.number.startsWith("TEST ")));
  const by = new Map(directives.map((x) => [x.number, x]));
  assert.equal(by.get("TEST TASKORD 1")!.orgs[0].st.state, "Overdue");
  assert.equal(by.get("TEST TASKORD unassigned")!.orgs[0].st.state, "No systems", "recorded below but on no system yet: not taken for missing");
  const missing = reportedDirectives(mine, [{ number: "TEST TASKORD never recorded", title: "x", kind: "TASKORD", issuer: "TEST", comply_due: null }]).directives;
  assert.equal(missing.find((x) => x.number === "TEST TASKORD never recorded")!.orgs[0].st.state, "Not recorded", "an open directive passed on from here that the organization's report doesn't list");
  assert.equal(by.get("TEST TASKORD ours only")!.ours, false, "one never passed on from here isn't counted as passed on");
  deletePostureReport(admin, imp.id);
});
