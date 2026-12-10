// An access request can't be approved for a disabled account or a decommissioned system; it can still be denied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user, role, count } from "./fixtures.ts";

test("approving access for a disabled requester or a decommissioned system is refused", async () => {
  const { createAccessRequest, decideAccessRequest, rob } = await import("../../src/lib/access.ts");
  const s = system("TEST access disabled"), boss = user({ name: "acc-boss" }), issm = user({ name: "acc-issm" });
  role(issm, s, "ISSM");
  const ask = (who: ReturnType<typeof user>) => createAccessRequest(who, { system_id: s, role: "ISSO", justification: "Day-to-day security operations for the system.", supervisor_id: boss.id, rob_version: rob().version, rob_ack: true });

  // Disabled while waiting on the supervisor: the supervisor can't approve, but can deny.
  const leaver = user({ name: "acc-leaver" }), r1 = ask(leaver);
  run("UPDATE users SET active = 0 WHERE id = ?", leaver.id);
  assert.throws(() => decideAccessRequest(boss, r1, true, ""), /account is disabled; deny the request instead/);
  decideAccessRequest(boss, r1, false, "Left the organization.");
  assert.equal(get<{ status: string }>("SELECT status FROM access_requests WHERE id = ?", r1)!.status, "Denied");

  // Disabled after the supervisor approved: the system's approver can't grant the role.
  const mover = user({ name: "acc-mover" }), r2 = ask(mover);
  decideAccessRequest(boss, r2, true, "");
  run("UPDATE users SET active = 0 WHERE id = ?", mover.id);
  assert.throws(() => decideAccessRequest(issm, r2, true, ""), /account is disabled/);
  assert.equal(count("SELECT 1 FROM system_roles WHERE system_id = ? AND user_id = ?", s, mover.id), 0, "no role granted");

  // The system was decommissioned while the request waited.
  const late = user({ name: "acc-late" }), r3 = ask(late);
  decideAccessRequest(boss, r3, true, "");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", s);
  assert.throws(() => decideAccessRequest(issm, r3, true, ""), /has been decommissioned/);
  assert.equal(count("SELECT 1 FROM system_roles WHERE system_id = ? AND user_id = ?", s, late.id), 0);
});
