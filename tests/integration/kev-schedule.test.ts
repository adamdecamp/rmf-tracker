// The scheduled CISA KEV download: off until turned on, connected mode only, failures recorded and audited, then a wait.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, setSetting } from "../../src/lib/db.ts";

test("scheduled KEV download: off by default; a refused download is recorded, audited and not retried at once", async () => {
  const { scheduledKevRefresh, kevAutoState } = await import("../../src/lib/kev.ts");
  setSetting("network_mode", "connected");
  setSetting("allowed_hosts", "raw.githubusercontent.com");
  assert.equal(await scheduledKevRefresh(), null, "off by default");
  setSetting("kev_auto", "1");
  setSetting("network_mode", "airgapped");
  assert.equal(await scheduledKevRefresh(), null, "air-gapped: nothing");
  setSetting("network_mode", "connected");
  const r = await scheduledKevRefresh();
  assert.match(r?.error ?? "", /www\.cisa\.gov is not on the allow list/);
  assert.match(kevAutoState().result, /failed: Outbound host www\.cisa\.gov is not on the allow list/);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'CISA KEV download failed (scheduled)'"));
  assert.equal(await scheduledKevRefresh(), null, "tried just now: waits an hour");
  assert.equal(get<{ value: string }>("SELECT value FROM settings WHERE key = 'kev_auto_ok'")?.value ?? "", "", "no success recorded");
});
