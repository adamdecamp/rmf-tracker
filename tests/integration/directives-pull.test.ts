// Directives passed on from above arrive with the daily targets pull (connected mode): added, updated, closed ones kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

test("the targets pull also records and updates the directives the organization above passed on", async () => {
  const { saveUpstreamSource, clearUpstreamSource, pullUpstreamTargets } = await import("../../src/lib/posture-pull.ts");
  const { clearUpstreamTargets, sealTargets } = await import("../../src/lib/posture-report.ts");
  const { getDirective } = await import("../../src/lib/directives.ts");
  const { PASS_ON_HEAD } = await import("../../src/lib/directives-core.ts");
  const admin = user({ admin: true });
  clearUpstreamTargets(admin);
  saveUpstreamSource(admin, { url: "https://ramp.hq2.example.test", token_env: "RMF_INTEG_TEST_HQ2" });
  setSetting("network_mode", "connected"); setSetting("allowed_hosts", "ramp.hq2.example.test");
  process.env.RMF_INTEG_TEST_HQ2 = "test-token-value";
  const targets = JSON.stringify(sealTargets({ format: "ramp-posture-targets", version: 1, organization: "TEST Pull HQ2", issued_at: "2026-12-01T00:00:00.000Z", issued_by: "Test", targets: { authorized: 95 } }));
  const row = (n: string, title: string, comply: string) => [n, "TASKORD", title, "TEST HQ2", "2026-11-30", "", comply, "", "Patch it", "", "SI-2"];
  let dirs: unknown = { organization: "TEST Pull HQ2", as_of: "2026-12-01T00:00:00Z", head: PASS_ON_HEAD, rows: [row("TEST PULLED 1", "First", "2026-12-20"), row("TEST PULLED 2", "Second", "2026-12-21")] };
  let dirStatus = 200, tgtStatus = 200;
  const seen: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL) => {
    const url = String(u); seen.push(url);
    return url.endsWith("/api/v1/directives/passed-on") ? new Response(JSON.stringify(dirs), { status: dirStatus }) : new Response(tgtStatus === 200 ? targets : JSON.stringify({ error: "x" }), { status: tgtStatus });
  }) as typeof fetch;
  try {
    assert.match(await pullUpstreamTargets(null), /received 1 target.*; directives: 2 new, 0 updated/);
    assert.ok(seen.includes("https://ramp.hq2.example.test/api/v1/directives/passed-on"));
    const d1 = get<{ id: number; created_by: number | null }>("SELECT id, created_by FROM directives WHERE number = 'TEST PULLED 1'")!;
    assert.equal(d1.created_by, null, "recorded by the daily pull, not a person");
    const src1 = get<{ received_from: string; received_at: string | null }>("SELECT received_from, received_at FROM directives WHERE id = ?", d1.id)!;
    assert.equal(src1.received_from, "TEST Pull HQ2");
    assert.ok(src1.received_at);
    const { directiveManagerIds } = await import("../../src/lib/directives.ts");
    assert.ok(directiveManagerIds().includes(admin.id), "administrators are told");
    assert.equal(getDirective(d1.id)!.comply_due, "2026-12-20");
    const id2 = get<{ id: number }>("SELECT id FROM directives WHERE number = 'TEST PULLED 2'")!.id;
    run("UPDATE directives SET status = 'Closed', closed_at = datetime('now') WHERE id = ?", id2);
    dirs = { ...(dirs as object), rows: [row("TEST PULLED 1", "First (amended)", "2027-01-05"), row("TEST PULLED 2", "Second", "2027-02-01")] };
    assert.match(await pullUpstreamTargets(null), /unchanged; directives: 0 new, 1 updated/);
    assert.deepEqual([getDirective(d1.id)!.title, getDirective(d1.id)!.comply_due], ["First (amended)", "2027-01-05"]);
    assert.equal(getDirective(id2)!.comply_due, "2026-12-21", "a closed directive is left alone");
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Updated security directive from import' AND entity_id = ? AND user_id IS NULL", String(d1.id)));
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Received security directives from the organization above'"));
    // A bad or missing directives answer is reported without failing the targets.
    dirs = { head: [], rows: "x" };
    assert.match(await pullUpstreamTargets(null), /unchanged; directives failed: the answer has no column names/);
    dirStatus = 404;
    assert.match(await pullUpstreamTargets(null), /directives: not offered/);
    dirStatus = 200; dirs = { head: PASS_ON_HEAD, rows: [] };
    assert.match(await pullUpstreamTargets(null), /no directives passed on/);
    // Closed above: flagged once (not closed here), skipped when already closed here, cleared when reopened above.
    const cl = (n: string) => ({ number: n, closed_at: "2026-12-01T10:00:00.000Z", note: "Rescinded by FRAGORD 2" });
    dirs = { head: PASS_ON_HEAD, rows: [], closed: [cl("test pulled 1"), cl("TEST PULLED 2"), cl("TEST NOT HERE")] };
    assert.match(await pullUpstreamTargets(null), /directives: 0 new, 0 updated, 1 closed by them/);
    const f1 = getDirective(d1.id)!;
    assert.deepEqual([f1.status, f1.closed_above_at, f1.closed_above_note], ["Open", "2026-12-01", "Rescinded by FRAGORD 2"]);
    assert.equal(getDirective(id2)!.closed_above_at, null, "already closed here: nothing to flag");
    assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Security directive closed by the organization above' AND entity_id = ?", String(d1.id)));
    assert.doesNotMatch(await pullUpstreamTargets(null), /closed by them/, "flagged once");
    dirs = { head: PASS_ON_HEAD, rows: [row("TEST PULLED 1", "First (amended)", "2027-01-05")] };
    await pullUpstreamTargets(null);
    assert.equal(getDirective(d1.id)!.closed_above_at, null, "reopened above clears the flag");
    // No targets set above (409): not a failure, and the directives still come.
    dirs = { head: PASS_ON_HEAD, rows: [row("TEST PULLED 3", "Third", "2027-03-01")] };
    tgtStatus = 409;
    assert.match(await pullUpstreamTargets(null), /no targets set by the organization above; directives: 1 new, 0 updated/);
    const { upstreamSource } = await import("../../src/lib/posture-pull.ts");
    assert.ok(upstreamSource()!.last_ok, "counted as a good pull");
    // The targets fail: the pull fails, but the directives are still received and said.
    dirs = { head: PASS_ON_HEAD, rows: [row("TEST PULLED 3", "Third (amended)", "2027-03-01")] };
    tgtStatus = 500;
    await assert.rejects(pullUpstreamTargets(null), /failed: .*HTTP 500; directives: 0 new, 1 updated/);
    assert.equal(get<{ title: string }>("SELECT title FROM directives WHERE number = 'TEST PULLED 3'")!.title, "Third (amended)");
    tgtStatus = 200;
    // With the module off here, directives aren't fetched at all.
    seen.length = 0;
    setSetting("modules_off", JSON.stringify(["directives"]));
    try { assert.doesNotMatch(await pullUpstreamTargets(null), /directives/); } finally { setSetting("modules_off", ""); }
    assert.ok(!seen.some((s) => s.includes("directives")));
  } finally { globalThis.fetch = realFetch; delete process.env.RMF_INTEG_TEST_HQ2; setSetting("network_mode", "airgapped"); }
  clearUpstreamSource(admin); clearUpstreamTargets(admin);
  run("DELETE FROM directives WHERE number LIKE 'TEST PULLED %'");
});

test("with signed files required, passed-on directives are applied only when signed by a key trusted for the organization above", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { saveUpstreamSource, clearUpstreamSource, pullUpstreamTargets } = await import("../../src/lib/posture-pull.ts");
  const { clearUpstreamTargets, setRequireSigned, trustKey, sealPassedOn, signPassedOn, PASSED_ON_FORMAT, signingKeyInfo } = await import("../../src/lib/posture-report.ts");
  const { PASS_ON_HEAD } = await import("../../src/lib/directives-core.ts");
  const admin = user({ admin: true });
  clearUpstreamTargets(admin);
  saveUpstreamSource(admin, { url: "https://ramp.hq3.example.test", token_env: "RMF_INTEG_TEST_HQ3" });
  setSetting("network_mode", "connected"); setSetting("allowed_hosts", "ramp.hq3.example.test");
  process.env.RMF_INTEG_TEST_HQ3 = "test-token-value";
  const pem = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const row = [ "TEST SIGNED 1", "TASKORD", "Signed order", "TEST HQ3", "2026-11-30", "", "2027-01-20", "", "Patch it", "", "SI-2"];
  const file = sealPassedOn({ format: PASSED_ON_FORMAT, version: 1, organization: "TEST Pull HQ3", as_of: "2026-12-02T00:00:00.000Z", head: PASS_ON_HEAD, rows: [row], closed: [] });
  let dirs: unknown = file;
  const realFetch = globalThis.fetch;
  // No targets set above (409), so only the directives are in play.
  globalThis.fetch = (async (u: string | URL) => String(u).endsWith("/api/v1/directives/passed-on") ? new Response(JSON.stringify(dirs)) : new Response("{}", { status: 409 })) as typeof fetch;
  const count = () => get<{ n: number }>("SELECT COUNT(*) n FROM directives WHERE number = 'TEST SIGNED 1'")!.n;
  setRequireSigned(admin, true);
  try {
    assert.match(await pullUpstreamTargets(null), /directives failed: not signed, and this installation requires signed files/);
    dirs = signPassedOn(file, pem);
    assert.match(await pullUpstreamTargets(null), /directives failed: signed by a key that isn't trusted here/);
    trustKey(admin, { organization: "TEST Somebody Else", public_key: signingKeyInfo(pem).public_key, note: "test" });
    assert.match(await pullUpstreamTargets(null), /directives failed: signed by a key trusted for TEST Somebody Else, not for TEST Pull HQ3/);
    assert.equal(count(), 0, "nothing applied while refused");
    run("DELETE FROM posture_keys WHERE organization = 'TEST Somebody Else'");
    trustKey(admin, { organization: "TEST Pull HQ3", public_key: signingKeyInfo(pem).public_key, note: "test" });
    assert.match(await pullUpstreamTargets(null), /directives: 1 new, 0 updated/);
    assert.equal(count(), 1);
    // Changed on the way: refused by its checksum, whatever the signature.
    dirs = { ...(signPassedOn(file, pem)), rows: [[...row.slice(0, 2), "Tampered", ...row.slice(3)]] };
    assert.match(await pullUpstreamTargets(null), /directives failed: the checksum doesn't match/);
  } finally {
    globalThis.fetch = realFetch; delete process.env.RMF_INTEG_TEST_HQ3; setSetting("network_mode", "airgapped"); setRequireSigned(admin, false);
    run("DELETE FROM posture_keys WHERE organization IN ('TEST Pull HQ3', 'TEST Somebody Else')");
  }
  clearUpstreamSource(admin); clearUpstreamTargets(admin);
  run("DELETE FROM directives WHERE number LIKE 'TEST SIGNED %'");
});
