// Incidents across systems: the systems the user can see, open ones and those closed within the lookback, with report status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

test("incidents across systems: visibility, lookback, disposed systems, report status", async () => {
  const { incidentsAcross } = await import("../../src/lib/incidents.ts");
  const a = system("TEST inc A"), b = system("TEST inc B"), gone = system("TEST inc gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const viewer = user({ name: "inc-view" }), admin = user({ name: "inc-admin", admin: true });
  role(viewer, a, "ISSO");
  const inc = (sid: number, title: string, cat: number, detected: string, o: { stage?: string; closed?: string; reported?: string } = {}) =>
    run("INSERT INTO incidents(system_id, title, category, detected_at, stage, closed_at, reported_at) VALUES (?,?,?,?,?,?,?)", sid, title, cat, detected, o.stage ?? "Detected", o.closed ?? null, o.reported ?? null);
  inc(a, "TEST late report", 1, ago(5));
  inc(a, "TEST event", 8, ago(2));
  inc(a, "TEST closed lately", 1, ago(24 * 30), { stage: "Closed", closed: ago(24 * 20), reported: ago(24 * 30) });
  inc(a, "TEST closed long ago", 1, ago(24 * 200), { stage: "Closed", closed: ago(24 * 150), reported: ago(24 * 200) });
  inc(b, "TEST other system", 1, ago(1));
  inc(gone, "TEST disposed", 1, ago(1));

  const mine = incidentsAcross(viewer).filter((i) => i.title.startsWith("TEST"));
  assert.deepEqual(mine.map((i) => i.title), ["TEST late report", "TEST event", "TEST closed lately"], "overdue report first; closed long ago, other systems and disposed systems left out");
  assert.deepEqual(mine.map((i) => i.report.state), ["Overdue", "Due", "Reported on time"]);
  const every = incidentsAcross(admin).map((i) => i.title);
  assert.ok(every.includes("TEST other system") && !every.includes("TEST disposed"));
});
