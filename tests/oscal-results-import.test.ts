// OSCAL POA&M and assessment results imports: parsing and planning (pure). Documents are hand-written in OSCAL 1.1 shape,
// with values from NIST's OSCAL metaschema (risk-status, finding target types and states).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePoam, poamPlan, parseAr, arPlan, targetOf, controlFrom, STATUS_FROM_OSCAL } from "../src/lib/oscal-results-import-core.ts";

const poamDoc = { "plan-of-action-and-milestones": {
  uuid: "11111111-1111-4111-8111-111111111111", metadata: { title: "Example POA&M", "oscal-version": "1.1.2" },
  risks: [
    { uuid: "r1", title: "Weak passwords", description: "d", statement: "s", status: "remediating", deadline: "2026-12-31T00:00:00Z", props: [{ name: "severity", value: "High" }, { name: "control-id", value: "ia-5.1" }],
      remediations: [{ uuid: "m", lifecycle: "planned", title: "Plan", description: "Enforce complexity", tasks: [{ uuid: "t1", type: "milestone", title: "GPO updated", timing: { "on-date": { date: "2026-12-15T00:00:00Z" } } }] }] },
    { uuid: "r2", title: "Old TLS", description: "d", statement: "s", status: "closed", props: [{ name: "severity", value: "Moderate" }, { name: "control-id", value: "SC-8" }] },
    { uuid: "r3", title: "Odd", description: "d", statement: "s", status: "something-else" },
  ],
  "poam-items": [
    { uuid: "p1", title: "Weak passwords", description: "Users can set short passwords.", "related-risks": [{ "risk-uuid": "r1" }] },
    { uuid: "p2", title: "Old TLS", description: "TLS 1.0 enabled.", "related-risks": [{ "risk-uuid": "r2" }], remarks: "Verified by scan 2026-11-20." },
    { uuid: "p3", title: "Odd", description: "x", "related-risks": [{ "risk-uuid": "r3" }] },
    { uuid: "own-uuid", title: "Exported", description: "x", props: [{ name: "POAM-ID", ns: "https://fedramp.gov/ns/oscal", value: "7" }] },
    { title: "no uuid" },
  ] } };

test("OSCAL POA&M: items read from poam-items and their risks, statuses mapped from OSCAL's list", () => {
  const p = parsePoam(poamDoc);
  assert.equal(p.items.length, 4);
  const [a, b, c] = p.items;
  assert.deepEqual([a.title, a.control, a.severity, a.status, a.deadline, a.remediation], ["Weak passwords", "ia-5.1", "High", "Ongoing", "2026-12-31", "Enforce complexity"]);
  assert.deepEqual(a.milestones, [{ title: "GPO updated", date: "2026-12-15" }]);
  assert.deepEqual([b.control, b.status, b.remarks], ["sc-8", "Completed", "Verified by scan 2026-11-20."]);
  assert.equal(c.status, null);
  assert.equal(p.items[3].ownId, 7);
  assert.ok(p.warnings.some((w) => /risk status outside OSCAL's list/.test(w)));
  assert.deepEqual(Object.keys(STATUS_FROM_OSCAL), ["open", "investigating", "remediating", "deviation-requested", "deviation-approved", "closed"]);
  assert.throws(() => parsePoam({ "system-security-plan": {} }), /Not an OSCAL plan of action and milestones/);
});

test("OSCAL POA&M plan: new items imported, linked items updated (fill vs overwrite), status planned separately, own exports recognized", () => {
  const items = parsePoam(poamDoc).items;
  const local = [
    { id: 3, weakness: "Weak passwords", description: "", control_id: "ia-5.1", severity: "Moderate", status: "Open", scheduled_completion: null, remediation_plan: "", ext_id: "p1" },
    { id: 4, weakness: "Old TLS", description: "TLS 1.0 enabled.", control_id: "sc-8", severity: "Moderate", status: "Ongoing", scheduled_completion: "2026-12-01", remediation_plan: "", ext_id: "p2" },
    { id: 7, weakness: "Exported", description: "x", control_id: null, severity: "Low", status: "Open", scheduled_completion: null, remediation_plan: "", ext_id: null },
  ];
  const own = (id: number) => (id === 7 ? "own-uuid" : `x-${id}`);
  const fill = poamPlan(items, local, "fill", own);
  assert.deepEqual(fill.map((r) => [r.item.uuid, r.action, r.localId ?? null]), [["p1", "Update", 3], ["p2", "Update", 4], ["p3", "Import", null], ["own-uuid", "Own", 7]]);
  assert.deepEqual(fill[0].changes.map((c) => c.field), ["description", "scheduled_completion", "remediation_plan"], "fill leaves the set severity alone");
  assert.deepEqual(fill[0].status, { from: "Open", to: "Ongoing" });
  assert.deepEqual(fill[1].status, { from: "Ongoing", to: "Completed" }); assert.deepEqual(fill[1].changes, []);
  const over = poamPlan(items, local, "overwrite", own);
  assert.ok(over[0].changes.some((c) => c.field === "severity" && c.from === "Moderate" && c.to === "High"));
});

const arDoc = { "assessment-results": {
  uuid: "a", metadata: { title: "Annual assessment", "oscal-version": "1.1.2" }, "import-ap": { href: "#x" },
  results: [{
    uuid: "res-1", title: "FY27 annual", description: "Annual", start: "2026-11-01T00:00:00Z", end: "2026-11-20T23:59:59Z",
    observations: [{ uuid: "o1", description: "Reviewed account list.", methods: ["EXAMINE"], collected: "2026-11-02T00:00:00Z" }],
    findings: [
      { uuid: "f1", title: "AC-2", description: "ok", target: { type: "objective-id", "target-id": "ac-2_obj", status: { state: "satisfied" } }, "related-observations": [{ "observation-uuid": "o1" }] },
      { uuid: "f2", title: "AC-2 a", description: "Account types not defined.", target: { type: "objective-id", "target-id": "ac-2_obj.a-1", status: { state: "not-satisfied", reason: "fail" } } },
      { uuid: "f3", title: "AU-2", description: "n/a", target: { type: "statement-id", "target-id": "au-2_smt", status: { state: "satisfied", reason: "not-applicable" } } },
      { uuid: "f4", title: "PE-3", description: "x", target: { type: "objective-id", "target-id": "pe-3_obj", status: { state: "not-satisfied" } } },
      { uuid: "f5", title: "bad", target: { type: "objective-id", "target-id": "nothing" } },
    ] }] } };

test("OSCAL assessment results: findings to control and objective results, evidence from observations", () => {
  const p = parseAr(arDoc);
  const f = p.results[0].findings;
  assert.deepEqual(f.map((x) => [x.control, x.objective, x.result]), [["ac-2", "", "Satisfied"], ["ac-2", "ac-2_obj.a-1", "Other Than Satisfied"], ["au-2", "", "Not Applicable"], ["pe-3", "", "Other Than Satisfied"]]);
  assert.equal(f[0].evidence, "Reviewed account list."); assert.equal(f[1].finding, "Account types not defined."); assert.equal(f[0].finding, "");
  assert.deepEqual([p.results[0].start, p.results[0].end], ["2026-11-01", "2026-11-20"]);
  assert.ok(p.warnings.some((w) => /1 finding\(s\) don't target/.test(w)));
  assert.deepEqual(targetOf("objective-id", "ac-2.1_obj"), { control: "ac-2.1", objective: "" });
  assert.deepEqual(targetOf("objective-id", "ac-2.1_obj.a"), { control: "ac-2.1", objective: "ac-2.1_obj.a" });
  assert.equal(controlFrom("AC-2(1)"), "ac-2.1"); assert.equal(controlFrom("nothing"), "");
  assert.throws(() => parseAr({}), /Not OSCAL assessment results/);
});

test("OSCAL assessment results plan: create, update an open import, skip a complete one, own export and out-of-scope controls", () => {
  const results = parseAr(arDoc).results;
  const selected = new Set(["ac-2", "au-2"]);
  assert.deepEqual(arPlan(results, [], selected, (id) => `x${id}`).map((r) => [r.action, r.inScope, r.outOfScope]), [["Create", 3, ["pe-3"]]]);
  assert.equal(arPlan(results, [{ id: 5, status: "In Progress", ext_id: "res-1" }], selected, (id) => `x${id}`)[0].action, "Update");
  assert.match(arPlan(results, [{ id: 5, status: "Complete", ext_id: "res-1" }], selected, (id) => `x${id}`)[0].reason!, /Complete; reopen it/);
  assert.equal(arPlan(results, [{ id: 9, status: "Complete", ext_id: null }], selected, (id) => (id === 9 ? "res-1" : "z"))[0].action, "Own");
  assert.equal(arPlan(results, [], new Set(["si-2"]), (id) => `x${id}`)[0].action, "Skip");
});

test("OSCAL POA&M in NIST's example shape: facets for likelihood, impact and risk, adjusted wins, dangling risk references reported", () => {
  // Patterns from NIST's example POA&M (usnistgov/oscal-content examples/poam): risks characterized by likelihood and
  // impact facets, and an item whose related risk isn't in the file.
  const facet = (name: string, value: string, adjusted = false) => ({ name, system: "http://csrc.nist.gov/ns/oscal", value, ...(adjusted ? { props: [{ name: "state", value: "adjusted" }] } : {}) });
  const p = parsePoam({ "plan-of-action-and-milestones": { metadata: { title: "t" },
    risks: [
      { uuid: "r1", title: "t", status: "open", characterizations: [{ facets: [facet("likelihood", "low"), facet("impact", "HIGH")] }, { facets: [facet("likelihood", "moderate", true)] }] },
      { uuid: "r2", title: "t", status: "open", characterizations: [{ facets: [facet("risk", "High"), facet("impact", "catastrophic")] }] },
    ],
    "poam-items": [
      { uuid: "i1", title: "Facets", "related-risks": [{ "risk-uuid": "r1" }] },
      { uuid: "i2", title: "Risk as severity", "related-risks": [{ "risk-uuid": "r2" }] },
      { uuid: "i3", title: "Dangling", "related-risks": [{ "risk-uuid": "missing" }] },
    ] } });
  assert.deepEqual(p.items.map((i) => [i.uuid, i.likelihood, i.impact, i.severity, i.status]), [["i1", "Moderate", "High", null, "Open"], ["i2", null, null, "High", "Open"], ["i3", null, null, null, null]]);
  for (const re of [/1 item\(s\) point at a risk the file doesn't contain/, /1 item\(s\) have no severity, so their risk rating/, /impact "catastrophic"/]) assert.ok(p.warnings.some((w) => re.test(w)), String(re));
  const plan = poamPlan(p.items, [{ id: 1, weakness: "Facets", description: "", control_id: null, severity: "Moderate", likelihood: null, impact: "Low", status: "Open", scheduled_completion: null, remediation_plan: "", ext_id: "i1" }], "fill", () => "x");
  assert.deepEqual(plan[0].changes.map((c) => [c.field, c.to]), [["likelihood", "Moderate"]], "fill keeps the impact set here");
});

test("OSCAL imports: impossible dates are dropped, and a repeated UUID is read once", () => {
  const doc = { "plan-of-action-and-milestones": { metadata: {},
    risks: [{ uuid: "r1", title: "R", status: "open", deadline: "2027-02-30T00:00:00Z", remediations: [{ tasks: [{ title: "M", timing: { "on-date": { date: "2026-13-01" } } }] }] }],
    "poam-items": [
      { uuid: "dup", title: "First", "related-risks": [{ "risk-uuid": "r1" }] },
      { uuid: "dup", title: "Second" },
      { uuid: "other", title: "Other" },
    ] } };
  const p = parsePoam(doc);
  assert.deepEqual(p.items.map((i) => i.title), ["First", "Other"]);
  assert.equal(p.items[0].deadline, null);
  assert.deepEqual(p.items[0].milestones, [{ title: "M", date: null }]);
  assert.ok(p.warnings.some((w) => /1 item\(s\) repeat a UUID/.test(w)));

  const ar = parseAr({ "assessment-results": { metadata: {}, results: [
    { uuid: "a", title: "One", start: "2026-04-31T00:00:00Z", end: "2026-05-01" },
    { uuid: "a", title: "Again" },
  ] } });
  assert.deepEqual(ar.results.map((r) => [r.title, r.start, r.end]), [["One", null, "2026-05-01"]]);
  assert.ok(ar.warnings.some((w) => /1 result\(s\) repeat a UUID/.test(w)));
});
