// Reusing implementation statements against the database: who may copy from where, what is written and what is left
// alone, the review mark and what clears it, the organization's standard statements, and what a control page offers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

type Row = { impl_statement: string; responsible_role: string; param_values: string; impl_status: string; control_type: string; copied_from: string | null; copied_at: string | null; updated_at: string };
const row = (s: number, c: string) => get<Row>("SELECT * FROM system_controls WHERE system_id = ? AND control_id = ?", s, c)!;
const audits = (s: number) => all<{ details: string }>("SELECT details FROM audit_log WHERE system_id = ? AND action = 'Copied implementation statements' ORDER BY id", s).map((a) => JSON.parse(a.details));
const classify = (s: number, c: string) => run("INSERT INTO registrations(system_id, classification) VALUES (?, ?) ON CONFLICT(system_id) DO UPDATE SET classification = excluded.classification", s, c);

// A synthetic family in both revisions, so the bundled catalog (loaded or not) does not matter.
const P2 = JSON.stringify([{ id: "zy-02_odp.01", label: "frequency" }, { id: "zy-02_odp.02", label: "roles" }]);
for (const [i, n] of [1, 2, 3, 4, 5, 6].entries()) {
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES (?, 'rev5', 'zy', ?, 'TEST control', ?, ?)", `zy-${n}`, `ZY-${n}`, `zy-copy-${i}`, n === 2 ? P2 : "[]");
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES (?, 'rev4', 'zy', ?, 'TEST control', ?, ?)", `r4_zy-${n}`, `ZY-${n}`, `zy-copy-${i}`, n === 2 ? JSON.stringify([{ id: "zy-2_prm_1" }]) : "[]");
}
const controls = (s: number, rev: "rev5" | "rev4", set: Record<number, string | [string, Record<string, string | number>]> = {}, ns = [1, 2, 3, 4, 5, 6]) => {
  if (rev === "rev4") run("UPDATE systems SET control_rev = 'rev4' WHERE id = ?", s);
  for (const n of ns) {
    const v = set[n], text = Array.isArray(v) ? v[0] : v ?? "", extra = Array.isArray(v) ? v[1] : {};
    run("INSERT INTO system_controls(system_id, control_id, impl_statement, updated_at) VALUES (?, ?, ?, '2026-01-01 00:00:00')", s, rev === "rev4" ? `r4_zy-${n}` : `zy-${n}`, text);
    for (const [k, val] of Object.entries(extra)) run(`UPDATE system_controls SET ${k} = ? WHERE system_id = ? AND control_id = ?`, val, s, rev === "rev4" ? `r4_zy-${n}` : `zy-${n}`);
  }
};

test("statements are copied only by an editor of the receiving system, from a source they can open", async () => {
  const { copyStatements, copyPreview, pickValue } = await import("../../src/lib/statement-copy.ts");
  const to = system("TEST copy to"), from = system("TEST copy from"), hidden = system("TEST copy hidden");
  controls(to, "rev5"); controls(from, "rev5", { 1: "From one." }); controls(hidden, "rev5", { 1: "Hidden one." });
  const isso = user(), reader = user(), outsider = user(), assessor = user();
  role(isso, to, "ISSO"); role(isso, from, "AO"); role(reader, to, "AO"); role(reader, from, "ISSO"); role(outsider, to, "ISSO");
  run("UPDATE users SET external_org = 'TEST C3PAO LLC' WHERE id = ?", assessor.id);
  const pv = copyPreview(isso, to, { kind: "system", id: from });
  assert.equal(pv.problem, null);
  const pick = [pickValue(pv.problem === null ? pv.rows.find((r) => r.control_id === "zy-1")! : { control_id: "zy-1", key: "" })];
  const opts = { role: true, params: true };

  // A role that only reads the receiving system; an editor elsewhere; an external assessor.
  assert.throws(() => copyStatements(reader, to, { kind: "system", id: from }, pick, [], opts), /You need one of these roles/);
  assert.throws(() => copyStatements({ ...assessor, external_org: "TEST C3PAO LLC" }, to, { kind: "system", id: from }, pick, [], opts), /You need one of these roles/);
  // A source the editor cannot open, one that does not exist, and the system itself all get the same answer.
  for (const id of [hidden, 987654, to]) {
    assert.throws(() => copyStatements(isso, to, { kind: "system", id }, pick, [], opts), /^Error: Choose a system you can open, other than this one, to copy from\.$/, String(id));
    assert.equal(copyPreview(isso, to, { kind: "system", id }).problem, "Choose a system you can open, other than this one, to copy from.");
  }
  assert.throws(() => copyStatements(outsider, to, { kind: "system", id: from }, pick, [], opts), /Choose a system you can open/);
  // Nothing ticked.
  assert.throws(() => copyStatements(isso, to, { kind: "system", id: from }, [], [], opts), /Tick the controls to copy first/);
  assert.equal(row(to, "zy-1").impl_statement, "");
  assert.equal(audits(to).length, 0);
  // Reading the source is enough: the editor of the receiving system holds only a reading role there.
  assert.equal(copyStatements(isso, to, { kind: "system", id: from }, pick, [], opts).plan.apply.length, 1);
  assert.equal(row(to, "zy-1").impl_statement, "From one.");
  assert.equal(row(from, "zy-1").copied_from, null, "the source is not touched");
});

test("a copy fills, replaces only where ticked for it, brings the role and parameter values, and marks each copy", async () => {
  const { copyStatements, copyPreview, copyMessage, pickValue, copiedWaiting } = await import("../../src/lib/statement-copy.ts");
  const to = system("TEST copy target"), from = system("TEST copy source"), other = system("TEST copy bystander");
  controls(from, "rev5", {
    1: ["Source one.", { responsible_role: "System administrator" }],
    2: ["Source two.", { responsible_role: "ISSO", param_values: JSON.stringify({ "zy-02_odp.01": "30 days", "zy-02_odp.02": "ISSM", stale: "x" }) }],
    3: "Source three.", 4: "Shared wording.\n", 5: "Source five.", 6: "",
  });
  controls(to, "rev5", { 2: ["", { param_values: JSON.stringify({ "zy-02_odp.01": "ours" }), impl_status: "Implemented" }], 3: ["Ours three.", { responsible_role: "Owner" }], 4: "Shared wording.", 5: ["", { included: 0 }] });
  controls(other, "rev5", { 1: "Bystander." });
  const isso = user(); role(isso, to, "ISSO"); role(isso, from, "ISSO");
  const src = { kind: "system" as const, id: from };
  const pv = copyPreview(isso, to, src);
  assert.ok(pv.problem === null);
  assert.deepEqual(pv.rows.map((r) => [r.label, r.action]), [["ZY-1", "fill"], ["ZY-2", "fill"], ["ZY-3", "replace"], ["ZY-4", "same"], ["ZY-5", "out"], ["ZY-6", "none"]]);
  // One family at a time, for a long baseline.
  const zy = copyPreview(isso, to, src, "zy"), none = copyPreview(isso, to, src, "ac");
  assert.ok(zy.problem === null && none.problem === null);
  assert.deepEqual([zy.rows.length, none.rows.length], [6, 0]);
  const pick = (id: string) => pickValue(pv.rows.find((r) => r.control_id === id)!);

  // Everything ticked to fill, nothing ticked to replace: the system's own statement stays.
  const r = copyStatements(isso, to, src, ["zy-1", "zy-2", "zy-3", "zy-4", "zy-5", "zy-6"].map(pick), [], { role: true, params: true });
  assert.equal(copyMessage(r.plan, r.name), "2 statements copied from TEST copy source and marked for review. 4 skipped: ZY-3 (this system has its own statement); ZY-4 (already the same); ZY-5 (tailored out of this system); ZY-6 (no statement in the source).");
  const one = row(to, "zy-1"), two = row(to, "zy-2");
  assert.deepEqual([one.impl_statement, one.responsible_role, one.copied_from], ["Source one.", "System administrator", `system:${from}`]);
  assert.match(one.copied_at!, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.notEqual(one.updated_at, "2026-01-01 00:00:00", "a changed control is stamped, so an open single-control form sees it changed");
  assert.deepEqual([two.impl_statement, two.responsible_role, JSON.parse(two.param_values)], ["Source two.", "ISSO", { "zy-02_odp.01": "ours", "zy-02_odp.02": "ISSM" }], "a value this system set stays; a blank one fills; a stray key is not brought");
  assert.equal(two.impl_status, "Implemented", "status is never copied");
  assert.deepEqual([row(to, "zy-3").impl_statement, row(to, "zy-3").copied_from, row(to, "zy-3").updated_at], ["Ours three.", null, "2026-01-01 00:00:00"]);
  assert.deepEqual([row(to, "zy-4").copied_from, row(to, "zy-5").impl_statement, row(other, "zy-1").impl_statement], [null, "", "Bystander."]);
  assert.deepEqual(copiedWaiting(to), ["ZY-1", "ZY-2"]);
  assert.deepEqual(audits(to), [{ from: `system:${from}`, source: "TEST copy source", controls: ["ZY-1", "ZY-2"], replaced: [], skipped: 4, with_role: 2, with_parameters: 1 }]);

  // Ticked for replacement: replaced, and marked. The role the system names stays.
  const again = copyPreview(isso, to, src);
  assert.ok(again.problem === null);
  const r2 = copyStatements(isso, to, src, [], [pickValue(again.rows.find((x) => x.control_id === "zy-3")!)], { role: true, params: true });
  assert.equal(copyMessage(r2.plan, r2.name), "1 statement copied from TEST copy source and marked for review (1 replaced this system's own).");
  assert.deepEqual([row(to, "zy-3").impl_statement, row(to, "zy-3").responsible_role, row(to, "zy-3").copied_from], ["Source three.", "Owner", `system:${from}`]);
  assert.deepEqual(audits(to)[1].replaced, ["ZY-3"]);

  // Without the extras, only the statement travels.
  run("UPDATE system_controls SET impl_statement = '', responsible_role = '', param_values = '{}', copied_from = NULL, copied_at = NULL WHERE system_id = ? AND control_id = 'zy-2'", to);
  const bare = copyPreview(isso, to, src);
  assert.ok(bare.problem === null);
  copyStatements(isso, to, src, [pickValue(bare.rows.find((x) => x.control_id === "zy-2")!)], [], { role: false, params: false });
  assert.deepEqual([row(to, "zy-2").impl_statement, row(to, "zy-2").responsible_role, row(to, "zy-2").param_values], ["Source two.", "", "{}"]);

  // A copy that changes nothing writes nothing and adds no audit entry.
  const n = audits(to).length;
  const same = copyStatements(isso, to, src, [pick("zy-4")], [], { role: true, params: true });
  assert.deepEqual([same.plan.apply.length, audits(to).length], [0, n]);
});

test("a control whose statement changed after the preview is left alone", async () => {
  const { copyStatements, copyPreview, pickValue } = await import("../../src/lib/statement-copy.ts");
  const to = system("TEST stale to"), from = system("TEST stale from");
  controls(from, "rev5", { 1: "One.", 2: "Two.", 3: "Three.", 4: "Four." }); controls(to, "rev5", { 2: "Ours two.", 4: "Ours four." });
  const isso = user(); role(isso, to, "ISSO"); role(isso, from, "ISSO");
  const src = { kind: "system" as const, id: from }, pv = copyPreview(isso, to, src);
  assert.ok(pv.problem === null);
  const pick = (id: string) => pickValue(pv.rows.find((r) => r.control_id === id)!);
  // Meanwhile: someone types a statement here for 1, edits ours for 2, and the source rewords 3.
  run("UPDATE system_controls SET impl_statement = 'Typed meanwhile.' WHERE system_id = ? AND control_id = 'zy-1'", to);
  run("UPDATE system_controls SET impl_statement = 'Ours two, edited.' WHERE system_id = ? AND control_id = 'zy-2'", to);
  run("UPDATE system_controls SET impl_statement = 'Three, reworded.' WHERE system_id = ? AND control_id = 'zy-3'", from);
  const r = copyStatements(isso, to, src, [pick("zy-1"), pick("zy-3")], [pick("zy-2"), pick("zy-4")], { role: true, params: true });
  assert.deepEqual(r.plan.skipped, [{ label: "ZY-1", reason: "changed since the preview was made" }, { label: "ZY-3", reason: "changed since the preview was made" }, { label: "ZY-2", reason: "changed since the preview was made" }]);
  assert.deepEqual(r.plan.apply.map((a) => a.label), ["ZY-4"]);
  assert.deepEqual(["zy-1", "zy-2", "zy-3", "zy-4"].map((c) => row(to, c).impl_statement), ["Typed meanwhile.", "Ours two, edited.", "", "Four."]);
  // A made-up fingerprint, or none, copies nothing.
  const forged = copyStatements(isso, to, src, ["zy-3:0000000000000000", "zy-3", "zy-9:abc"], [], { role: true, params: true });
  assert.equal(forged.plan.apply.length, 0);
  assert.equal(row(to, "zy-3").impl_statement, "");
});

test("statements are not copied down in classification", async () => {
  const { copyStatements, copyPreview, copySources, statementOffers, pickValue } = await import("../../src/lib/statement-copy.ts");
  const to = system("TEST class to"), high = system("TEST class high"), level = system("TEST class level"), low = system("TEST class low");
  controls(to, "rev5"); controls(high, "rev5", { 1: "High one." }); controls(level, "rev5", { 1: "Level one." }); controls(low, "rev5", { 1: "Low one." });
  const isso = user(); for (const s of [to, high, level, low]) role(isso, s, "ISSO");
  classify(to, "CUI"); classify(high, "Secret"); classify(level, "CUI"); classify(low, "Unclassified");
  const refused = /^Error: TEST class high is registered as Secret and this system as CUI\. Statements are not copied from a higher classification to a lower one\.$/;
  assert.match(String(copyPreview(isso, to, { kind: "system", id: high }).problem), /registered as Secret and this system as CUI/);
  assert.throws(() => copyStatements(isso, to, { kind: "system", id: high }, ["zy-1:0000000000000000"], [], { role: true, params: true }), refused);
  assert.equal(row(to, "zy-1").impl_statement, "");
  // The list of sources names the system and why it is not offered; the control page leaves its statement out.
  const s = copySources(isso, to);
  assert.equal(s.classification, "CUI");
  assert.deepEqual(s.systems.map((x) => [x.name, x.n, !!x.problem]), [["TEST class high", 1, true], ["TEST class level", 1, false], ["TEST class low", 1, false]]);
  assert.deepEqual(statementOffers(isso, to, "zy-1").groups.map((g) => g.systems.map((x) => x.name)).flat().sort(), ["TEST class level", "TEST class low"]);
  // The same level and a lower one are fine.
  for (const id of [level, low]) assert.equal(copyPreview(isso, to, { kind: "system", id }).problem, null);
  // A receiving system with no classification recorded counts as the lowest, and is told how to fix that.
  run("DELETE FROM registrations WHERE system_id = ?", to);
  assert.match(String(copyPreview(isso, to, { kind: "system", id: level }).problem), /this system has no classification recorded.*record its classification in the registration profile first\.$/);
  assert.equal(copyPreview(isso, to, { kind: "system", id: low }).problem, null);
  const pv = copyPreview(isso, to, { kind: "system", id: low });
  assert.ok(pv.problem === null);
  assert.equal(copyStatements(isso, to, { kind: "system", id: low }, [pickValue(pv.rows[0])], [], { role: true, params: true }).plan.apply.length, 1);
});

test("the review mark stays until the statement changes or someone marks it reviewed", async () => {
  const { copyStatements, copyPreview, pickValue, copiedWaiting, sourceNamer, copiedSource } = await import("../../src/lib/statement-copy.ts");
  const { bulkUpdate, bulkMessage } = await import("../../src/lib/control-bulk.ts");
  const { facts } = await import("../../src/lib/readiness.ts");
  const to = system("TEST mark to"), from = system("TEST mark from");
  controls(from, "rev5", { 1: "One.", 2: "Two.", 3: "Three.", 4: "Four.", 5: "Five." }); controls(to, "rev5", { 6: "Our own six." });
  const isso = user(), stranger = user(), admin = user({ admin: true });
  role(isso, to, "ISSO"); role(isso, from, "ISSO"); role(stranger, to, "AO");
  const src = { kind: "system" as const, id: from };
  const copyAll = () => { const pv = copyPreview(isso, to, src); assert.ok(pv.problem === null); return copyStatements(isso, to, src, pv.rows.filter((r) => r.action === "fill").map(pickValue), pv.rows.filter((r) => r.action === "replace").map(pickValue), { role: true, params: true }); };
  copyAll();
  assert.deepEqual(copiedWaiting(to), ["ZY-1", "ZY-2", "ZY-3", "ZY-4", "ZY-5"]);
  assert.deepEqual(facts(to).statementsCopied, ["ZY-1", "ZY-2", "ZY-3", "ZY-4", "ZY-5"], "readiness lists them");

  // Any path that changes the text ends the copy: the mark goes with it.
  run("UPDATE system_controls SET impl_statement = 'One, fitted to this system.' WHERE system_id = ? AND control_id = 'zy-1'", to);
  assert.deepEqual([row(to, "zy-1").copied_from, row(to, "zy-1").copied_at], [null, null]);
  // Writing the same text back (an import with no statement for the control) or changing another field does not.
  run("UPDATE system_controls SET impl_statement = CASE WHEN ? <> '' THEN ? ELSE impl_statement END, impl_status = 'Implemented' WHERE system_id = ? AND control_id = 'zy-2'", "", "", to);
  run("UPDATE system_controls SET responsible_role = 'ISSO' WHERE system_id = ? AND control_id = 'zy-2'", to);
  assert.equal(row(to, "zy-2").copied_from, `system:${from}`);
  // A statement nobody copied is not touched by the trigger.
  run("UPDATE system_controls SET impl_statement = 'Our own six, edited.' WHERE system_id = ? AND control_id = 'zy-6'", to);
  assert.equal(row(to, "zy-6").copied_from, null);

  // Marked reviewed in bulk: only the controls that carry a mark; a reader may not.
  assert.throws(() => bulkUpdate(stranger, to, ["zy-2"], { reviewed: true }), /You need one of these roles/);
  const b = bulkUpdate(isso, to, ["zy-2", "zy-3", "zy-6"], { reviewed: true });
  assert.equal(bulkMessage(b), "2 controls updated. 1 skipped: ZY-6 (no copied statement waiting for review).");
  assert.deepEqual(["zy-2", "zy-3"].map((c) => [row(to, c).copied_from, row(to, c).copied_at, row(to, c).impl_statement]), [[null, null, "Two."], [null, null, "Three."]]);
  assert.deepEqual(copiedWaiting(to), ["ZY-4", "ZY-5"]);
  const audit = all<{ details: string }>("SELECT details FROM audit_log WHERE system_id = ? AND action = 'Updated controls in bulk'", to).map((a) => JSON.parse(a.details));
  assert.deepEqual(audit, [{ change: { reviewed: true }, controls: ["ZY-2", "ZY-3"], skipped: 1 }]);

  // Copying again over a marked copy marks it again, even within the same second.
  run("UPDATE system_controls SET impl_statement = 'Four, reworded at the source.' WHERE system_id = ? AND control_id = 'zy-4'", from);
  copyAll();
  assert.deepEqual([row(to, "zy-4").impl_statement, row(to, "zy-4").copied_from], ["Four, reworded at the source.", `system:${from}`]);

  // Who is told the source's name: someone who can open it. Anyone else reads "another system".
  assert.equal((await sourceNamer(isso))(`system:${from}`), "TEST mark from");
  assert.equal((await sourceNamer(admin))(`system:${from}`), "TEST mark from");
  assert.equal((await sourceNamer(stranger))(`system:${from}`), "another system");
  assert.equal((await sourceNamer(admin))("system:987654"), "another system", "a source that no longer exists");
  assert.equal((await sourceNamer(stranger))("org"), "the organization's standard statements");
  assert.equal((await sourceNamer(isso))(null), "");
  assert.deepEqual(await copiedSource(isso, `system:${from}`, "zy-4"), { name: "TEST mark from", href: `/systems/${from}/controls/zy-4` });
  assert.deepEqual(await copiedSource(stranger, `system:${from}`, "zy-4"), { name: "another system", href: null });
  assert.equal(await copiedSource(isso, null, "zy-4"), null);
});

test("the organization's standard statements: administrators write them, everyone copies them, across revisions too", async () => {
  const { saveOrgStatement, orgStatement, orgStatements, orgStatementCounts, copyStatements, copyPreview, copySources, pickValue, copiedSource, STATEMENT_MAX } = await import("../../src/lib/statement-copy.ts");
  const five = system("TEST org rev5"), four = system("TEST org rev4");
  controls(five, "rev5"); controls(four, "rev4");
  const admin = user({ admin: true }), isso = user(); role(isso, five, "ISSO"); role(isso, four, "ISSO");
  const orgAudits = () => all<{ action: string; entity_id: string }>("SELECT action, entity_id FROM audit_log WHERE entity = 'org_statement' ORDER BY id").map((a) => `${a.action}: ${a.entity_id}`);

  assert.throws(() => saveOrgStatement(isso, "zy-1", "Not allowed.", ""), /Only an administrator/);
  assert.throws(() => saveOrgStatement(admin, "zy-99", "No such control.", ""), /not in the catalog/);
  assert.throws(() => saveOrgStatement(admin, "zy-1", "x".repeat(STATEMENT_MAX + 1), ""), /Statement: keep it to/);
  assert.equal(saveOrgStatement(admin, "zy-1", "", ""), "unchanged", "nothing to remove");
  assert.equal(orgStatement("zy-1"), undefined);
  assert.equal(saveOrgStatement(admin, "zy-1", "  Standard one.  ", " Policy 1 "), "saved");
  assert.equal(saveOrgStatement(admin, "zy-1", "Standard one.", "Policy 1"), "unchanged");
  assert.equal(saveOrgStatement(admin, "zy-3", "Standard three, Rev. 5.", ""), "saved");
  assert.equal(saveOrgStatement(admin, "r4_zy-3", "Standard three, Rev. 4.", ""), "saved");
  assert.equal(saveOrgStatement(admin, "r4_zy-4", "Standard four, Rev. 4 only.", ""), "saved");
  const o = orgStatement("zy-1")!;
  assert.deepEqual([o.statement, o.note, o.updated_by], ["Standard one.", "Policy 1", admin.display_name]);
  assert.deepEqual(orgStatements("rev5").map((x) => x.label), ["ZY-1", "ZY-3"]);
  assert.deepEqual([orgStatementCounts().get("rev5"), orgStatementCounts().get("rev4")], [2, 2]);
  assert.equal(copySources(isso, five).org, 3, "three of the system's controls have a standard statement in one revision or the other");

  // Each system takes its own revision's statement where there is one, and the other revision's (flagged) where not.
  const src = { kind: "org" as const };
  const p5 = copyPreview(isso, five, src), p4 = copyPreview(isso, four, src);
  assert.ok(p5.problem === null && p4.problem === null);
  assert.deepEqual(p5.rows.filter((r) => r.action === "fill").map((r) => [r.label, r.from, r.caution]), [["ZY-1", "Standard one.", ""], ["ZY-3", "Standard three, Rev. 5.", ""], ["ZY-4", "Standard four, Rev. 4 only.", "Written for the SP 800-53 Rev. 4 control"]]);
  assert.deepEqual(p4.rows.filter((r) => r.action === "fill").map((r) => [r.label, r.from, r.caution]), [["ZY-1", "Standard one.", "Written for the SP 800-53 Rev. 5 control"], ["ZY-3", "Standard three, Rev. 4.", ""], ["ZY-4", "Standard four, Rev. 4 only.", ""]]);
  const r = copyStatements(isso, five, src, p5.rows.filter((x) => x.action === "fill").map(pickValue), [], { role: true, params: true });
  assert.equal(r.name, "the organization's standard statements");
  assert.deepEqual(["zy-1", "zy-3", "zy-4"].map((c) => [row(five, c).impl_statement, row(five, c).copied_from]), [["Standard one.", "org"], ["Standard three, Rev. 5.", "org"], ["Standard four, Rev. 4 only.", "org"]]);
  assert.deepEqual(await copiedSource(isso, "org", "zy-4"), { name: "the organization's standard statements", href: "/catalog/r4_zy-4" });

  // Changing or removing a standard statement changes no system.
  assert.equal(saveOrgStatement(admin, "zy-1", "Standard one, second edition.", "Policy 1"), "saved");
  assert.equal(saveOrgStatement(admin, "zy-3", " ", "ignored"), "removed");
  assert.deepEqual([row(five, "zy-1").impl_statement, row(five, "zy-3").impl_statement, row(five, "zy-1").copied_from], ["Standard one.", "Standard three, Rev. 5.", "org"]);
  assert.equal(orgStatement("zy-3"), undefined);
  assert.deepEqual(await copiedSource(isso, "org", "zy-3"), { name: "the organization's standard statements", href: "/catalog/r4_zy-3" }, "the other revision's statement is still there to compare with");
  assert.deepEqual(orgAudits(), [
    "Set the organization's standard statement for a control: zy-1", "Set the organization's standard statement for a control: zy-3", "Set the organization's standard statement for a control: r4_zy-3",
    "Set the organization's standard statement for a control: r4_zy-4", "Set the organization's standard statement for a control: zy-1", "Removed the organization's standard statement for a control: zy-3",
  ]);
  assert.ok(!all<{ details: string | null }>("SELECT details FROM audit_log WHERE entity = 'org_statement'").some((a) => /Standard one/.test(a.details ?? "")), "the audit log does not hold the wording");
});

test("what a control with no statement can start from, and where a system can copy from", async () => {
  const { statementOffers, copySources, copyStatements, copyPreview, pickValue, saveOrgStatement, copyKey } = await import("../../src/lib/statement-copy.ts");
  const to = system("TEST offer to"), a = system("TEST offer a"), b = system("TEST offer b"), c = system("TEST offer c"), legacy = system("TEST offer legacy"), gone = system("TEST offer gone"), hidden = system("TEST offer hidden"), empty = system("TEST offer empty");
  controls(to, "rev5");
  controls(a, "rev5", { 1: "Badge readers at every door.", 2: "A two." }); controls(b, "rev5", { 1: "Badge readers at every door.\r\n", 2: ["B two.", { included: 0 }] });
  controls(c, "rev5", { 1: "Guards check badges." }); controls(legacy, "rev4", { 1: "Legacy wording." }); controls(gone, "rev5", { 1: "Gone wording.", 3: "Gone three." });
  controls(hidden, "rev5", { 1: "Hidden wording." }); controls(empty, "rev5");
  run("UPDATE systems SET disposed_at = '2026-01-01' WHERE id = ?", gone);
  const admin = user({ admin: true }), isso = user();
  for (const s of [to, a, b, c, legacy, gone, empty]) role(isso, s, "ISSO");
  run("DELETE FROM org_statements"); // the tests in this file share one database
  saveOrgStatement(admin, "zy-1", "Standard one.", "Policy 1");

  const o = statementOffers(isso, to, "zy-1");
  assert.deepEqual([o.org?.statement, o.org?.note], ["Standard one.", "Policy 1"]);
  assert.deepEqual(o.groups.map((g) => [g.systems.map((s) => s.name), g.statement]), [
    [["TEST offer a", "TEST offer b"], "Badge readers at every door."], [["TEST offer c"], "Guards check badges."], [["TEST offer legacy"], "Legacy wording."],
  ], "live systems the user can open, the other revision included; not the decommissioned or the hidden one");
  assert.equal(o.more, 0);
  // An administrator opens every system. (A control of its own: the other tests' systems share this database.)
  run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES ('zx-1', 'rev5', 'zx', 'ZX-1', 'TEST control', 'zx-copy-1')");
  for (const [s, text] of [[to, ""], [a, "A wording."], [hidden, "Hidden wording."]] as const) run("INSERT INTO system_controls(system_id, control_id, impl_statement) VALUES (?, 'zx-1', ?)", s, text);
  assert.deepEqual(statementOffers(isso, to, "zx-1").groups.map((g) => g.systems.map((s) => s.name)), [["TEST offer a"]]);
  assert.deepEqual(statementOffers(admin, to, "zx-1").groups.map((g) => g.systems.map((s) => s.name)), [["TEST offer a"], ["TEST offer hidden"]]);
  assert.deepEqual(statementOffers(isso, to, "zy-2").groups.map((g) => g.systems.map((s) => s.name)), [["TEST offer a"]], "a control tailored out of a system offers nothing from it");
  assert.deepEqual(statementOffers(isso, to, "zy-6"), { org: null, groups: [], more: 0 });

  // Using the statement a group shows: the fingerprint is the one the copy checks, and the first system is the source.
  const r = copyStatements(isso, to, { kind: "system", id: o.groups[0].systems[0].id }, [pickValue({ control_id: "zy-1", key: copyKey(o.groups[0].statement, "") })], [], { role: false, params: false });
  assert.deepEqual([r.plan.apply.length, row(to, "zy-1").impl_statement, row(to, "zy-1").copied_from], [1, "Badge readers at every door.", `system:${a}`]);
  // That copy, not yet reviewed, is not offered to others as another system's wording, and a copy from it is flagged.
  assert.ok(!statementOffers(isso, empty, "zy-1").groups.some((g) => g.systems.some((s) => s.name === "TEST offer to")));
  const pv = copyPreview(isso, empty, { kind: "system", id: to });
  assert.ok(pv.problem === null);
  assert.equal(pv.rows.find((x) => x.control_id === "zy-1")!.caution, "Itself a copy that nobody has reviewed in TEST offer to yet");

  // Where a system can copy from: systems the user can open that have a statement for one of its selected controls.
  const s = copySources(isso, empty);
  assert.deepEqual(s.systems.map((x) => [x.name, x.n, x.rev, x.disposed]), [
    ["TEST offer a", 2, "rev5", false], ["TEST offer b", 1, "rev5", false], ["TEST offer c", 1, "rev5", false], ["TEST offer legacy", 1, "rev4", false], ["TEST offer to", 1, "rev5", false], ["TEST offer gone", 2, "rev5", true],
  ], "by name, decommissioned last; a tailored-out control's statement does not count; no hidden system, no system without statements, not itself");
  assert.equal(s.org, 1);
  assert.ok(copySources(admin, empty).systems.some((x) => x.name === "TEST offer hidden"));
  const nobody = user();
  assert.deepEqual(copySources(nobody, empty).systems, []);
  // A decommissioned system can still be copied from by someone who can open it.
  assert.equal(copyPreview(isso, empty, { kind: "system", id: gone }).problem, null);
});
