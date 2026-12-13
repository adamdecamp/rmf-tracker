// Changing several controls at once against the database: who may, what is written, what is left alone, and the audit entry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

type Row = { control_id: string; control_type: string; inherited_from: number | null; provider_id: number | null; impl_status: string; responsible_role: string; planned_date: string | null; assess_frequency_days: number; impl_statement: string; updated_at: string | null };

test("a bulk change writes only the chosen fields on the chosen controls, and is audited once", async () => {
  const { bulkUpdate, bulkProviders, bulkMessage } = await import("../../src/lib/control-bulk.ts");
  const sid = system("TEST bulk"), other = system("TEST bulk other"), ccp = system("TEST bulk CCP"), gone = system("TEST bulk CCP gone"), plain = system("TEST bulk not a provider");
  run("UPDATE systems SET is_ccp = 1 WHERE id IN (?, ?)", ccp, gone);
  run("UPDATE systems SET disposed_at = '2026-01-01' WHERE id = ?", gone);
  const ids = ["ac-2", "ac-3", "ac-17", "au-2", "pe-3"];
  ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), `zz-bulk-${i}`));
  for (const c of ids) run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement, updated_at) VALUES (?, ?, 'Planned', 'Statement kept', '2026-01-01 00:00:00')", sid, c);
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'ac-2', 'Planned')", other);
  for (const s of [ccp, gone]) { run("INSERT INTO system_controls(system_id, control_id, offered_as_common, impl_status) VALUES (?, 'pe-3', 1, 'Implemented')", s); run("INSERT INTO system_controls(system_id, control_id, offered_as_common, impl_status) VALUES (?, 'au-2', 0, 'Implemented')", s); }
  const isso = user(), reader = user(), admin = user({ admin: true });
  role(isso, sid, "ISSO"); role(reader, sid, "AO");
  const row = (s: number, c: string) => get<Row>("SELECT * FROM system_controls WHERE system_id = ? AND control_id = ?", s, c)!;
  const audits = () => all<{ details: string }>("SELECT details FROM audit_log WHERE system_id = ? AND action = 'Updated controls in bulk' ORDER BY id", sid);

  // Who may: an editor role on this system. A role that only reads, or a role on another system, is refused, and nothing is written.
  assert.throws(() => bulkUpdate(reader, sid, ["ac-2"], { impl_status: "Implemented" }), /You need one of these roles/);
  assert.throws(() => bulkUpdate(isso, other, ["ac-2"], { impl_status: "Implemented" }), /You need one of these roles/);
  assert.equal(row(sid, "ac-2").impl_status, "Planned");
  assert.equal(row(other, "ac-2").impl_status, "Planned");
  // Nothing ticked, or nothing chosen.
  assert.throws(() => bulkUpdate(isso, sid, [], { impl_status: "Implemented" }), /Tick the controls/);
  assert.throws(() => bulkUpdate(isso, sid, ["ac-2"], {}), /Choose at least one thing/);
  assert.throws(() => bulkUpdate(isso, sid, ["ac-2"], { impl_status: "Done" }), /Implementation status/);
  assert.equal(audits().length, 0);

  // Status, role, date and frequency on three controls; the others, the statement and the other system are untouched.
  const p = bulkUpdate(isso, sid, ["ac-2", "ac-3", "ac-17", "zz-1"], { impl_status: "Implemented", responsible_role: "System Administrator", planned_date: "2027-02-01", assess_frequency_days: 180 });
  assert.equal(bulkMessage(p), "3 controls updated. 1 skipped: ZZ-1 (not selected for this system).");
  for (const c of ["ac-2", "ac-3", "ac-17"]) {
    const r = row(sid, c);
    assert.deepEqual([r.impl_status, r.responsible_role, r.planned_date, r.assess_frequency_days, r.impl_statement], ["Implemented", "System Administrator", "2027-02-01", 180, "Statement kept"], c);
    assert.notEqual(r.updated_at, "2026-01-01 00:00:00", "a changed control is stamped, so an open single-control form sees it changed");
  }
  assert.deepEqual([row(sid, "au-2").impl_status, row(sid, "au-2").updated_at], ["Planned", "2026-01-01 00:00:00"]);
  assert.equal(row(other, "ac-2").impl_status, "Planned", "the same control on another system");
  assert.equal(audits().length, 1);
  const d = JSON.parse(audits()[0].details);
  assert.deepEqual([d.controls, d.skipped, d.change.impl_status], [["AC-2", "AC-3", "AC-17"], 1, "Implemented"]);

  // A change that alters nothing writes nothing and adds no audit entry.
  const before = row(sid, "ac-2").updated_at;
  assert.equal(bulkUpdate(isso, sid, ["ac-2"], { impl_status: "Implemented" }).apply.length, 0);
  assert.equal(row(sid, "ac-2").updated_at, before);
  assert.equal(audits().length, 1);

  // Providers offered: live providers that offer one of this system's controls; not the decommissioned one.
  assert.deepEqual(bulkProviders(sid).map((p) => [p.id, p.name, p.n]), [[ccp, "TEST bulk CCP", 1]]);
  assert.throws(() => bulkUpdate(isso, sid, ["pe-3"], { inherit: { type: "Common", provider: plain } }), /not a common control provider/);
  assert.throws(() => bulkUpdate(isso, sid, ["pe-3"], { inherit: { type: "Common", provider: sid } }), /not a common control provider/);
  assert.throws(() => bulkUpdate(isso, sid, ["pe-3"], { inherit: { type: "Common", provider: 999_999 } }), /not a common control provider/);
  assert.throws(() => bulkUpdate(isso, sid, ["pe-3"], { inherit: { type: "Common", provider: gone } }), /decommissioned/);
  assert.equal(row(sid, "pe-3").control_type, "System-Specific");

  // Inheriting: only the control the provider offers changes; AU-2 (held but not offered) is left whole.
  const inh = bulkUpdate(admin, sid, ["pe-3", "au-2"], { inherit: { type: "Common", provider: ccp }, responsible_role: "Facility" });
  assert.equal(bulkMessage(inh), "1 control updated. 1 skipped: AU-2 (the provider does not offer it as a common control).");
  assert.deepEqual([row(sid, "pe-3").control_type, row(sid, "pe-3").inherited_from, row(sid, "pe-3").responsible_role], ["Common", ccp, "Facility"]);
  assert.deepEqual([row(sid, "au-2").control_type, row(sid, "au-2").inherited_from, row(sid, "au-2").responsible_role], ["System-Specific", null, ""]);
  // The inherited control now reads its status from the provider, and a bulk status leaves it alone.
  const { systemControls, effImpl } = await import("../../src/lib/systems.ts");
  assert.equal(effImpl(systemControls(sid).find((r) => r.control_id === "pe-3")!), "Implemented");
  assert.equal(bulkMessage(bulkUpdate(isso, sid, ["pe-3"], { impl_status: "Not Implemented" })), "0 controls updated. 1 skipped: PE-3 (inherited: its status comes from the provider).");
  assert.equal(row(sid, "pe-3").impl_status, "Planned", "its own stored status is untouched");
  // Back to system-specific, replacing an external provider too.
  const ext = Number(run("INSERT INTO external_providers(system_id, name) VALUES (?, 'TEST cloud')", sid).lastInsertRowid);
  run("UPDATE system_controls SET control_type = 'Hybrid', provider_id = ? WHERE system_id = ? AND control_id = 'au-2'", ext, sid);
  bulkUpdate(isso, sid, ["pe-3", "au-2"], { inherit: "own" });
  for (const c of ["pe-3", "au-2"]) assert.deepEqual([row(sid, c).control_type, row(sid, c).inherited_from, row(sid, c).provider_id], ["System-Specific", null, null], c);
});
