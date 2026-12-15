// Report builder: specs are cleaned to known columns and operators, and queries bind every value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSpec, buildQuery, specParams, specFromParams, describe, defaultSpec, SOURCES, OPS, MAX_FILTERS } from "../src/lib/report-core.ts";

test("cleanSpec keeps only known columns, operators and well-formed values", () => {
  const s = cleanSpec({ source: "poam", columns: ["weakness", "evil; DROP TABLE x", "weakness", "severity"], filters: [
    { col: "severity", op: "eq", value: "High" }, { col: "due", op: "before", value: "next week" }, { col: "weakness", op: "before", value: "2026-01-01" },
    { col: "due", op: "within", value: "30" }, { col: "status", op: "filled", value: "ignored" }, { col: "nope", op: "eq", value: "x" }, { col: "weakness", op: "contains", value: "" },
  ], sort: "1; --", dir: "sideways" });
  assert.deepEqual(s.columns, ["weakness", "severity"]);
  assert.deepEqual(s.filters, [{ col: "severity", op: "eq", value: "High" }, { col: "due", op: "within", value: "30" }, { col: "status", op: "filled", value: "" }]);
  assert.equal(s.sort, ""); assert.equal(s.dir, "asc");
  assert.equal(cleanSpec({ source: "nope" }).source, "poam");
  assert.deepEqual(cleanSpec({ source: "systems", columns: [] }).columns, defaultSpec("systems").columns, "no columns means the usual ones");
  assert.ok(cleanSpec({ filters: Array(9).fill({ col: "status", op: "filled" }) }).filters.length === MAX_FILTERS);
});

test("every column has operators for its type, and keys are unique per source", () => {
  for (const s of SOURCES) {
    assert.equal(new Set(s.columns.map((c) => c.key)).size, s.columns.length, s.id);
    for (const c of s.columns) assert.ok(OPS[c.type].length, `${s.id}.${c.key}`);
    assert.ok(s.columns.some((c) => c.default));
  }
});

test("buildQuery binds values, limits to visible systems and leaves out decommissioned ones", () => {
  const s = cleanSpec({ source: "poam", columns: ["system", "weakness"], filters: [{ col: "weakness", op: "contains", value: "50%_off' OR 1=1" }, { col: "due", op: "past", value: "" }], sort: "due", dir: "desc" });
  const q = buildQuery(s, [3, 7], "2026-12-15", 201);
  assert.doesNotMatch(q.sql, /OR 1=1|50%/);
  assert.match(q.sql, /p\.system_id IN \(\?,\?\)/);
  assert.match(q.sql, /s\.disposed_at IS NULL/);
  assert.match(q.sql, /ORDER BY COALESCE\(p\.scheduled_completion, ''\) DESC/);
  assert.match(q.sql, /LIMIT 201$/);
  assert.deepEqual(q.args, [3, 7, "%50\\%\\_off' OR 1=1%", "2026-12-15"]);
  assert.match(buildQuery(s, [], "2026-12-15", 10).sql, /1 = 0/, "no systems, no rows");
  assert.doesNotMatch(buildQuery(cleanSpec({ source: "systems" }), "all", "2026-12-15", 10).sql, /disposed_at IS NULL/, "the systems list can show decommissioned ones");
  const w = buildQuery(cleanSpec({ source: "poam", filters: [{ col: "due", op: "within", value: "30" }] }), "all", "2026-12-15", 10);
  assert.deepEqual(w.args, ["2026-12-15", "2027-01-14"]);
});

test("address parameters round-trip, and the summary reads plainly", () => {
  const s = cleanSpec({ source: "controls", columns: ["system", "control", "status"], filters: [{ col: "status", op: "ne", value: "Implemented" }, { col: "copied", op: "eq", value: "Yes" }], sort: "control", dir: "desc" });
  const p = specParams(s);
  assert.deepEqual(specFromParams((k) => p.get(k) ?? undefined, (k) => p.getAll(k)), s);
  assert.equal(describe(s), "Control implementations where implementation status is not Implemented and copied, not yet reviewed is Yes");
});
