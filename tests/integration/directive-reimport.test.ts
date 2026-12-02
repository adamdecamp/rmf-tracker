// Directives passed on again after the organization above amends them: a re-import updates open ones when asked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

test("re-importing a passed-on file adds new directives and, when asked, updates open ones already recorded", async () => {
  const { importDirectives, getDirective } = await import("../../src/lib/directives.ts");
  const admin = user({ admin: true }), plain = user();
  const file = (rows: string[]) => ({ name: "pass-on.csv", data: Buffer.from(["Number,Kind,Title,Issuer,Comply by,Required actions", ...rows].join("\r\n"), "utf8") });
  const r1 = importDirectives(admin, file(["TEST REIMPORT 1,TASKORD,First,TEST HQ,2026-12-01,Do it", "TEST REIMPORT 2,TASKORD,Second,TEST HQ,2026-12-05,Do that"]));
  assert.equal(r1.added, 2);
  const id1 = get<{ id: number }>("SELECT id FROM directives WHERE number = 'TEST REIMPORT 1'")!.id, id2 = get<{ id: number }>("SELECT id FROM directives WHERE number = 'TEST REIMPORT 2'")!.id;
  run("UPDATE directives SET status = 'Closed', closed_at = datetime('now') WHERE id = ?", id2);
  const amended = file(["TEST REIMPORT 1,TASKORD,First (amended),TEST HQ,2026-12-20,", "TEST REIMPORT 2,TASKORD,Second,TEST HQ,2027-01-01,Do that", "TEST REIMPORT 3,CTO,Third,TEST HQ,,"]);
  const r2 = importDirectives(admin, amended);
  assert.deepEqual([r2.added, r2.updated, r2.skipped], [1, 0, 2], "without asking, recorded numbers are skipped");
  assert.equal(getDirective(id1)!.comply_due, "2026-12-01");
  const r3 = importDirectives(admin, amended, true);
  assert.deepEqual([r3.added, r3.updated, r3.skipped], [0, 1, 2], "the closed one and the now-recorded third are skipped");
  assert.deepEqual(r3.changes, [{ number: "TEST REIMPORT 1", fields: ["title", "compliance date"] }]);
  const d1 = getDirective(id1)!;
  assert.deepEqual([d1.title, d1.comply_due, d1.actions], ["First (amended)", "2026-12-20", "Do it"], "a blank cell keeps what is recorded");
  assert.equal(getDirective(id2)!.comply_due, "2026-12-05", "a closed directive is never changed");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Updated security directive from import' AND entity_id = ?", String(id1)));
  assert.equal(importDirectives(admin, amended, true).updated, 0, "nothing left to change");
  assert.throws(() => importDirectives(plain, amended, true), /administrators and ISSMs/);
  run("DELETE FROM directives WHERE number LIKE 'TEST REIMPORT %'");
});
