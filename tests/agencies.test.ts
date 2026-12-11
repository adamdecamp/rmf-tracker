import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENCIES, AGENCY_NA, AGENCY_NAMES, agencyOptions, agencyLabel, agencyProblem, agencyChain, agencyFrameworks } from "../src/lib/agencies-core.ts";
import { ISSUING_ORGS } from "../src/lib/profiles-core.ts";

test("agencies: the government issuers of framework profiles, each with its full name; standards bodies are left out", () => {
  for (const a of AGENCIES) assert.ok((ISSUING_ORGS as readonly string[]).includes(a), a);
  for (const a of AGENCIES) assert.ok(AGENCY_NAMES[a], `no full name for ${a}`);
  for (const x of ["ISO/IEC", "PCI SSC", "OWASP", "EU", "California", "U.S. Congress", "NERC"]) assert.ok(!(AGENCIES as readonly string[]).includes(x), x);
  for (const x of ["DoD", "Army", "VA", "DHS", "NASA"]) assert.ok((AGENCIES as readonly string[]).includes(x), x);
  const opts = agencyOptions();
  assert.equal(opts[0].v, AGENCY_NA, "N/A comes first");
  assert.equal(opts.length, AGENCIES.length + 1);
  assert.equal(opts.find((o) => o.v === "DAF")!.l, "DAF (Department of the Air Force)");
});

test("agencies: an answer is an agency from the list or N/A; blank and unknown are refused", () => {
  assert.equal(agencyProblem("VA"), null);
  assert.equal(agencyProblem(AGENCY_NA), null);
  assert.match(agencyProblem("")!, /or N\/A/);
  assert.match(agencyProblem("Space Command")!, /from the list/);
  assert.match(agencyProblem("ISO")!, /from the list/, "an issuer that isn't an agency");
  assert.equal(agencyLabel(null), "Not answered");
  assert.equal(agencyLabel(AGENCY_NA), "N/A");
  assert.equal(agencyLabel("VA"), "VA (Department of Veterans Affairs)");
});

test("agencies: frameworks are suggested from the agency and the departments above it, nearest first", () => {
  assert.deepEqual(agencyChain("USMC"), ["USMC", "DON", "DoD"]);
  assert.deepEqual(agencyChain("VA"), ["VA"]);
  assert.deepEqual(agencyChain(AGENCY_NA), []);
  assert.deepEqual(agencyChain(null), []);
  assert.deepEqual(agencyFrameworks(AGENCY_NA), []);
  const army = agencyFrameworks("Army");
  assert.ok(army.some((f) => f.family === "army-ar-25-2" && f.issuer === "Army"));
  assert.ok(army.some((f) => f.issuer === "DoD"), "DoD's frameworks bind an Army system too");
  assert.ok(army.findIndex((f) => f.issuer === "Army") < army.findIndex((f) => f.issuer === "DoD"));
  assert.ok(!army.some((f) => f.issuer === "NIST"), "government-wide publications aren't suggested from the agency");
  const nnsa = agencyFrameworks("NNSA").map((f) => f.family);
  assert.deepEqual(nnsa.slice(0, 1), ["nnsa-sd205-1"]);
  assert.ok(nnsa.includes("doe-o205-1"));
});
