// The spillage sweep against the real schema: every place's query and redaction statement runs, and a match in the
// eMASS exchange log is found and redacted with its counts kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { db, get, run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

test("every place's search and redaction statement is valid against the schema", async () => {
  const { PLACES, redactStatement, startSweep, sweepResult } = await import("../../src/lib/spill.ts");
  const admin = user({ admin: true });
  const r = sweepResult(admin, startSweep(admin, "custom", "NOTHING-MATCHES-THIS"))!;
  assert.deepEqual(r.places.filter((p) => p.error).map((p) => `${p.key}: ${p.error}`), []);
  for (const p of PLACES) { const st = redactStatement(p, 1); if (st) db().prepare(st.sql); }
});

test("a match in the eMASS exchange log is found and redacted, its counts kept", async () => {
  const { startSweep, sweepResult, redactSweep } = await import("../../src/lib/spill.ts");
  const admin = user({ admin: true }), sid = system("eMASS-linked system");
  const id = Number(run("INSERT INTO emass_push_log(system_id, user_id, kind, sent, ok, failed, details) VALUES (?,?,?,?,?,?,?)",
    sid, admin.id, "Import profile", 2, 2, 0, JSON.stringify({ fields: ["Description: holds PROJECT ZEBRA records"] })).lastInsertRowid);
  const sweep = startSweep(admin, "custom", "PROJECT ZEBRA");
  const place = sweepResult(admin, sweep)!.places.find((p) => p.key === "emass_push_log")!;
  assert.equal(place.total, 1);
  assert.equal(place.matches[0].link, `/systems/${sid}/emass`);
  const out = redactSweep(admin, sweep, "REDACT");
  assert.equal(out.changed.emass_push_log, 1);
  const row = get<{ details: string; sent: number; ok: number; kind: string }>("SELECT details, sent, ok, kind FROM emass_push_log WHERE id = ?", id)!;
  assert.ok(!row.details.includes("ZEBRA"));
  assert.deepEqual(JSON.parse(row.details), { removed: "spillage cleanup" });
  assert.deepEqual([row.kind, row.sent, row.ok], ["Import profile", 2, 2]);
});
