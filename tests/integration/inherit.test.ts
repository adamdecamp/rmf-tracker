// Inherited controls checked against the provider: the consumer's picture, reminder, posture and readiness, and the provider's view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("a provider's problems reach the systems inheriting from it", async () => {
  const { inheritPicture, consumersOf } = await import("../../src/lib/inherit.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { facts, checks } = await import("../../src/lib/readiness.ts");
  const ccp = system("TEST inherit CCP"), a = system("TEST inherit consumer A"), b = system("TEST inherit consumer B");
  run("UPDATE systems SET is_ccp = 1 WHERE id = ?", ccp);
  const ids = ["ia-2", "ia-5", "pe-3", "pe-6", "sc-12"];
  ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), `zz-inh-${i}`));
  const prov = (c: string, o: { offered?: number; impl?: string; assess?: string; last?: string | null }) => run("INSERT INTO system_controls(system_id, control_id, offered_as_common, impl_status, assess_status, last_assessed, assess_frequency_days) VALUES (?, ?, ?, ?, ?, ?, 365)",
    ccp, c, o.offered ?? 1, o.impl ?? "Implemented", o.assess ?? "Satisfied", o.last === undefined ? new Date().toISOString().slice(0, 10) : o.last);
  prov("ia-2", {}); prov("ia-5", { offered: 0 }); prov("pe-3", { impl: "Planned" }); prov("pe-6", { assess: "Other Than Satisfied" }); prov("sc-12", { last: "2020-01-01" });
  const inherit = (sid: number, c: string) => run("INSERT INTO system_controls(system_id, control_id, control_type, inherited_from, impl_status) VALUES (?, ?, 'Common', ?, 'Implemented')", sid, c, ccp);
  for (const c of ids) inherit(a, c);
  inherit(b, "ia-2"); inherit(b, "pe-3");
  const pa = inheritPicture(a);
  assert.equal(pa.inherited, 5);
  assert.deepEqual(pa.problems.map((p) => [p.label, p.state]), [["IA-5", "Withdrawn"], ["PE-3", "Not implemented"], ["PE-6", "Other Than Satisfied"], ["SC-12", "Assessment overdue"]]);
  assert.deepEqual(inheritPicture(b).problems.map((p) => p.label), ["PE-3"]);
  const rem = gatherReminders().find((r) => r.system_id === b && r.kind === "Review" && /inherited control/.test(r.title))!;
  assert.match(rem.title, /^1 inherited control is not yet implemented by the provider \(PE-3 from TEST inherit CCP\)/);
  assert.equal(posture(a).inheritProblems, 4);
  assert.equal(new Map(checks(facts(a)).map((c) => [c.id, c])).get("inherited-controls")!.status, "warn");
  const c = consumersOf(ccp);
  assert.deepEqual([c.systems, c.inheritances, c.controls.length], [2, 7, 5]);
  assert.deepEqual(c.problems.map((x) => [x.label, x.systems, x.state]), [["IA-5", 1, "Withdrawn"], ["PE-3", 2, "Not implemented"], ["PE-6", 1, "Other Than Satisfied"], ["SC-12", 1, "Assessment overdue"]]);
});
