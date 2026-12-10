import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoles, parseRoster, planRoster, rosterCsv, nameIndex, HEAD, type Ctx } from "../src/lib/roster-core.ts";
import { roleConflicts } from "../src/lib/access-core.ts";

const ctx = (o: Partial<Ctx> = {}): Ctx => ({
  users: new Map([["isso.test", { id: 2, name: "Test ISSO", email: "isso@example.mil", edipi: null, upn: null, active: true }]]),
  edipiOwner: new Map([["1111111111", "ao.test"]]), upnOwner: new Map(),
  systems: new Map([["dma", 1], ["demo mission application", 1], ["ecs", 2]]), units: new Map([["j6 cyber", 5]]),
  held: new Set(["isso.test|1|ISSO"]), conflicts: roleConflicts, heldOn: (u, s) => (u === "isso.test" && s === 1 ? ["ISSO"] : []), ...o,
});

test("role lists", () => {
  assert.deepEqual(parseRoles("DMA:isso; Enterprise: Common:VIEW").out, [{ target: "DMA", role: "ISSO" }, { target: "Enterprise: Common", role: "VIEW" }]);
  assert.deepEqual(parseRoles("DMA; ECS:ROOT").bad, ["DMA", "ECS:ROOT"]);
});

test("reading a roster", () => {
  const { entries, errors } = parseRoster([
    ["User Name", "Display Name", "E-mail", "DoD ID", "UPN", "Roles", "Unit roles"],
    ["jane.doe", "Jane Doe", "jane.doe@example.mil", "1234 567890", "1234567890@MIL", "DMA:ISSO", "J6 Cyber:VIEW"],
    ["", "", "", "", "", "", ""],
    ["x", "", "", "", "", "", ""],
    ["bob", "", "bob@", "", "", "", ""],
    ["amy.q", "", "", "12345", "", "", ""],
    ["JANE.DOE", "", "", "", "", "", ""],
  ]);
  assert.equal(entries[0].edipi, "1234567890");
  assert.equal(entries[0].upn, "1234567890@mil");
  assert.deepEqual(entries[0].unitRoles, [{ target: "J6 Cyber", role: "VIEW" }]);
  assert.equal(errors.length, 4);
  assert.match(errors[0], /Row 4: username "x"/);
  assert.match(errors[1], /e-mail/);
  assert.match(errors[2], /10 digits/);
  assert.match(errors[3], /Row 7: JANE.DOE also appears on row 2/);
  assert.match(parseRoster([["Name"]]).errors[0], /Username column/);
});

test("planning", () => {
  const { entries } = parseRoster([[...HEAD],
    ["new.person", "New Person", "new@example.mil", "2222222222", "", "DMA:VIEW; ECS:SCA", "J6 Cyber:ISSM"],
    ["isso.test", "Test ISSO", "", "", "", "DMA:ISSO; DMA:SCA", ""],
    ["thief", "", "", "1111111111", "", "", ""],
    ["lost", "", "", "", "", "Nowhere:VIEW", "Mars:VIEW"],
  ]);
  const p = planRoster(entries, ctx());
  assert.deepEqual(p.create.map((e) => e.username), ["new.person", "thief", "lost"]);
  assert.deepEqual(p.grants.map((g) => `${g.username}@${g.systemId}:${g.role}`), ["new.person@1:VIEW", "new.person@2:SCA", "isso.test@1:SCA"]);
  assert.deepEqual(p.unitGrants.map((g) => `${g.username}@${g.unitId}:${g.role}`), ["new.person@5:ISSM"]);
  assert.match(p.warnings[0], /isso.test on DMA: Also holds ISSO.*assessor independence/);
  assert.equal(p.errors.length, 3);
  assert.match(p.errors[0], /thief's DoD ID 1111111111 already belongs to ao.test/);
  assert.match(p.errors[1], /no system named or abbreviated "Nowhere"/);
  assert.match(p.errors[2], /no organization unit named "Mars"/);
});

test("updates and unchanged rows", () => {
  const { entries } = parseRoster([[...HEAD], ["isso.test", "Test ISSO", "new@example.mil", "3333333333", "", "DMA:ISSO", ""]]);
  const p = planRoster(entries, ctx());
  assert.deepEqual(p.update[0].fields, ["email", "DoD ID"]);
  const same = planRoster(parseRoster([[...HEAD], ["isso.test", "", "", "", "", "dma:ISSO", ""]]).entries, ctx());
  assert.equal(same.unchanged, 1);
  const owned = planRoster(parseRoster([[...HEAD], ["isso.test", "", "", "4444444444", "", "", ""]]).entries, ctx({ users: new Map([["isso.test", { id: 2, name: "Test ISSO", email: null, edipi: "5555555555", upn: null, active: false }]]) }));
  assert.match(owned.errors[0], /already has DoD ID 5555555555/);
  assert.match(owned.warnings[0], /disabled/);
});

test("roster CSV round trip", () => {
  const text = rosterCsv([{ username: "a.b", name: "Doe, Jane", email: null, edipi: "1234567890", upn: null, roles: "DMA:ISSO; ECS:VIEW", unitRoles: "" }]);
  assert.match(text, /^Username,Name,Email,DoD ID \(EDIPI\),UPN,System roles,Unit roles\r\na\.b,"Doe, Jane",,1234567890,,DMA:ISSO; ECS:VIEW,\r\n$/);
});

test("rows above the header are skipped", () => {
  const { entries, errors } = parseRoster([["CUI"], [], [...HEAD], ["a.b", "A B", "", "", "", "", ""], ["bad name!", "", "", "", "", "", ""]]);
  assert.deepEqual(entries.map((e) => e.username), ["a.b"]);
  assert.match(errors[0], /Row 5:/);
});

test("the roster export cannot carry a spreadsheet formula, and round-trips", () => {
  const out = rosterCsv([{ username: "evil.user", name: '=HYPERLINK("http://x","click")', email: null, edipi: null, upn: null, roles: "", unitRoles: "" }]);
  const line = out.split("\r\n")[1];
  assert.ok(line.startsWith('evil.user,"\'=HYPERLINK('), line);
  const { entries } = parseRoster([[...HEAD], ["evil.user", "'=HYPERLINK(\"http://x\",\"click\")", "", "", "", "", ""]]);
  assert.equal(entries[0].name, '=HYPERLINK("http://x","click")', "the import takes the apostrophe off again");
  assert.equal(parseRoster([[...HEAD], ["pat.lee", "O'Brien", "", "", "", "", ""]]).entries[0].name, "O'Brien", "other apostrophes stay");
});

test("a system or unit name two records share is refused, not resolved to either", () => {
  const systems = nameIndex([["HR Portal", 3], ["HRP", 3], ["Payroll", 4], ["HRP", 4], ["Cyber", 7]]);
  assert.deepEqual([systems.get("hr portal"), systems.get("hrp"), systems.get("payroll")], [3, null, 4]);
  const { entries } = parseRoster([["User Name", "Roles", "Unit roles"], ["isso.test", "HRP:ISSO; HR Portal:VIEW", "Cyber:VIEW"]]);
  const plan = planRoster(entries, ctx({ systems, units: nameIndex([["Cyber", 8], ["cyber", 9]]) }));
  assert.equal(plan.errors.length, 2);
  assert.match(plan.errors[0], /more than one system is named or abbreviated "HRP"/);
  assert.match(plan.errors[1], /more than one organization unit is named "Cyber"/);
  assert.deepEqual(plan.grants.map((g) => [g.systemId, g.role]), [[3, "VIEW"]]);
});

test("a unit role listed twice on one row is planned once", () => {
  const { entries } = parseRoster([[...HEAD], ["new.person", "", "", "", "", "", "J6 Cyber:VIEW; j6 cyber:VIEW"]]);
  const p = planRoster(entries, ctx());
  assert.deepEqual(p.unitGrants.map((g) => `${g.username}@${g.unitId}:${g.role}`), ["new.person@5:VIEW"]);
});
