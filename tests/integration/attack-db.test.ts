// ATT&CK coverage against the database: a system's controls (inherited ones with their provider's status) and the
// techniques named in imported threat intelligence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

for (const id of ["ac-2", "ac-3", "si-4", "ia-2"]) run("INSERT INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES (?, 'rev5', ?, ?, 'TEST control', ?, '[]') ON CONFLICT DO NOTHING", id, id.slice(0, 2), id.toUpperCase(), `zz-att-${id}`);

test("a system's coverage reads implementation, tailoring and inheritance", async () => {
  const { systemCoverage, systemControlsForAttack, techniquesInIntel } = await import("../../src/lib/attack.ts");
  const ccp = system("TEST attack provider");
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'ac-3', 'Implemented')", ccp);
  const s = system("TEST attack system");
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'ac-2', 'Implemented')", s);
  run("INSERT INTO system_controls(system_id, control_id, control_type, inherited_from, impl_status) VALUES (?, 'ac-3', 'Common', ?, 'Planned')", s, ccp);
  run("INSERT INTO system_controls(system_id, control_id, included, impl_status) VALUES (?, 'si-4', 0, 'Implemented')", s);
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'ia-2', 'Partially Implemented')", s);
  const ctl = await systemControlsForAttack(s);
  assert.deepEqual(ctl.sort((a, b) => a.id.localeCompare(b.id)).map((c) => [c.id, c.included, c.implemented]),
    [["ac-2", true, true], ["ac-3", true, true], ["ia-2", true, false], ["si-4", false, true]]);
  const rows = await systemCoverage(s);
  const of = (id: string) => rows.find((r) => r.technique.id === id)!;
  assert.equal(of("T1078").coverage, "mitigated", "Valid Accounts: AC-2 is implemented");
  const t = of("T1078").controls.find((c) => c.id === "si-4")!;
  assert.equal(t.state, "absent", "tailored out");
  const empty = await systemCoverage(system("TEST attack empty"));
  assert.ok(empty.every((r) => r.coverage !== "mitigated" && r.coverage !== "planned"));

  run("INSERT INTO ti_objects(stix_id, type, spec_version, attack_ids) VALUES ('indicator--test-att-1', 'indicator', '2.1', ?)", JSON.stringify(["T1078", "T1078", "TA0001", "G0016"]));
  run("INSERT INTO ti_objects(stix_id, type, spec_version, attack_ids) VALUES ('indicator--test-att-2', 'indicator', '2.1', ?)", JSON.stringify(["T1078", "T1566.001"]));
  run("INSERT INTO ti_objects(stix_id, type, spec_version, attack_ids) VALUES ('indicator--test-att-3', 'indicator', '2.1', 'not json')");
  const intel = await techniquesInIntel();
  assert.equal(intel.get("T1078"), 2, "once per object");
  assert.equal(intel.get("T1566.001"), 1);
  assert.equal(intel.has("TA0001") || intel.has("G0016"), false, "tactics and groups are not techniques");
});

test("the organization-wide tallies match each system's own coverage", async () => {
  const { systemCoverage, coverageTallies } = await import("../../src/lib/attack.ts");
  const { tally } = await import("../../src/lib/attack-core.ts");
  const a = system("TEST attack tally a"), b = system("TEST attack tally b");
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'ac-2', 'Implemented')", a);
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'si-4', 'Planned')", b);
  const t = await coverageTallies([a, b]);
  assert.deepEqual(t.get(a), tally(await systemCoverage(a)));
  assert.deepEqual(t.get(b), tally(await systemCoverage(b)));
  assert.ok(t.get(a)!.mitigated > 0 && t.get(b)!.mitigated === 0 && t.get(b)!.planned > 0);
});
