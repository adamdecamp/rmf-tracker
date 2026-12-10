// The organization-wide pages read each per-system lookup once for all systems (src/lib/org-batch.ts): every lookup
// must answer the same inside a batch as outside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, system, unit, role, unitRole } from "./fixtures.ts";

test("per-system lookups answer the same inside orgBatch as outside it", async () => {
  const { orgBatch } = await import("../../src/lib/org-batch.ts");
  const { roleHolders, appointments, appointmentPicture } = await import("../../src/lib/appointments.ts");
  const { systemPersonnel, disabledRoleHolders } = await import("../../src/lib/personnel.ts");
  const { ownerPicture } = await import("../../src/lib/ownership.ts");
  const { privacyRecord, privacyPicture } = await import("../../src/lib/privacy.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const { registrationPicture } = await import("../../src/lib/registration.ts");
  const { interconnections } = await import("../../src/lib/interconnect.ts");
  const { systemDirectives, saveDirective, assignSystems } = await import("../../src/lib/directives.ts");
  const { certificates } = await import("../../src/lib/certs.ts");
  const { cryptoItems } = await import("../../src/lib/crypto.ts");
  const { posture } = await import("../../src/lib/conmon.ts");

  const admin = user({ admin: true }), isso = user(), ao = user(), gone = user();
  const u1 = unit("TEST batch unit");
  const a = system("TEST batch A", u1), b = system("TEST batch B", u1), c = system("TEST batch C");
  role(isso, a, "ISSO"); role(ao, a, "AO"); role(isso, b, "ISSM"); role(gone, b, "SO"); unitRole(ao, u1, "AODR");
  run("UPDATE users SET active = 0 WHERE id = ?", gone.id);
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?,?,?,?)", a, isso.id, "ISSO", "2026-01-02");
  run("INSERT INTO personnel_security(user_id) VALUES (?)", isso.id);
  run("INSERT INTO registrations(system_id, classification) VALUES (?, 'Secret')", a);
  run("INSERT INTO privacy_assessments(system_id) VALUES (?)", b);
  run("INSERT INTO interconnections(system_id, name, partner_system_id) VALUES (?, 'TEST link B', ?)", a, b);
  run("INSERT INTO interconnections(system_id, name) VALUES (?, 'TEST link A')", a);
  run("INSERT INTO certificates(system_id, name) VALUES (?, 'TEST cert')", b);
  run("INSERT INTO crypto_items(system_id, name) VALUES (?, 'TEST TLS')", a);
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('si-3', 'rev5', 'si', 'SI-3', 'TEST control', 'zz-ob-1')");
  run("INSERT INTO system_controls(system_id, control_id, owner_id, origin) VALUES (?, 'si-3', ?, 'overlay:cms-hva')", a, gone.id);
  run("INSERT INTO poam_items(system_id, weakness, severity, status, owner_id) VALUES (?, 'TEST owned', 'Low', 'Open', ?)", b, isso.id);
  run("INSERT INTO poam_items(system_id, weakness, severity, status) VALUES (?, 'TEST unowned', 'High', 'Open')", a);
  const d = saveDirective(admin, null, { number: "TEST BATCH 1", kind: "TASKORD", title: "TEST", issuer: "TEST", issued_on: "2026-12-01", ack_due: "2026-12-05", comply_due: "2027-01-31", report_due: null, actions: "TEST", reference: "", controls: "", pkg_query: "", pkg_versions: "" });
  assignSystems(admin, d, [a, b]);

  const look = (id: number) => ({
    holders: roleHolders(id), appts: [...appointments(id)], appt: appointmentPicture(id).conflicts, people: systemPersonnel(id), disabled: disabledRoleHolders(id),
    owners: ownerPicture(id), privacy: privacyRecord(id), privacyConflicts: privacyPicture(id).conflicts, sys: getSystem(id), reg: registrationPicture(id).checks,
    links: interconnections(id), directives: systemDirectives(id), certs: certificates(id), crypto: cryptoItems(id), posture: posture(id),
  });
  for (const id of [a, b, c]) assert.deepEqual(orgBatch(() => look(id)), look(id), `system ${id}`);
  // And the data is really there, so the comparison means something.
  const x = look(a);
  assert.ok(x.holders.length >= 3 && x.appts.length === 1 && x.links.length === 2 && x.crypto.length === 1 && x.directives.length === 1 && x.owners.controls.length === 1);
  assert.equal(look(b).disabled.length, 1);
  assert.ok(look(b).privacy && look(b).certs.length === 1);
});
