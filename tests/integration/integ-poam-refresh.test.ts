// Refreshing a POA&M item from its integration finding: a tool that now scores the finding lower must not lower the
// item's severity (that would let it close without the validation its severity needs); a higher score still raises it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const finding = (sid: number, severity: string) =>
  Number(run("INSERT INTO integ_findings(type, fkey, title, system_id, severity, first_seen) VALUES ('vulnerability', ?, 'OpenSSL out of date', ?, ?, '2026-11-01')", `k-${Math.random()}`, sid, severity).lastInsertRowid);
const itemSeverity = (fid: number) => get<{ severity: string }>("SELECT p.severity FROM poam_items p JOIN integ_findings f ON f.poam_id = p.id WHERE f.id = ?", fid)!.severity;

test("a lower score from the tool keeps the item's severity; a higher one raises it", async () => {
  const { raisePoams } = await import("../../src/lib/integ-poam.ts");
  const sid = system("Refresh system"), isso = user();
  role(isso, sid, "ISSO");
  const high = finding(sid, "critical");
  assert.equal(raisePoams(isso, sid, [high]).made, 1);
  assert.equal(itemSeverity(high), "High");

  run("UPDATE integ_findings SET severity = 'low' WHERE id = ?", high);
  const r = raisePoams(isso, sid, [high]);
  assert.equal(r.refreshed, 1);
  assert.equal(itemSeverity(high), "High", "not lowered by a refresh");
  assert.equal(r.severityKept.length, 1);

  const low = finding(sid, "low");
  raisePoams(isso, sid, [low]);
  assert.equal(itemSeverity(low), "Low");
  run("UPDATE integ_findings SET severity = 'high' WHERE id = ?", low);
  const up = raisePoams(isso, sid, [low]);
  assert.equal(itemSeverity(low), "High", "a higher score still raises the item");
  assert.deepEqual(up.severityKept, []);
});
