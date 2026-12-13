// Reusing implementation statements: what a copy does to each control, what may still be copied when the ticked form
// comes back, the classification rule, and the wording.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSource, sourceTag, classificationProblem, sameText, planCopy, countActions, copyKey, pickValue, chooseCopies, copyMessage, excerpt, groupOffers,
  orgStatementProblem, STATEMENT_MAX, NOTE_MAX, type CopyTarget, type CopyFrom,
} from "../src/lib/statement-copy-core.ts";

const t = (label: string, o: Partial<CopyTarget> = {}): CopyTarget => ({
  control_id: label.toLowerCase(), label, title: `${label} title`, included: 1, control_type: "System-Specific", provider: "",
  impl_statement: "", responsible_role: "", param_values: "{}", params: [], ...o,
});
const f = (id: string, statement: string, o: Partial<CopyFrom> = {}): CopyFrom => ({ control_id: id, statement, control_type: "System-Specific", provider: "", ...o });
const byId = (rows: ReturnType<typeof planCopy>) => new Map(rows.map((r) => [r.control_id, r]));

test("a source is the organization's statements or a system, and nothing else", () => {
  assert.deepEqual(parseSource("org"), { kind: "org" });
  assert.deepEqual(parseSource("12"), { kind: "system", id: 12 });
  assert.deepEqual(parseSource(" system:12 "), { kind: "system", id: 12 });
  for (const bad of ["", "0", "-1", "1.5", "012", "system:", "system:0", "org:1", "12; DROP TABLE systems", "1234567890", null, undefined, 12]) assert.equal(parseSource(bad), null, String(bad));
  assert.equal(sourceTag({ kind: "org" }), "org");
  assert.equal(sourceTag({ kind: "system", id: 7 }), "system:7");
  assert.deepEqual(parseSource(sourceTag({ kind: "system", id: 7 })), { kind: "system", id: 7 });
});

test("statements are not copied down in classification", () => {
  const from = (classification: string) => ({ name: "Alpha", classification });
  assert.equal(classificationProblem(from("Unclassified"), { classification: "Secret" }), null);
  assert.equal(classificationProblem(from("Secret"), { classification: "Secret" }), null);
  assert.equal(classificationProblem(from("CUI"), { classification: "CUI" }), null);
  assert.equal(classificationProblem(from(""), { classification: "" }), null);
  assert.equal(classificationProblem(from(""), { classification: "Unclassified" }), null);
  assert.equal(classificationProblem(from("Unclassified"), { classification: "" }), null);
  assert.match(classificationProblem(from("Secret"), { classification: "CUI" })!, /Alpha is registered as Secret and this system as CUI\. Statements are not copied from a higher classification to a lower one\.$/);
  assert.match(classificationProblem(from("Top Secret"), { classification: "Secret" })!, /Top Secret/);
  assert.match(classificationProblem(from("CUI"), { classification: "Unclassified" })!, /higher classification/);
  // A system with no classification recorded receives nothing marked above Unclassified, and is told what to do.
  assert.match(classificationProblem(from("CUI"), { classification: "" })!, /has no classification recorded.*record its classification in the registration profile first\.$/);
});

test("statements read the same whatever their line endings and outer space", () => {
  assert.ok(sameText("One.\r\nTwo.", " One.\nTwo.\n"));
  assert.ok(sameText("", null));
  assert.ok(!sameText("One.  Two.", "One. Two."));
  assert.ok(!sameText("One.", "one."));
});

test("each control is filled, offered for replacement, the same, without a source or tailored out", () => {
  const rows = planCopy(
    [t("AC-1"), t("AC-2", { impl_statement: "Ours." }), t("AC-3", { impl_statement: "Shared text.\r\n" }), t("AC-4"), t("AC-5", { included: 0 }), t("AC-6", { impl_statement: "   " })],
    [f("ac-1", "Theirs 1."), f("ac-2", "Theirs 2."), f("ac-3", "Shared text."), f("ac-5", "Theirs 5."), f("ac-6", "Theirs 6."), f("ac-7", "Not selected here."), f("ac-4", "  \n ")],
    "Alpha");
  assert.deepEqual(rows.map((r) => [r.label, r.action]), [["AC-1", "fill"], ["AC-2", "replace"], ["AC-3", "same"], ["AC-4", "none"], ["AC-5", "out"], ["AC-6", "fill"]]);
  assert.deepEqual(countActions(rows), { fill: 2, replace: 1, same: 1, none: 1, out: 1 });
  const m = byId(rows);
  assert.equal(m.get("ac-1")!.from, "Theirs 1.");
  assert.equal(m.get("ac-2")!.to, "Ours.");
  assert.equal(m.get("ac-4")!.from, "", "a blank statement is no statement");
  assert.equal(m.get("ac-1")!.key, copyKey("Theirs 1.", ""));
  assert.match(m.get("ac-1")!.key, /^[0-9a-f]{16}$/);
  assert.notEqual(copyKey("a", "b"), copyKey("b", "a"));
  assert.notEqual(copyKey("ab", ""), copyKey("a", "b"));
});

test("controls match across revisions by identifier, and the system's own revision wins when both offer one", () => {
  const rows = planCopy([t("AC-2", { control_id: "ac-2" }), t("AC-3", { control_id: "ac-3" })], [f("r4_ac-2", "Rev 4 wording."), f("r4_ac-3", "Rev 4 three."), f("ac-3", "Rev 5 three.")], "the source");
  assert.deepEqual(rows.map((r) => r.from), ["Rev 4 wording.", "Rev 5 three."]);
  const back = planCopy([t("AC-2", { control_id: "r4_ac-2" })], [f("ac-2", "Rev 5 wording.")], "the source");
  assert.equal(back[0].action, "fill");
  assert.equal(back[0].from, "Rev 5 wording.");
});

test("the role comes along only where the system has none; parameter values only within a revision and only where not set", () => {
  const target = [
    t("AC-2", { params: ["ac-02_odp.01", "ac-02_odp.02", "ac-02_odp.03"], param_values: JSON.stringify({ "ac-02_odp.01": "ours", "ac-02_odp.02": " " }) }),
    t("AC-3", { responsible_role: "ISSO" }),
  ];
  const source = [
    f("ac-2", "Theirs.", { responsible_role: " System administrator ", param_values: JSON.stringify({ "ac-02_odp.01": "theirs", "ac-02_odp.02": "30 days", "ac-02_odp.03": "", "zz-9_odp": "stale", n: 5 }) }),
    f("ac-3", "Theirs 3.", { responsible_role: "ISSM", param_values: "not json" }),
  ];
  const m = byId(planCopy(target, source, "Alpha"));
  assert.equal(m.get("ac-2")!.role, "System administrator");
  assert.deepEqual(m.get("ac-2")!.params, { "ac-02_odp.02": "30 days" }, "set values stay, blanks fill, parameters the control does not have are ignored");
  assert.equal(m.get("ac-3")!.role, "", "a role this system already names stays");
  assert.deepEqual(m.get("ac-3")!.params, {});
  // Across revisions the parameters are different ones, so none travel.
  const cross = planCopy([t("AC-2", { control_id: "r4_ac-2", params: ["ac-2_prm_1"] })], [f("ac-2", "Theirs.", { param_values: JSON.stringify({ "ac-2_prm_1": "x" }) })], "Alpha");
  assert.deepEqual(cross[0].params, {});
  // A control that is the same or has no source brings nothing along.
  const same = planCopy([t("AC-2", { impl_statement: "Theirs.", params: ["p"] })], [f("ac-2", "Theirs.", { responsible_role: "ISSO", param_values: JSON.stringify({ p: "v" }) })], "Alpha");
  assert.deepEqual([same[0].action, same[0].role, same[0].params], ["same", "", {}]);
});

test("a control inherited on one side only, or from someone else, is flagged", () => {
  const c = (target: Partial<CopyTarget>, source: Partial<CopyFrom>) => planCopy([t("PE-2", target)], [f("pe-2", "Theirs.", source)], "Alpha")[0].caution;
  assert.equal(c({}, {}), "");
  assert.equal(c({ control_type: "Common", provider: "Site A" }, {}), "Inherited here from Site A, not in Alpha");
  assert.equal(c({ control_type: "Common" }, { control_type: "Hybrid", provider: "Site A" }), "Inherited here, not in Alpha");
  assert.equal(c({}, { control_type: "Common", provider: "Site B" }), "Inherited in Alpha from Site B, not here");
  assert.equal(c({ control_type: "Common", provider: "Site A" }, { control_type: "Common", provider: "Site A" }), "");
  assert.equal(c({ control_type: "Common", provider: "Site A" }, { control_type: "Common", provider: "Site B" }), "Inherited from Site A here and Site B in Alpha");
  assert.equal(c({ control_type: "Hybrid", provider: "Site A" }, { control_type: "Hybrid", provider: "" }), "Shared with Site A here and an unnamed provider in Alpha");
  assert.equal(c({ control_type: "Hybrid", provider: "Site A" }, {}), "", "hybrid against system-specific is the system's own part either way");
  // Copying from the very provider the control is inherited from brings the provider's own statement.
  const fromProvider = (target: Partial<CopyTarget>) => planCopy([t("PE-2", target)], [f("pe-2", "Theirs.")], "Alpha", 7)[0].caution;
  assert.equal(fromProvider({ control_type: "Common", provider: "Alpha Site Services", inherited_from: 7 }), "Inherited here from Alpha, and this is Alpha's own statement as the provider");
  assert.equal(fromProvider({ control_type: "Hybrid", provider: "Alpha Site Services", inherited_from: 7 }), "Shared here with Alpha, and this is Alpha's own statement as the provider");
  assert.equal(fromProvider({ control_type: "Common", provider: "Bravo", inherited_from: 8 }), "Inherited here from Bravo, not in Alpha");
  assert.equal(fromProvider({ control_type: "System-Specific", inherited_from: 7 }), "", "a provider left on a system-specific control does not count");
  // A provider left on a system-specific control does not count.
  assert.equal(c({ provider: "Site A" }, { provider: "Site B" }), "");
  // The organization's statements have no designation to compare; one written for the other revision says so.
  assert.equal(planCopy([t("PE-2", { control_type: "Common", provider: "Site A" })], [{ control_id: "pe-2", statement: "Standard." }], "the organization's standard statements")[0].caution, "");
  assert.equal(planCopy([t("PE-2")], [{ control_id: "r4_pe-2", statement: "Standard." }], "the organization's standard statements")[0].caution, "Written for the SP 800-53 Rev. 4 control");
  assert.equal(planCopy([t("PE-2", { control_id: "r4_pe-2" })], [{ control_id: "pe-2", statement: "Standard." }], "the organization's standard statements")[0].caution, "Written for the SP 800-53 Rev. 5 control");
  // A statement that is itself an unreviewed copy in the source is flagged, alone or with another reason.
  assert.equal(c({}, { copied: true }), "Itself a copy that nobody has reviewed in Alpha yet");
  assert.equal(c({ control_type: "Common", provider: "Site A" }, { copied: true }), "Inherited here from Site A, not in Alpha; it is a copy that nobody has reviewed in Alpha yet");
  // Between two systems the page says once that the revisions differ, so each control is not flagged for it.
  assert.equal(planCopy([t("PE-2")], [f("r4_pe-2", "Theirs.")], "Alpha")[0].caution, "");
});

test("only what was ticked and has not changed since is copied", () => {
  const target = [t("AC-1"), t("AC-2", { impl_statement: "Ours." }), t("AC-3", { impl_statement: "Shared." }), t("AC-4"), t("AC-5", { included: 0 }), t("AC-6")];
  const source = [f("ac-1", "Theirs 1.", { responsible_role: "ISSO" }), f("ac-2", "Theirs 2."), f("ac-3", "Shared."), f("ac-5", "Theirs 5."), f("ac-6", "Theirs 6.")];
  const rows = planCopy(target, source, "Alpha"), m = byId(rows), pick = (id: string) => pickValue(m.get(id)!);
  const all = chooseCopies(rows, ["ac-1", "ac-6", "ac-3", "ac-4", "ac-5"].map(pick), [pick("ac-2")], { role: true, params: true });
  assert.deepEqual(all.apply, [
    { control_id: "ac-1", label: "AC-1", statement: "Theirs 1.", replaced: false, role: "ISSO", params: {} },
    { control_id: "ac-6", label: "AC-6", statement: "Theirs 6.", replaced: false, role: "", params: {} },
    { control_id: "ac-2", label: "AC-2", statement: "Theirs 2.", replaced: true, role: "", params: {} },
  ]);
  assert.deepEqual(all.skipped, [
    { label: "AC-3", reason: "already the same" }, { label: "AC-4", reason: "no statement in the source" }, { label: "AC-5", reason: "tailored out of this system" },
  ]);
  // The extras come along only when asked for.
  assert.equal(chooseCopies(rows, [pick("ac-1")], [], { role: false, params: false }).apply[0].role, "");
  // Ticked to fill, but the system has its own statement: never replaced.
  assert.deepEqual(chooseCopies(rows, [pick("ac-2")], [], { role: true, params: true }), { apply: [], skipped: [{ label: "AC-2", reason: "this system has its own statement" }] });
  // Ticked under both: replacement was asked for.
  assert.equal(chooseCopies(rows, [pick("ac-2")], [pick("ac-2")], { role: true, params: true }).apply.length, 1);
  // Nothing ticked, an unknown control, a fingerprint that is missing or wrong.
  assert.deepEqual(chooseCopies(rows, [], [], { role: true, params: true }), { apply: [], skipped: [] });
  assert.deepEqual(chooseCopies(rows, ["zz-9:0000000000000000", "ac-1", "ac-6:ffffffffffffffff", "r4_ac-9:x"], [], { role: true, params: true }).skipped, [
    { label: "ZZ-9", reason: "not selected for this system" }, { label: "AC-1", reason: "changed since the preview was made" }, { label: "AC-6", reason: "changed since the preview was made" },
    { label: "AC-9", reason: "not selected for this system" },
  ]);
});

test("a statement changed on either side after the preview is left alone", () => {
  const source = [f("ac-1", "Theirs 1."), f("ac-2", "Theirs 2.")];
  const shown = planCopy([t("AC-1"), t("AC-2", { impl_statement: "Ours." })], source, "Alpha");
  const fill = [pickValue(shown[0])], replace = [pickValue(shown[1])];
  // Someone typed a statement for AC-1 here, and edited AC-2 here, before the copy was sent.
  const nowHere = planCopy([t("AC-1", { impl_statement: "Typed meanwhile." }), t("AC-2", { impl_statement: "Ours, edited." })], source, "Alpha");
  assert.deepEqual(chooseCopies(nowHere, fill, replace, { role: true, params: true }), { apply: [], skipped: [{ label: "AC-1", reason: "changed since the preview was made" }, { label: "AC-2", reason: "changed since the preview was made" }] });
  // The source changed its wording, or removed it.
  const nowThere = planCopy([t("AC-1"), t("AC-2", { impl_statement: "Ours." })], [f("ac-1", "Theirs 1, edited."), f("ac-2", "")], "Alpha");
  assert.deepEqual(chooseCopies(nowThere, fill, replace, { role: true, params: true }).skipped.map((s) => s.reason), ["changed since the preview was made", "changed since the preview was made"]);
  // Unchanged: copied.
  assert.equal(chooseCopies(planCopy([t("AC-1"), t("AC-2", { impl_statement: "Ours." })], source, "Alpha"), fill, replace, { role: true, params: true }).apply.length, 2);
});

test("the message says how many were copied, how many replaced a statement and what was skipped", () => {
  const a = (label: string, replaced = false) => ({ control_id: label.toLowerCase(), label, statement: "x", replaced, role: "", params: {} });
  assert.equal(copyMessage({ apply: [a("AC-1")], skipped: [] }, "Alpha"), "1 statement copied from Alpha and marked for review.");
  assert.equal(copyMessage({ apply: [a("AC-1"), a("AC-2", true), a("AC-3", true)], skipped: [] }, "Alpha"), "3 statements copied from Alpha and marked for review (2 replaced this system's own).");
  assert.equal(copyMessage({ apply: [], skipped: [{ label: "AC-1", reason: "already the same" }, { label: "AC-2", reason: "already the same" }, { label: "AC-3", reason: "changed since the preview was made" }] }, "Alpha"),
    "No statements copied. 3 skipped: AC-1, AC-2 (already the same); AC-3 (changed since the preview was made).");
  assert.equal(copyMessage({ apply: [], skipped: [] }, "Alpha"), "No statements copied.");
});

test("an excerpt is one line, cut at a word", () => {
  assert.equal(excerpt("Short.\r\n  Second line."), "Short. Second line.");
  assert.equal(excerpt("word ".repeat(100), 22), "word word word word…");
  assert.equal(excerpt("x".repeat(300), 10), "x".repeat(10) + "…");
  assert.equal(excerpt(""), "");
});

test("other systems' statements are grouped where they read the same, the most used wording first", () => {
  const g = groupOffers([
    { id: 3, name: "Charlie", statement: "Badge readers at every door." }, { id: 1, name: "Alpha", statement: "Guards check badges." },
    { id: 2, name: "Bravo", statement: "Badge readers at every door.\r\n" }, { id: 4, name: "Delta", statement: " " }, { id: 5, name: "Echo", statement: "A third wording." },
  ], 2);
  assert.deepEqual(g.groups.map((x) => [x.systems.map((s) => s.name), x.statement.trim()]), [[["Bravo", "Charlie"], "Badge readers at every door."], [["Alpha"], "Guards check badges."]]);
  assert.equal(g.more, 1, "one more system's wording was left out");
  assert.deepEqual(groupOffers([]), { groups: [], more: 0 });
});

test("a standard statement and its note are held to their lengths", () => {
  assert.equal(orgStatementProblem("", ""), null);
  assert.equal(orgStatementProblem("x".repeat(STATEMENT_MAX), "y".repeat(NOTE_MAX)), null);
  assert.match(orgStatementProblem("x".repeat(STATEMENT_MAX + 1), "")!, /Statement: keep it to 20,000 characters\./);
  assert.match(orgStatementProblem("x", "y".repeat(NOTE_MAX + 1))!, /Note: keep it to 300 characters\./);
});
