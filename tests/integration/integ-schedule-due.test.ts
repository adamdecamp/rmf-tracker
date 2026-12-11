// The integration scheduler's due list: enabled, scheduled connectors past their interval, and none tied to a
// decommissioned system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { dueConnectors } from "../../src/lib/integ-connectors.ts";
import { system, connector } from "./fixtures.ts";

test("dueConnectors: schedule, enabled flag, last attempt, and decommissioned systems", () => {
  const live = system("TEST due live"), gone = system("TEST due gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const mk = (name: string, o: { system_id?: number | null; schedule?: number | null; enabled?: number; last?: string | null }) => {
    const id = connector({ impl: "tenable_sc", product: "tenable_sc", name, system_id: o.system_id ?? null, schedule: o.schedule === undefined ? 60 : o.schedule });
    run("UPDATE integ_connectors SET enabled = ?, last_attempt_at = ? WHERE id = ?", o.enabled ?? 1, o.last ?? null, id);
    return id;
  };
  const due = [mk("TEST due never run", { system_id: live }), mk("TEST due org-wide", {}), mk("TEST due long ago", { system_id: live, last: "2000-01-01 00:00:00" })];
  mk("TEST due ran just now", { system_id: live, last: new Date().toISOString().slice(0, 19).replace("T", " ") });
  mk("TEST due manual only", { system_id: live, schedule: null });
  mk("TEST due disabled", { system_id: live, enabled: 0 });
  mk("TEST due decommissioned", { system_id: gone });
  assert.deepEqual(dueConnectors().filter((c) => c.name.startsWith("TEST due")).map((c) => c.id).sort((a, b) => a - b), due);
});
