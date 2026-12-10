import { test } from "node:test";
import assert from "node:assert/strict";
import { componentsByName, matchComponent } from "../src/lib/component-match-core.ts";
import { maintFromRows } from "../src/lib/maint-core.ts";
import { sanitizationFromRows } from "../src/lib/sanitize-core.ts";
import { cryptoFromRows } from "../src/lib/crypto-core.ts";
import { iaFromRows } from "../src/lib/niap-core.ts";
import { isoDate } from "../src/lib/inventory-core.ts";

// Two components share a name (two servers of the same model, say); a third is unique.
const comps = [{ id: 1, name: "Dell R740" }, { id: 2, name: "dell r740 " }, { id: 3, name: "FW01" }];

test("a name more than one component shares is ambiguous, not the last one", () => {
  const m = componentsByName(comps);
  assert.deepEqual(matchComponent(m, "DELL R740"), { why: "ambiguous" });
  assert.deepEqual(matchComponent(m, " fw01 "), { id: 3 });
  assert.deepEqual(matchComponent(m, "nope"), { why: "missing" });
  assert.deepEqual(matchComponent(componentsByName([{ id: 4, name: "A" }, { id: 4, name: "a" }]), "a"), { id: 4 }, "the same component twice is not ambiguous");
});

test("maintenance, sanitization and crypto imports leave an ambiguous component unlinked and say why", () => {
  const maint = maintFromRows([["Date", "Description", "Component"], ["2026-01-05", "Replaced disk", "Dell R740"], ["2026-01-06", "Patched", "FW01"]], comps, isoDate);
  assert.deepEqual(maint.items.map((x) => x.component_id), [null, 3]);
  assert.match(maint.notes.join("\n"), /Row 2: component "Dell R740" matches more than one component/);

  const san = sanitizationFromRows([["Date", "Method", "Component"], ["2026-01-05", "Destroy", "Dell R740"]], comps, isoDate);
  assert.equal(san.items[0].component_id, null);
  assert.match(san.notes.join("\n"), /matches more than one component/);

  const cr = cryptoFromRows([["Name", "Component"], ["TLS to web", "Dell R740"], ["SSH", "FW01"]], comps, isoDate);
  assert.deepEqual(cr.items.map((x) => x.component_id), [null, 3]);
  assert.match(cr.notes.join("\n"), /matches more than one component/);
});

test("the IA product import refuses an ambiguous component rather than picking one", () => {
  const r = iaFromRows([["Component", "Role"], ["Dell R740", "IA product"], ["FW01", "IA product"]], comps, isoDate);
  assert.deepEqual(r.items.map((x) => x.component_id), [3]);
  assert.match(r.errors.join("\n"), /Row 2: "Dell R740" matches more than one component in the inventory/);
});
