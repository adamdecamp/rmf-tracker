// What a person who can't see every system linked to a contract is told about its CMMC eligibility.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user, system, role } from "./fixtures.ts";

const blank = { number: "", title: "", customer: "", target: "", handles: "", starts_on: "", ends_on: "", cage_codes: "", notes: "" };

test("problems on linked systems a person can't see are counted, never named, and never swallow the ones they can", async () => {
  const { saveContract, linkSystem, contractsFor } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true }), viewer = user(), outsider = user();
  // One system's name starts with another's, followed by a colon, as the messages are written.
  const hidden = system("TEST HR"), shown = system("TEST HR: Payroll");
  role(admin, hidden, "ISSM"); role(admin, shown, "ISSM"); role(viewer, shown, "VIEW");
  const id = saveContract(admin, null, { ...blank, number: "TEST-ELIG", target: "cmmc-l2-self", handles: "CUI" });
  linkSystem(admin, id, hidden); linkSystem(admin, id, shown);

  const all = contractsFor(admin).find((c) => c.id === id)!;
  assert.equal(all.elig.state, "Not eligible");
  assert.equal(all.elig.problems.length, 2);
  assert.equal(all.hidden, 0);

  const mine = contractsFor(viewer).find((c) => c.id === id)!;
  assert.equal(mine.elig.state, "Not eligible");
  assert.deepEqual(mine.systems.map((s) => s.system), ["TEST HR: Payroll"]);
  assert.equal(mine.hidden, 1);
  assert.equal(mine.elig.problems.length, 2, `got ${JSON.stringify(mine.elig.problems)}`);
  assert.ok(mine.elig.problems.some((p) => p.startsWith("TEST HR: Payroll: ")), "the visible system's problem is still shown");
  assert.ok(mine.elig.problems.includes("1 problem(s) on linked systems you can't see."));
  assert.ok(!mine.elig.problems.some((p) => /^TEST HR: (?!Payroll)/.test(p)), "the hidden system is never named");

  assert.equal(contractsFor(outsider).some((c) => c.id === id), false);
});
