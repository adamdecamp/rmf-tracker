// Interconnection and cryptography POA&M generators find their own earlier item by its exact weakness prefix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { openPoamByPrefix } from "../../src/lib/poam-match.ts";
import { system } from "./fixtures.ts";

test("a generated POA&M item is found by its exact prefix, not a LIKE pattern", () => {
  const sid = system("POA&M prefix system");
  const add = (weakness: string, status = "Ongoing") =>
    Number(run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?,?,?,?,?)", sid, weakness, "Interconnection agreements", "Low", status).lastInsertRowid);
  const dash = add("Interconnection NIPR-A: expired");
  const upper = add("Interconnection PAYROLL: review due");
  add("Interconnection Old link: expired", "Completed");
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection NIPR_A:"), undefined, "an underscore is not a wildcard");
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection N%:"), undefined, "a percent sign is not a wildcard");
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection Payroll:"), undefined, "names differing in case are different records");
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection NIPR-A:")?.id, dash);
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection PAYROLL:")?.id, upper);
  assert.equal(openPoamByPrefix(sid, "Interconnection agreements", "Interconnection Old link:"), undefined, "closed items are not refreshed");
  assert.equal(openPoamByPrefix(sid, "Cryptography", "Interconnection NIPR-A:"), undefined, "another generator's items are not touched");
});
