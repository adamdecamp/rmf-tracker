import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSsp, sspPlan, type LocalRow } from "../src/lib/oscal-import-core.ts";

const ssp = {
  "system-security-plan": {
    metadata: { title: "Mission App SSP", "oscal-version": "1.1.2" },
    "import-profile": { href: "https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_MODERATE-baseline_profile.json" },
    "system-characteristics": { "system-name": "Mission App", "system-name-short": "MA", description: "Does the mission.", "security-impact-level": { "security-objective-confidentiality": "fips-199-moderate", "security-objective-integrity": "fips-199-moderate", "security-objective-availability": "fips-199-low" }, "authorization-boundary": { description: "Two VMs." } },
    "control-implementation": {
      "implemented-requirements": [
        { "control-id": "ac-2", "set-parameters": [{ "param-id": "ac-02_odp.01", values: ["ISSO", "SO"] }], props: [{ name: "control-origination", value: "hybrid" }], remarks: "Responsible role: ISSO",
          "by-components": [{ description: "Accounts in AD.", "implementation-status": { state: "implemented" } }] },
        { "control-id": "ac-17", statements: [
          { "statement-id": "ac-17_smt.a", "by-components": [{ description: "VPN only.", "implementation-status": { state: "implemented" } }] },
          { "statement-id": "ac-17_smt.b", "by-components": [{ description: "Authorize first.", props: [{ name: "implementation-status", value: "partial" }] }] },
        ], "responsible-roles": [{ "role-id": "network-team" }] },
        { "control-id": "ac-18", "by-components": [{ description: "No wireless.", "implementation-status": { state: "not-applicable" } }] },
        { "control-id": "PE-3", "by-components": [{ description: "Facility.", "implementation-status": { state: "implemented" } }], props: [{ name: "control-origination", value: "inherited" }] },
        { "control-id": "zz-99", "by-components": [] },
        { "control-id": "ac-2_smt", "by-components": [] },
      ],
    },
  },
};

test("parse an OSCAL SSP", () => {
  const p = parseSsp(ssp);
  assert.deepEqual([p.systemName, p.shortName, p.revision, p.cia, p.boundary, p.oscalVersion], ["Mission App", "MA", "rev5", ["Moderate", "Moderate", "Low"], "Two VMs.", "1.1.2"]);
  const by = Object.fromEntries(p.controls.map((c) => [c.id, c]));
  assert.deepEqual(by["ac-2"], { id: "ac-2", status: "Implemented", statement: "Accounts in AD.", responsible: "ISSO", controlType: "Hybrid", params: { "ac-02_odp.01": "ISSO; SO" } });
  assert.equal(by["ac-17"].status, "Partially Implemented", "least-implemented statement wins");
  assert.equal(by["ac-17"].statement, "ac-17_smt.a: VPN only.\n\nac-17_smt.b: Authorize first.");
  assert.equal(by["ac-17"].responsible, "network-team");
  assert.equal(by["ac-18"].status, "Not Applicable");
  assert.equal(by["pe-3"].controlType, "Common", "control IDs are lower-cased");
  assert.ok("zz-99" in by, "unknown families pass the ID check and are reported later");
  assert.match(p.warnings.join(" "), /ac-2_smt/);
  assert.throws(() => parseSsp({ catalog: {} }), /Not an OSCAL system security plan/);
});

test("plan against a system: fill, overwrite, add, skip", () => {
  const p = parseSsp(ssp);
  const local: LocalRow[] = [
    { control_id: "ac-2", included: 1, impl_status: "Planned", impl_statement: "", responsible_role: "", control_type: "System-Specific", inherited_from: null, param_values: '{"ac-02_odp.02":"30 days"}' },
    { control_id: "ac-17", included: 1, impl_status: "Implemented", impl_statement: "Ours.", responsible_role: "Net", control_type: "System-Specific", inherited_from: null, param_values: "{}" },
    { control_id: "ac-18", included: 0, impl_status: "Planned", impl_statement: "", responsible_role: "", control_type: "System-Specific", inherited_from: null, param_values: "{}" },
  ];
  const known = new Set(["ac-2", "ac-17", "ac-18", "pe-3"]);
  const fill = Object.fromEntries(sspPlan(p.controls, local, known, "fill").map((r) => [r.id, r]));
  assert.deepEqual(fill["ac-2"].changes.map((c) => c.field), ["impl_status", "impl_statement", "responsible_role", "control_type", "param_values"]);
  assert.equal(JSON.parse(fill["ac-2"].changes.at(-1)!.to)["ac-02_odp.02"], "30 days", "existing parameter values are kept");
  assert.equal(fill["ac-17"].action, "Same", "fill does not replace entered text or a status other than Planned");
  assert.equal(fill["ac-18"].action, "Skipped");
  assert.equal(fill["pe-3"].action, "Add");
  assert.equal(fill["zz-99"].action, "Unknown");
  const over = Object.fromEntries(sspPlan(p.controls, local, known, "overwrite").map((r) => [r.id, r]));
  assert.deepEqual(over["ac-17"].changes.map((c) => [c.field, c.to]), [["impl_status", "Partially Implemented"], ["impl_statement", "ac-17_smt.a: VPN only.\n\nac-17_smt.b: Authorize first."], ["responsible_role", "network-team"]]);
});

test("placeholder descriptions are not imported as statements", () => {
  const p = parseSsp({ "system-security-plan": { "control-implementation": { "implemented-requirements": [
    { "control-id": "ac-1", "by-components": [{ description: "Implementation not yet documented.", "implementation-status": { state: "planned" } }] },
    { "control-id": "ac-3", "by-components": [{ description: "TBD" }] },
  ] } } });
  assert.deepEqual(p.controls.map((c) => [c.id, c.statement, c.status]), [["ac-1", "", "Planned"], ["ac-3", "", null]]);
});

test("metadata locations are read as facilities to add", () => {
  const p = parseSsp({ "system-security-plan": { metadata: { title: "x", locations: [
    { uuid: "1", title: "Bldg 12 Room 104", address: { "addr-lines": ["Bldg 12", "Room 104"], city: "Fort Example", state: "VA" }, remarks: "Kind: Open storage area. Approved for Secret (OSA-2025-031)." },
    { uuid: "2", address: { "addr-lines": ["Data center B"] } },
    { uuid: "3", address: {} },
  ] }, "system-characteristics": {}, "control-implementation": { "implemented-requirements": [] } } });
  assert.deepEqual(p.locations, [
    { title: "Bldg 12 Room 104", address: "Bldg 12, Room 104, Fort Example, VA", remarks: "Kind: Open storage area. Approved for Secret (OSA-2025-031)." },
    { title: "Data center B", address: "Data center B", remarks: "" },
  ], "a location without a title takes its first address line; one with neither is dropped");
  assert.deepEqual(parseSsp({ "system-security-plan": { metadata: {}, "system-characteristics": {}, "control-implementation": {} } }).locations, []);
});
