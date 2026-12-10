// Security tool findings to the POA&M: raising items (one per finding, linked both ways), refreshing a live item without
// pushing its date later, the blockers, and completing items whose findings were verified closed (with separation of
// duties for High items).
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

let n = 0;
function finding(sid: number | null, o: { type?: string; severity?: string; status?: string; title?: string; cves?: string[]; due?: string | null; exception_until?: string; owner?: number } = {}) {
  n++;
  return Number(run(`INSERT INTO integ_findings(type, fkey, title, system_id, severity, cves, status, first_seen, due_date, exception_note, exception_until, owner_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '-10 days'), ?, ?, ?, ?)`,
    o.type ?? "vulnerability", `TEST-${n}`, o.title ?? `TEST finding ${n}`, sid, o.severity ?? "medium", JSON.stringify(o.cves ?? []), o.status ?? "Open", o.due ?? null,
    o.exception_until ? "TEST compensating control" : null, o.exception_until ?? null, o.owner ?? null).lastInsertRowid);
}
const poamOf = (fid: number) => get<{ poam_id: number | null }>("SELECT poam_id FROM integ_findings WHERE id = ?", fid)!.poam_id;
const item = (id: number) => get<{ status: string; weakness: string; description: string; severity: string; scheduled_completion: string | null; owner_id: number | null; source: string }>("SELECT * FROM poam_items WHERE id = ?", id)!;

test("raising items: one per finding, linked, with blockers reported and live items refreshed", async () => {
  const { raisePoams, raisable, linkedPoam, INTEG_POAM_SOURCE } = await import("../../src/lib/integ-poam.ts");
  const admin = user({ admin: true }), owner = user();
  const sid = system("TEST integ poam"), other = system("TEST integ other");
  const vuln = finding(sid, { severity: "high", cves: ["CVE-2026-0001", "CVE-2026-0002"], owner: owner.id, due: "2030-06-01" });
  const exc = finding(sid, { status: "Exception", exception_until: "2999-01-01" });
  const fp = finding(sid, { status: "False positive" });
  const threat = finding(sid, { type: "threat" });
  const elsewhere = finding(other);
  assert.deepEqual(new Set(raisable(sid, {})), new Set([vuln, exc]));
  assert.deepEqual(raisable(sid, { minSeverity: "high" }), [vuln]);

  const r = raisePoams(admin, sid, [vuln, exc, fp, threat, elsewhere, 999999]);
  assert.deepEqual([r.made, r.refreshed], [2, 0]);
  assert.equal(r.skipped.length, 3);
  assert.ok(r.skipped.some((s) => s.startsWith(`#${fp}:`) && /false positive/.test(s)));
  assert.ok(r.skipped.some((s) => s.startsWith(`#${threat}:`) && /incident response/.test(s)));
  assert.ok(r.skipped.some((s) => s === `#${elsewhere}: on another system`));

  const p = item(poamOf(vuln)!);
  assert.equal(p.source, INTEG_POAM_SOURCE);
  assert.equal(p.status, "Open");
  assert.equal(p.owner_id, owner.id, "the finding's owner owns the item");
  assert.match(p.weakness, /CVE-2026-0001 \+1/);
  assert.match(item(poamOf(exc)!).description, /Risk acceptance requested .*expires 2999-01-01.*AO or AODR decides/s);
  assert.equal(item(poamOf(exc)!).status, "Open", "an exception is a request; only the AO accepts risk");
  assert.equal(linkedPoam(vuln)?.id, poamOf(vuln));
  assert.deepEqual(raisable(sid, {}), [], "linked findings are not raisable again");

  // Refreshing a live item: the date may move earlier but never later.
  const pid = poamOf(vuln)!, was = item(pid).scheduled_completion!;
  run("UPDATE integ_findings SET due_date = '2099-01-01', title = 'TEST finding renamed' WHERE id = ?", vuln);
  assert.deepEqual([raisePoams(admin, sid, [vuln]).refreshed, item(pid).scheduled_completion], [1, was]);
  assert.match(item(pid).weakness, /TEST finding renamed/);
  run("UPDATE poam_items SET scheduled_completion = '2099-12-31' WHERE id = ?", pid);
  raisePoams(admin, sid, [vuln]);
  assert.ok(item(pid).scheduled_completion! < "2099-12-31", "an earlier due date pulls the item forward");

  // A completed item no longer counts: raising again makes a new one.
  run("UPDATE poam_items SET status = 'Completed' WHERE id = ?", pid);
  assert.equal(linkedPoam(vuln)?.status, "Completed");
  assert.equal(raisePoams(admin, sid, [vuln]).made, 1);
  assert.notEqual(poamOf(vuln), pid);
});

test("completing items for findings verified closed, with closure requests for High items", async () => {
  const { raisePoams, completeVerified } = await import("../../src/lib/integ-poam.ts");
  const { pendingClosure } = await import("../../src/lib/sod.ts");
  const admin = user({ admin: true });
  const sid = system("TEST integ complete");
  const low = finding(sid, { severity: "low" }), high = finding(sid, { severity: "critical" }), pending = finding(sid), fp = finding(sid), open = finding(sid);
  raisePoams(admin, sid, [low, high, pending, fp, open]);
  run("UPDATE integ_findings SET status = 'Closed - verified', status_note = 'TEST rescanned clean', verified_at = '2026-11-01 10:00:00' WHERE id IN (?, ?)", low, high);
  run("UPDATE integ_findings SET status = 'Fixed - pending verification' WHERE id = ?", pending);
  run("UPDATE integ_findings SET status = 'False positive' WHERE id = ?", fp);

  const r = completeVerified(admin, sid);
  assert.deepEqual(r.done, [poamOf(low)]);
  assert.match(item(poamOf(low)!).description, /Verified closed 2026-11-01 on integration finding #\d+: TEST rescanned clean/);
  assert.equal(item(poamOf(low)!).status, "Completed");
  assert.equal(item(poamOf(high)!).status, "Open", "a High item needs validation by someone else");
  assert.deepEqual(r.requested, [poamOf(high)]);
  assert.ok(pendingClosure(poamOf(high)!));
  assert.equal(r.decide.length, 2);
  assert.equal(item(poamOf(open)!).status, "Open");

  const again = completeVerified(admin, sid);
  assert.deepEqual([again.done, again.requested], [[], []], "a pending closure request is not made twice");
});
