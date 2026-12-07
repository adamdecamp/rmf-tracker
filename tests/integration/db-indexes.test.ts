// The indexes the organization-wide pages rely on at scale exist and are used, and a role lookup for one system reads
// that system by its key rather than every system's units (which made those pages slow with the square of the systems).
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, SCALE_INDEXES, SYSTEM_CONTROL_INDEXES } from "../../src/lib/db.ts";
import { user, system, unit, role, unitRole } from "./fixtures.ts";

const plan = (sql: string, ...p: (string | number)[]) => all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...p).map((r) => r.detail).join(" | ");

test("every v129 index exists and per-system reads use one", () => {
  for (const [t, c] of SCALE_INDEXES) {
    const names = all<{ name: string }>(`PRAGMA index_list("${t}")`).map((i) => i.name);
    assert.ok(names.includes(`ix_${t}_${c}`), `${t}(${c}) is indexed`);
  }
  assert.match(plan("SELECT COUNT(*) FROM poam_items WHERE system_id = ? AND status IN ('Open','Ongoing')", 1), /USING (COVERING )?INDEX/);
  assert.match(plan("SELECT * FROM components WHERE system_id = ?", 1), /USING (COVERING )?INDEX/);
});

test("POA&M items and artifacts are looked up by system and control (v131)", () => {
  for (const t of SYSTEM_CONTROL_INDEXES) assert.ok(all<{ name: string }>(`PRAGMA index_list("${t}")`).some((i) => i.name === `ix_${t}_system_control`), `${t}(system_id, control_id) is indexed`);
  assert.match(plan("SELECT 1 FROM poam_items p WHERE p.system_id = ? AND p.control_id = ? AND p.status = 'Open'", 1, "ac-2"), /ix_poam_items_system_control/);
  assert.match(plan("SELECT 1 FROM artifacts a WHERE a.system_id = ? AND a.control_id = ? AND a.superseded_at IS NULL", 1, "ac-2"), /ix_artifacts_system_control/);
});

test("effective_roles for one system reads it by key, and still finds roles granted on a unit above it", () => {
  const top = unit("TEST IDX Top"), mid = unit("TEST IDX Mid", top), low = unit("TEST IDX Low", mid);
  const s = system("TEST IDX System", low), other = system("TEST IDX Other", top);
  const a = user(), b = user(), c = user();
  role(a, s, "ISSO"); unitRole(b, top, "ISSM"); unitRole(c, mid, "AO");
  const p = plan("SELECT * FROM effective_roles WHERE system_id = ?", s);
  assert.doesNotMatch(p, /SCAN s\b/, `no scan of every system: ${p}`);
  const got = (id: number) => all<{ user_id: number; role: string; via_unit: number | null }>("SELECT user_id, role, via_unit FROM effective_roles WHERE system_id = ? ORDER BY role", id);
  assert.deepEqual(got(s).map((r) => [r.user_id, r.role, r.via_unit]), [[c.id, "AO", mid], [b.id, "ISSM", top], [a.id, "ISSO", null]]);
  assert.deepEqual(got(other).map((r) => [r.user_id, r.role]), [[b.id, "ISSM"]], "a unit's role reaches only the systems under it");
});
