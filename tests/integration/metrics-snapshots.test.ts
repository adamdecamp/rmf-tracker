// Metrics snapshots are taken by administrators over every system, so only administrators compare with them: anyone
// else's figures cover only the systems they can see, and the change would be against a different set of systems.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user } from "./fixtures.ts";

test("only administrators see metrics snapshots to compare with", async () => {
  const { saveSnapshot, snapshotsFor } = await import("../../src/lib/metrics.ts");
  const admin = user({ admin: true }), isso = user();
  saveSnapshot(admin, null, false, "TEST Q1");
  assert.deepEqual(snapshotsFor(admin, null, false).map((s) => s.label), ["TEST Q1"]);
  assert.deepEqual(snapshotsFor(isso, null, false), []);
  assert.throws(() => saveSnapshot(isso, null, false, "mine"), /Only an administrator/);
});
