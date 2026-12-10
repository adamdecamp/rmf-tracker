// Contracts (CMMC flow-down, 32 CFR 170): saving, linking systems and what that requires of them, subcontractors, and
// what someone without a role on every linked system sees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { user, system, role, count } from "./fixtures.ts";

const blank = { number: "", title: "", customer: "", target: "", handles: "", starts_on: "", ends_on: "", cage_codes: "", notes: "" };
const sub = { name: "", cage: "", handles: "", required: "", status: "", conditional: false, status_date: "", uid: "", affirmed_on: "", verified_on: "", poc: "", notes: "" };
const required = (sid: number, t: string) => get<{ basis: string }>("SELECT basis FROM system_frameworks WHERE system_id = ? AND target = ?", sid, t)?.basis ?? null;

test("saving a contract checks its number and dates, and keeps only known levels", async () => {
  const { saveContract, getContract } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true });
  assert.throws(() => saveContract(admin, null, blank), /contract number/);
  assert.throws(() => saveContract(admin, null, { ...blank, number: "W1", starts_on: "2026-06-01", ends_on: "2026-01-01" }), /ends before it starts/);
  const id = saveContract(admin, null, { ...blank, number: "  W912-26-C-0001 ", target: "not-a-level", starts_on: "June", ends_on: "2027-01-31" });
  const c = getContract(id)!;
  assert.deepEqual([c.number, c.target, c.starts_on, c.ends_on], ["W912-26-C-0001", "", null, "2027-01-31"]);
  assert.throws(() => saveContract(admin, 999999, { ...blank, number: "X" }), /not found/);
});

test("linking a system needs its ISSM or owner, and records the contract's CMMC level on it", async () => {
  const { saveContract, linkSystem, unlinkSystem } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true }), issm = user(), isso = user();
  const sid = system("Contract system");
  role(issm, sid, "ISSM"); role(isso, sid, "ISSO");
  const id = saveContract(admin, null, { ...blank, number: "W2", title: "Logistics", target: "cmmc-l2-self" });
  assert.throws(() => linkSystem(isso, id, sid), /ISSM or system owner/);
  assert.equal(linkSystem(issm, id, sid), true);
  assert.equal(required(sid, "cmmc-l2-self"), "Contract W2: Logistics");
  assert.throws(() => linkSystem(issm, id, sid), /already linked/);

  // Raising the contract's level reaches the systems already linked.
  saveContract(admin, id, { ...blank, number: "W2", title: "Logistics", target: "cmmc-l2-c3pao" });
  assert.equal(required(sid, "cmmc-l2-c3pao"), "Contract W2: Logistics");

  assert.throws(() => unlinkSystem(isso, id, sid), /ISSM or system owner/);
  unlinkSystem(issm, id, sid);
  assert.equal(count("SELECT 1 FROM contract_systems WHERE contract_id = ?", id), 0);
  assert.notEqual(required(sid, "cmmc-l2-c3pao"), null, "unlinking leaves the requirement for the ISSM to remove");
  assert.throws(() => unlinkSystem(issm, id, sid), /not linked/);
});

test("subcontractor statuses are checked against 32 CFR 170", async () => {
  const { saveContract, saveSub, deleteSub, subsOf, getContract } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true });
  const id = saveContract(admin, null, { ...blank, number: "W3", target: "cmmc-l1" });
  assert.throws(() => saveSub(admin, id, null, sub), /subcontractor's name/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, name: "Acme", status: "cmmc-l1" }), /status date/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, name: "Acme", status: "cmmc-l1", status_date: "2026-01-01", conditional: true }), /Level 1 has no Conditional/);
  assert.throws(() => saveSub(admin, id, null, { ...sub, name: "Acme", affirmed_on: "2999-01-01" }), /in the future/);
  const sid = saveSub(admin, id, null, { ...sub, name: "Acme", cage: "1abc2", status: "cmmc-l1", status_date: "2026-01-01" });
  const [s] = subsOf(getContract(id)!, "2026-06-01");
  assert.deepEqual([s.id, s.name, s.cage, s.status], [sid, "Acme", "1ABC2", "cmmc-l1"]);
  const other = saveContract(admin, null, { ...blank, number: "W4" });
  assert.throws(() => deleteSub(admin, other, sid), /not found/, "only from its own contract");
  assert.equal(deleteSub(admin, id, sid), "Acme");
});

test("someone without a role on a linked system sees the contract but not that system", async () => {
  const { saveContract, linkSystem, contractsFor } = await import("../../src/lib/contracts.ts");
  const admin = user({ admin: true }), mine = user(), stranger = user();
  const a = system("Visible system"), b = system("Secret system");
  role(mine, a, "ISSM");
  const id = saveContract(admin, null, { ...blank, number: "W5", target: "cmmc-l2-self" });
  linkSystem(admin, id, a); linkSystem(admin, id, b);
  const seen = contractsFor(mine, "2026-06-01").find((c) => c.id === id)!;
  assert.deepEqual(seen.systems.map((s) => s.system), ["Visible system"]);
  assert.equal(seen.hidden, 1);
  assert.ok(![...seen.elig.problems, ...seen.elig.warnings].some((m) => m.includes("Secret system")), "the hidden system is never named");
  assert.ok(seen.elig.problems.some((m) => /on linked systems you can't see/.test(m)));
  assert.equal(contractsFor(stranger, "2026-06-01").some((c) => c.id === id), false);
  assert.equal(contractsFor(admin, "2026-06-01").find((c) => c.id === id)!.systems.length, 2);
});
