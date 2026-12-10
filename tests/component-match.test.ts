import { test } from "node:test";
import assert from "node:assert/strict";
import { componentByName, unlinkedNote } from "../src/lib/component-match-core.ts";
import { maintFromRows } from "../src/lib/maint-core.ts";
import { cryptoFromRows } from "../src/lib/crypto-core.ts";
import { sanitizationFromRows } from "../src/lib/sanitize-core.ts";
import { iaFromRows } from "../src/lib/niap-core.ts";

const iso = (v: string) => (v ? v : null);
// Inventory names need not be unique: two components are called "Laptop".
const comps = [{ id: 1, name: "Laptop" }, { id: 2, name: "laptop " }, { id: 3, name: "web01" }];

test("a name that fits one component links; one that fits several does not", () => {
  const find = componentByName(comps);
  assert.deepEqual(find(" WEB01"), { id: 3, count: 1 });
  assert.deepEqual(find("laptop"), { id: null, count: 2 });
  assert.deepEqual(find("ghost"), { id: null, count: 0 });
  assert.equal(unlinkedNote(2, "web01", 1), null);
  assert.equal(unlinkedNote(2, "", 0), null);
  assert.equal(unlinkedNote(4, "Laptop", 2), 'Row 4: 2 inventory components are named "Laptop"; left unlinked. Link it by hand.');
});

test("imports leave a row naming a duplicated component unlinked, with a note", () => {
  const dup = 'Row 2: 2 inventory components are named "Laptop"; left unlinked. Link it by hand.';
  const m = maintFromRows([["Date", "Description", "Component"], ["2026-01-05", "Replaced disk", "Laptop"], ["2026-01-06", "Patched", "web01"]], comps, iso);
  assert.deepEqual(m.items.map((x) => x.component_id), [null, 3]);
  assert.deepEqual(m.notes, [dup]);
  const c = cryptoFromRows([["Name", "Component"], ["Disk encryption", "Laptop"], ["TLS", "web01"]], comps, iso);
  assert.deepEqual(c.items.map((x) => x.component_id), [null, 3]);
  assert.deepEqual(c.notes, [dup]);
  const s = sanitizationFromRows([["Date", "Method", "Component"], ["2026-01-05", "Purge", "Laptop"], ["2026-01-06", "Clear", "web01"]], comps, iso);
  assert.deepEqual(s.items.map((x) => x.component_id), [null, 3]);
  assert.deepEqual(s.notes, [dup]);
});

test("the NIAP import refuses a duplicated component name rather than updating the wrong one", () => {
  const r = iaFromRows([["Component", "Role"], ["Laptop", "IA product"], ["web01", "IA product"]], comps, iso);
  assert.deepEqual(r.items.map((x) => x.component_id), [3]);
  assert.deepEqual(r.errors, ['Row 2: 2 inventory components are named "Laptop"; give them distinct names first.']);
});
