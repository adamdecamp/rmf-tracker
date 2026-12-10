// Contracts and their CMMC flow-down: saving, linking systems (which records the required level), subcontractors, and
// what a person who can't see every linked system is told.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const blank = { number: "", title: "", customer: "", target: "", handles: "", starts_on: "", ends_on: "", cage_codes: "", notes: "" };

test("saving a contract validates it, and linking a system records the CMMC level it requires", async () => {
  const { saveContract, linkSystem, unlinkSystem, deleteContract, contractsOf, getContract } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true }), issm = user(), isso = user();
  const sid = system("TEST contract system");
  role(issm, sid, "ISSM"); role(isso, sid, "ISSO");
  assert.throws(() => saveContract(admin, null, blank), /contract number/);
  assert.throws(() => saveContract(admin, null, { ...blank, number: "W1", starts_on: "2026-05-01", ends_on: "2026-01-01" }), /ends before it starts/);
  const id = saveContract(admin, null, { ...blank, number: " W91-TEST ", title: "TEST work", target: "nist-800-53", handles: "PII", starts_on: "soon" });
  const c = getContract(id)!;
  assert.deepEqual([c.number, c.target, c.handles, c.starts_on], ["W91-TEST", "", "", null], "unknown levels, handles and dates are dropped");

  assert.throws(() => linkSystem(isso, id, sid), /ISSM or system owner/);
  assert.equal(linkSystem(issm, id, sid), false, "no level, nothing to require");
  assert.throws(() => linkSystem(issm, id, sid), /already linked/);
  assert.equal(contractsOf(sid).map((x) => x.number).join(), "W91-TEST");

  saveContract(admin, id, { ...blank, number: "W91-TEST", target: "cmmc-l2-self", handles: "CUI" });
  const req = get<{ basis: string }>("SELECT basis FROM system_frameworks WHERE system_id = ? AND target = 'cmmc-l2-self'", sid);
  assert.equal(req?.basis, "Contract W91-TEST", "a new level reaches systems already linked");

  assert.throws(() => unlinkSystem(isso, id, sid), /ISSM or system owner/);
  unlinkSystem(issm, id, sid);
  assert.throws(() => unlinkSystem(issm, id, sid), /not linked/);
  assert.equal(deleteContract(admin, id), "W91-TEST");
  assert.throws(() => deleteContract(admin, id), /not found/);
});

test("subcontractors are validated against the dates and levels of 32 CFR 170", async () => {
  const { saveContract, saveSub, deleteSub, allSubs } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true });
  const id = saveContract(admin, null, { ...blank, number: "TEST-SUBS", target: "cmmc-l1" });
  const sub = { name: "TEST Sub", cage: "1abc5", handles: "FCI", required: "cmmc-l1", status: "", conditional: false, status_date: "", uid: "", affirmed_on: "", verified_on: "", poc: "", notes: "" };
  assert.throws(() => saveSub(admin, id, null, { ...sub, name: " " }), /name/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, status: "cmmc-l1" }), /status date/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, status: "cmmc-l1", status_date: "2026-01-01", conditional: true }), /no Conditional/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, affirmed_on: "2999-01-01" }), /affirmation date is in the future/);
  const sid = saveSub(admin, id, null, sub);
  assert.equal(get<{ cage: string }>("SELECT cage FROM contract_subs WHERE id = ?", sid)!.cage, "1ABC5");
  const other = saveContract(admin, null, { ...blank, number: "TEST-OTHER" });
  assert.throws(() => saveSub(admin, other, sid, sub), /Subcontractor not found/, "a sub is edited only through its own contract");
  assert.throws(() => deleteSub(admin, other, sid), /Subcontractor not found/);
  assert.ok(allSubs().some((r) => r.contract_id === id && r.sub.name === "TEST Sub"));
  assert.equal(deleteSub(admin, id, sid), "TEST Sub");
});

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
