// Threat model worksheets against the database: who keeps them, entries and trees, DREAD filling ratings, and the risk register.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";
import type { EntryInput } from "../../src/lib/threat-model-core.ts";

const entry = (o: Partial<EntryInput> = {}): EntryInput => ({ element: "Web server", category: "S", threat: "Replayed session cookie", attack_id: "", likelihood: "", impact: "", mitigation: "", controls: "", status: "Open", parent_id: null, gate: "OR", ...o });

test("editors and the assessor keep threat models; entries go to the risk register once", async () => {
  const { saveModel, modelsFor, saveEntry, entriesFor, entryToRisk, setModelStatus, saveStages, modelById, deleteEntry, deleteModel } = await import("../../src/lib/threat-models.ts");
  const s = system("TEST threat models");
  const isso = user(), sca = user(), viewer = user();
  role(isso, s, "ISSO"); role(sca, s, "SCA"); role(viewer, s, "VIEW");
  await assert.rejects(saveModel(viewer, s, 0, { method: "stride", title: "No", scope: "" }), /system role/);
  await assert.rejects(saveModel(isso, s, 0, { method: "fishbone", title: "No", scope: "" }), /Choose a method/);
  const mid = await saveModel(isso, s, 0, { method: "stride", title: "Web tier", scope: "Public site" });

  await assert.rejects(saveEntry(isso, mid, 0, entry({ attack_id: "T9999" }), null), /not an ATT&CK Enterprise technique/);
  await assert.rejects(saveEntry(isso, mid, 0, entry(), { damage: "5", reproducibility: "" }), /Score each DREAD factor/);
  const e1 = await saveEntry(sca, mid, 0, entry({ attack_id: "T1539", likelihood: "Low" }), { damage: "8", reproducibility: "6", exploitability: "7", affected: "9", discoverability: "5" });
  const [row] = await entriesFor(mid);
  assert.deepEqual([row.likelihood, row.impact, JSON.parse(row.dread).damage], ["Low", "Very High", 8], "the typed likelihood stays; the empty impact comes from DREAD");
  await assert.rejects(saveModel(isso, s, mid, { method: "linddun", title: "Web tier", scope: "" }), /can't change once the model has entries/);

  const unrated = await saveEntry(isso, mid, 0, entry({ likelihood: "", impact: "" }), null);
  await assert.rejects(entryToRisk(isso, unrated), /Rate the entry/);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM risk_assessments WHERE system_id = ?", s)!.n, 0, "nothing added");
  await deleteEntry(isso, unrated);
  const rid = await entryToRisk(isso, e1);
  const risk = get<{ system_id: number; title: string; threat: string; likelihood: string; impact: string; risk: string; notes: string }>("SELECT system_id, title, threat, likelihood, impact, risk, notes FROM risk_assessments WHERE id = ?", rid)!;
  assert.deepEqual({ ...risk }, { system_id: s, title: "Spoofing: Web server (STRIDE)", threat: "Replayed session cookie\nATT&CK T1539", likelihood: "Low", impact: "Very High", risk: risk.risk, notes: 'From the threat model "Web tier".' });
  await assert.rejects(entryToRisk(isso, e1), /already in the risk register/);
  assert.equal((await entriesFor(mid))[0].risk_title, risk.title);

  await setModelStatus(sca, mid, "Reviewed");
  assert.equal((await modelById(mid))!.status, "Reviewed");
  await saveStages(isso, mid, { "1": "ignored: STRIDE has no stages" });
  assert.equal((await modelById(mid))!.stage_notes, "{}");
  const [m] = await modelsFor(s);
  assert.deepEqual([m.entries, m.open], [1, 1]);

  await deleteEntry(isso, e1);
  assert.equal((await entriesFor(mid)).length, 0);
  assert.ok(get("SELECT 1 AS x FROM risk_assessments WHERE id = ?", rid), "the risk stays");
  await deleteModel(isso, mid);
  assert.equal((await modelsFor(s)).length, 0);
  const actions = all<{ action: string; details: string | null }>("SELECT action, details FROM audit_log WHERE system_id = ? AND entity IN ('threat_model', 'threat_entry') ORDER BY id", s);
  assert.ok(actions.length >= 6);
  assert.ok(!actions.some((a) => (a.details ?? "").includes("Replayed")), "no threat text in the audit log");
});

test("attack trees nest within one model, without loops; PASTA keeps its stage notes", async () => {
  const { saveModel, saveEntry, entriesFor, deleteEntry, saveStages, modelById } = await import("../../src/lib/threat-models.ts");
  const s = system("TEST attack tree");
  const issm = user(); role(issm, s, "ISSM");
  const tree = await saveModel(issm, s, 0, { method: "attack-tree", title: "Steal grant data", scope: "" });
  const goal = await saveEntry(issm, tree, 0, entry({ category: "goal", threat: "Read applicants' bank details", element: "" }), null);
  const a = await saveEntry(issm, tree, 0, entry({ category: "step", threat: "Phish an officer", parent_id: goal, likelihood: "High" }), null);
  const b = await saveEntry(issm, tree, 0, entry({ category: "step", threat: "Bypass MFA", parent_id: a, likelihood: "Low", gate: "AND" }), null);
  await assert.rejects(saveEntry(issm, tree, a, entry({ category: "step", threat: "Phish an officer", parent_id: b }), null), /sits under this entry/);
  await assert.rejects(saveEntry(issm, tree, a, entry({ category: "step", threat: "x", parent_id: a }), null), /own parent/);
  const other = await saveModel(issm, s, 0, { method: "attack-tree", title: "Other", scope: "" });
  await assert.rejects(saveEntry(issm, other, 0, entry({ category: "step", threat: "x", parent_id: goal }), null), /entry of this model/);
  await deleteEntry(issm, a);
  assert.equal((await entriesFor(tree)).find((e) => e.id === b)!.parent_id, goal, "children move up to the deleted entry's parent");

  const pasta = await saveModel(issm, s, 0, { method: "pasta", title: "Release 3", scope: "" });
  await saveStages(issm, pasta, { "1": " Keep grants flowing ", "7": "Residual: moderate", "9": "not a stage" });
  assert.deepEqual(JSON.parse((await modelById(pasta))!.stage_notes), { "1": "Keep grants flowing", "7": "Residual: moderate" });
});
