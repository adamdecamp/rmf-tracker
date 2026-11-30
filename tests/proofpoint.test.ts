// Proofpoint TAP SIEM API events, sanitized and hand-written in the shape of Proofpoint's documented fields (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTap, tapResponse, tapIntervals } from "../src/lib/integ-proofpoint-core.ts";

const msg = (guid: string, threats: Record<string, unknown>[], o: Record<string, unknown> = {}) => ({ GUID: guid, messageID: `<${guid}@example.test>`, messageTime: "2026-11-30T10:00:00.000Z", subject: "TEST invoice", sender: "bad@sender.example", senderIP: "192.0.2.10", recipient: ["User.One@example.test"], spamScore: 4, phishScore: 90, threatsInfoMap: threats, ...o });
const thr = (id: string, cls: string, status = "active") => ({ threatID: id, threat: "http://bad.example/x", threatType: "url", classification: cls, threatStatus: status, threatTime: "2026-11-30T10:05:00.000Z", threatUrl: `https://threatinsight.proofpoint.com/x/threat/email/${id}`, campaignId: null });

test("TAP events: one alert per threat on the recipient; severity and open from what reached the user; statuses", () => {
  const r = tapResponse({ queryEndTime: "2026-11-30T11:00:00Z",
    messagesDelivered: [msg("g1", [thr("t1", "phish"), thr("t2", "spam")]), msg("g2", [thr("t3", "malware", "falsePositive")]), msg("g3", [thr("t4", "impostor", "cleared")]), msg("g4", [])],
    messagesBlocked: [msg("g5", [thr("t5", "MALWARE")], { quarantineFolder: "Malware", quarantineRule: "module.sandbox.threat" })],
    clicksPermitted: [{ id: "c1", GUID: "g1", clickTime: "2026-11-30T10:30:00.000Z", url: "http://bad.example/x", clickIP: "198.51.100.5", recipient: "user.one@example.test", sender: "bad@sender.example", threatID: "t1", threatStatus: "active", classification: "phish", threatURL: "https://threatinsight.proofpoint.com/x" }],
    clicksBlocked: [] });
  const b = fromTap(r, "tap.json");
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.severity, o.open, o.reviewNeeded]), [
    ["msg|g1|t1", "high", true, false], ["msg|g1|t2", "low", true, false], ["msg|g2|t3", "high", false, false], ["msg|g3|t4", "high", null, true],
    ["msg|g5|t5", "info", false, false], ["click|c1|t1", "high", true, false]]);
  assert.equal(b.identities.length, 1); assert.equal(b.obs[0].identityRef, "user.one@example.test");
  assert.equal(b.obs[0].title, "Delivered phish message: TEST invoice"); assert.equal(b.obs[5].title, "Click permitted to phish URL");
  assert.match(b.obs[4].description, /Quarantined in Malware by module\.sandbox\.threat/);
  assert.equal(b.obs[0].sourceRef, "https://threatinsight.proofpoint.com/x/threat/email/t1");
  assert.equal((b.obs[0].raw as any).phish_score, 90);
  assert.ok(b.warnings.some((w) => /1 event\(s\) without a GUID or threat/.test(w)) && b.warnings.some((w) => /cleared are kept for review/.test(w)));
  assert.throws(() => tapResponse({ value: [] }), /Expecting a Proofpoint TAP/);
});

test("TAP intervals: one hour at most each, at least thirty seconds, capped in number", () => {
  const t0 = Date.parse("2026-11-30T00:00:00Z");
  const p = tapIntervals(t0, t0 + 2.5 * 3_600_000, 24);
  assert.deepEqual(p.map((x) => x.interval), ["2026-11-30T00:00:00Z/2026-11-30T01:00:00Z", "2026-11-30T01:00:00Z/2026-11-30T02:00:00Z", "2026-11-30T02:00:00Z/2026-11-30T02:30:00Z"]);
  assert.equal(tapIntervals(t0, t0 + 20_000, 24).length, 0);
  assert.equal(tapIntervals(t0, t0 + 48 * 3_600_000, 24).length, 24);
});
