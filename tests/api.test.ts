import { test } from "node:test";
import assert from "node:assert/strict";
import { bearer, queryToken, allows, createProblem, useProblem } from "../src/lib/api-core.ts";

const tok = "rmft_" + "A".repeat(43);

test("reading the bearer token", () => {
  assert.equal(bearer(`Bearer ${tok}`), tok);
  assert.equal(bearer(`bearer   ${tok} `), tok);
  assert.equal(bearer(`Basic ${tok}`), null);
  assert.equal(bearer("Bearer rmft_short"), null);
  assert.equal(bearer(`Bearer xyz_${"A".repeat(43)}`), null);
  assert.equal(bearer(null), null);
});

test("scopes", () => {
  assert.ok(allows("import", "read"));
  assert.ok(allows("read", "read"));
  assert.ok(!allows("read", "import"));
  assert.ok(allows("import", "import"));
  // A calendar token reads the calendar and nothing else; a read or import token can read the calendar too.
  assert.ok(allows("calendar", "calendar"));
  assert.ok(allows("read", "calendar"));
  assert.ok(allows("import", "calendar"));
  assert.ok(!allows("calendar", "read"));
  assert.ok(!allows("calendar", "import"));
  assert.ok(!allows("admin", "calendar"));
});

test("reading the token from a calendar address", () => {
  assert.equal(queryToken(tok), tok);
  assert.equal(queryToken(`Bearer ${tok}`), null);
  assert.equal(queryToken(`${tok} `), null);
  assert.equal(queryToken("rmft_short"), null);
  assert.equal(queryToken(`xyz_${"A".repeat(43)}`), null);
  assert.equal(queryToken(""), null);
  assert.equal(queryToken(null), null);
});

test("creating tokens", () => {
  const ok = { name: "ACAS weekly import", scope: "import", days: 90, maxDays: 90, enabled: true, active: 0 };
  assert.equal(createProblem(ok), null);
  assert.match(createProblem({ ...ok, enabled: false })!, /turned off/);
  assert.match(createProblem({ ...ok, name: " " })!, /Name the token/);
  assert.match(createProblem({ ...ok, scope: "admin" })!, /read, import or calendar/);
  assert.equal(createProblem({ ...ok, scope: "calendar" }), null);
  assert.match(createProblem({ ...ok, days: 91 })!, /1 to 90 days/);
  assert.match(createProblem({ ...ok, active: 10 })!, /10 active tokens/);
});

test("using tokens", () => {
  const now = "2026-11-28 12:00:00";
  const t = { revoked_at: null, expires_at: "2026-12-28 12:00:00", active: 1 };
  assert.equal(useProblem(t, now, true), null);
  assert.match(useProblem(t, now, false)!, /turned off/);
  assert.match(useProblem(undefined, now, true)!, /Unknown/);
  assert.match(useProblem({ ...t, revoked_at: now }, now, true)!, /revoked/);
  assert.match(useProblem({ ...t, expires_at: now }, now, true)!, /expired/);
  assert.match(useProblem({ ...t, active: 0 }, now, true)!, /disabled/);
});
