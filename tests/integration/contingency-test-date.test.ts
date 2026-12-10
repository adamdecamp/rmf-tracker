// A contingency plan test (CP-4) needs a real calendar date: a date-shaped string like 2026-13-01 is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { system, user, role, count } from "./fixtures.ts";

test("recordTest refuses a test date that isn't a real date", async () => {
  const { recordTest } = await import("../../src/lib/contingency.ts");
  const { TEST_KINDS } = await import("../../src/lib/contingency-core.ts");
  const s = system("TEST cp date"), u = user({ name: "cp-date" });
  role(u, s, "ISSO");
  const input = (test_date: string) => ({ test_date, kind: TEST_KINDS[0], scenario: "Restore from backup", participants: "", findings: "", artifact_id: null, measured: new Map(), makePoams: false });
  for (const bad of ["2025-13-01", "2025-02-30", "2025-00-10"]) assert.throws(() => recordTest(u, s, "rev5", input(bad)), /Enter the test date/, bad);
  assert.equal(count("SELECT 1 FROM contingency_tests WHERE system_id = ?", s), 0);
});
