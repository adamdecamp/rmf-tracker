import { test } from "node:test";
import assert from "node:assert/strict";
import { bannerText, bannerId, loginNotice, DOD_BANNER, GENERIC_BANNER } from "../src/lib/login-notice-core.ts";

test("banner presets and fingerprint", () => {
  assert.equal(bannerText("dod", "x"), DOD_BANNER);
  assert.match(DOD_BANNER, /^You are accessing a U\.S\. Government \(USG\) Information System/);
  assert.equal(bannerText("custom", "  Agency notice  "), "Agency notice");
  assert.equal(bannerText("custom", "   "), GENERIC_BANNER, "an empty custom banner falls back");
  assert.equal(bannerText(undefined, undefined), GENERIC_BANNER);
  assert.equal(bannerId("a\r\nb"), bannerId("a\nb"));
  assert.notEqual(bannerId(DOD_BANNER), bannerId(GENERIC_BANNER));
  assert.equal(bannerId("x").length, 16);
});

test("previous sign-in notice", () => {
  const n = loginNotice({ prevAt: "2026-11-27 14:02:11", prevIp: "10.1.2.3", prevMethod: "CAC/PIV", failed: 0, lastFailedAt: null });
  assert.equal(n.text, "Your previous sign-in was 2026-11-27 14:02 UTC from 10.1.2.3 (CAC/PIV). No failed sign-in attempts since then.");
  assert.equal(n.warn, false);
  const f = loginNotice({ prevAt: "2026-11-27T14:02:11.000Z", prevIp: null, prevMethod: null, failed: 2, lastFailedAt: "2026-11-28T09:00:00.000Z" });
  assert.equal(f.text, "Your previous sign-in was 2026-11-27 14:02 UTC. 2 failed sign-in attempts since then, the last at 2026-11-28 09:00 UTC. If those were not you, tell your ISSO.");
  assert.equal(f.warn, true);
  assert.deepEqual(loginNotice({ prevAt: null, prevIp: null, prevMethod: null, failed: 0, lastFailedAt: null }), { first: true, warn: false, text: "This is your first sign-in." });
  assert.match(loginNotice({ prevAt: null, prevIp: null, prevMethod: null, failed: 1, lastFailedAt: null }).text, /was 1 failed attempt on your account before it\. If that/);
});
