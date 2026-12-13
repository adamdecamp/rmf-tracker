import { test } from "node:test";
import assert from "node:assert/strict";
import { diff, serialize, parse, summarize, ordered, csvRows, paramText, type State } from "../src/lib/ato-baseline-core.ts";

function state(): State {
  return {
    system: { name: "Demo", acronym: "DMO", description: "A test system.", mission: "", boundary: "Two servers in rack 4.", environment: "On premises", system_type: "Major Application",
      conf: "Moderate", integ: "Moderate", avail: "Low", baseline: "moderate", control_rev: "rev5", include_privacy: 0, privacy_pii: 0 },
    registration: { classification: "Unclassified", networks: "[\"NIPRNet\"]", nss: 0, hva: 0, cloud_model: "", cloud_level: "", cloud_provider: "" },
    infoTypes: [{ code: "C.3.5.1", name: "System Development", conf: "Low", integ: "Moderate", avail: "Low" }],
    controls: [
      { id: "ac-2", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Implemented", impl_statement: "Accounts are reviewed.", responsible_role: "ISSO", param_values: "{\"ac-02_odp.01\":\"90 days\"}", assess_status: "Satisfied" },
      { id: "au-6", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Implemented", impl_statement: "Logs are reviewed weekly.", responsible_role: "ISSO", param_values: "{}", assess_status: "Satisfied" },
      { id: "pe-3", included: 1, control_type: "Common", inherited_from: 7, provider_id: null, impl_status: "Inherited", impl_statement: "", responsible_role: "", param_values: "{}", assess_status: "Not Assessed" },
    ],
    components: [{ id: 1, name: "web01", kind: "Hardware", vendor: "Dell", version: "", os: "RHEL 8", ip_or_fqdn: "10.0.0.5", location: "Rack 4", public_facing: 0, approval_status: "Approved" }],
    interconnections: [{ id: 3, name: "Payroll feed", partner_system: "PAY", partner_org: "HR", direction: "Outbound", method: "TLS", data_types: "Pay records", classification: "Unclassified", pii_shared: 1, cds: 0, ports: "443/tcp", agreement_type: "ISA", status: "Active" }],
    ports: [{ id: 9, port_low: 443, port_high: 443, protocol: "TCP", service: "HTTPS", direction: "Inbound", boundary: "Enclave", remote: "Users", classification: "Unclassified", cal: "Green", status: "Registered" }],
    providers: [],
    poam: [{ id: 57, weakness: "Old TLS", severity: "Moderate", status: "Open", scheduled_completion: "2027-01-01", control_id: "sc-8" }],
  };
}
const clone = (s: State): State => JSON.parse(JSON.stringify(s));

test("nothing changed lists nothing", () => {
  assert.deepEqual(diff(state(), state()), []);
});

test("a baseline round-trips and its SHA-256 is stable; a removed one is not read", () => {
  const a = serialize(state()), b = serialize(state());
  assert.equal(a.sha256, b.sha256);
  assert.deepEqual(diff(parse(a.json)!, state()), []);
  assert.equal(parse("{\"removed\":\"spillage cleanup\"}"), null);
  assert.equal(parse("not json"), null);
});

test("control changes: statement, status, tailoring and inheritance, with the usual triggers marked", () => {
  const now = clone(state());
  now.controls[0].impl_statement = "Accounts are reviewed every 90 days by the ISSO.";
  now.controls[0].param_values = "{\"ac-02_odp.01\":\"30 days\"}";
  now.controls[1].impl_status = "Planned";
  now.controls[2].inherited_from = null; now.controls[2].control_type = "System-Specific";
  now.controls.push({ id: "ac-17", included: 1, control_type: "System-Specific", inherited_from: null, provider_id: null, impl_status: "Planned", impl_statement: "", responsible_role: "", param_values: "{}", assess_status: "Not Assessed" });
  const c = diff(state(), now);
  const ac2 = c.find((x) => x.key === "ac-2")!;
  assert.deepEqual(ac2.fields.map((f) => f.field), ["Implementation statement", "Parameter values"]);
  assert.equal(ac2.fields[0].long, true);
  assert.equal(ac2.review, undefined, "a reworded statement is not a trigger by itself");
  assert.equal(c.find((x) => x.key === "au-6")!.review, "A control no longer implemented");
  assert.equal(c.find((x) => x.key === "pe-3")!.review, "A change in who provides the control");
  const added = c.find((x) => x.key === "ac-17")!;
  assert.equal(added.kind, "added"); assert.equal(added.review, undefined);
  const tailored = clone(state()); tailored.controls[1].included = 0;
  assert.equal(diff(state(), tailored)[0].review, "A control tailored out");
});

test("categorization, boundary and registration changes are marked", () => {
  const now = clone(state());
  now.system.conf = "High"; now.system.boundary = "Two servers and a cloud tenant.";
  now.registration!.networks = "[\"NIPRNet\",\"Internet\"]"; now.registration!.classification = "Secret";
  now.infoTypes.push({ code: "D.17.1", name: "Personnel", conf: "Moderate", integ: "Moderate", avail: "Low" });
  const c = diff(state(), now);
  assert.equal(c.find((x) => x.key === "Confidentiality")!.review, "A higher security categorization");
  assert.equal(c.find((x) => x.key === "Authorization boundary")!.review, "A changed authorization boundary");
  assert.equal(c.find((x) => x.key === "Networks")!.review, "A change in the networks the system connects to");
  assert.equal(c.find((x) => x.key === "Classification")!.review, "Data at a higher classification");
  assert.equal(c.find((x) => x.key === "D.17.1")!.review, "A new type of information");
  const nets = c.find((x) => x.key === "Networks")!.fields[0];
  assert.deepEqual([nets.before, nets.after], ["NIPRNet", "Internet, NIPRNet"]);
});

test("networks listed in another order are not a change", () => {
  const a = clone(state()), b = clone(state());
  a.registration!.networks = "[\"NIPRNet\",\"SIPRNet\"]"; b.registration!.networks = "[\"SIPRNet\",\"NIPRNet\"]";
  assert.deepEqual(diff(a, b), []);
});

test("inventory, interconnection, port and provider changes", () => {
  const now = clone(state());
  now.components[0].public_facing = 1;
  now.components.push({ id: 2, name: "nginx", kind: "Software", vendor: "F5", version: "1.25", os: "", ip_or_fqdn: "", location: "", public_facing: 0, approval_status: "" });
  now.interconnections.push({ id: 4, name: "New partner", partner_system: "X", partner_org: "Y", direction: "Inbound", method: "VPN", data_types: "", classification: "Unclassified", pii_shared: 0, cds: 0, ports: "", agreement_type: "", status: "Active" });
  now.interconnections[0].status = "Disconnected";
  now.ports.push({ id: 10, port_low: 22, port_high: 22, protocol: "TCP", service: "SSH", direction: "Inbound", boundary: "Internet", remote: "Vendor", classification: "Unclassified", cal: "Yellow", status: "Registered" });
  now.providers.push({ id: 1, name: "AWS GovCloud", authorization: "FedRAMP High" });
  const c = diff(state(), now);
  assert.equal(c.find((x) => x.area === "components" && x.key === "1")!.review, "A component now public-facing");
  assert.equal(c.find((x) => x.area === "components" && x.key === "2")!.review, "New software or a new service in the boundary");
  assert.equal(c.find((x) => x.area === "interconnections" && x.key === "4")!.review, "A new connection to another system");
  assert.equal(c.find((x) => x.area === "interconnections" && x.key === "3")!.review, undefined, "disconnecting is not a trigger");
  assert.equal(c.find((x) => x.area === "ports" && x.key === "10")!.review, "A new port or service at an external boundary");
  assert.equal(c.find((x) => x.area === "providers")!.review, "A new external service provider");
});

test("POA&M: new items listed, closed ones shown as changed, items never open since are left out", () => {
  const now = clone(state());
  now.poam[0].status = "Completed";
  now.poam.push({ id: 60, weakness: "Unpatched kernel", severity: "High", status: "Open", scheduled_completion: null, control_id: "si-2" });
  now.poam.push({ id: 61, weakness: "Closed long ago", severity: "Low", status: "Completed", scheduled_completion: null, control_id: null });
  const c = diff(state(), now).filter((x) => x.area === "poam");
  assert.deepEqual(c.map((x) => [x.key, x.kind]).sort(), [["57", "changed"], ["60", "added"]]);
  assert.equal(c.find((x) => x.key === "60")!.review, "A new high-severity weakness");
});

test("summary, order and CSV", () => {
  const now = clone(state());
  now.system.boundary = "Changed."; now.controls[0].impl_statement = "Changed.";
  const c = diff(state(), now);
  const s = summarize(c);
  assert.deepEqual([s.total, s.review], [2, 1]);
  assert.deepEqual(s.byArea.map((a) => a.area), ["system", "controls"]);
  assert.equal(ordered(c)[0].review, "A changed authorization boundary", "marked changes come first");
  const rows = csvRows(c);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].slice(0, 4), ["System description and boundary", "Changed", "Authorization boundary", "Authorization boundary"]);
});

test("parameter values read as a sorted list, blanks left out", () => {
  assert.equal(paramText("{\"b\":\"2\",\"a\":\"1\",\"c\":\"\"}"), "a = 1; b = 2");
  assert.equal(paramText("not json"), "not json");
});
