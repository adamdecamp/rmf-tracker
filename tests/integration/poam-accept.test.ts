// POA&M risk acceptance expiry: the migration's columns, the AO's digest reminders, the organization view and the metric.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system, unit } from "./fixtures.ts";
import { gatherReminders } from "../../src/lib/reminders.ts";

test("expired and expiring acceptances remind the AO; the organization view and metrics count them with those lacking an expiry", async () => {
  const { orgPoamItems, summarize, applyFilter, readFilter } = await import("../../src/lib/poam-org.ts");
  const { orgMetrics } = await import("../../src/lib/metrics.ts");
  const admin = user({ admin: true });
  const u = unit("TEST acceptance unit"), sid = system("TEST acceptance system", u);
  const add = (w: string, exp: string | null) => run("INSERT INTO poam_items(system_id, weakness, severity, status, risk_acceptance, acceptance_expires, accepted_by, accepted_at) VALUES (?, ?, 'High', 'Risk Accepted', 'Compensating controls', " + (exp ? `date('now', '${exp}')` : "NULL") + ", ?, datetime('now', '-300 days'))", sid, w, admin.id);
  add("TEST lapsed acceptance", "-3 days"); add("TEST expiring acceptance", "+10 days"); add("TEST current acceptance", "+200 days"); add("TEST unexpiring acceptance", null);
  const mine = gatherReminders().filter((r) => r.system_id === sid && r.kind === "POA&M");
  assert.deepEqual(mine.map((r) => r.urgency).sort(), ["Due soon", "Overdue"]);
  assert.ok(mine.every((r) => r.roles.includes("AO")));
  assert.ok(mine.some((r) => /TEST lapsed acceptance: risk acceptance expired .* \(3 days ago\)/.test(r.title)));
  const today = new Date().toISOString().slice(0, 10), items = orgPoamItems(admin, u);
  assert.equal(summarize(items, today).acceptanceAction, 3);
  assert.deepEqual(applyFilter(items, readFilter({ status: "accepted", acc: "1" }), today).map((i) => i.weakness).sort(), ["TEST expiring acceptance", "TEST lapsed acceptance", "TEST unexpiring acceptance"]);
  const m = orgMetrics(admin, u, false).flatMap((g) => g.metrics).find((x) => x.key === "poam_acceptance_lapsed")!;
  assert.deepEqual([m.value, m.of], [2, 4], "expired or no expiry, of those accepted");
});

test("the acceptance expiry in the OSCAL POA&M and CSV, and on the AO's My work list", async () => {
  const { oscalPoam, poamCsv } = await import("../../src/lib/oscal.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { acceptancesToRenew } = await import("../../src/lib/poam-accept.ts");
  const { role } = await import("./fixtures.ts");
  const ao = user({ name: "TEST AO renew" }), other = user({ name: "TEST not AO" });
  const sid = system("TEST acceptance export system");
  role(ao, sid, "AO"); role(other, sid, "ISSO");
  const add = (w: string, exp: string | null) => Number(run("INSERT INTO poam_items(system_id, weakness, severity, status, risk_acceptance, acceptance_expires) VALUES (?, ?, 'Moderate', 'Risk Accepted', 'Compensating controls', ?)", sid, w, exp).lastInsertRowid);
  const soon = add("TEST renew soon", new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)), later = add("TEST renew later", "2099-01-01"), none = add("TEST renew none", null);
  const s = getSystem(sid)!;
  const items = (oscalPoam(s)["plan-of-action-and-milestones"]["poam-items"] as { title: string; remarks?: string }[]);
  assert.match(items.find((i) => i.title === "TEST renew later")!.remarks!, /^Risk acceptance \(expires 2099-01-01\): Compensating controls$/);
  assert.equal(items.find((i) => i.title === "TEST renew none")!.remarks, "Risk acceptance: Compensating controls");
  const lines = poamCsv(s).split(/\r?\n/);
  assert.match(lines[0], /,Risk Acceptance Expires$/);
  assert.match(lines.find((l) => l.includes("TEST renew later"))!, /,2099-01-01$/);
  assert.deepEqual(acceptancesToRenew(ao).filter((r) => r.system_id === sid).map((r) => [r.id, r.state]), [[soon, "Expiring"], [none, "No expiry"]]);
  assert.ok(!acceptancesToRenew(ao).some((r) => r.id === later));
  assert.deepEqual(acceptancesToRenew(other).filter((r) => r.system_id === sid), [], "only for the AO or AODR");
});
