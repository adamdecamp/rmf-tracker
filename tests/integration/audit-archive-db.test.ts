// Audit record retention (AU-11): archiving entries past the retention period to a checked file, keeping the live log's
// hash chain whole, never archiving past the SIEM's cursor, and refusing when the chain is already broken.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { all, run, setSetting, getSetting } from "../../src/lib/db.ts";
import { audit } from "../../src/lib/auth.ts";
import { GENESIS, hashEntry, type ChainRow } from "../../src/lib/audit-chain-core.ts";
import { verifyAuditChain } from "../../src/lib/audit-chain.ts";
import { runArchive, archivePlan, listArchives, readArchive, checkArchive, retentionSettings } from "../../src/lib/audit-archive.ts";

const COLS = "id, at, user_id, username, system_id, action, entity, entity_id, details, prev_hash, hash";

/** Date every entry up to `upTo` far in the past and re-seal the chain, as if they had been written then. */
function backdate(upTo: number) {
  run("UPDATE audit_log SET at = '2001-01-01 00:00:00' WHERE id <= ?", upTo);
  let prev = getSetting("audit_chain_anchor") || GENESIS;
  for (const r of all<ChainRow>(`SELECT ${COLS} FROM audit_log ORDER BY id`)) {
    const h = hashEntry(prev, r);
    run("UPDATE audit_log SET prev_hash = ?, hash = ? WHERE id = ?", prev, h, r.id);
    prev = h;
  }
}
const lastId = () => all<{ id: number }>("SELECT id FROM audit_log ORDER BY id DESC LIMIT 1")[0].id;

test("archiving: retention off, SIEM hold, archive written and checked, live chain still whole", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rmf-audit-archive-"));
  setSetting("audit_archive_dir", dir);
  setSetting("audit_retention_days", "");
  assert.throws(() => runArchive("Manual", null), /keep everything/);
  assert.match(getSetting("audit_archive_result")!, /^FAILED /);

  for (let i = 0; i < 5; i++) audit(null, `TEST archive old ${i}`);
  const old = lastId();
  backdate(old);
  audit(null, "TEST archive recent");
  setSetting("audit_retention_days", "365");
  assert.equal(retentionSettings().days, 365);

  // Entries the SIEM hasn't received stay, however old.
  setSetting("syslog_enabled", "1"); setSetting("syslog_host", "127.0.0.1"); setSetting("syslog_cursor", "2");
  const held = archivePlan()!;
  assert.equal(held.heldBySiem, true);
  assert.ok(held.cut == null || held.cut <= 2);
  setSetting("syslog_enabled", ""); setSetting("syslog_cursor", "0");

  const plan = archivePlan()!;
  assert.equal(plan.cut, old);
  const msg = runArchive("Manual", null);
  assert.match(msg, new RegExp(`^Archived ${plan.count} entries`));
  assert.equal(all("SELECT 1 FROM audit_log WHERE id <= ?", old).length, 0, "archived entries leave the database");
  const chain = verifyAuditChain();
  assert.ok(chain.ok, "the live log still chains from the new anchor");
  assert.notEqual(chain.anchor, GENESIS);

  const [a] = listArchives();
  assert.equal(a.to_id, old);
  const r = readArchive(a);
  assert.equal(r.ok, true);
  assert.equal(checkArchive(JSON.parse(zlib.gunzipSync(r.data!).toString("utf8"))), null);
  assert.equal(runArchive("Manual", null), "Nothing older than 365 days.");

  // A file changed after it was written no longer matches its recorded SHA-256.
  fs.appendFileSync(a.file, "x");
  assert.equal(readArchive(a).ok, false);
  fs.rmSync(a.file);
  assert.match(readArchive(a).problem!, /missing/);
});

test("a broken chain is never archived away", () => {
  audit(null, "TEST archive will break");
  backdate(lastId());
  run("UPDATE audit_log SET action = 'TEST tampered' WHERE id = ?", lastId());
  const before = all("SELECT id FROM audit_log").length;
  assert.throws(() => runArchive("Manual", null), /audit chain is broken/);
  assert.ok(all("SELECT id FROM audit_log").length >= before, "nothing deleted");
});
