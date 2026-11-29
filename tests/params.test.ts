import { test } from "node:test";
import assert from "node:assert/strict";
import { paramsFromRows, fillControlParams } from "../src/lib/params-core.ts";

const known = new Set(["ac-02_odp.01", "ac-02_odp.02", "ac-07_odp.01"]);

test("organization values from a spreadsheet", () => {
  const r = paramsFromRows([
    ["Control", "Parameter", "Label", "Value", "Source"],
    ["AC-2", "AC-02_ODP.01", "prerequisites and criteria", "Supervisor approval and a signed rules of behavior", "Agency policy 26-01"],
    ["AC-2", "ac-02_odp.02", "attributes", "", ""],
    ["AC-7", "ac-07_odp.01", "number", "3", ""],
    ["AC-99", "ac-99_odp.01", "", "x", ""],
    ["", "", "", "", ""],
  ], known);
  assert.deepEqual(r.values, [
    { id: "ac-02_odp.01", value: "Supervisor approval and a signed rules of behavior", source: "Agency policy 26-01" },
    { id: "ac-07_odp.01", value: "3", source: "" },
  ]);
  assert.deepEqual(r.errors, ['Row 5: "ac-99_odp.01" is not a parameter in this catalog.']);
  assert.deepEqual(paramsFromRows([["Control", "Text"]], known).errors, ['Need a "Parameter" column (the catalog parameter id, such as ac-02_odp.01) and a "Value" column in the first row.']);
});

test("filling a control's blank parameters keeps the system's own values", () => {
  const org = new Map([["ac-02_odp.01", { value: "Supervisor approval" }], ["ac-02_odp.02", { value: "Group, role" }], ["ac-02_odp.03", { value: " " }]]);
  assert.deepEqual(fillControlParams(["ac-02_odp.01", "ac-02_odp.02", "ac-02_odp.03"], { "ac-02_odp.01": "ISSM approval", "ac-02_odp.02": "  " }, org), {
    next: { "ac-02_odp.01": "ISSM approval", "ac-02_odp.02": "Group, role" }, filled: 1,
  });
  assert.deepEqual(fillControlParams(["ac-02_odp.01"], {}, new Map()), { next: {}, filled: 0 });
});
