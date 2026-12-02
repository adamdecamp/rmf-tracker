// The figures of the last posture report produced, kept so the next can be compared with what the organization above has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user } from "./fixtures.ts";

test("the last report produced is kept for its selection only", async () => {
  const { buildPostureReport, recordSent, lastSent } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true });
  const r = buildPostureReport(admin, { unit: null, fismaOnly: false, systems: false }, new Date("2026-11-30T00:00:00Z"));
  recordSent(r, null, "file");
  const x = lastSent(null, false)!;
  assert.equal(x.as_of, r.as_of);
  assert.equal(x.via, "file");
  assert.deepEqual(x.metrics, r.metrics);
  assert.equal(lastSent(null, true), null, "not for another selection");
  assert.equal(lastSent(5, false), null);
});
