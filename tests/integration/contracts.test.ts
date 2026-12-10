// Contracts against the database: saving, linking systems (which records the required CMMC level on them),
// subcontractors, and what a person who can't see every linked system is shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { saveContract, deleteContract, linkSystem, unlinkSystem, saveSub, deleteSub, contractsFor, contractsOf, getContract, type ContractInput, type SubInput } from "../../src/lib/contracts.ts";
import { count, role, system, user } from "./fixtures.ts";

const input = (o: Partial<ContractInput> = {}): ContractInput => ({ number: "W91-TEST-001", title: "Test support", customer: "TEST Army", target: "cmmc-l2-self", handles: "CUI", starts_on: "2026-01-01", ends_on: "2028-12-31", cage_codes: "1TEST", notes: "", ...o });
const sub = (o: Partial<SubInput> = {}): SubInput => ({ name: "TEST Sub LLC", cage: "2test", handles: "CUI", required: "cmmc-l2-self", status: "", conditional: false, status_date: "", uid: "", affirmed_on: "", verified_on: "", poc: "", notes: "", ...o });
const required = (sys: number) => { const r = get<{ target: string; basis: string }>("SELECT target, basis FROM system_frameworks WHERE system_id = ? ORDER BY rowid LIMIT 1", sys); return r && { ...r }; };

test("saving a contract keeps known values and refuses a missing number or reversed dates", () => {
  const admin = user({ admin: true });
  assert.throws(() => saveContract(admin, null, input({ number: "  " })), /contract number/);
  assert.throws(() => saveContract(admin, null, input({ starts_on: "2027-01-01", ends_on: "2026-01-01" })), /ends before it starts/);
  const id = saveContract(admin, null, input({ target: "not-a-level", handles: "Secret", starts_on: "soon" }));
  const c = getContract(id)!;
  assert.deepEqual([c.target, c.handles, c.starts_on], ["", "", null], "unknown values are dropped, not stored");
  assert.throws(() => saveContract(admin, 999_999, input()), /Contract not found/);
});

test("linking a system needs its ISSM or owner, and records the contract's CMMC level on it once", () => {
  const admin = user({ admin: true }), issm = user({ name: "issm" }), isso = user({ name: "isso" });
  const sys = system("TEST contract link");
  role(issm, sys, "ISSM"); role(isso, sys, "ISSO");
  const id = saveContract(admin, null, input({ number: "W91-TEST-LINK" }));
  assert.throws(() => linkSystem(isso, id, sys), /ISSM or system owner/);
  assert.equal(linkSystem(issm, id, sys), true);
  assert.deepEqual(required(sys), { target: "cmmc-l2-self", basis: "Contract W91-TEST-LINK: Test support" });
  assert.throws(() => linkSystem(issm, id, sys), /already linked/);
  assert.deepEqual(contractsOf(sys).map((c) => c.id), [id]);

  const other = saveContract(admin, null, input({ number: "W91-TEST-LINK2" }));
  assert.equal(linkSystem(issm, other, sys), false, "already required: the first contract's reason stays");
  assert.equal(required(sys)!.basis, "Contract W91-TEST-LINK: Test support");

  // Raising the level on the contract reaches the linked system.
  saveContract(admin, id, input({ number: "W91-TEST-LINK", target: "cmmc-l2-c3pao" }));
  assert.equal(count("SELECT 1 FROM system_frameworks WHERE system_id = ? AND target = 'cmmc-l2-c3pao'", sys), 1);

  assert.throws(() => unlinkSystem(isso, id, sys), /ISSM or system owner/);
  unlinkSystem(issm, id, sys);
  assert.throws(() => unlinkSystem(issm, id, sys), /not linked/);
  assert.equal(count("SELECT 1 FROM system_frameworks WHERE system_id = ?", sys), 2, "unlinking leaves the required frameworks");
});

test("subcontractors: name, dates not in the future, a status needs its date, no Conditional Level 1", () => {
  const admin = user({ admin: true });
  const id = saveContract(admin, null, input({ number: "W91-TEST-SUBS" }));
  assert.throws(() => saveSub(admin, id, null, sub({ name: " " })), /subcontractor's name/);
  assert.throws(() => saveSub(admin, id, null, sub({ status: "cmmc-l2-self", status_date: "2999-01-01" })), /status date is in the future/);
  assert.throws(() => saveSub(admin, id, null, sub({ verified_on: "2999-01-01" })), /date checked in SPRS is in the future/);
  assert.throws(() => saveSub(admin, id, null, sub({ status: "cmmc-l2-self" })), /status date along with the status/);
  assert.throws(() => saveSub(admin, id, null, sub({ status: "cmmc-l1", status_date: "2026-01-01", conditional: true })), /Level 1 has no Conditional/);
  const sid = saveSub(admin, id, null, sub({ status: "cmmc-l2-self", status_date: "2026-01-01" }));
  assert.equal(get<{ cage: string }>("SELECT cage FROM contract_subs WHERE id = ?", sid)!.cage, "2TEST");
  const elsewhere = saveContract(admin, null, input({ number: "W91-TEST-OTHER" }));
  assert.throws(() => saveSub(admin, elsewhere, sid, sub()), /Subcontractor not found/, "not through another contract");
  assert.throws(() => deleteSub(admin, elsewhere, sid), /Subcontractor not found/);
  assert.equal(deleteSub(admin, id, sid), "TEST Sub LLC");
  assert.equal(deleteContract(admin, id), "W91-TEST-SUBS");
  assert.equal(getContract(id), undefined);
});

test("people see contracts linked to systems they can view; other linked systems are counted, never named", () => {
  const admin = user({ admin: true }), issm = user({ name: "issm" }), outsider = user({ name: "outsider" });
  const mine = system("TEST contract visible"), hidden = system("TEST contract HIDDEN-NAME");
  role(issm, mine, "ISSM");
  const helper = user({ name: "issm2" }); role(helper, hidden, "ISSM");
  const id = saveContract(admin, null, input({ number: "W91-TEST-VIS" }));
  linkSystem(issm, id, mine); linkSystem(helper, id, hidden);

  const seen = contractsFor(issm).find((c) => c.id === id)!;
  assert.deepEqual(seen.systems.map((s) => s.system_id), [mine]);
  assert.equal(seen.hidden, 1);
  const text = JSON.stringify(seen);
  assert.ok(!text.includes("HIDDEN-NAME"), "the hidden system's name doesn't appear anywhere");
  assert.equal(contractsFor(outsider).some((c) => c.id === id), false, "no linked system they can view: not listed");
  const all = contractsFor(admin).find((c) => c.id === id)!;
  assert.equal(all.systems.length, 2);
  assert.equal(all.hidden, 0);
});
