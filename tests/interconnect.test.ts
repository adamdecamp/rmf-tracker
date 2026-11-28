import { test } from "node:test";
import assert from "node:assert/strict";
import { checkInterconnection, interconnectControlResult, needsAction, icCsvRow, IC_CSV_HEAD, addDays, type Interconnection } from "../src/lib/interconnect-core.ts";

const today = "2026-11-28";
let id = 1;
const ic = (o: Partial<Interconnection>): Interconnection => ({
  id: id++, name: "DMA to GCSS", partner_system: "GCSS-Army", partner_org: "PEO EIS", partner_system_id: null, partner_poc: "", partner_ato: "Authorized (ATO)", partner_ato_expiration: "2028-01-01", partner_impact: "Moderate",
  direction: "Bidirectional", method: "Site-to-site VPN (IPsec)", data_types: "Logistics", classification: "Unclassified", ports: "TCP/443", pii_shared: 0, cds: 0, security_controls: "",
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
