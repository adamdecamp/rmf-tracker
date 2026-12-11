// Rules of behavior (PL-4): saving the text and the sign-in gate, acknowledging the current version, and a change of
// text making earlier acknowledgments out of date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSetting } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

const TEXT = "I will protect information, report incidents promptly, and never share my credentials with anyone.";

test("rules of behavior: save, gate, acknowledge, and a change needs a new acknowledgment", async () => {
  const { saveRob, robStatus, acknowledgeRob, robGateOn } = await import("../../src/lib/access.ts");
  const admin = user({ admin: true, name: "rob-admin" }), alice = user({ name: "rob-alice" });

  assert.throws(() => saveRob(alice, TEXT, true), /Only an administrator/);
  const gateBefore = robGateOn();
  assert.throws(() => saveRob(admin, "too short", !gateBefore), /at least 50 characters/);
  assert.equal(robGateOn(), gateBefore, "a refused save leaves the sign-in gate as it was");
  assert.throws(() => saveRob(admin, "x".repeat(20001), !gateBefore), /20,000/);
  assert.equal(robGateOn(), gateBefore);

  assert.equal(saveRob(admin, TEXT, true), true);
  assert.equal(robGateOn(), true);
  assert.equal(getSetting("rob_text"), TEXT);
  assert.equal(saveRob(admin, TEXT, true), false, "saving the same text and gate changes nothing");

  const v1 = robStatus(alice.id).version;
  assert.equal(robStatus(alice.id).current, false);
  assert.throws(() => acknowledgeRob(alice, "stale-version"), /changed while you were reading/);
  acknowledgeRob(alice, v1);
  assert.equal(robStatus(alice.id).current, true);
  assert.equal(robStatus(alice.id).ackVersion, v1);

  saveRob(admin, `${TEXT} I will lock my screen when I step away.`, true);
  const s = robStatus(alice.id);
  assert.notEqual(s.version, v1);
  assert.equal(s.current, false, "a new version needs a new acknowledgment");
  assert.throws(() => acknowledgeRob(alice, v1), /changed while you were reading/);
  acknowledgeRob(alice, s.version);
  assert.equal(robStatus(alice.id).current, true);
});
