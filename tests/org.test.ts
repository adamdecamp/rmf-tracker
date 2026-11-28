import { test } from "node:test";
import assert from "node:assert/strict";
import { flatTree, descendants, ancestors, moveProblem, deleteProblem, type Unit } from "../src/lib/org-core.ts";

const units: Unit[] = [
  { id: 1, parent_id: null, name: "Navy" },
  { id: 2, parent_id: 1, name: "NAVWAR" },
  { id: 3, parent_id: 2, name: "PMW 160" },
  { id: 4, parent_id: 2, name: "PMW 120" },
  { id: 5, parent_id: null, name: "Army" },
  { id: 6, parent_id: 99, name: "Orphan" },
];

test("tree order, depth and paths", () => {
  assert.deepEqual(flatTree(units).map((n) => `${"-".repeat(n.depth)}${n.name}`), ["Army", "Navy", "-NAVWAR", "--PMW 120", "--PMW 160", "Orphan"]);
  assert.equal(flatTree(units).find((n) => n.id === 3)!.path, "Navy › NAVWAR › PMW 160");
});

test("descendants and ancestors", () => {
  assert.deepEqual([...descendants(units, 2)].sort(), [2, 3, 4]);
  assert.deepEqual([...descendants(units, 3)], [3]);
  assert.deepEqual(ancestors(units, 3), [3, 2, 1]);
  assert.deepEqual(ancestors(units, 5), [5]);
});

test("moves and deletes", () => {
  assert.match(moveProblem(units, 2, 3)!, /under itself/);
  assert.match(moveProblem(units, 2, 2)!, /under itself/);
  assert.equal(moveProblem(units, 3, 5), null);
  assert.equal(moveProblem(units, 3, null), null);
  assert.match(moveProblem(units, 3, 42)!, /does not exist/);
  assert.match(deleteProblem({ children: 1, systems: 0, roles: 0 })!, /sub-units/);
  assert.match(deleteProblem({ children: 0, systems: 2, roles: 0 })!, /systems/);
  assert.equal(deleteProblem({ children: 0, systems: 0, roles: 0 }), null);
});
