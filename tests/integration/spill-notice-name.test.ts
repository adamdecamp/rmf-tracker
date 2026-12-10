// A spill notice never repeats an indicator, including one in the connector's own name (subject, body and audit).
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, run, setSetting } from "../../src/lib/db.ts";
import { screenRecords, SpillError } from "../../src/lib/handling.ts";
import { user } from "./fixtures.ts";

test("a connector name that matches an indicator is withheld from the notice and the audit log", async () => {
  setSetting("integ_spill_words", "NIGHTJAR");
  // Mail goes nowhere (closed port), so the failed send is audited with the subject it would have had.
  setSetting("smtp_host", "127.0.0.1"); setSetting("smtp_port", "9"); setSetting("smtp_security", "none"); setSetting("smtp_from", "ramp@example.test");
  const admin = user({ admin: true });
  run("UPDATE users SET email = 'admin@example.test' WHERE id = ?", admin.id);
  assert.throws(() => screenRecords(null, { name: "NIGHTJAR feed", system_id: null }, "records 1 to 1", [{ title: "NIGHTJAR host" }]), SpillError);
  const blocked = all<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Possible spillage blocked'");
  assert.equal(blocked.length, 1);
  assert.doesNotMatch(blocked[0].details, /NIGHTJAR/);
  let failed: { details: string }[] = [];
  for (let i = 0; i < 100 && !failed.length; i++) { await new Promise((r) => setTimeout(r, 50)); failed = all("SELECT details FROM audit_log WHERE action = 'Notice email failed'"); }
  assert.equal(failed.length, 1, "the notice was attempted");
  assert.match(failed[0].details, /Possible spillage blocked: \[connector name withheld/);
  assert.doesNotMatch(failed[0].details, /NIGHTJAR/);
  setSetting("integ_spill_words", ""); setSetting("smtp_host", "");
});
