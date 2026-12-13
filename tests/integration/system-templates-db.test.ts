// System templates against the database: who saves and applies them, what is written, what is refused, and the copy mark.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

for (const [i, n] of [1, 2, 3, 4].entries())
  run("INSERT INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES (?, 'rev5', 'zt', ?, 'TEST control', ?, '[]') ON CONFLICT DO NOTHING", `zt-${n}`, `ZT-${n}`, `zt-tpl-${i}`);
const sc = (s: number, c: string, o: Record<string, string | number | null> = {}) => {
  run("INSERT INTO system_controls(system_id, control_id) VALUES (?, ?)", s, c);
  for (const [k, v] of Object.entries(o)) run(`UPDATE system_controls SET ${k} = ? WHERE system_id = ? AND control_id = ?`, v, s, c);
};
const classify = (s: number, c: string) => run("INSERT INTO registrations(system_id, classification) VALUES (?, ?) ON CONFLICT(system_id) DO UPDATE SET classification = excluded.classification", s, c);

test("an ISSM saves a template, an editor applies it to an empty system, and copies are marked for review", async () => {
  const { saveTemplate, applyTemplate, previewApply, updateTemplate, deleteTemplate, listTemplates } = await import("../../src/lib/system-templates.ts");
  const { sourceNamer, copiedSource } = await import("../../src/lib/statement-copy.ts");
  const ccp = system("TEST tpl provider"); run("UPDATE systems SET is_ccp = 1 WHERE id = ?", ccp);
  sc(ccp, "zt-3", { offered_as_common: 1 });
  const src = system("TEST tpl source"); run("UPDATE systems SET baseline = 'moderate', include_privacy = 1 WHERE id = ?", src);
  sc(src, "zt-1", { impl_statement: "The ISSO reviews accounts monthly.", responsible_role: "ISSO", param_values: JSON.stringify({ p: "monthly" }), impl_status: "Implemented", assess_status: "Satisfied" });
  sc(src, "zt-2", { included: 0, tailoring_justification: "Not used." });
  sc(src, "zt-3", { control_type: "Common", inherited_from: ccp });
  sc(src, "zt-4", { control_type: "Common", inherited_from: ccp, origin: "added" });
  const issm = user(), isso = user(), admin = user({ admin: true }), viewer = user();
  role(issm, src, "ISSM"); role(isso, src, "ISSO");

  await assert.rejects(saveTemplate(isso, src, { name: "No", description: "", statements: true, params: true }), /administrator or the system's ISSM/);
  const tid = await saveTemplate(issm, src, { name: "TEST Moderate app", description: "For apps.", statements: true, params: true });
  await assert.rejects(saveTemplate(admin, src, { name: "test moderate APP", description: "", statements: false, params: false }), /already exists/);
  const empty = system("TEST tpl empty");
  await assert.rejects(saveTemplate(admin, empty, { name: "Empty", description: "", statements: false, params: false }), /no controls selected/);

  // Changes at the source after saving do not change the template.
  run("UPDATE system_controls SET impl_statement = 'Changed later.' WHERE system_id = ? AND control_id = 'zt-1'", src);

  const to = system("TEST tpl target"); role(isso, to, "ISSO");
  const p = (await previewApply(to, tid))!;
  assert.equal(p.problem, null);
  assert.deepEqual(p.plan!.providerDropped, ["zt-4"], "the provider does not offer ZT-4");
  const msg = await applyTemplate(isso, to, tid);
  assert.match(msg, /^Applied the template TEST Moderate app: 4 controls, 1 statement to review\./);
  const rows = all<Record<string, string | number | null>>("SELECT control_id, origin, included, tailoring_justification, control_type, inherited_from, impl_statement, responsible_role, param_values, impl_status, assess_status, copied_from FROM system_controls WHERE system_id = ? ORDER BY control_id", to);
  assert.deepEqual({ ...rows[0] }, { control_id: "zt-1", origin: "baseline", included: 1, tailoring_justification: "", control_type: "System-Specific", inherited_from: null, impl_statement: "The ISSO reviews accounts monthly.", responsible_role: "ISSO", param_values: '{"p":"monthly"}', impl_status: "Planned", assess_status: "Not Assessed", copied_from: `template:${tid}` });
  assert.deepEqual([rows[1].included, rows[1].tailoring_justification], [0, "Not used."]);
  assert.deepEqual([rows[2].inherited_from, rows[3].inherited_from, rows[3].control_type, rows[3].origin], [ccp, null, "Common", "added"]);
  assert.deepEqual({ ...get<object>("SELECT baseline, include_privacy FROM systems WHERE id = ?", to) }, { baseline: "moderate", include_privacy: 1 });
  assert.match(await previewApply(to, tid).then((x) => x!.problem!), /already has controls/);
  await assert.rejects(applyTemplate(isso, to, tid), /already has controls/);

  assert.equal((await sourceNamer(viewer))(`template:${tid}`), "template TEST Moderate app");
  assert.deepEqual(await copiedSource(viewer, `template:${tid}`, "zt-1"), { name: "the template TEST Moderate app", href: `/organization/templates#t-${tid}` });

  const actions = all<{ action: string; details: string }>("SELECT action, details FROM audit_log WHERE entity = 'system_template' ORDER BY id").map((a) => a.action);
  assert.deepEqual(actions, ["Saved system template", "Applied system template"]);
  assert.ok(!all<{ details: string }>("SELECT details FROM audit_log WHERE entity = 'system_template'").some((a) => a.details.includes("monthly")), "no wording in the audit log");

  await assert.rejects(updateTemplate(isso, tid, "Renamed", ""), /administrator or the person who saved/);
  await updateTemplate(issm, tid, "TEST Renamed", "New text.");
  assert.equal((await listTemplates("rev5")).find((t) => t.id === tid)!.name, "TEST Renamed");
  await assert.rejects(deleteTemplate(viewer, tid), /administrator or the person who saved/);
  assert.equal(await deleteTemplate(admin, tid), "TEST Renamed");
  assert.equal((await sourceNamer(viewer))(`template:${tid}`), "a deleted template");
  assert.equal(get("SELECT copied_from FROM system_controls WHERE system_id = ? AND control_id = 'zt-1'", to)!.copied_from, `template:${tid}`, "systems that started from it are not changed");
});

test("a template is refused for another revision, and its statements for a lower classification", async () => {
  const { saveTemplate, previewApply, applyTemplate } = await import("../../src/lib/system-templates.ts");
  const admin = user({ admin: true });
  const src = system("TEST tpl secret"); classify(src, "Secret");
  sc(src, "zt-1", { impl_statement: "Wording from the secret system." });
  const withText = await saveTemplate(admin, src, { name: "TEST secret text", description: "", statements: true, params: false });
  const bare = await saveTemplate(admin, src, { name: "TEST secret bare", description: "", statements: false, params: false });
  const low = system("TEST tpl low");
  assert.match((await previewApply(low, withText))!.problem!, /not copied from a higher classification/);
  await assert.rejects(applyTemplate(admin, low, withText), /higher classification/);
  assert.equal((await previewApply(low, bare))!.problem, null, "a selection alone carries no wording");
  const r4 = system("TEST tpl rev4"); run("UPDATE systems SET control_rev = 'rev4' WHERE id = ?", r4);
  assert.match((await previewApply(r4, bare))!.problem!, /Rev\. 5 system and this system uses Rev\. 4/);
  assert.equal(await previewApply(low, 987654), null);
});

test("a template redacted in a spillage cleanup can no longer be applied", async () => {
  const { saveTemplate, previewApply } = await import("../../src/lib/system-templates.ts");
  const admin = user({ admin: true });
  const src = system("TEST tpl spill"); sc(src, "zt-2");
  const tid = await saveTemplate(admin, src, { name: "TEST spill", description: "", statements: true, params: true });
  run("UPDATE system_templates SET data = '{\"removed\":\"spillage cleanup\"}' WHERE id = ?", tid);
  assert.match((await previewApply(system("TEST tpl after spill"), tid))!.problem!, /can no longer be read/);
});
