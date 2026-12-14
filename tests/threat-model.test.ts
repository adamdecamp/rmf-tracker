// Threat model worksheets: the methods, DREAD, attack trees, entry checks and the risk an entry becomes.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  METHODS, methodById, categoryLabel, categoryGroups, parseDread, dreadSuggestion, levelOf, buildTrees, modelProblem, entryProblem, riskFromEntry, toRiskProblem, parseControls,
  type EntryInput, type TreeEntry,
} from "../src/lib/threat-model-core.ts";

test("the methods and attack models, each with categories; staged methods keep their stages", () => {
  assert.deepEqual(METHODS.map((m) => m.id), ["stride", "linddun", "pasta", "attack-tree", "octave-allegro", "vast", "trike",
    "sp800-154", "kill-chain", "unified-kill-chain", "odni-ctf", "nsa-ntctf", "diamond"]);
  assert.deepEqual(methodById("stride")!.categories.map((c) => c.key).join(""), "STRIDE");
  assert.equal(methodById("linddun")!.categories.length, 7);
  assert.equal(methodById("pasta")!.stages.length, 7);
  assert.equal(methodById("octave-allegro")!.stages.length, 8);
  assert.equal(methodById("attack-tree")!.tree, true);
  for (const m of METHODS) {
    assert.ok(m.categories.length > 0 && m.summary && m.origin, m.id);
    assert.equal(new Set(m.categories.map((c) => c.key)).size, m.categories.length, `${m.id} keys are unique`);
  }
  assert.equal(categoryLabel(methodById("stride")!, "E"), "Elevation of privilege");
  assert.equal(methodById("nope"), null);
});

test("attack models: kill chain phases, the Unified Kill Chain's three cycles, the CTF's stages, the Diamond's four features", () => {
  const kinds = (k: string) => METHODS.filter((m) => (m.kind ?? "method") === k).map((m) => m.id);
  assert.deepEqual(kinds("attack model"), ["kill-chain", "unified-kill-chain", "odni-ctf", "nsa-ntctf", "diamond"]);
  const ntctf = categoryGroups(methodById("nsa-ntctf")!);
  assert.deepEqual(ntctf.map((g) => [g.group, g.categories.length]), [["Administration", 3], ["Preparation", 2], ["Engagement", 2], ["Presence", 6], ["Effect", 5], ["Ongoing", 3]]);
  assert.equal(methodById("kill-chain")!.categories.length, 7);
  const ukc = categoryGroups(methodById("unified-kill-chain")!);
  assert.deepEqual(ukc.map((g) => [g.group, g.categories.length]), [["In", 8], ["Through", 6], ["Out", 4]]);
  assert.equal(ukc[2].categories.at(-1)!.label, "18. Objectives");
  const ctf = categoryGroups(methodById("odni-ctf")!);
  assert.deepEqual(ctf.map((g) => [g.group, g.categories.length]), [["Preparation", 5], ["Engagement", 4], ["Presence", 5], ["Effect/Consequence", 5]]);
  assert.deepEqual(methodById("diamond")!.categories.map((c) => c.label), ["Adversary", "Capability", "Infrastructure", "Victim"]);
  assert.equal(methodById("sp800-154")!.stages.length, 4);
  assert.deepEqual(categoryGroups(methodById("stride")!).map((g) => g.group), [""]);
});

test("DREAD: five whole scores from 0 to 10 suggest a likelihood and impact", () => {
  assert.equal(parseDread({ damage: 8, reproducibility: "6", exploitability: 7, affected: 9, discoverability: 5 })!.reproducibility, 6);
  for (const bad of [{ damage: 11 }, { damage: -1 }, { damage: 2.5 }, { damage: "" }]) assert.equal(parseDread({ reproducibility: 1, exploitability: 1, affected: 1, discoverability: 1, ...bad }), null);
  assert.deepEqual(dreadSuggestion({ damage: 8, reproducibility: 6, exploitability: 7, affected: 9, discoverability: 5 }), { score: 7, likelihood: "High", impact: "Very High" });
  assert.deepEqual(dreadSuggestion({ damage: 0, reproducibility: 0, exploitability: 1, affected: 3, discoverability: 2 }), { score: 1.2, likelihood: "Very Low", impact: "Very Low" });
  assert.deepEqual([0, 1.99, 2, 3.9, 4, 6, 7.99, 8, 10].map(levelOf), ["Very Low", "Very Low", "Low", "Low", "Moderate", "High", "High", "Very High", "Very High"]);
});

test("attack trees: OR takes the highest child, AND the lowest; orphans and loops become roots", () => {
  const e = (id: number, parent_id: number | null, gate: "AND" | "OR", likelihood = ""): TreeEntry => ({ id, parent_id, gate, likelihood });
  const trees = buildTrees([e(1, null, "OR"), e(2, 1, "AND"), e(3, 1, "OR", "Low"), e(4, 2, "OR", "High"), e(5, 2, "OR", "Moderate"), e(6, 99, "OR", "Low")]);
  assert.deepEqual(trees.map((t) => t.entry.id), [1, 6], "a missing parent makes a root");
  const [root] = trees;
  assert.equal(root.children[0].derived, "Moderate", "AND: the lowest of High and Moderate");
  assert.equal(root.derived, "Moderate", "OR: the highest of Moderate and Low");
  const loop = buildTrees([e(1, 2, "OR"), e(2, 1, "OR")]);
  assert.equal(loop.flatMap(function all(n): number[] { return [n.entry.id, ...n.children.flatMap(all)]; }).sort().join(), "1,2", "every entry once");
  assert.equal(buildTrees([e(1, null, "AND", "High"), e(2, 1, "OR")])[0].derived, "High", "unrated children leave the node's own rating");
});

test("checks on models and entries", () => {
  assert.equal(modelProblem({ method: "x", title: "t", scope: "" }), "Choose a method.");
  assert.equal(modelProblem({ method: "stride", title: " ", scope: "" }), "Give the threat model a title.");
  assert.equal(modelProblem({ method: "stride", title: "Web tier", scope: "" }), null);
  const base: EntryInput = { element: "Web server", category: "S", threat: "Stolen session cookie replayed", attack_id: "", likelihood: "", impact: "", mitigation: "", controls: "", status: "Open", parent_id: null, gate: "OR" };
  const stride = methodById("stride")!, tree = methodById("attack-tree")!;
  const ids = new Set(["T1078", "T1539"]);
  assert.equal(entryProblem(stride, base, ids), null);
  assert.equal(entryProblem(stride, { ...base, threat: "" }, ids), "Describe the threat.");
  assert.equal(entryProblem(stride, { ...base, category: "goal" }, ids), "Choose a STRIDE category.");
  assert.match(entryProblem(stride, { ...base, attack_id: "T9999" }, ids)!, /not an ATT&CK Enterprise technique/);
  assert.equal(entryProblem(stride, { ...base, attack_id: "T1539" }, ids), null);
  assert.match(entryProblem(stride, { ...base, likelihood: "Severe" }, ids)!, /Likelihood must be one of/);
  assert.equal(entryProblem(stride, { ...base, status: "Done" }, ids), "Choose a status.");
  assert.equal(entryProblem(stride, { ...base, parent_id: 3 }, ids), "Only attack trees nest entries.");
  assert.equal(entryProblem(tree, { ...base, category: "step", parent_id: 3, gate: "XOR" }, ids), "Choose AND or OR.");
  assert.equal(entryProblem(tree, { ...base, category: "step", parent_id: 3, gate: "AND" }, ids), null);
});

test("an entry becomes a risk to confirm in the register", () => {
  const r = riskFromEntry(methodById("stride")!, { element: "Web server", category: "S", threat: "Stolen session cookie replayed", attack_id: "T1539", likelihood: "High", impact: "", mitigation: "Short sessions", controls: "AC-12, SC-23" }, "Web tier");
  assert.deepEqual(r, {
    title: "Spoofing: Web server (STRIDE)", threat: "Stolen session cookie replayed\nATT&CK T1539", threat_type: "Adversarial", vulnerability: "",
    likelihood: "High", impact: "Moderate", response: "Mitigate", response_plan: "Short sessions", controls: "AC-12, SC-23", notes: 'From the threat model "Web tier".',
  });
  assert.deepEqual(parseControls("ac-2, IA-02(1); sc-7 and AC-2"), ["AC-2", "IA-2(1)", "SC-7"]);
});

test("an entry goes to the risk register only when rated and applicable", () => {
  assert.match(toRiskProblem({ likelihood: "", impact: "High", status: "Open" })!, /Rate the entry/);
  assert.match(toRiskProblem({ likelihood: "Low", impact: "", status: "Mitigated" })!, /Rate the entry/);
  assert.match(toRiskProblem({ likelihood: "Low", impact: "High", status: "Not applicable" })!, /not applicable/);
  assert.equal(toRiskProblem({ likelihood: "Low", impact: "High", status: "Open" }), null);
});
