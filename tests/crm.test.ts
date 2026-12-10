import { test } from "node:test";
import assert from "node:assert/strict";
import { controlKey, classify, combine, parseCrm, isCrmHeader, crmPlan, providerProblems, type LocalCtl } from "../src/lib/crm-core.ts";

test("control IDs in the forms CRMs use", () => {
  assert.equal(controlKey("AC-2"), "ac-2");
  assert.equal(controlKey("AC-02 (01)"), "ac-2.1");
  assert.equal(controlKey("ac-2.1"), "ac-2.1");
  assert.equal(controlKey("AC-2(1)(a)"), "ac-2.1");
  assert.equal(controlKey("AC-2 a."), "ac-2");
  assert.equal(controlKey("SC-7 (4)"), "sc-7.4");
  assert.equal(controlKey("Section 3"), null);
});

test("responsibility values", () => {
  assert.equal(classify("Yes"), "inherited");
  assert.equal(classify("Fully inherited"), "inherited");
  assert.equal(classify("AWS"), "inherited");
  assert.equal(classify("Partial"), "shared");
  assert.equal(classify("Shared (Customer and CSP)"), "shared");
  assert.equal(classify("No"), "customer");
  assert.equal(classify("Customer responsibility"), "customer");
  assert.equal(classify("Not inherited"), "customer");
  assert.equal(classify("Provider and Customer"), "shared", "both parties named, without the word shared");
  assert.equal(classify("CSP / Tenant"), "shared");
  assert.equal(classify("Customer and service provider responsibility"), "shared");
  assert.equal(classify("CSP Corporate"), "inherited");
  assert.equal(classify("Not inherited from the provider; customer configures"), "customer", "not inherited still means the customer's");
  assert.equal(classify("N/A"), "na");
  assert.equal(classify("maybe"), null);
  assert.equal(combine("inherited", "customer"), "shared");
  assert.equal(combine("inherited", "na"), "inherited");
});

test("FedRAMP CRM worksheet with parts", () => {
  const rows = [
    ["Control ID", "Can Be Inherited from CSP", "Specific Inheritance and Customer Agency/CSP Responsibilities"],
    ["AC-1", "No", "Customer develops its own access control policy."],
    ["AC-2 a.", "Yes", ""],
    ["AC-2 b.", "No", "Customer manages its own accounts."],
    ["PE-3", "Yes", ""],
    ["SC-7 (4)", "Partial", "Customer configures security groups."],
    ["Notes:", "", ""],
  ];
  assert.ok(isCrmHeader(rows[0]));
  const p = parseCrm(rows);
  assert.deepEqual(p.controls.map((c) => [c.id, c.resp]), [["ac-1", "customer"], ["ac-2", "shared"], ["pe-3", "inherited"], ["sc-7.4", "shared"]]);
  assert.equal(p.controls[1].customer, "b. Customer manages its own accounts.");
  assert.equal(p.controls[1].rows, 2);
  assert.match(p.skipped[0], /Notes/);
});

test("FedRAMP CIS-style origination flags", () => {
  const rows = [
    ["Control ID", "Implemented", "Service Provider Corporate", "Service Provider System Specific", "Configured by Customer", "Provided by Customer", "Shared", "Inherited"],
    ["AC-1", "X", "X", "", "", "", "", ""],
    ["AC-2", "X", "", "X", "X", "", "", ""],
    ["AT-2", "X", "", "", "", "X", "", ""],
    ["PE-2", "X", "", "", "", "", "", "X"],
  ];
  assert.ok(isCrmHeader(rows[0]));
  assert.deepEqual(parseCrm(rows).controls.map((c) => [c.id, c.resp]), [["ac-1", "inherited"], ["ac-2", "shared"], ["at-2", "customer"], ["pe-2", "inherited"]]);
});

test("plan: only selected controls, internal CCPs untouched, Planned inherited becomes Implemented", () => {
  const crm = parseCrm([["Control ID", "Responsibility", "Customer Responsibility"], ["AC-2", "Shared", "Manage accounts"], ["PE-3", "Inherited", ""], ["PE-6", "Inherited", ""], ["SI-4", "Inherited", ""], ["MP-7", "N/A", ""], ["AT-2", "Customer", "Train users"]]).controls;
  const local: LocalCtl[] = [
    { control_id: "ac-2", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Implemented" },
    { control_id: "pe-3", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Planned" },
    { control_id: "pe-6", included: 1, control_type: "Common", inherited_from: 9, provider_id: null, impl_status: "Implemented" },
    { control_id: "mp-7", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Planned" },
    { control_id: "at-2", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Planned" },
  ];
  const plan = Object.fromEntries(crmPlan(crm, local, 3).map((c) => [c.id, c]));
  assert.deepEqual([plan["ac-2"].action, plan["ac-2"].type], ["Update", "Hybrid"]);
  assert.deepEqual([plan["pe-3"].action, plan["pe-3"].type, plan["pe-3"].setImplemented], ["Update", "Common", true]);
  assert.equal(plan["pe-6"].action, "Internal provider");
  assert.equal(plan["si-4"].action, "Not selected");
  assert.equal(plan["mp-7"].action, "Not applicable");
  assert.equal(plan["at-2"].action, "Unchanged", "customer-owned and already System-Specific");
  const again = crmPlan(crm, local.map((l) => l.control_id === "pe-3" ? { ...l, control_type: "Common", provider_id: 3, impl_status: "Implemented" } : l), 3);
  assert.equal(again.find((c) => c.id === "pe-3")!.action, "Unchanged");
});

test("errors", () => {
  assert.throws(() => parseCrm([["Name", "Responsibility"], ["x", "y"]]), /Control ID/);
  assert.throws(() => parseCrm([["Control ID", "Notes"], ["AC-1", "y"]]), /responsibility column/);
  assert.throws(() => parseCrm([["Control ID", "Responsibility"], ["AC-1", "who knows"]]), /No controls/);
});

test("inherited controls rest on the provider's own authorization", () => {
  const p = (o: Partial<Parameters<typeof providerProblems>[0][number]>) => ({ id: 1, name: "Enterprise Common Services", ato_status: "ATO", ato_expiration: "2028-01-01", disposed_at: null, controls: 12, ...o });
  assert.deepEqual(providerProblems([p({})], "2026-11-29"), []);
  assert.deepEqual(providerProblems([p({ ato_status: "Not Authorized", ato_expiration: null })], "2026-11-29"), ["Enterprise Common Services is not authorized (Not Authorized), but 12 inherited controls come from it."]);
  assert.deepEqual(providerProblems([p({ ato_expiration: "2026-10-01", controls: 1 })], "2026-11-29"), ["Enterprise Common Services's ATO ended 2026-10-01, but 1 inherited control comes from it."]);
  assert.deepEqual(providerProblems([p({ disposed_at: "2026-09-01" })], "2026-11-29"), ["Enterprise Common Services is decommissioned, but 12 inherited controls still come from it."]);
  assert.deepEqual(providerProblems([p({ ato_status: "IATT", ato_expiration: "2027-01-01" })], "2026-11-29"), []);
});
