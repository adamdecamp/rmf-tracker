import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionState, clampPolicy, shouldTouch, endMessage, clock, ms } from "../src/lib/session-core.ts";

const p = { idleMinutes: 15, maxHours: 8 };
const t0 = ms("2026-11-28 08:00:00");
const s = { created_at: "2026-11-28 08:00:00", last_seen_at: "2026-11-28T09:00:00.000Z", expires_at: "2026-11-28T16:00:00.000Z" };

test("idle and absolute limits", () => {
  assert.deepEqual(sessionState(s, ms("2026-11-28T09:10:00Z"), p), { ok: true, idleLeftMs: 5 * 60_000, absoluteLeftMs: (6 * 60 + 50) * 60_000 });
  assert.deepEqual(sessionState(s, ms("2026-11-28T09:15:00Z"), p), { ok: false, reason: "idle" });
  assert.deepEqual(sessionState({ ...s, last_seen_at: "2026-11-28T15:59:00Z" }, ms("2026-11-28T16:00:00Z"), p), { ok: false, reason: "expired" });
  assert.deepEqual(sessionState(s, ms("2026-11-28T09:10:00Z"), { idleMinutes: 15, maxHours: 1 }), { ok: false, reason: "expired" }, "a shorter limit applies to open sessions");
  assert.equal(sessionState({ ...s, last_seen_at: null }, t0 + 14 * 60_000, p).ok, true, "no activity yet counts from sign-in");
  assert.equal(sessionState({ ...s, last_seen_at: null }, t0 + 15 * 60_000, p).ok, false);
});

test("policy bounds, touch throttle, messages", () => {
  assert.deepEqual(clampPolicy(30, 12), { idleMinutes: 30, maxHours: 12 });
  assert.deepEqual(clampPolicy(0, 99), { idleMinutes: 15, maxHours: 8 });
  assert.equal(shouldTouch(null, t0), true);
  assert.equal(shouldTouch("2026-11-28T08:00:00Z", t0 + 29_000), false);
  assert.equal(shouldTouch("2026-11-28T08:00:00Z", t0 + 30_000), true);
  assert.match(endMessage("idle", p), /15 minutes/);
  assert.match(endMessage("expired", p), /8-hour/);
  assert.equal(clock(119_500), "2:00");
  assert.equal(clock(5_000), "0:05");
  assert.equal(clock(-1), "0:00");
});
