import { test } from "node:test";
import assert from "node:assert/strict";
import { checkInterconnection, interconnectControlResult, needsAction, icCsvRow, IC_CSV_HEAD, addDays, portsIn, unregisteredPorts, portRefText, partnerRecordDiffers, type Interconnection } from "../src/lib/interconnect-core.ts";

const today = "2026-11-28";
let id = 1;
const ic = (o: Partial<Interconnection>): Interconnection => ({
  id: id++, name: "DMA to GCSS", partner_system: "GCSS-Army", partner_org: "PEO EIS", partner_system_id: null, partner_poc: "", partner_ato: "Authorized (ATO)", partner_ato_expiration: "2028-01-01", partner_impact: "Moderate",
  direction: "Bidirectional", method: "Site-to-site VPN (IPsec)", data_types: "Logistics", classification: "Unclassified", ports: "TCP/443", pii_shared: 0, cds: 0, cds_product: "", cds_baseline: "", security_controls: "",
  agreement_type: "ISA", agreement_ref: "ISA-001", artifact_id: null, signed_date: "2026-06-01", expiration_date: "2029-06-01", last_review: null, local_signatory: "", partner_signatory: "",
  status: "Active", notes: "", ...o,
});
const st = (o: Partial<Interconnection>) => checkInterconnection(ic(o), today).state;

test("agreement status", () => {
  assert.equal(st({}), "Current");
  assert.equal(checkInterconnection(ic({}), today).due, "2027-06-01", "annual review due before expiry");
  assert.equal(st({ agreement_type: "None" }), "No agreement");
  assert.equal(st({ agreement_type: "" }), "No agreement");
  assert.equal(st({ signed_date: null }), "Unsigned");
  assert.equal(st({ expiration_date: "2026-11-01" }), "Expired");
  assert.equal(st({ expiration_date: "2027-01-15" }), "Expiring");
  assert.equal(st({ signed_date: "2025-01-01" }), "Review due");
  assert.equal(st({ signed_date: "2025-01-01", last_review: "2026-03-01" }), "Current", "a later review resets the clock");
  assert.equal(st({ status: "Disconnected", agreement_type: "None" }), "Disconnected");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("partner authorization and cross-domain checks", () => {
  assert.match(checkInterconnection(ic({ partner_ato: "Not authorized" }), today).partnerIssue!, /no authorization/);
  assert.match(checkInterconnection(ic({ partner_ato_expiration: "2026-10-01" }), today).partnerIssue!, /expired 2026-10-01/);
  assert.equal(checkInterconnection(ic({ partner_ato: "Commercial / FedRAMP", partner_ato_expiration: "2026-10-01" }), today).partnerIssue, null);
  assert.match(checkInterconnection(ic({ partner_ato: "Unknown" }), today).partnerIssue!, /unknown/);
  assert.ok(needsAction(checkInterconnection(ic({ partner_ato: "Unknown" }), today)));
  assert.ok(!needsAction(checkInterconnection(ic({}), today)));
  assert.match(checkInterconnection(ic({ cds: 1 }), today).issues[0], /cross-domain/);
});

test("CA-3 result", () => {
  assert.equal(interconnectControlResult([ic({ status: "Planned", agreement_type: "None" })], today), null, "nothing active");
  const ok = interconnectControlResult([ic({}), ic({ status: "Planned", agreement_type: "None" })], today)!;
  assert.equal(ok.result, "Satisfied");
  assert.match(ok.evidence, /1 active interconnection\(s\); 1 covered.*1 planned/);
  const bad = interconnectControlResult([ic({}), ic({ name: "DMA to HR", partner_system: "DCPDS", agreement_type: "None", pii_shared: 1 })], today)!;
  assert.equal(bad.result, "Other Than Satisfied");
  assert.equal(bad.severity, "High", "no agreement for a PII exchange");
  assert.match(bad.finding, /^DMA to HR \(DCPDS\): No interconnection agreement/);
  assert.equal(interconnectControlResult([ic({ signed_date: "2025-01-01" })], today)!.severity, "Low", "only an overdue review");
  assert.equal(interconnectControlResult([ic({ expiration_date: "2026-01-01" })], today)!.severity, "Moderate");
});

test("CSV row matches header", () => {
  const c = ic({});
  const row = icCsvRow(c, checkInterconnection(c, today));
  assert.equal(row.length, IC_CSV_HEAD.length);
  assert.equal(row[IC_CSV_HEAD.indexOf("Agreement Status")], "Current");
});

test("a cross-domain solution names its product and NCDSMO Baseline List status (DoDI 8540.01)", () => {
  const cdsIssues = (o: Record<string, unknown>) => checkInterconnection(ic({ cds: 1, method: "Cross-domain solution", ...o }), today).issues.filter((x) => /cross-domain solution|NCDSMO/.test(x));
  assert.deepEqual(cdsIssues({}), ["Name the cross-domain solution and its version.", "Record whether the cross-domain solution is on the NCDSMO Baseline List (DoDI 8540.01)."]);
  assert.deepEqual(cdsIssues({ cds_product: "Guard X 4.2", cds_baseline: "On the Baseline List" }), []);
  assert.deepEqual(cdsIssues({ cds_product: "Guard X 4.2", cds_baseline: "Not on the list, with an approved exception" }), []);
  assert.match(cdsIssues({ cds_product: "Homegrown filter", cds_baseline: "Not on the list" })[0], /not on the NCDSMO Baseline List/);
  assert.deepEqual(checkInterconnection(ic({}), today).issues.filter((x) => /NCDSMO/.test(x)), [], "a connection within one domain needs none of this");
});

test("ports named on an interconnection, read from free text", () => {
  const txt = (s: string) => portsIn(s).map(portRefText);
  assert.deepEqual(txt("TCP/636 LDAPS"), ["TCP 636"]);
  assert.deepEqual(txt("443/tcp, 8443; udp 500-501"), ["TCP 443", "8443", "UDP 500-501"]);
  assert.deepEqual(txt("HTTPS (443) over TLS 1.2, SNMPv3 traps, X.509 certificates"), ["443"], "versions and names are not ports");
  assert.deepEqual(txt("Port 70000 and 1521-1525"), ["1521-1525"], "numbers above 65535 are skipped");
  assert.deepEqual(txt(""), []);
  assert.deepEqual(txt("Cutover 2025-01-01 at 10:30, then 1/15/2026"), [], "dates and times are not ports");
  assert.deepEqual(txt("10.0.0.1:22 and 10.0.0.2:443, port 0"), ["22", "443"], "a port after an address is kept; port 0 is not a port");
});

test("ports crossing a connection must be in the PPSM registry (DoDI 8551.01)", () => {
  const reg = [
    { port_low: 443, port_high: 443, protocol: "TCP", status: "Registered" },
    { port_low: 1521, port_high: 1525, protocol: "TCP", status: "Registered" },
    { port_low: 636, port_high: 636, protocol: "TCP", status: "Removed" },
    { port_low: 500, port_high: 500, protocol: "UDP", status: "Pending review" },
  ];
  assert.deepEqual(unregisteredPorts("TCP/443, TCP 1522, UDP 500", reg).map(portRefText), []);
  assert.deepEqual(unregisteredPorts("TCP/636 LDAPS, 443/udp", reg).map(portRefText), ["TCP 636", "UDP 443"], "a removed entry does not count; the protocol must match");
  assert.deepEqual(unregisteredPorts("1523", reg).map(portRefText), [], "no protocol given: any registered entry covering it");
  assert.deepEqual(unregisteredPorts("1520-1526", reg).map(portRefText), ["1520-1526"], "a range wider than any entry");
  assert.deepEqual(checkInterconnection(ic({ ports: "TCP/636 LDAPS" }), today, { registry: reg }).issues, ["Port TCP 636 crosses this connection but is not in the PPSM registry (DoDI 8551.01)."]);
  assert.deepEqual(checkInterconnection(ic({ ports: "TCP/636, TCP 8080" }), today, { registry: reg }).issues, ["Ports TCP 636, TCP 8080 cross this connection but are not in the PPSM registry (DoDI 8551.01)."]);
  assert.deepEqual(checkInterconnection(ic({ ports: "TCP/636" }), today, { registry: [] }).issues, [], "a system that keeps no PPSM registry is not asked");
  assert.deepEqual(checkInterconnection(ic({ ports: "TCP/636", status: "Disconnected" }), today, { registry: reg }).issues, []);
});

test("a connection cannot carry data above the system's registered classification", () => {
  assert.deepEqual(checkInterconnection(ic({ classification: "Secret", ports: "" }), today, { classification: "CUI" }).issues, ["Carries Secret data, but the system is registered to process at most CUI."]);
  assert.deepEqual(checkInterconnection(ic({ classification: "CUI", ports: "" }), today, { classification: "Secret" }).issues, []);
  assert.deepEqual(checkInterconnection(ic({ classification: "Secret", ports: "" }), today, { classification: "" }).issues, [], "no classification registered: not asked");
});

test("a connection sharing PII contradicts a PTA that finds no PII", () => {
  assert.deepEqual(checkInterconnection(ic({ pii_shared: 1, ports: "" }), today, { ptaNoPii: true }).issues, ["Shares PII, but the privacy threshold analysis finds the system handles none; revisit the PTA (RA-8, PT-2)."]);
  assert.deepEqual(checkInterconnection(ic({ pii_shared: 1, ports: "" }), today, { ptaNoPii: false }).issues, []);
  assert.deepEqual(checkInterconnection(ic({ pii_shared: 0, ports: "" }), today, { ptaNoPii: true }).issues, []);
});

test("the partner system's own record of the connection should match the agreement", () => {
  const mine = { agreement_type: "ISA", agreement_ref: "ISA-001", signed_date: "2026-06-01", expiration_date: "2029-06-01" };
  assert.deepEqual(partnerRecordDiffers(mine, { ...mine, system: "GCSS-Army" }), []);
  assert.deepEqual(partnerRecordDiffers(mine, { ...mine, agreement_ref: "", system: "GCSS-Army" }), [], "a reference missing on one side is not a conflict");
  assert.deepEqual(partnerRecordDiffers(mine, { agreement_type: "isa", agreement_ref: "ISA-002", signed_date: "2026-06-01", expiration_date: "2028-06-01", system: "GCSS-Army" }), [
    "GCSS-Army records the agreement reference as ISA-002; this record says ISA-001.",
    "GCSS-Army records the expiry as 2028-06-01; this record says 2029-06-01.",
  ]);
  assert.deepEqual(partnerRecordDiffers(mine, { agreement_type: "MOU / MOA", agreement_ref: "", signed_date: null, expiration_date: null, system: "ECS" }), [
    "ECS records the agreement as MOU / MOA; this record says ISA.",
    "ECS records the signing date as not recorded; this record says 2026-06-01.",
    "ECS records the expiry as not recorded; this record says 2029-06-01.",
  ]);
});

test("a partner authorization ending within 90 days is noted, without making the connection need action", () => {
  const k = checkInterconnection(ic({ partner_ato_expiration: "2027-01-15", ports: "" }), today);
  assert.deepEqual(k.issues, ["The partner system's authorization ends 2027-01-15, in 48 days."]);
  assert.equal(k.partnerIssue, null);
  assert.equal(needsAction(k), false);
  assert.deepEqual(checkInterconnection(ic({ partner_ato_expiration: "2027-06-01", ports: "" }), today).issues, []);
  assert.deepEqual(checkInterconnection(ic({ partner_ato: "Commercial / FedRAMP", partner_ato_expiration: "2027-01-15", ports: "" }), today).issues, []);
});
