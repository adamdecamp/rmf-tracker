import { test } from "node:test";
import assert from "node:assert/strict";
import { tokens, citedRefs, textSuggestions, carriedSuggestions, mergeSuggestions, pairKey } from "../src/lib/map-suggest-core.ts";
import { editionDiff } from "../src/lib/profiles-core.ts";

const controls = [
  { id: 1, ref: "ORG-AC-01", title: "Account management", statement: "Accounts are requested, approved, reviewed quarterly and disabled when staff leave. Implements AC-2." },
  { id: 2, ref: "ORG-IR-01", title: "Incident response plan", statement: "An incident response plan is tested every year and incidents are reported to the response team." },
  { id: 3, ref: "ORG-PE-01", title: "Badge access to facilities", statement: "Physical entry uses badges and visitor logs." },
];
const reqs = [
  { ref: "D1", title: "Identity", text: "", kind: "Domain" },
  { ref: "R1", title: "User accounts", text: "Review user accounts periodically and disable accounts of departed staff (see AC-2).", kind: "Requirement" },
  { ref: "R2", title: "Incident handling", text: "Maintain and test an incident response plan; report incidents.", kind: "Requirement" },
  { ref: "R3", title: "Cryptography", text: "Protect keys with approved modules.", kind: "Requirement" },
];

test("tokens drop boilerplate and stem lightly; cited identifiers are found", () => {
  assert.deepEqual(tokens("The organization shall review Accounts and policies"), ["review", "account"]);
  assert.deepEqual(citedRefs("Implements AC-2, AC-02(4) and 3.1.1; see A.5.15 and version 4.0.1."), ["AC-2", "AC-2(4)", "3.1.1", "A.5.15", "4.0.1"]);
});

test("text suggestions: the matching control first, with its basis; domains, mapped and dismissed pairs and unrelated controls left out", () => {
  const out = textSuggestions(controls, reqs, new Set());
  const r1 = out.filter((s) => s.req_ref === "R1"), r2 = out.filter((s) => s.req_ref === "R2");
  assert.equal(r1[0].control_id, 1); assert.deepEqual(r1[0].refs, ["AC-2"]); assert.match(r1[0].basis, /both cite AC-2/);
  assert.equal(r2[0].control_id, 2); assert.equal(r2[0].confidence, "Low", "wording alone is low confidence");
  assert.ok(out.every((s) => s.req_ref !== "D1"), "no suggestion for a heading");
  assert.ok(out.every((s) => s.req_ref !== "R3"), "nothing shares enough wording with R3");
  assert.ok(out.every((s) => s.relation === "Supporting" && s.limitations), "never suggested as Full");
  const skipped = textSuggestions(controls, reqs, new Set([pairKey(1, "R1")]));
  assert.ok(!skipped.some((s) => s.control_id === 1 && s.req_ref === "R1"));
  assert.deepEqual(textSuggestions([], reqs, new Set()), []);
});

test("carried from an earlier edition: unchanged text keeps confidence, changed text is low, removed requirements are not carried", () => {
  const old = [{ ref: "R1", title: "User accounts", text: "Review accounts.", kind: "Requirement" }, { ref: "R2", title: "Incidents", text: "Old text.", kind: "Requirement" }, { ref: "R9", title: "Gone", text: "", kind: "Requirement" }];
  const neu = [{ ref: "R1", title: "User  accounts", text: "review accounts.", kind: "Requirement" }, { ref: "R2", title: "Incidents", text: "New text.", kind: "Requirement" }];
  const acc = [
    { control_id: 1, req_ref: "R1", relation: "Full" as const, limitations: "", confidence: "High" as const },
    { control_id: 2, req_ref: "R2", relation: "Partial" as const, limitations: "No tabletop", confidence: "High" as const },
    { control_id: 3, req_ref: "R9", relation: "Full" as const, limitations: "", confidence: "High" as const },
  ];
  const out = carriedSuggestions("2013", old, neu, acc, new Set());
  assert.equal(out.length, 2);
  assert.equal(out[0].confidence, "High"); assert.equal(out[0].relation, "Full"); assert.match(out[0].basis, /edition 2013.*unchanged/);
  assert.equal(out[1].confidence, "Low"); assert.equal(out[1].limitations, "No tabletop"); assert.match(out[1].basis, /changed/);
  assert.equal(carriedSuggestions("2013", old, neu, acc, new Set([pairKey(1, "R1"), pairKey(2, "R2")])).length, 0);
});

test("merge prefers a carried suggestion to a text one for the same pair, and lists carried first", () => {
  const t = textSuggestions(controls, reqs, new Set());
  const c = carriedSuggestions("1", reqs, reqs, [{ control_id: 1, req_ref: "R1", relation: "Full", limitations: "", confidence: "Medium" }], new Set());
  const m = mergeSuggestions(c, t);
  assert.equal(m[0].source, "Earlier edition");
  assert.equal(m.filter((s) => s.control_id === 1 && s.req_ref === "R1").length, 1);
});

test("edition diff by identifier", () => {
  const d = editionDiff(
    [{ ref: "A", title: "x", text: "one", kind: "R" }, { ref: "B", title: "y", text: "two", kind: "R" }, { ref: "C", title: "z", text: "", kind: "R" }],
    [{ ref: "A", title: "X", text: "one ", kind: "R" }, { ref: "B", title: "y", text: "2", kind: "R" }, { ref: "D", title: "new", text: "", kind: "R" }]);
  assert.deepEqual(d, { added: ["D"], removed: ["C"], changed: ["B"], same: 1 });
});

import { norm80053, referenceSuggestions } from "../src/lib/map-suggest-core.ts";
test("reference mapping: SP 800-53 identifiers normalized; a control citing a listed control (or its base, or family) is suggested", () => {
  assert.equal(norm80053("AC-02"), "AC-2"); assert.equal(norm80053("CP-02(08)"), "CP-2(8)"); assert.equal(norm80053("PT"), "PT"); assert.equal(norm80053("SP 800-53"), null);
  const controls = [
    { id: 1, ref: "ORG-1", title: "Account management", statement: "Accounts are managed per AC-2 and AC-2(3)." },
    { id: 2, ref: "ORG-2", title: "Privacy notices", statement: "Meets PT-5." },
    { id: 3, ref: "ORG-3", title: "Backups", statement: "No 800-53 citation here." },
  ];
  const reqs = [{ ref: "PR.AA-01", title: "", text: "Identities and credentials are managed", kind: "Requirement" }, { ref: "GV.OC-03", title: "", text: "Legal requirements", kind: "Requirement" }, { ref: "PR", title: "Protect", text: "", kind: "Domain" }];
  const pairs = [{ req_ref: "PR.AA-01", ref: "AC-02" }, { req_ref: "GV.OC-03", ref: "PT" }, { req_ref: "PR", ref: "AC-02" }];
  const s = referenceSuggestions(controls, reqs, pairs, new Set(), "TEST source");
  assert.deepEqual(s.map((x) => [x.control_id, x.req_ref, x.confidence]), [[1, "PR.AA-01", "Medium"], [2, "GV.OC-03", "Low"]]);
  assert.match(s[0].basis, /TEST source lists SP 800-53 AC-2, AC-2\(3\) for PR\.AA-01; this control cites AC-2, AC-2\(3\)/);
  assert.match(s[1].basis, /the PT family/);
  assert.equal(referenceSuggestions(controls, reqs, pairs, new Set(["1|PR.AA-01"]), "x").length, 1, "already mapped or dismissed pairs are skipped");
  const merged = mergeSuggestions([{ ...s[0], source: "Text similarity", score: 0.9 }], s);
  assert.equal(merged.find((x) => x.control_id === 1)!.source, "Reference mapping", "a reference beats shared wording for the same pair");
});

import { resolve, crosswalkSuggestions, CROSSWALK } from "../src/lib/crosswalk-core.ts";
test("crosswalk: ISO identifiers resolve without confusing Annex A and clauses; editions must match", () => {
  const iso = CROSSWALK.find((s) => s.source === "ISO/IEC 27001:2022")!;
  assert.deepEqual(resolve(iso.items("Annex A Controls: 5.1"), ["A.5.1", "5.1", "A.5.15"]), ["A.5.1"]);
  assert.deepEqual(resolve(iso.items("Mandatory Clause: 7.1, 7.2"), ["A.5.1", "7.1", "7.2"]), ["7.1", "7.2"]);
  assert.deepEqual(resolve(iso.items("Mandatory Clause: 5.1"), ["5.1", "5.2"]), [], "without an A. prefix a clause can't be told from Annex A, so it isn't matched");
  assert.deepEqual(resolve(iso.items("Control 5.11"), ["5.11"]), ["5.11"]);
  assert.deepEqual(iso.items("Annex A Controls: None"), []);
  assert.deepEqual(resolve(iso.items("Mandatory Clause: 4.2(a)"), ["A.5.1", "4.2"]), ["4.2"]);
  assert.equal(iso.edition!("2013"), false); assert.equal(CROSSWALK.find((s) => s.source === "CIS Controls v8.1")!.edition!("8.1"), true);
  const csf = { family: "nist-csf", edition: "2.0", title: "CSF", reqs: [{ ref: "PR.AA-05", kind: "Requirement" }], accepted: new Map<string, number[]>() };
  const pci = { family: "pci-dss", edition: "4.0.1", title: "PCI DSS", reqs: [{ ref: "7.2.1", kind: "Requirement" }], accepted: new Map([["7.2.1", [9]]]) };
  const rows = [{ sub: "PR.AA-05", source: "PCI DSS", ref: "7.2.1" }];
  const s = crosswalkSuggestions(csf, rows, null, [pci], new Set(), "TEST refs");
  assert.deepEqual(s.map((x) => [x.control_id, x.req_ref, x.confidence]), [[9, "PR.AA-05", "Low"]], "PCI DSS names no version: Low");
  assert.equal(crosswalkSuggestions(csf, rows, null, [pci], new Set(["9|PR.AA-05"]), "x").length, 0);
  const back = crosswalkSuggestions({ ...pci, accepted: new Map() }, rows, { ...csf, accepted: new Map([["PR.AA-05", [4]]]) }, [], new Set(), "TEST refs");
  assert.deepEqual(back.map((x) => [x.control_id, x.req_ref]), [[4, "7.2.1"]]);
});
