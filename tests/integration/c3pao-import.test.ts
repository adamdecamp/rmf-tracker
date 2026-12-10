// Importing a C3PAO's findings: objective rows decide the requirement, objective notes become its note, a conflicting
// requirement row is left alone, and the assigned assessor can import into their own assessment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import type { User } from "../../src/lib/auth.ts";
import { user, system, role } from "./fixtures.ts";

test("findings by objective import as objective results, by the assigned assessor", async () => {
  const { fwAssessment, fwResults, importResults } = await import("../../src/lib/frameworks.ts");
  const { addAssessor } = await import("../../src/lib/c3pao.ts");
  const issm = user(), sys = system("TEST findings");
  role(issm, sys, "ISSM");
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, created_by) VALUES (?, 'cmmc-l2-c3pao', 'TEST findings', ?)", sys, issm.id).lastInsertRowid);
  addAssessor(issm, fwAssessment(aid)!, { username: "findings.c3pao", display_name: "", email: "", external_org: "TEST C3PAO", password: "correct horse battery staple 5", until: "" });
  const ext = get<User>("SELECT * FROM users WHERE username = 'findings.c3pao'")!;
  const a = fwAssessment(aid)!;
  const file = Buffer.from([
    "Practice,Objective,Finding,Rationale",
    "AC.L2-3.1.1,[a],MET,Account list examined",
    "AC.L2-3.1.1,[b],NOT MET,Shared admin account",
    "AC.L2-3.1.1,,MET,",
    "AC.L2-3.1.2,[a],MET,",
    "AC.L2-3.1.2,[b],MET,",
    "AC.L2-3.1.22,,NOT MET,Public site not reviewed",
  ].join("\n"));
  assert.throws(() => importResults(issm, a, "f.csv", file, false), /theirs to record/, "staff can't while an assessor owns the results");
  const check = importResults(ext, a, "f.csv", file, false);
  assert.match(check.problems.join(" "), /AC\.L2-3\.1\.1: the file gives MET, but its objectives give NOT MET; left alone/);
  assert.equal(fwResults(aid).size, 0, "check only changes nothing");

  const r = importResults(ext, a, "f.csv", file, true);
  assert.deepEqual([r.results, r.objectives], [2, 2]);
  const res = fwResults(aid);
  assert.equal(res.get("AC.L2-3.1.1"), undefined, "the conflicting requirement is left alone");
  assert.deepEqual(JSON.parse(res.get("AC.L2-3.1.2")!.objectives), { "3.1.2[a]": "MET", "3.1.2[b]": "MET" });
  assert.equal(res.get("AC.L2-3.1.2")!.result, "MET", "derived from the objectives");
  assert.deepEqual([res.get("AC.L2-3.1.22")!.result, res.get("AC.L2-3.1.22")!.note], ["NOT MET", "Public site not reviewed"]);

  // Fixed file: the objectives decide 3.1.1 and their notes become its note.
  const fixed = Buffer.from(["Practice,Objective,Finding,Rationale", "AC.L2-3.1.1,[a],MET,Account list examined", "AC.L2-3.1.1,[b],NOT MET,Shared admin account"].join("\n"));
  importResults(ext, a, "f.csv", fixed, true);
  const x = fwResults(aid).get("AC.L2-3.1.1")!;
  assert.equal(x.result, "NOT MET");
  assert.equal(x.note, "3.1.1[a]: Account list examined\n3.1.1[b]: Shared admin account");
  assert.equal(x.updated_by, ext.display_name);
});
