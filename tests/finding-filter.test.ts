import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFindingFilter } from "../src/lib/integ-core.ts";

const q = (o: Record<string, string>) => (k: string) => o[k];

test("findings filters: defaults, checking, and every filter the page offers (so the CSV matches the page)", () => {
  assert.deepEqual(Object.entries(parseFindingFilter(q({}), 7)).filter(([, v]) => v !== undefined), [["status", "active"]]);
  const f = parseFindingFilter(q({ type: "alert", severity: "high", status: "all", source: "zeek", system: "3", asset: "12", owner: "me", q: " cve ", since: "2026-11-01", until: "2026-11-30", env: "prod", unit: "4", profile: "2", control: "6" }), 7);
  assert.deepEqual(f, { type: "alert", severity: "high", status: undefined, source: "zeek", system: 3, asset: 12, owner: 7, q: "cve", since: "2026-11-01", until: "2026-11-30", env: "prod", unit: 4, profile: 2, control: 6, identity: undefined });
  assert.equal(parseFindingFilter(q({ owner: "9" }), 7).owner, 9, "any owner, not only me");
  const bad = parseFindingFilter(q({ type: "x", severity: "huge", status: "bogus", since: "yesterday", system: "abc" }), 7);
  assert.deepEqual([bad.type, bad.severity, bad.status, bad.since, bad.system], [undefined, undefined, "active", undefined, undefined]);
});
