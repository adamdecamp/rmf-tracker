// POA&M closure validation (separation of duties, AC-5) in the database: a request, who may decide it, and what each
// decision does to the item.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { requestClosure, decideClosure, withdrawClosure, pendingClosure, closuresWaitingOn, closureHistory } from "../../src/lib/sod.ts";
import { user, system, role } from "./fixtures.ts";

const poam = (sid: number, severity = "High") => {
  const id = Number(run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST weakness', ?, 'Ongoing')", sid, severity).lastInsertRowid);
  return { id, system_id: sid, severity };
};
const item = (id: number) => get<{ status: string; completed_at: string | null; description: string }>("SELECT status, completed_at, description FROM poam_items WHERE id = ?", id)!;

test("a closure request leaves the item open until another person with ISSM or SCA approves it", () => {
  const sid = system("TEST closure"), isso = user(), sca = user(), other = user(), elsewhere = user();
  role(isso, sid, "ISSO"); role(sca, sid, "SCA"); role(other, sid, "ISSO"); role(elsewhere, system("TEST other system"), "SCA");
  const p = poam(sid);
  assert.throws(() => requestClosure(isso, p, "Completed", "  "), /closure justification/);
  const rid = requestClosure(isso, p, "Completed", "Patched; scan attached.");
  assert.equal(item(p.id).status, "Ongoing", "nothing closes on request");
  assert.throws(() => requestClosure(sca, p, "Completed", "again"), /already waiting/);

  assert.deepEqual(closuresWaitingOn(sca).map((c) => c.id), [rid]);
  assert.deepEqual(closuresWaitingOn(isso), [], "not the requester's own request");
  assert.deepEqual(closuresWaitingOn(elsewhere), [], "not a validator on another system");

  assert.throws(() => decideClosure(isso, rid, "approve", ""), /another person must validate/);
  assert.throws(() => decideClosure(other, rid, "approve", ""), /Only the ISSM or SCA/);
  assert.throws(() => decideClosure(sca, rid, "reject", " "), /Say why/);
  decideClosure(sca, rid, "approve", "");
  const after = item(p.id);
  assert.equal(after.status, "Completed");
  assert.ok(after.completed_at);
  assert.match(after.description, new RegExp(`Closure validated \\d{4}-\\d\\d-\\d\\d by ${sca.username} \\(requested by ${isso.username}\\)`));
  assert.equal(pendingClosure(p.id), null);
  assert.throws(() => decideClosure(sca, rid, "approve", ""), /no longer pending/);
});

test("a rejected or withdrawn request leaves the item open, and only the requester or ISSM can withdraw", () => {
  const sid = system("TEST closure 2"), isso = user(), issm = user(), sca = user(), other = user();
  role(isso, sid, "ISSO"); role(issm, sid, "ISSM"); role(sca, sid, "SCA"); role(other, sid, "ISSO");
  const p = poam(sid);
  const r1 = requestClosure(isso, p, "Completed", "Fixed.");
  decideClosure(sca, r1, "reject", "No evidence attached.");
  assert.equal(item(p.id).status, "Ongoing");
  const r2 = requestClosure(isso, p, "Completed", "Fixed, scan attached.");
  assert.throws(() => withdrawClosure(other, r2), /Only the requester or the ISSM/);
  withdrawClosure(issm, r2);
  assert.equal(item(p.id).status, "Ongoing");
  assert.deepEqual(closureHistory(p.id).map((c) => c.status), ["Withdrawn", "Rejected"]);
  assert.equal(closureHistory(p.id)[1].decision_note, "No evidence attached.");
});

test("closing POA&M items for verified integration findings: in-scope items become requests, the rest close", async () => {
  const { completeVerified } = await import("../../src/lib/integ-poam.ts");
  const sid = system("TEST verified"), isso = user();
  role(isso, sid, "ISSO");
  const high = poam(sid, "High"), low = poam(sid, "Low"), fp = poam(sid, "Moderate"), open = poam(sid, "Low");
  let k = 0;
  const finding = (pid: number, status: string) => run("INSERT INTO integ_findings(type, fkey, title, system_id, status, status_note, first_seen, verified_at, poam_id) VALUES ('vulnerability', ?, 'TEST finding', ?, ?, 'rescanned clean', '2026-01-01', '2026-02-01 10:00:00', ?)", `test-verified-${sid}-${k++}`, sid, status, pid);
  finding(high.id, "Closed - verified"); finding(low.id, "Closed - verified"); finding(fp.id, "False positive"); finding(open.id, "Open");
  const r = completeVerified(isso, sid);
  assert.deepEqual(r.done, [low.id]);
  assert.deepEqual(r.requested, [high.id]);
  assert.deepEqual(r.decide, [`#${fp.id} (finding false positive)`]);
  assert.equal(item(low.id).status, "Completed");
  assert.match(item(low.id).description, /Verified closed 2026-02-01 on integration finding #\d+: rescanned clean/);
  assert.equal(item(high.id).status, "Ongoing", "waits for validation");
  assert.equal(pendingClosure(high.id)?.requested_by, isso.id);
  assert.equal(item(open.id).status, "Ongoing");
  assert.deepEqual(completeVerified(isso, sid).requested, [], "a second run doesn't request again");
});
