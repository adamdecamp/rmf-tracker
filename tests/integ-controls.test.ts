import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStatus, controlRollup, rollupSeverity, type ConfigFinding } from "../src/lib/integ-controls-core.ts";
import type { CciMap } from "../src/lib/stig-core.ts";

const map: CciMap = { version: "test", items: {
  "CCI-000366": { d: "", r4: ["cm-6"], r5: ["cm-6"] },
  "CCI-002450": { d: "", r4: ["sc-13"], r5: ["sc-13"] },
  "CCI-000015": { d: "", r4: ["ac-2.1"], r5: ["ac-2.1"] },
  "CCI-999999": { d: "", r4: ["pl-9"], r5: [] },
} };
const f = (id: number, status: string, obs: [string, string | null, string[]][], o: Partial<ConfigFinding> = {}): ConfigFinding => ({
  id, title: `Rule ${id}`, severity: "medium", status, asset: "web01", stig_rule: `SV-90000${id}`, obs: obs.map(([state, status_orig, ccis]) => ({ product: "scc", state, status_orig, ccis })), ...o,
});

test("one result per check from its current observations", () => {
  assert.equal(checkStatus(f(1, "Open", [["open", "fail", []], ["resolved at source", "NotAFinding", []]])), "Open", "any open source makes it open");
  assert.equal(checkStatus(f(1, "Exception", [["open", "fail", []]])), "Open", "an exception does not make a check pass");
  assert.equal(checkStatus(f(1, "False positive", [["open", "fail", []]])), "NotAFinding");
  assert.equal(checkStatus(f(1, "Not a finding", [["resolved at source", "pass", []]])), "NotAFinding");
  assert.equal(checkStatus(f(1, "Not a finding", [["resolved at source", "notapplicable", []], ["resolved at source", "Not_Applicable", []]])), "Not_Applicable");
  assert.equal(checkStatus(f(1, "Open", [["unknown", "notchecked", []]])), "Not_Reviewed");
  assert.equal(checkStatus(f(1, "Closed - verified", [["resolved at source", "Not_Applicable", []]])), "Not_Applicable", "not applicable everywhere stays N/A even after a person closed it");
  assert.equal(checkStatus(f(1, "Fixed - pending verification", [["not detected", "fail", []]])), null, "a check the source no longer reports is left out");
});

test("controls roll up through CCIs: any open check makes the control Other Than Satisfied", () => {
  const r = controlRollup([
    f(1, "Open", [["open", "fail", ["CCI-002450"]]], { severity: "high" }),
    f(2, "Not a finding", [["resolved at source", "pass", ["CCI-002450", "CCI-000366"]]]),
    f(3, "Not a finding", [["resolved at source", "pass", ["CCI-000366"]]]),
    f(4, "Open", [["unknown", "notchecked", ["CCI-000015"]]]),
    f(5, "Not a finding", [["resolved at source", "pass", []]]),
    f(6, "Open", [["open", "fail", ["CCI-999999"]]]),
  ], map, "rev5");
  assert.deepEqual(r.rows.map((x) => [x.control, x.result, x.total, x.open.length]), [
    ["sc-13", "Other Than Satisfied", 2, 1],
    ["ac-2.1", null, 1, 0],
    ["cm-6", "Satisfied", 2, 0],
  ]);
  assert.deepEqual([r.checks, r.noCci, r.otherRev], [6, 1, 1], "unmapped checks are counted, not guessed");
  assert.equal(rollupSeverity(r.rows[0]), "High");
  assert.deepEqual(controlRollup([f(6, "Open", [["open", "fail", ["CCI-999999"]]])], map, "rev4").rows.map((x) => x.control), ["pl-9"]);
});
