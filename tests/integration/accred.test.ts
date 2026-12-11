// Accreditation workflows against the database: facts gathered from the system's records, steps saved with their checks,
// artifacts limited to the system's own, and only system editors recording steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, get } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("FedRAMP Certification workflow: facts from records, steps recorded and checked, permissions", async () => {
  const { programStatus, saveItem, systemPrograms, facts } = await import("../../src/lib/accred.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST accreditation"), u = user(), viewer = user(); role(u, sid, "ISSO"); role(viewer, sid, "VIEW");
  assert.equal(systemPrograms(sid).length, 0, "nothing indicates FedRAMP yet");
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Program", fr_class: "C", fr_id: "FRTEST1" });
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES ('ac-1', 'rev5', 'ac', 'AC-1', 'TEST', 'ac-1', ?)", JSON.stringify([{ id: "ac-01_odp.01", label: "" }, { id: "ac-01_odp.02", label: "" }]));
  run("INSERT INTO system_controls(system_id, control_id, param_values) VALUES (?, 'ac-1', '{\"ac-01_odp.01\":\"monthly\"}')", sid);
  const f = facts(sid);
  assert.equal(f.blankParams, 1);
  assert.ok((f.bslMissing as string[]).length > 100 && !(f.bslMissing as string[]).includes("AC-1"), "AC-1 is on the system; the rest of Class C's list isn't");
  assert.ok((f.mustUnanswered as number) > 50);
  const st = programStatus(sid, "fedramp", "2026-12-01")!;
  assert.ok(st.applies);
  assert.deepEqual(st.stages.map((s) => s.stage.id), ["profile", "marketplace", "package", "assessment", "apply", "decision"], "Program path: no agency stage");
  assert.equal(st.current!.stage.id, "profile", "the Program path asks to confirm only one type is sought");
  assert.throws(() => saveItem(viewer, sid, "fedramp", "pop", { attested: true }), /role/);
  saveItem(u, sid, "fedramp", "pop", { attested: true });
  assert.equal(programStatus(sid, "fedramp", "2026-12-01")!.current!.stage.id, "marketplace");
  assert.throws(() => saveItem(u, sid, "fedramp", "pml", { values: { requested: "last week" } }), /a date/);
  assert.throws(() => saveItem(u, sid, "fedramp", "cpo", { values: {} }), /checked from RAMP's records/);
  assert.throws(() => saveItem(u, sid, "fedramp", "nope", {}), /Unknown step/);
  const other = Number(run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256) VALUES (?, 'Elsewhere', 'e.pdf', 'e', 'application/pdf', 1, 'x')", system("TEST other accred")).lastInsertRowid);
  assert.throws(() => saveItem(u, sid, "fedramp", "fia", { values: { assessor: "A", assessor_id: "123456", completed: "2026-11-01", summary: String(other) } }), /this system's artifacts/);
  saveItem(u, sid, "fedramp", "pml", { values: { requested: "2026-01-05" } });
  const pml = programStatus(sid, "fedramp", "2026-12-01")!.stages.flatMap((s) => s.items).find((i) => i.item.id === "pml")!;
  assert.equal(pml.status, "done");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE system_id = ? AND action LIKE 'FedRAMP Certification: recorded%'", sid));
});

test("GovRAMP, TX-RAMP and ICD 503: apply once chosen or indicated; facts for roles, findings and interconnections", async () => {
  const { programStatus, saveItem, systemPrograms, facts } = await import("../../src/lib/accred.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const sid = system("TEST state programs"), u = user(), ao = user(); role(u, sid, "ISSM"); role(ao, sid, "AO"); role(ao, sid, "SCA");
  assert.deepEqual(systemPrograms(sid).map((x) => x.program.id), []);
  saveItem(u, sid, "govramp", "target", { values: { status: "Authorized", impact: "Moderate" } });
  saveItem(u, sid, "txramp", "scope", { values: { cloud: "Yes", out: "No", confidential: "Yes", agency: "TEST agency" } });
  assert.deepEqual(systemPrograms(sid).map((x) => x.program.id), ["govramp", "txramp"]);
  assert.ok(programStatus(sid, "govramp", "2026-12-01")!.stages.some((s) => s.stage.id === "sponsor"), "Authorized needs a sponsor");
  saveRegistration(u, sid, { ...EMPTY, classification: "Top Secret", networks: ["JWICS"], nss: true });
  assert.ok(systemPrograms(sid).some((x) => x.program.id === "icd503"));
  const f = facts(sid);
  assert.deepEqual([f.aoUsers, f.scaUsers].map((x) => (x as string[]).length), [1, 1]);
  const icd = programStatus(sid, "icd503", "2026-12-01")!;
  const it = (id: string) => icd.stages.flatMap((s) => s.items).find((i) => i.item.id === id)!;
  assert.match(it("assessor").check!.detail, /may not also be/);
  assert.match(it("ao").check!.detail, /written designation/);
  run("INSERT INTO interconnections(system_id, name, status) VALUES (?, 'TEST feed', 'Active')", sid);
  assert.match(programStatus(sid, "icd503", "2026-12-01")!.stages.flatMap((s) => s.items).find((i) => i.item.id === "isa")!.check!.detail, /TEST feed/);
  assert.throws(() => saveItem(u, sid, "govramp", "target", { values: { status: "Platinum" } }), /choose from the list/);
});

test("accreditation reminders and CSV export from recorded steps", async () => {
  const { saveItem, accredReminders } = await import("../../src/lib/accred.ts");
  const { csvExport } = await import("../../src/lib/exports.ts");
  const { getSystem } = await import("../../src/lib/systems.ts");
  const sid = system("TEST accred reminders"), u = user(); role(u, sid, "ISSM");
  saveItem(u, sid, "txramp", "scope", { values: { cloud: "Yes", out: "No", confidential: "Yes", agency: "TEST agency" } });
  saveItem(u, sid, "txramp", "level", { values: { impact: "Low", path: "DIR assessment" } });
  saveItem(u, sid, "txramp", "prov", { values: { granted: "2025-05-01" } });
  const rs = accredReminders(sid, "TEST", "2026-12-01");
  assert.equal(rs.length, 1);
  assert.equal(rs[0].kind, "Accreditation");
  assert.equal(rs[0].urgency, "Overdue");
  assert.match(rs[0].path, /accreditation\/txramp#provisional/);
  // Loops pass the active programs read once: the same reminders, and none (with no facts gathered) when no program is on.
  const { activePrograms, allPrograms } = await import("../../src/lib/accred.ts");
  assert.deepEqual(accredReminders(sid, "TEST", "2026-12-01", activePrograms()), rs);
  assert.deepEqual(allPrograms(sid, "2026-12-01", activePrograms()).map((x) => [x.program.id, x.applies]), allPrograms(sid, "2026-12-01").map((x) => [x.program.id, x.applies]));
  assert.deepEqual(accredReminders(sid, "TEST", "2026-12-01", []), []);
  assert.deepEqual(allPrograms(sid, "2026-12-01", []), []);
  const out = csvExport(getSystem(sid)!, "accreditation.csv")!;
  assert.match(out, /TX-RAMP certification \(Texas\)/);
  assert.ok(!/GovRAMP verification/.test(out), "only programs that apply");
});

test("step history: every save is in the audit log under the program and step, newest first", async () => {
  const { saveItem, stepHistory } = await import("../../src/lib/accred.ts");
  const sid = system("TEST accred history"), u = user(); role(u, sid, "ISSO");
  saveItem(u, sid, "govramp", "target", { values: { status: "Core" } });
  saveItem(u, sid, "govramp", "target", { values: { status: "Ready", impact: "Low" } });
  saveItem(u, sid, "jsig", "workforce", { attested: true });
  const h = stepHistory(sid, "govramp");
  assert.deepEqual(h.map((x) => x.values.status), ["Ready", "Core"]);
  assert.equal(h[0].title, "Target status and impact level chosen");
  const j = stepHistory(sid, "jsig");
  assert.equal(j.length, 1);
  assert.equal(j[0].attested, true);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE system_id = ? AND entity = 'accred_item' AND entity_id = 'jsig/workforce'", sid));
  assert.deepEqual(stepHistory(sid, "txramp"), []);
});

test("program sign-offs come from the system's approval workflows", async () => {
  const { facts, programStatus } = await import("../../src/lib/accred.ts");
  const sid = system("TEST accred signoffs");
  assert.deepEqual((facts(sid).signoffs as Record<string, string | null>).jsig_package, null);
  run("INSERT INTO workflows(system_id, kind, status) VALUES (?, 'jsig_package', 'In Review')", sid);
  const it = () => programStatus(sid, "jsig", "2026-12-01")!.stages.flatMap((s) => s.items).find((i) => i.item.id === "signoff")!;
  assert.equal(it().check!.detail, "In review.");
  run("INSERT INTO workflows(system_id, kind, status) VALUES (?, 'jsig_package', 'Approved')", sid);
  assert.equal(it().status, "done");
  assert.equal((facts(sid).signoffs as Record<string, string | null>).govramp_submit, null);
});

test("written appointments count only for current role holders and until they end", async () => {
  const { facts } = await import("../../src/lib/accred.ts");
  const sid = system("TEST accred appointments"), ao = user(), former = user(), sca = user();
  role(ao, sid, "AO"); role(sca, sid, "SCA");
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?, ?, 'AO', '2025-01-01')", sid, former.id);
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on, expires_on) VALUES (?, ?, 'SCA', '2024-01-01', '2025-01-01')", sid, sca.id);
  let f = facts(sid);
  assert.deepEqual(f.aoAppointed, [], "a former AO's letter doesn't count");
  assert.deepEqual(f.scaAppointed, [], "an expired appointment doesn't count");
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?, ?, 'AO', '2026-01-01')", sid, ao.id);
  f = facts(sid);
  assert.deepEqual(f.aoAppointed, [ao.display_name]);
  assert.deepEqual([f.aoIds, f.scaIds], [[ao.id], [sca.id]]);
});

test("modules: turning one off removes its program, sign-off and reminders, keeps its data, and guards its pages", async () => {
  const { setModules, enabledModules, requireModule, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const { allPrograms, programStatus, saveItem, accredReminders } = await import("../../src/lib/accred.ts");
  const sid = system("TEST modules"), u = user({ admin: true }); role(u, sid, "ISSM");
  saveItem(u, sid, "txramp", "scope", { values: { cloud: "Yes", out: "No", confidential: "Yes", agency: "TEST" } });
  saveItem(u, sid, "txramp", "level", { values: { impact: "Low", path: "DIR assessment" } });
  saveItem(u, sid, "txramp", "prov", { values: { granted: "2025-01-15" } });
  assert.equal(accredReminders(sid, "TEST", "2026-12-01").length, 1);
  const r = setModules(u, MODULE_IDS.filter((x) => x !== "txramp"));
  assert.deepEqual(r.turnedOff, ["TX-RAMP"]);
  assert.ok(!enabledModules().has("txramp"));
  assert.ok(!allPrograms(sid).some((p) => p.program.id === "txramp"));
  assert.equal(programStatus(sid, "txramp"), null);
  assert.equal(accredReminders(sid, "TEST", "2026-12-01").length, 0);
  assert.throws(() => requireModule("txramp"));
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Changed modules'"));
  setModules(u, [...MODULE_IDS]);
  assert.equal(programStatus(sid, "txramp")!.stages.flatMap((s) => s.items).find((i) => i.item.id === "prov")!.state.values.granted, "2025-01-15", "data kept");
  assert.doesNotThrow(() => requireModule("txramp"));
});

test("program role checks count only active accounts: a disabled AO, SCA or SO is not a holder", async () => {
  const { facts } = await import("../../src/lib/accred.ts");
  const sid = system("TEST disabled holders"), ao = user(), sca = user(), so = user();
  role(ao, sid, "AO"); role(sca, sid, "SCA"); role(so, sid, "SO");
  const counts = () => { const f = facts(sid); return [f.aoUsers, f.scaUsers, f.soUsers, f.aoIds, f.scaIds].map((x) => (x as unknown[]).length); };
  assert.deepEqual(counts(), [1, 1, 1, 1, 1]);
  run("UPDATE users SET active = 0 WHERE id IN (?, ?, ?)", ao.id, sca.id, so.id);
  assert.deepEqual(counts(), [0, 0, 0, 0, 0]);
});

test("an AO, SCA or system owner appointed for the system's organization unit counts as holding the role", async () => {
  const { facts } = await import("../../src/lib/accred.ts");
  const { unit, unitRole } = await import("./fixtures.ts");
  const top = unit("TEST accred command"), below = unit("TEST accred enclave", top);
  const sid = system("TEST accred unit roles", below);
  const ao = user(), sca = user(), so = user();
  unitRole(ao, top, "AO"); unitRole(sca, below, "SCA"); role(so, sid, "SO"); unitRole(so, top, "SO");
  run("INSERT INTO role_appointments(system_id, user_id, role, signed_on) VALUES (?, ?, 'AO', '2026-01-01')", sid, ao.id);
  const f = facts(sid);
  assert.deepEqual(f.aoUsers, [ao.display_name]);
  assert.deepEqual(f.scaUsers, [sca.display_name]);
  assert.deepEqual(f.soUsers, [so.display_name], "held directly and through the unit: listed once");
  assert.deepEqual(f.aoAppointed, [ao.display_name], "a written appointment for a unit-level AO counts");
});
