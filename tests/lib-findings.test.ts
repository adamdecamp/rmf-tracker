import { test } from "node:test";
import assert from "node:assert/strict";
import { freshness, summarize, cited80053, suggestLinks, isOpen } from "../src/lib/lib-findings-core.ts";

test("freshness: stale after 30 days without a sighting", () => {
  assert.equal(freshness({ last_seen: "2026-11-20T10:00:00Z", first_seen: "2026-01-01" }, "2026-11-30"), "Current");
  assert.equal(freshness({ last_seen: null, first_seen: "2026-10-01" }, "2026-11-30"), "Stale");
  assert.equal(freshness({ last_seen: "2026-10-31", first_seen: "2026-10-01" }, "2026-11-30"), "Current", "exactly 30 days is still current");
  assert.equal(freshness({ last_seen: "2026-10-30", first_seen: "2026-10-01" }, "2026-11-30"), "Stale");
});

test("summary: open counts include fixed-pending-verification; nothing linked says so and claims nothing", () => {
  assert.equal(isOpen("Fixed - pending verification"), true); assert.equal(isOpen("Closed - verified"), false);
  const s = summarize([
    { status: "Open", severity: "high", last_seen: "2026-11-29", first_seen: "2026-11-01" },
    { status: "Open", severity: "low", last_seen: "2026-09-01", first_seen: "2026-09-01" },
    { status: "Closed - verified", severity: "critical", last_seen: "2026-11-29", first_seen: "2026-11-01" },
  ], "2026-11-30");
  assert.deepEqual({ ...s, text: undefined }, { total: 3, open: 2, closed: 1, stale: 1, high: 1, text: undefined });
  assert.equal(s.text, "2 open of 3 linked, 1 critical or high, 1 open but not reported for over 30 days.");
  assert.equal(summarize([], "2026-11-30").text, "No tool findings linked.");
});

test("cited SP 800-53 identifiers and suggestions: enhancements match their base; already linked left out", () => {
  assert.deepEqual(cited80053("Boundary rules per AC-4 and SC-7(5); see also ac-2 (lower case is not a citation)"), ["ac-4", "sc-7.5"]);
  const out = suggestLinks(["ac-4", "sc-7.5"], [
    { id: 1, controls: ["ac-4.21"] }, { id: 2, controls: ["sc-7"] }, { id: 3, controls: ["sc-7.5", "ac-4"] }, { id: 4, controls: ["cm-6"] },
  ], new Set([3]));
  assert.deepEqual(out, [{ id: 1, via: ["AC-4(21)"] }]);
  assert.deepEqual(suggestLinks([], [{ id: 1, controls: ["ac-4"] }], new Set()), []);
});
