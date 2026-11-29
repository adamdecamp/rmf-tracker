import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPerson, eligibilityNeeded, investigationDue, oneOf, separationProblems, personnelReminders, verificationStale, ELIGIBILITY, type PersonRecord } from "../src/lib/personnel-core.ts";

const today = "2026-11-29";
const p = (o: Partial<PersonRecord> = {}): PersonRecord => ({
  user_id: 1, eligibility: "Secret", investigation: "Tier 3", investigated_on: "2022-03-01", cv_enrolled: 1, nda_signed_on: "2022-04-01",
  verified_on: "2026-10-01", verified_in: "DISS", notes: "", ...o,
});

test("only classified systems call for eligibility", () => {
  assert.equal(eligibilityNeeded("Secret"), "Secret");
  assert.equal(eligibilityNeeded("Top Secret"), "Top Secret");
  assert.equal(eligibilityNeeded("Confidential"), "Confidential");
  for (const c of ["Unclassified", "CUI", ""]) assert.equal(eligibilityNeeded(c), null);
});

test("a classified system needs a record, enough eligibility and an SF 312", () => {
  assert.match(checkPerson(undefined, "Secret", today).problems[0], /No personnel security record; a Secret system needs Secret/);
  assert.equal(checkPerson(undefined, "CUI", today).tone, "ok", "no record is fine where no eligibility is needed");
  assert.equal(checkPerson(p(), "Secret", today).tone, "ok");
  assert.equal(checkPerson(p(), "Confidential", today).tone, "ok", "higher eligibility covers a lower classification");
  assert.match(checkPerson(p(), "Top Secret", today).problems.join(), /Secret eligibility; a Top Secret system needs Top Secret/);
  assert.match(checkPerson(p({ eligibility: "None" }), "Secret", today).problems.join(), /No eligibility; a Secret system/);
  assert.match(checkPerson(p({ eligibility: "" }), "Secret", today).problems.join(), /Eligibility not recorded/);
  assert.match(checkPerson(p({ nda_signed_on: null }), "Secret", today).problems.join(), /No SF 312/);
  assert.equal(checkPerson(p({ nda_signed_on: null }), "CUI", today).tone, "ok", "the SF 312 is for classified access");
});

test("an investigation goes out of date only without continuous vetting", () => {
  assert.equal(investigationDue(p()), null, "enrolled in continuous vetting");
  assert.equal(investigationDue(p({ cv_enrolled: 0 })), "2032-03-01", "Tier 3: ten years");
  assert.equal(investigationDue(p({ cv_enrolled: 0, investigation: "Tier 5" })), "2027-03-01", "Tier 5: five years");
  assert.equal(investigationDue(p({ cv_enrolled: 0, investigation: "Tier 1" })), null, "no interval known");
  const old = checkPerson(p({ cv_enrolled: 0, investigation: "Tier 5", eligibility: "Top Secret", investigated_on: "2020-06-01" }), "Top Secret", today);
  assert.equal(old.tone, "warn");
  assert.match(old.warnings.join(), /Tier 5 investigation from 2020-06-01 was due for reinvestigation on 2025-06-01/);
  assert.equal(checkPerson(p({ cv_enrolled: 0, investigated_on: "2016-11-29" }), "Secret", today).tone, "warn", "due on the day itself");
});

test("eligibility and investigation tier should agree", () => {
  assert.match(checkPerson(p({ eligibility: "Top Secret" }), "Top Secret", today).warnings.join(), /rests on a Tier 5 investigation; the record shows Tier 3/);
  assert.match(checkPerson(p({ investigation: "Tier 1" }), "Secret", today).warnings.join(), /Tier 3 investigation or higher; the record shows Tier 1/);
  assert.match(checkPerson(p({ investigation: "" }), "Secret", today).warnings.join(), /Investigation not recorded/);
  assert.match(checkPerson(p({ investigated_on: "2027-01-01" }), "CUI", today).warnings.join(), /in the future/);
});

test("values are matched without regard to case and refused when unknown", () => {
  assert.equal(oneOf(ELIGIBILITY, " top secret "), "Top Secret");
  assert.equal(oneOf(ELIGIBILITY, "TS/SCI"), "");
});

test("a disabled account gives up its roles and is debriefed if it signed an SF 312 (PS-4)", () => {
  assert.deepEqual(separationProblems({ systems: 0, nda_signed_on: null, debriefed_on: null }), []);
  assert.deepEqual(separationProblems({ systems: 0, nda_signed_on: "2020-01-01", debriefed_on: "2026-11-01" }), []);
  assert.match(separationProblems({ systems: 2, nda_signed_on: null, debriefed_on: null })[0], /Still holds roles on 2 systems/);
  assert.match(separationProblems({ systems: 1, nda_signed_on: null, debriefed_on: null })[0], /on 1 system;/);
  assert.match(separationProblems({ systems: 0, nda_signed_on: "2020-01-01", debriefed_on: null })[0], /no security debriefing/);
  assert.match(separationProblems({ systems: 0, nda_signed_on: "2020-01-01", debriefed_on: "2019-01-01" })[0], /before the SF 312 date/);
});

test("administrators get counts, never names or dates, in the reminder digest", () => {
  assert.deepEqual(personnelReminders({ notCleared: 0, investigationsDue: 0, leavers: 0 }), []);
  const rs = personnelReminders({ notCleared: 2, investigationsDue: 1, leavers: 1 });
  assert.deepEqual(rs.map((r) => r.title), [
    "2 accounts hold roles on classified systems without the eligibility or SF 312 they need (PS-3, PS-6).",
    "1 investigation is past the reinvestigation date without continuous vetting (PS-3).",
    "1 disabled account still holds system roles or owes a security debriefing (PS-4).",
  ]);
  for (const r of rs) { assert.deepEqual(r.roles, ["ADMIN"]); assert.equal(r.system_id, 0); assert.equal(r.kind, "Personnel"); }
  assert.equal(rs[2].path, "/admin/personnel#disabled");
});

test("the singular reminder reads correctly", () => {
  assert.equal(personnelReminders({ notCleared: 1, investigationsDue: 0, leavers: 0 })[0].title, "1 account holds a role on a classified system without the eligibility or SF 312 it needs (PS-3, PS-6).");
});

test("interim eligibility counts toward the level and is flagged", () => {
  const k = checkPerson(p({ interim: 1 }), "Secret", today);
  assert.equal(k.problems.length, 0);
  assert.match(k.warnings.join(), /Interim Secret eligibility: access rests on it until the final determination/);
  assert.equal(checkPerson(p({ interim: 1, eligibility: "None" }), "CUI", today).tone, "ok", "interim with no eligibility says nothing");
});

test("unit roles held by a disabled account are flagged too (PS-4)", () => {
  assert.match(separationProblems({ systems: 0, units: 2, nda_signed_on: null, debriefed_on: null })[0], /Still holds roles on 2 organization units, which reach every system under them/);
  assert.match(separationProblems({ systems: 0, units: 1, nda_signed_on: null, debriefed_on: null })[0], /on 1 organization unit,/);
  assert.deepEqual(separationProblems({ systems: 0, units: 0, nda_signed_on: null, debriefed_on: null }), []);
});

test("what a disabled account still owns is left to do (PS-4)", () => {
  assert.deepEqual(separationProblems({ systems: 0, owns: { poams: 2, certs: 1, facilities: 0 }, nda_signed_on: null, debriefed_on: null }),
    ["Still owns 2 open POA&M items, 1 certificate; give them a new owner (PS-4)."]);
  assert.deepEqual(separationProblems({ systems: 0, owns: { poams: 0, certs: 0, facilities: 0 }, nda_signed_on: null, debriefed_on: null }), []);
});

test("owned controls and open conditions are left to do too", () => {
  assert.deepEqual(separationProblems({ systems: 0, owns: { poams: 0, certs: 0, facilities: 1, controls: 3, conditions: 1 }, nda_signed_on: null, debriefed_on: null }),
    ["Still owns 3 controls, 1 open condition of authorization, 1 facility; give them a new owner (PS-4)."]);
});

test("a debriefing ends classified access unless a later SF 312 is recorded", () => {
  const k = checkPerson(p({ debriefed_on: "2026-06-01" }), "Secret", today);
  assert.equal(k.tone, "bad");
  assert.ok(k.problems.some((x) => x.includes("Debriefed on 2026-06-01")));
  assert.ok(!checkPerson(p({ debriefed_on: "2023-01-01", nda_signed_on: "2024-02-01" }), "Secret", today).problems.some((x) => x.includes("Debriefed")), "re-signed after the debriefing");
  assert.ok(!checkPerson(p({ debriefed_on: "2026-06-01" }), "", today).problems.length, "not classified: nothing to remove");
  assert.ok(checkPerson(p({ debriefed_on: "2027-01-01" }), "", today).warnings.some((x) => x.includes("in the future")));
});

test("a record not verified for over a year is flagged on a classified system", () => {
  assert.ok(checkPerson(p({ verified_on: "2025-06-01" }), "Secret", today).warnings.some((x) => x.includes("over a year ago")));
  assert.ok(!checkPerson(p({ verified_on: "2025-12-01" }), "Secret", today).warnings.some((x) => x.includes("over a year ago")));
  assert.ok(!checkPerson(p({ verified_on: "2025-06-01" }), "", today).warnings.length, "unclassified system");
  assert.ok(checkPerson(p({ verified_on: "2027-01-01" }), "Secret", today).warnings.some((x) => x.includes("Verified-on date")));
});

test("verificationStale and its digest line", () => {
  assert.equal(verificationStale(p({ verified_on: "2025-11-28" }), today), true);
  assert.equal(verificationStale(p({ verified_on: "2025-11-30" }), today), false);
  assert.equal(verificationStale(p({ verified_on: null }), today), false, "never verified is not stale here");
  assert.equal(verificationStale(p({ verified_on: "2027-01-01" }), today), false, "future dates are flagged on their own");
  assert.equal(verificationStale(undefined, today), false);
  const [r] = personnelReminders({ notCleared: 0, investigationsDue: 0, leavers: 0, staleVerifications: 3 });
  assert.equal(r.title, "3 records for people on classified systems last verified over a year ago (PS-3).");
  assert.equal(r.urgency, "Due soon");
  assert.equal(r.path, "/admin/personnel?show=stale");
});

test("open integration findings count as owned work for a disabled account", () => {
  const [p] = separationProblems({ systems: 0, owns: { poams: 0, certs: 0, facilities: 0, findings: 2 }, nda_signed_on: null, debriefed_on: null });
  assert.equal(p, "Still owns 2 open integration findings; give them a new owner (PS-4).");
  assert.deepEqual(separationProblems({ systems: 0, owns: { poams: 0, certs: 0, facilities: 0, findings: 0 }, nda_signed_on: null, debriefed_on: null }), []);
});

test("evidence requests waiting on a disabled account are listed", () => {
  const [p] = separationProblems({ systems: 0, owns: { poams: 1, certs: 0, facilities: 0, evidence: 1 }, nda_signed_on: null, debriefed_on: null });
  assert.equal(p, "Still owns 1 open POA&M item, 1 evidence request to answer; give them a new owner (PS-4).");
});

test("assessments a disabled account still leads are listed", () => {
  const [p] = separationProblems({ systems: 0, owns: { poams: 0, certs: 0, facilities: 0, assessments: 2 }, nda_signed_on: null, debriefed_on: null });
  assert.equal(p, "Still owns 2 assessments to lead; give them a new owner (PS-4).");
});
