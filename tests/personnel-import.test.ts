import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePersonnel, personCsvRow, eligibilityOf, investigationOf, PERSON_CSV_HEAD } from "../src/lib/personnel-core.ts";

const today = "2026-11-29";
const users = [{ id: 1, username: "issm.test", email: "issm@example.mil" }, { id: 2, username: "isso.test", email: "isso@example.mil" }, { id: 3, username: "ao.test", email: null }];

test("values from a security office roster", () => {
  assert.equal(eligibilityOf("TS/SCI"), "Top Secret", "SCI is an access; the eligibility is Top Secret");
  assert.equal(eligibilityOf("ts"), "Top Secret");
  assert.equal(eligibilityOf("secret"), "Secret");
  assert.equal(eligibilityOf(""), "");
  assert.equal(eligibilityOf("Interim Secret"), "Secret", "interim reads as the level");
  assert.equal(eligibilityOf("Interim"), null, "interim alone is not a level");
  assert.equal(investigationOf("T5R"), "Tier 5");
  assert.equal(investigationOf("tier 3"), "Tier 3");
  assert.equal(investigationOf("SSBI"), "Tier 5", "legacy names map to the tier that replaced them");
  assert.equal(investigationOf("NACLC"), "Tier 3");
  assert.equal(investigationOf("ANACI"), "Tier 3");
  assert.equal(investigationOf("BI"), null, "anything else is not guessed");
});

test("rows are matched by username, or by email when no username is given", () => {
  const rows = [
    ["Personnel roster"],
    ["Username", "Email", "Clearance", "Tier", "CV", "SF-312", "Notes"],
    ["ISSM.test", "", "Secret", "T3", "yes", "2020-01-15", "per DISS"],
    ["", "isso@example.mil", "TS/SCI", "T5R", "no", "03/01/2021", ""],
    [],
  ];
  const { entries, errors } = parsePersonnel(rows, users, today);
  assert.deepEqual(errors, []);
  assert.deepEqual(entries, [
    { user_id: 1, username: "issm.test", fields: { eligibility: "Secret", interim: 0, investigation: "Tier 3", cv_enrolled: 1, nda_signed_on: "2020-01-15", notes: "per DISS" } },
    { user_id: 2, username: "isso.test", fields: { eligibility: "Top Secret", interim: 0, investigation: "Tier 5", cv_enrolled: 0, nda_signed_on: "2021-03-01", notes: "" } },
  ], "only the columns present are set; header found below a title row");
});

test("every problem is reported", () => {
  const rows = [
    ["Username", "Eligibility", "Investigation Closed", "Continuous Vetting"],
    ["nobody", "Secret", "", ""],
    ["issm.test", "Provisional", "2027-01-01", "maybe"],
    ["issm.test", "Secret", "", ""],
    ["isso.test", "Secret", "not a date", ""],
  ];
  const { errors } = parsePersonnel(rows, users, today);
  assert.deepEqual(errors, [
    "Row 2: no account with username nobody.",
    'Row 3: eligibility "Provisional" is not one of None, Confidential, Secret, Top Secret, or one of them marked Interim.',
    "Row 3: 2027-01-01 is in the future.",
    'Row 3: continuous vetting "maybe" is not yes or no.',
    "Row 4: issm.test appears more than once.",
    'Row 5: "not a date" is not a date.',
  ]);
  assert.deepEqual(parsePersonnel([["Name", "Eligibility"]], users, today).errors, ["No header row with a Username, Email or DoD ID column."]);
  assert.deepEqual(parsePersonnel([["Username", "Name"], ["issm.test", "x"]], users, today).errors, ["No personnel columns found (such as Eligibility, Investigation, SF 312 Signed)."]);
});

test("the export reads back as the same record", () => {
  const u = { username: "issm.test", display_name: "Test ISSM", email: "issm@example.mil" };
  const rec = { eligibility: "Secret", investigation: "Tier 3", investigated_on: "2014-05-01", cv_enrolled: 1, nda_signed_on: "2014-06-01", debriefed_on: null, verified_on: "2026-11-01", verified_in: "DISS", notes: "", interim: 1 };
  const row = personCsvRow(u, rec);
  assert.equal(row.length, PERSON_CSV_HEAD.length);
  const { entries, errors } = parsePersonnel([PERSON_CSV_HEAD, row], users, today);
  assert.deepEqual(errors, []);
  assert.deepEqual(entries[0].fields, rec);
  assert.deepEqual(personCsvRow(u, undefined).slice(3), Array(PERSON_CSV_HEAD.length - 3).fill(""), "no record: blank cells");
  assert.equal(personCsvRow({ ...u, active: 0 }, rec)[PERSON_CSV_HEAD.indexOf("Account Active")], "No", "the account's state is exported");
  assert.equal(parsePersonnel([PERSON_CSV_HEAD, personCsvRow({ ...u, active: 0 }, rec)], users, today).errors.length, 0, "and ignored on import");
});

test("interim eligibility from the eligibility cell, or from an Interim column", () => {
  const one = parsePersonnel([["Username", "Eligibility"], ["issm.test", "Interim Secret"], ["isso.test", "Secret"]], users, today);
  assert.deepEqual(one.entries.map((e) => e.fields), [{ eligibility: "Secret", interim: 1 }, { eligibility: "Secret", interim: 0 }]);
  const two = parsePersonnel([["Username", "Eligibility", "Interim"], ["issm.test", "Interim Secret", "no"], ["isso.test", "Top Secret", "yes"]], users, today);
  assert.deepEqual(two.entries.map((e) => e.fields), [{ eligibility: "Secret", interim: 0 }, { eligibility: "Top Secret", interim: 1 }], "the Interim column decides");
  assert.match(parsePersonnel([["Username", "Interim"], ["issm.test", "sometimes"]], users, today).errors[0], /interim "sometimes" is not yes or no/);
});

test("header names from other rosters, and CE for continuous vetting", () => {
  const { entries, errors } = parsePersonnel([["Username", "Eligibility Level", "Investigation Close Date", "CE Enrolled", "SF 312 Date"], ["issm.test", "Secret", "2020-01-02", "yes", "2020-02-01"]], users, today);
  assert.deepEqual(errors, []);
  assert.deepEqual(entries[0].fields, { eligibility: "Secret", interim: 0, investigated_on: "2020-01-02", cv_enrolled: 1, nda_signed_on: "2020-02-01" });
});

test("rows can be matched by DoD ID (EDIPI)", () => {
  const withIds = [{ id: 1, username: "issm.test", email: null, edipi: "1234567890" }, { id: 2, username: "isso.test", email: null, edipi: null }];
  const { entries, errors } = parsePersonnel([["DoD ID (EDIPI)", "Eligibility"], ["1234567890", "Secret"], ["9999999999", "Secret"]], withIds, today);
  assert.deepEqual(entries.map((e) => e.username), ["issm.test"]);
  assert.deepEqual(errors, ["Row 3: no account with DoD ID 9999999999."]);
  assert.equal(personCsvRow({ username: "a", display_name: "A", email: null, edipi: "1234567890" }, undefined)[PERSON_CSV_HEAD.indexOf("DoD ID (EDIPI)")], "1234567890");
});

test("a Name that differs from the account is noted, not refused", () => {
  const us = [{ id: 1, username: "issm.test", email: null, display_name: "Test ISSM" }];
  const { entries, errors } = parsePersonnel([["Username", "Name", "Eligibility"], ["issm.test", "Someone Else", "Secret"], ], us, today);
  assert.deepEqual(errors, []);
  assert.equal(entries[0].nameNote, 'row 2 says "Someone Else" for issm.test (Test ISSM)');
  assert.equal(parsePersonnel([["Username", "Name", "Eligibility"], ["issm.test", "test issm", "Secret"]], us, today).entries[0].nameNote, undefined, "case doesn't matter");
});

test("an email or DoD ID that two accounts share is refused, not given to the last account", () => {
  const people = [
    { id: 1, username: "pat.admin", email: "pat@example.mil", edipi: "1234567890" },
    { id: 2, username: "pat.user", email: "PAT@example.mil", edipi: "1234567890" },
    { id: 3, username: "lee.user", email: "lee@example.mil", edipi: "2222222222" },
  ];
  const rows = [["Username", "Email", "DoD ID", "Clearance"], ["", "pat@example.mil", "", "Secret"], ["", "", "1234567890", "Secret"], ["", "lee@example.mil", "", "Secret"], ["pat.user", "pat@example.mil", "", "Secret"]];
  const { entries, errors } = parsePersonnel(rows, people, today);
  assert.deepEqual(entries.map((e) => e.username), ["lee.user", "pat.user"], "a unique email, or a username, still matches");
  assert.deepEqual(errors, [
    "Row 2: 2 accounts have email pat@example.mil (pat.admin, pat.user); give the username.",
    "Row 3: 2 accounts have DoD ID 1234567890 (pat.admin, pat.user); give the username.",
  ]);
});
