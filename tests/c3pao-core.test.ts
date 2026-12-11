import { test } from "node:test";
import assert from "node:assert/strict";
import { assessorProblem, accessCurrent } from "../src/lib/c3pao-core.ts";

test("an assessor's last day of access is a real date, not in the past, or open-ended", () => {
  assert.equal(assessorProblem({ until: null, today: "2026-12-10" }), null);
  assert.equal(assessorProblem({ until: "2026-12-10", today: "2026-12-10" }), null);
  assert.match(assessorProblem({ until: "2026-12-09", today: "2026-12-10" }) ?? "", /past/);
  assert.match(assessorProblem({ until: "next week", today: "2026-12-10" }) ?? "", /as a date/);
});

test("access is current until removed or past its last day", () => {
  assert.equal(accessCurrent({ until: null, removed_at: null }, "2026-12-10"), true);
  assert.equal(accessCurrent({ until: "2026-12-10", removed_at: null }, "2026-12-10"), true);
  assert.equal(accessCurrent({ until: "2026-12-09", removed_at: null }, "2026-12-10"), false);
  assert.equal(accessCurrent({ until: null, removed_at: "2026-12-01 10:00:00" }, "2026-12-10"), false);
});

test("an assessor's last day must be a real date", () => {
  assert.equal(assessorProblem({ until: "2027-02-30", today: "2026-12-11" }), "Give the last day of access as a date.");
  assert.equal(assessorProblem({ until: "2028-02-29", today: "2026-12-11" }), null);
});
