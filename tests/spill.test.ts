import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { PLACES, REMOVED, rowHits, redactStatement } from "../src/lib/spill-core.ts";

test("every place names an id, searched columns and a link or a reason to report only", () => {
  const keys = new Set<string>();
  for (const p of PLACES) {
    assert.ok(!keys.has(p.key), `duplicate ${p.key}`); keys.add(p.key);
    assert.match(p.select, /^SELECT .*\bid\b/i, `${p.key} selects an id`);
    for (const c of p.search) assert.ok(p.select.includes(c), `${p.key} selects ${c}`);
    if (!p.redact) assert.ok(p.note, `${p.key} is report-only, so it says what to do instead`);
  }
  assert.ok(!PLACES.find((p) => p.key === "audit_log")!.redact, "the tamper-evident audit log is never rewritten");
});

test("rows match on any searched column, with JSON escapes decoded", () => {
  const obs = PLACES.find((p) => p.key === "integ_obs")!;
  assert.deepEqual(rowHits({ id: 1, title: "clean", raw: JSON.stringify({ text: "x\nSECRET//NOFORN" }) }, obs.search, ["SECRET//", "TOP SECRET"]), [1]);
  assert.deepEqual(rowHits({ id: 1, title: "clean", raw: "{}", remediation: null }, obs.search, ["SECRET//"]), []);
});

test("redaction overwrites only text that is there, keeps identifiers unique, and leaves other rows alone", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE integ_findings (id INTEGER PRIMARY KEY, fkey TEXT NOT NULL UNIQUE, title TEXT NOT NULL, status_note TEXT, exception_note TEXT, corr_why TEXT NOT NULL DEFAULT '');
    INSERT INTO integ_findings VALUES (1, 'alert|x|SECRET//1', 'SECRET// banner', NULL, NULL, 'Grouped'), (2, 'alert|x|2', 'SECRET// again', 'note', 'waiver', ''), (3, 'clean', 'clean', NULL, NULL, '');
    CREATE TABLE integ_asset_ids (asset_id INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, environment TEXT NOT NULL, PRIMARY KEY (kind, value, environment, asset_id));
    INSERT INTO integ_asset_ids VALUES (5, 'hostname', 'secret-host', 'default');`);
  const p = PLACES.find((x) => x.key === "integ_findings")!;
  for (const id of [1, 2]) { const st = redactStatement(p, id)!; db.prepare(st.sql).run(...st.params); }
  const rows = db.prepare("SELECT * FROM integ_findings ORDER BY id").all() as Record<string, unknown>[];
  assert.deepEqual(rows.map((r) => [r.fkey, r.title, r.status_note, r.exception_note, r.corr_why]), [
    ["removed-finding-1", REMOVED, null, null, ""],
    ["removed-finding-2", REMOVED, null, REMOVED, ""],
    ["clean", "clean", null, null, ""],
  ], "an empty exception stays empty; an existing one is overwritten; the clean row is untouched");
  const ids = PLACES.find((x) => x.key === "integ_asset_ids")!;
  const rid = (db.prepare("SELECT rowid AS id FROM integ_asset_ids").get() as { id: number }).id;
  const st = redactStatement(ids, rid)!;
  assert.match(st.sql, /WHERE rowid = \?$/);
  db.prepare(st.sql).run(...st.params);
  assert.equal((db.prepare("SELECT value FROM integ_asset_ids").get() as { value: string }).value, `removed-${rid}`);
  assert.equal(redactStatement(PLACES.find((x) => x.key === "audit_log")!, 1), null);
});

test("every table is searched for spillage, or exempt for a stated reason", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const schema = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "lib", "db.ts"), "utf8");
  const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  const EXEMPT: Record<string, string> = {
    users: "account identities; correct names and addresses on the Users page",
    sessions: "sign-in sessions; they expire and can be ended",
    oidc_states: "single sign-on state that lasts minutes",
    mfa_challenges: "half-done sign-ins that last minutes", mfa_recovery_codes: "hashes of recovery codes, no text",
    api_tokens: "token names and fingerprints; revoke and recreate",
    catalog_meta: "reference data from the official catalog", control_families: "reference data from the official catalog", controls: "reference data from the official catalog",
    info_types: "reference data (SP 800-60)", kev_catalog: "reference data from CISA", fedramp_marketplace: "reference data from FedRAMP (Marketplace)", iavm_notices: "reference data from DISA",
    org_units: "unit names only; rename on the Organization page",
    org_roles: "role assignments, no text", system_roles: "role assignments, no text", fw_assessors: "assessor assignments, no text", comment_mentions: "links between comments and people",
    contract_systems: "links between contracts and systems", workflows: "approval states, no text (comments are in workflow_events)",
    registrations: "identifiers and choices; edit the registration profile", schedules: "dates only",
    external_providers: "provider names and the CRM file name; edit them on the Controls page",
    metrics_snapshots: "computed counts", conmon_snapshots: "computed counts",
    emass_ap_map: "eMASS bookkeeping", emass_test_sent: "eMASS bookkeeping", emass_control_sent: "eMASS bookkeeping",
    package_log: "hashes of generated packages", reminder_log: "email delivery log",
    audit_archives: "tamper-evident archives of the audit log, which is report-only",
  };
  const covered = new Set(PLACES.map((p) => p.table));
  assert.deepEqual(tables.filter((t) => !covered.has(t) && !(t in EXEMPT)), [], "add a place in spill-core.ts or an exemption with its reason");
  assert.deepEqual(Object.keys(EXEMPT).filter((t) => covered.has(t) || !tables.includes(t)), [], "exemptions name only uncovered, existing tables");
});

test("the eMASS exchange log is searched and its details redacted, keeping the counts", () => {
  const p = PLACES.find((x) => x.key === "emass_push_log")!;
  const row = { id: 9, system_id: 2, details: JSON.stringify({ fields: ["Description: Contains PROJECT ZEBRA data"] }) };
  assert.equal(rowHits(row, p.search, ["PROJECT ZEBRA"]).length, 1);
  const st = redactStatement(p, 9)!;
  assert.match(st.sql, /^UPDATE emass_push_log SET details = /);
  assert.ok(!/sent|ok|failed/.test(st.sql.replace(/WHERE.*/, "").replace("emass_push_log", "")), "counts are kept");
  assert.deepEqual(JSON.parse(String(st.params[0])), { removed: "spillage cleanup" }, "still JSON, so the eMASS page reads it");
  assert.equal(p.link?.(row), "/systems/2/emass");
});
