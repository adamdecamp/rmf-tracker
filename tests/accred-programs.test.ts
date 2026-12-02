// Accreditation workflows beyond FedRAMP: ICD 503 (2024), GovRAMP (SAF 4.2) and TX-RAMP (Program Manual 3.0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, withEntered, type Facts, type ItemState } from "../src/lib/accred-core.ts";
import { ICD503_PROGRAM as ICD } from "../src/lib/accred-icd503.ts";
import { GOVRAMP_PROGRAM as GOV } from "../src/lib/accred-govramp.ts";
import { TXRAMP_PROGRAM as TX, txExternal, txLevel } from "../src/lib/accred-txramp.ts";

const S = (values: Record<string, string>, attested = false): ItemState => ({ values, attested, by: null, at: null });
const f = (o: Record<string, unknown> = {}): Facts => ({ systemId: 1, networks: [], impact: "Moderate", aoUsers: ["Avery AO"], aoAppointed: ["Avery AO"], scaUsers: ["Sam Assessor"],
  conmonStrategy: true, privacy: { status: "Approved", collects_pii: "Yes" }, interconnections: [], findings: 0, poamItems: 0, lastConmon: null, ...o });
const item = (x: ReturnType<typeof evaluate>, id: string) => x.stages.flatMap((s) => s.items).find((i) => i.item.id === id);
const stages = (x: ReturnType<typeof evaluate>) => x.stages.map((s) => s.stage.id);
const T = "2026-12-01";

test("ICD 503: applies on JWICS or once scoped; roles, assessor separation and the DAO limit", () => {
  assert.ok(ICD.appliesTo(f({ networks: ["JWICS"] })));
  assert.ok(!ICD.appliesTo(withEntered(f(), {})));
  assert.ok(ICD.appliesTo(withEntered(f(), { scope: S({ basis: "Both" }) })));
  assert.equal(item(evaluate(ICD, f(), {}, T), "ao")!.status, "done");
  assert.match(item(evaluate(ICD, f({ aoAppointed: [] }), {}, T), "ao")!.check!.detail, /written designation/);
  assert.match(item(evaluate(ICD, f({ scaUsers: ["Avery AO"], aoIds: [7], scaIds: [7] }), {}, T), "assessor")!.check!.detail, /may not also be/);
  assert.equal(item(evaluate(ICD, f({ aoUsers: ["Sam Lee"], scaUsers: ["Sam Lee"], aoIds: [7], scaIds: [8] }), {}, T), "assessor")!.status, "done", "two people with the same name are two people");
  const dec = (impact: string, by: string) => item(evaluate(ICD, f({ impact, lastAuthorization: { decision: "ATO", decision_date: T, termination_date: null } }), { decision: S({ outcome: "Authorized for operation", by, date: T, rationale: "r" }) }, T), "decision")!;
  assert.equal(dec("Moderate", "DAO").status, "done");
  assert.match(dec("High", "DAO").check!.detail, /DAO may not/);
  assert.equal(dec("High", "AO").status, "done");
  assert.match(item(evaluate(ICD, f(), { decision: S({ outcome: "Authorized for operation with conditions", by: "AO", date: T, rationale: "r" }) }, T), "decision")!.check!.detail, /conditions/);
  assert.equal(item(evaluate(ICD, f(), {}, T), "high"), undefined, "the IC CIO notice is for high-impact systems");
  assert.ok(item(evaluate(ICD, f({ impact: "High" }), {}, T), "high"));
});

test("ICD 503: interconnections need an agreement in force; privacy and ISCM come from RAMP's records", () => {
  const x = evaluate(ICD, f({ interconnections: [{ name: "Feed A", agreement_type: "ISA", expiration_date: "2027-01-01" }, { name: "Feed B", agreement_type: "", expiration_date: null }, { name: "Feed C", agreement_type: "MOA", expiration_date: "2026-01-01" }] }), {}, T);
  assert.match(item(x, "isa")!.check!.detail, /Feed B, Feed C/);
  assert.equal(item(evaluate(ICD, f({ privacy: { status: "Draft", collects_pii: "No" } }), {}, T), "privacy")!.status, "done");
  assert.equal(item(evaluate(ICD, f({ privacy: null }), {}, T), "privacy")!.status, "open");
  assert.equal(item(evaluate(ICD, f({ conmonStrategy: false }), {}, T), "iscm")!.status, "open");
});

test("GovRAMP: steps follow the target status, Fast Track and sponsorship", () => {
  const core = evaluate(GOV, f(), { target: S({ status: "Core" }) }, T);
  assert.ok(item(core, "core-evidence") && !item(core, "3pao") && !item(core, "sar") && !stages(core).includes("sponsor"));
  const auth = evaluate(GOV, f(), { target: S({ status: "Authorized", impact: "Moderate" }) }, T);
  assert.ok(item(auth, "3pao") && item(auth, "sar") && !item(auth, "rar") && stages(auth).includes("sponsor"));
  const ft = evaluate(GOV, f(), { target: S({ status: "Ready", impact: "Low", fast: "Yes: FedRAMP Ready" }) }, T);
  assert.ok(item(ft, "fedramp-pkg") && !item(ft, "3pao") && !item(ft, "rar"));
  assert.match(item(evaluate(GOV, f(), { target: S({ status: "Ready" }) }, T), "target")!.check!.detail, /impact level/);
  assert.match(item(evaluate(GOV, f(), { target: S({ status: "Core", fast: "Yes: FedRAMP ATO" }) }, T), "target")!.check!.detail, /Fast Track is for/);
  assert.ok(!GOV.appliesTo(withEntered(f(), {})) && GOV.appliesTo(withEntered(f(), { target: S({ status: "Core" }) })));
});

test("GovRAMP: Provisionally Authorized needs a basis and an Authorized target; status lasts 12 months; monitoring cadence", () => {
  const st = (o: Record<string, string>, target = "Authorized") => ({ target: S({ status: target, impact: "Moderate" }), outcome: S(o) });
  assert.match(item(evaluate(GOV, f(), st({ outcome: "Provisionally Authorized", date: T }), T), "outcome")!.check!.detail, /Record why/);
  assert.match(item(evaluate(GOV, f(), st({ outcome: "Provisionally Authorized", date: T, basis: "x" }, "Ready"), T), "outcome")!.check!.detail, /submitted for Authorized/);
  assert.match(item(evaluate(GOV, f(), st({ outcome: "Ready", date: T }), T), "outcome")!.check!.detail, /differs/);
  const won = st({ outcome: "Authorized", date: "2025-11-01" });
  assert.match(item(evaluate(GOV, f({ lastConmon: "2026-10" }), won, T), "annual")!.check!.detail, /expired on 2026-11-01/);
  assert.equal(item(evaluate(GOV, f(), { ...won, annual: S({ date: "2026-10-15" }) }, T), "annual")!.status, "done");
  assert.equal(item(evaluate(GOV, f({ lastConmon: "2026-11" }), won, T), "conmon")!.status, "done");
  assert.equal(item(evaluate(GOV, f({ lastConmon: "2026-10" }), won, T), "conmon")!.status, "open", "monthly above Core");
  assert.equal(item(evaluate(GOV, f({ lastConmon: "2026-09" }), st({ outcome: "Core", date: "2026-06-01" }, "Core"), T), "conmon")!.status, "done", "quarterly for Core");
  assert.ok(!stages(evaluate(GOV, f(), st({ outcome: "Not verified", date: T }), T)).includes("maintain"));
});

test("TX-RAMP: scope, level and path; external statuses under section 10.2", () => {
  assert.equal(txLevel("Low"), "Level 1");
  assert.equal(txLevel("High"), "Level 2");
  assert.match(item(evaluate(TX, f(), { scope: S({ cloud: "Yes", out: "Yes", confidential: "Yes", agency: "A" }) }, T), "scope")!.check!.detail, /not required/);
  assert.deepEqual(txExternal("FedRAMP", "Authorized", "Moderate").yields, "Level 2");
  assert.equal(txExternal("FedRAMP", "Authorized (LI-SaaS)", "Low").yields, "None");
  assert.equal(txExternal("FedRAMP", "Ready", "Moderate").yields, "Provisional");
  assert.equal(txExternal("GovRAMP (StateRAMP)", "Ready", "Low").yields, "Level 1");
  assert.equal(txExternal("GovRAMP (StateRAMP)", "Ready", "Moderate").yields, "Provisional");
  assert.equal(txExternal("GovRAMP (StateRAMP)", "Provisional", "High").yields, "Level 2");
  const ext = (status: string, impact: string, need: string) => item(evaluate(TX, f(), { level: S({ impact: need, path: "Corresponding FedRAMP status" }), external: S({ status, impact }) }, T), "external")!;
  assert.equal(ext("Authorized", "Moderate", "Moderate").status, "done");
  assert.match(ext("Authorized", "Low", "High").check!.detail, /Level 2 is required/);
  const extPath = evaluate(TX, f(), { level: S({ impact: "Low", path: "Corresponding GovRAMP (StateRAMP) status" }) }, T);
  assert.ok(!stages(extPath).includes("provisional") && item(extPath, "external") && !item(extPath, "questionnaire"));
});

test("TX-RAMP: Provisional for 18 months (or as extended), Fast Track reports within 24 months, three-year certification", () => {
  const dirPath = { level: S({ impact: "Moderate", path: "DIR assessment" }) };
  assert.match(item(evaluate(TX, f(), { ...dirPath, prov: S({ granted: "2025-01-15" }) }, T), "prov")!.check!.detail, /through 2026-07-15|Expired 2026-07-15/);
  assert.equal(item(evaluate(TX, f(), { ...dirPath, prov: S({ granted: "2025-01-15", extended: "2027-01-15" }) }, T), "prov")!.status, "done");
  const ft = (date: string) => item(evaluate(TX, f(), { level: S({ impact: "Low", path: "Fast Track" }), fasttrack: S({ type: "SOC 2 Type 2", date }) }, T), "fasttrack")!;
  assert.equal(ft("2025-01-01").status, "done");
  assert.match(ft("2024-11-01").check!.detail, /more than 24 months/);
  assert.match(item(evaluate(TX, f({ findings: 3 }), dirPath, T), "poam")!.check!.detail, /no POA&M items/);
  const cert = (date: string, o = "Level 2 certified") => evaluate(TX, f(), { ...dirPath, decision: S({ outcome: o, date }) }, T);
  assert.match(item(cert("2024-01-10"), "recert")!.check!.detail, /recertification can begin now/);
  assert.match(item(cert("2023-11-01"), "recert")!.check!.detail, /Expired 2026-11-01/);
  assert.match(item(cert(T, "Level 1 certified"), "decision")!.check!.detail, /does not meet/);
  assert.match(item(evaluate(TX, f(), { ...dirPath, decision: S({ outcome: "Level 2 certified", date: "2026-01-01" }), vuln: S({ date: "2026-08-01" }) }, T), "vuln")!.check!.detail, /quarterly report was due 2026-11-01/);
});

test("JSIG: SAP confidentiality and NSS, overlays, roles, non-tailorable controls and waivers", async () => {
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const jf = (o: Record<string, unknown> = {}) => f({ nss: true, conf: "Moderate", baseline: "cnssi-mmm", scaAppointed: ["Sam Assessor"], nonTailorableMissing: [], implMissing: 0, ...o });
  assert.ok(!J.appliesTo(withEntered(jf(), {})) && J.appliesTo(withEntered(jf(), { scope: S({ basis: "Processes SAP information", ca: "X" }) })));
  assert.match(item(evaluate(J, jf({ conf: "Low" }), {}, T), "nss")!.check!.detail, /moderate or high/);
  assert.match(item(evaluate(J, jf({ nss: false }), {}, T), "nss")!.check!.detail, /national security/);
  const acc = (v: Record<string, string>, conf = "Moderate") => item(evaluate(J, jf({ conf }), { access: S(v) }, T), "access")!;
  assert.match(acc({ scenario: "At least one user lacks a formal access approval", lacks: "No", pii: "No" }).check!.detail, /formal access/);
  assert.match(acc({ scenario: "All users have all clearances, approvals and need to know for all information", lacks: "Yes", pii: "Yes", overlays: "Privacy" }).check!.detail, /goes to high/);
  assert.equal(acc({ scenario: "All users have all clearances, approvals and need to know for all information", lacks: "Yes", pii: "Yes", overlays: "Privacy" }, "High").status, "done");
  assert.match(item(evaluate(J, jf({ scaAppointed: [] }), { register: S({ date: T }) }, T), "register")!.check!.detail, /written appointment/);
  const nt = (v: Record<string, string>) => item(evaluate(J, jf({ nonTailorableMissing: ["SC-28"] }), { nontailorable: S(v) }, T), "nontailorable")!;
  assert.match(nt({}).check!.detail, /SC-28/);
  assert.match(nt({ waived: "2026-10-01" }).check!.detail, /DoD SAPCO/);
  assert.equal(nt({ waived: "2026-10-01", reported: "2026-10-30" }).status, "done");
  assert.match(nt({ waived: "2026-10-01", reported: "2026-11-15" }).check!.detail, /more than 30 days/);
  assert.equal(item(evaluate(J, jf(), {}, T), "nontailorable")!.status, "done");
  assert.match(item(evaluate(J, jf({ baseline: "moderate" }), {}, T), "baseline")!.check!.detail, /CNSSI 1253/);
});

test("JSIG: the decision document, three-year reauthorization, annual assessment and ISA review", async () => {
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const jf = (o: Record<string, unknown> = {}) => f({ nss: true, conf: "High", baseline: "cnssi-hhh", scaAppointed: ["S"], nonTailorableMissing: [], implMissing: 0, lastAuthorization: { decision: "ATO with Conditions", decision_date: "2026-01-01", termination_date: null }, ...o });
  const dec = (v: Record<string, string>, o = {}) => item(evaluate(J, jf(o), { decision: S({ decision: "ATO", date: "2026-01-01", terms: "t", ...v }) }, T), "decision")!;
  assert.match(dec({ duration: "Time driven" }).check!.detail, /expiration date/);
  assert.match(dec({ duration: "Time driven", expires: "2029-06-01" }).check!.detail, /three years/);
  assert.equal(dec({ duration: "Time driven", expires: "2028-12-31" }).status, "done");
  assert.match(dec({ duration: "Ongoing (continuous monitoring)" }, { conmonStrategy: false }).check!.detail, /continuous monitoring plan/);
  const won = (o = {}, more = {}) => evaluate(J, jf(o), { decision: S({ decision: "ATO", date: "2023-06-01", terms: "t", duration: "Time driven", expires: "2026-06-01" }), ...more }, T);
  assert.match(item(won(), "reauth")!.check!.detail, /Expired 2026-06-01/);
  assert.match(item(won(), "annual")!.check!.detail, /Record when/);
  assert.equal(item(won({}, { annual: S({ date: "2026-03-01" }) }), "annual")!.status, "done");
  assert.match(item(won({ interconnections: [{ name: "Link 1", agreement_type: "ISA", last_review: "2025-06-01", signed_date: "2024-01-01" }, { name: "Link 2", agreement_type: "ISA", last_review: "2026-06-01", signed_date: null }] }), "isa")!.check!.detail, /Link 1\./);
  assert.ok(!stages(evaluate(J, jf(), { decision: S({ decision: "DATO", date: T, terms: "t", duration: "Time driven", expires: T }) }, T)).includes("monitor"));
  assert.match(item(evaluate(J, jf({ implMissing: 4 }), {}, T), "impl")!.check!.detail, /4 selected controls/);
});

test("JSIG with DoDM 5205.07 Volume 1: IS Owner, self-inspection to the PSO in 30 days, inspections every 2 years and 90-day re-inspection", async () => {
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const jf = (o: Record<string, unknown> = {}) => f({ nss: true, conf: "High", baseline: "cnssi-hhh", scaAppointed: ["S"], soUsers: ["Pat PM"], nonTailorableMissing: [], implMissing: 0, ...o });
  assert.equal(item(evaluate(J, jf(), {}, T), "owner")!.status, "done");
  assert.match(item(evaluate(J, jf({ soUsers: [] }), {}, T), "owner")!.check!.detail, /program manager/);
  const ato = { decision: S({ decision: "ATO", date: "2026-01-01", terms: "t", duration: "Time driven", expires: "2028-12-31" }) };
  const m = (id: string, v: Record<string, string>) => item(evaluate(J, jf(), { ...ato, [id]: S(v) }, T), id)!;
  assert.equal(m("selfinspect", { done: "2026-06-01", sent: "2026-06-20" }).status, "done");
  assert.match(m("selfinspect", { done: "2026-06-01", sent: "2026-07-15" }).check!.detail, /more than 30 days/);
  assert.match(m("selfinspect", { done: "2025-10-01", sent: "2025-10-05" }).check!.detail, /more than a year/);
  assert.equal(m("inspection", { report: "2025-03-01", rating: "Satisfactory" }).status, "done");
  assert.match(m("inspection", { report: "2024-11-01", rating: "Superior" }).check!.detail, /more than 2 years/);
  assert.match(m("inspection", { report: "2026-10-01", rating: "Marginal" }).check!.detail, /due by 2026-12-30/);
  assert.match(m("inspection", { report: "2026-06-01", rating: "Unsatisfactory" }).check!.detail, /was due by 2026-08-30/);
  assert.match(m("inspection", { report: "2026-06-01", rating: "Marginal", reinspected: "2026-09-15" }).check!.detail, /after the 90-day limit/);
  assert.equal(m("inspection", { report: "2026-06-01", rating: "Marginal", reinspected: "2026-08-15" }).status, "done");
});

test("due dates: renewals and reports become deadlines within the lead time; CSV rows carry them", async () => {
  const { deadlines, accredCsvRows } = await import("../src/lib/accred-core.ts");
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const won = { target: S({ status: "Authorized", impact: "Moderate" }), outcome: S({ outcome: "Authorized", date: "2026-01-15" }) };
  const g = evaluate(GOV, f({ lastConmon: "2026-11" }), won, T);
  assert.equal(item(g, "annual")!.due, "2027-01-15");
  assert.equal(item(g, "conmon")!.due, "2027-01-01");
  assert.deepEqual(deadlines(g, T, 60).map((d) => d.item.id), ["conmon", "annual"]);
  assert.deepEqual(deadlines(g, T, 30).map((d) => d.item.id), []);
  const tx = evaluate(TX, f(), { level: S({ impact: "Moderate", path: "DIR assessment" }), prov: S({ granted: "2025-05-01" }) }, T);
  assert.equal(item(tx, "prov")!.due, "2026-11-01");
  assert.ok(deadlines(tx, T, 60)[0].overdue);
  const cert = evaluate(TX, f(), { level: S({ impact: "Moderate", path: "DIR assessment" }), prov: S({ granted: "2025-05-01" }), decision: S({ outcome: "Level 2 certified", date: "2026-03-01" }), vuln: S({ date: "2026-10-01" }) }, T);
  assert.equal(item(cert, "prov")!.due, null, "provisional no longer matters once certified");
  assert.equal(item(cert, "vuln")!.due, "2027-01-01");
  assert.equal(item(cert, "recert")!.due, "2029-03-01");
  const j = evaluate(J, f({ nss: true, conf: "High", nonTailorableMissing: [] }), { decision: S({ decision: "ATO", date: "2026-01-01", terms: "t", duration: "Time driven", expires: "2028-12-31" }),
    inspection: S({ report: "2026-11-01", rating: "Marginal" }), selfinspect: S({ done: "2026-01-10", sent: "2026-01-20" }) }, T);
  assert.equal(item(j, "inspection")!.due, "2027-01-30");
  assert.equal(item(j, "selfinspect")!.due, "2027-01-10");
  assert.equal(item(j, "reauth")!.due, "2028-12-31");
  const rows = accredCsvRows({ program: GOV, applies: true, stages: g.stages });
  assert.ok(rows.some((r) => r[3] === "Annual assessment before the status expires" && r[8] === "2027-01-15"));
  assert.equal(rows[0].length, 11);
});

test("decisions agree with RAMP's authorization record; first reports and inspections are due a period after the decision", async () => {
  const { vsAuthorization } = await import("../src/lib/accred-core.ts");
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const a = (decision: string, decision_date: string) => f({ lastAuthorization: { decision, decision_date, termination_date: null } });
  assert.equal(vsAuthorization(a("ATO", "2026-03-01"), "ATO", "2026-03-01", ["ATO"]), null);
  assert.match(vsAuthorization(a("ATO", "2026-03-01"), "", "", [])!.detail, /records ATO on 2026-03-01; record it here/);
  assert.match(vsAuthorization(a("DATO", "2026-03-01"), "ATO", "2026-03-01", ["ATO"])!.detail, /differs/);
  assert.match(vsAuthorization(a("ATO", "2026-03-02"), "ATO", "2026-03-01", ["ATO"])!.detail, /differs/);
  assert.match(vsAuthorization(f({ lastAuthorization: null }), "ATO", "2026-03-01", ["ATO"])!.detail, /Authorize step/);
  assert.equal(vsAuthorization(f({ lastAuthorization: null }), "", "", []), null);
  const icd = (o: string, auth: string) => item(evaluate(ICD, f({ lastAuthorization: { decision: auth, decision_date: T, termination_date: null } }), { decision: S({ outcome: o, by: "AO", date: T, rationale: "r", conditions: "c" }) }, T), "decision")!;
  assert.equal(icd("Authorized for operation with conditions", "ATO with Conditions").status, "done");
  assert.match(icd("Authorized for operation", "ATO with Conditions").check!.detail, /differs/);
  // Just after an ATO, nothing periodic is due yet.
  const just = { decision: S({ decision: "ATO", date: "2026-11-15", terms: "t", duration: "Time driven", expires: "2029-11-14" }) };
  const j = evaluate(J, f({ nss: true, conf: "High", nonTailorableMissing: [], lastAuthorization: { decision: "ATO", decision_date: "2026-11-15", termination_date: null } }), just, T);
  assert.equal(item(j, "annual")!.status, "done");
  assert.equal(item(j, "annual")!.due, "2027-11-15");
  assert.equal(item(j, "selfinspect")!.status, "done");
  const tx = evaluate(TX, f(), { level: S({ impact: "Moderate", path: "DIR assessment" }), decision: S({ outcome: "Level 2 certified", date: "2026-11-01" }) }, T);
  assert.equal(item(tx, "vuln")!.status, "done");
  assert.equal(item(tx, "vuln")!.due, "2027-02-01");
  const g = evaluate(GOV, f({ lastConmon: null }), { target: S({ status: "Authorized", impact: "Low" }), outcome: S({ outcome: "Authorized", date: "2026-11-20" }) }, T);
  assert.equal(item(g, "conmon")!.status, "done");
  assert.equal(item(g, "conmon")!.due, "2026-12-20");
});

test("valuesText: recorded values in field order, artifacts named", async () => {
  const { valuesText } = await import("../src/lib/accred-core.ts");
  const it = GOV.stages.flatMap((s) => s.items).find((i) => i.id === "outcome")!;
  assert.equal(valuesText(it, { date: "2026-11-01", outcome: "Ready", letter: "7", basis: "" }, (id) => `#${id} Letter`), "Outcome: Ready; Date: 2026-11-01; Status letter: #7 Letter");
  assert.equal(valuesText(it, {}), "");
});

test("FedRAMP statuses that TX-RAMP and GovRAMP accept are checked against the loaded Marketplace data", async () => {
  const { mktShort, mktLevelOf } = await import("../src/lib/accred-core.ts");
  const mkt = (status: string, impact: string, authType = "Agency") => ({ id: "FR123", status, impact, authType, asOf: "2026-11-30T00:00:00Z" });
  assert.equal(mktShort(mkt("FedRAMP Authorized", "LI-SaaS")), "Authorized (LI-SaaS)");
  assert.equal(mktShort(mkt("FedRAMP In Process", "High")), "In Process");
  assert.equal(mktLevelOf(mkt("FedRAMP Authorized", "20x Low")), "Low");
  const ext = (m: unknown, status: string, impact: string) => item(evaluate(TX, f({ mkt: m }), { level: S({ impact: "Moderate", path: "Corresponding FedRAMP status" }), external: S({ status, impact }) }, T), "external")!;
  assert.equal(ext(mkt("FedRAMP Authorized", "Moderate"), "Authorized", "Moderate").status, "done");
  assert.match(ext(mkt("FedRAMP Authorized", "Moderate"), "Authorized", "Moderate").check!.detail, /Matches the Marketplace/);
  assert.match(ext(mkt("FedRAMP Ready", "Moderate"), "Authorized", "Moderate").check!.detail, /"FedRAMP Ready".*differs from the status/);
  assert.match(ext(mkt("FedRAMP Authorized", "Low"), "Authorized", "Moderate").check!.detail, /differs from the impact level/);
  assert.match(ext(null, "Authorized", "Moderate").check!.detail, /Record the offering's FedRAMP ID/);
  assert.match(item(evaluate(TX, f({ mkt: mkt("FedRAMP Authorized", "High") }), { level: S({ impact: "High", path: "Corresponding FedRAMP status" }) }, T), "external")!.check!.detail, /lists FR123 as "FedRAMP Authorized" at High.*Record it here/);
  const fast = (m: unknown, ft: string) => item(evaluate(GOV, f({ mkt: m }), { target: S({ status: "Authorized", impact: "Moderate", fast: ft }) }, T), "target")!;
  assert.equal(fast(mkt("FedRAMP Authorized", "Moderate"), "Yes: FedRAMP ATO").status, "done");
  assert.equal(fast(mkt("FedRAMP Ready", "Moderate"), "Yes: FedRAMP Ready").status, "done");
  assert.match(fast(mkt("FedRAMP In Process", "Moderate"), "Yes: FedRAMP Ready").check!.detail, /needs FedRAMP Ready or Authorized/);
  assert.match(fast(mkt("FedRAMP Ready", "Moderate"), "Yes: FedRAMP P-ATO").check!.detail, /needs FedRAMP Authorized/);
  assert.equal(fast(null, "Yes: FedRAMP P-ATO").status, "done", "without Marketplace data the choice stands");
});

test("internal sign-offs: GovRAMP and TX-RAMP before submitting, JSIG through the SCA; each reads its own workflow", async () => {
  const { signoffCheck } = await import("../src/lib/accred-core.ts");
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const { WORKFLOWS } = await import("../src/lib/rmf.ts");
  assert.equal(signoffCheck(f({ signoffs: { govramp_submit: "Approved" } }), "govramp_submit").ok, true);
  assert.match(signoffCheck(f({ signoffs: { govramp_submit: "Returned" } }), "govramp_submit").detail, /Returned/);
  assert.match(signoffCheck(f({ signoffs: { govramp_submit: "Approved" } }), "jsig_package").detail, /Submit it/, "another program's approval doesn't count");
  assert.match(signoffCheck(f(), "txramp_submit").detail, /Submit it/);
  for (const [p, kind] of [[GOV, "govramp_submit"], [TX, "txramp_submit"], [J, "jsig_package"]] as const) {
    const it = p.stages.flatMap((s) => s.items).find((i) => i.kind === "signoff")!;
    assert.equal(it.workflow, kind);
    assert.equal(WORKFLOWS[kind].program, p.id);
  }
  assert.deepEqual(WORKFLOWS.jsig_package.stages, ["ISSM", "SCA"]);
  const g = evaluate(GOV, f({ signoffs: { govramp_submit: "Approved" } }), { target: S({ status: "Core" }) }, T);
  assert.equal(item(g, "signoff")!.status, "done");
  assert.equal(item(evaluate(TX, f(), { level: S({ impact: "Low", path: "Corresponding GovRAMP (StateRAMP) status" }) }, T), "signoff"), undefined, "no DIR submission on the external path");
});

test("TX-RAMP stops applying when the agency determines certification is not required", () => {
  const applies = (v: Record<string, string>) => TX.appliesTo(withEntered(f(), { scope: S(v) }));
  assert.ok(applies({ cloud: "Yes", out: "No", confidential: "Yes" }));
  assert.ok(!applies({ cloud: "No", out: "No", confidential: "Yes" }));
  assert.ok(!applies({ cloud: "Yes", out: "Yes", confidential: "Yes" }));
  assert.ok(!applies({ cloud: "Yes", out: "No", confidential: "No" }));
  assert.ok(!applies({}));
});

test("the recorded decision, not just 'every step done', is what a program's standing shows", async () => {
  const { standing } = await import("../src/lib/accred-core.ts");
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const { FEDRAMP_PROGRAM: FR } = await import("../src/lib/accred-fedramp.ts");
  const tx = (o: string) => evaluate(TX, f(), { level: S({ impact: "Low", path: "DIR assessment" }), decision: S({ outcome: o, date: T }) }, T);
  assert.deepEqual([tx("Level 1 certified").outcome, tx("Level 1 certified").granted], ["Level 1 certified", true]);
  assert.deepEqual([tx("Not certified").outcome, tx("Not certified").granted], ["Not certified", false]);
  assert.deepEqual(standing(tx("Not certified")), { text: "Not certified", tone: "bad" });
  assert.equal(evaluate(TX, f(), {}, T).outcome, null);
  assert.match(standing(evaluate(TX, f(), {}, T)).text, /^Now: /);
  assert.equal(evaluate(J, f(), { decision: S({ decision: "DATO" }) }, T).granted, false);
  assert.equal(evaluate(ICD, f(), { decision: S({ outcome: "Authorized for operation with conditions" }) }, T).granted, true);
  assert.equal(evaluate(GOV, f(), { outcome: S({ outcome: "Provisionally Authorized" }) }, T).granted, true);
  assert.equal(evaluate(FR, f({ frType: "Rev5", frPath: "Agency", frClass: "C" }), { outcome: S({ outcome: "Returned for corrections" }) }, T).granted, false);
  for (const p of [TX, GOV, ICD, J, FR]) {
    const it = p.stages.flatMap((s) => s.items).find((i) => i.id === p.decision.item)!;
    const field = it.fields!.find((x) => x.key === p.decision.key)!;
    assert.ok(p.decision.granted.every((g) => field.options!.includes(g)), `${p.id}: granted outcomes are options of its decision field`);
  }
});

test("JSIG: a waiver report dated before the waiver is flagged", async () => {
  const { JSIG_PROGRAM: J } = await import("../src/lib/accred-jsig.ts");
  const nt = item(evaluate(J, f({ nonTailorableMissing: ["SC-28"] }), { nontailorable: S({ waived: "2026-10-01", reported: "2026-09-20" }) }, T), "nontailorable")!;
  assert.match(nt.check!.detail, /before the waiver was approved/);
});

test("dates must be real calendar dates; a date after its reference is flagged, not called too old", async () => {
  const { isDate, valuesProblem, withinMonths } = await import("../src/lib/accred-core.ts");
  assert.ok(isDate("2026-02-28") && isDate("2028-02-29"));
  assert.ok(!isDate("2026-02-31") && !isDate("2026-13-01") && !isDate("2027-02-29") && !isDate("26-1-1"));
  const it = TX.stages.flatMap((s) => s.items).find((i) => i.id === "prov")!;
  assert.match(valuesProblem(it, { granted: "2026-02-31" })!, /enter a date/);
  assert.equal(valuesProblem(it, { granted: "2026-02-27" }), null);
  assert.match(withinMonths("2027-06-01", "2026-12-01", 12, "Completed").detail, /after 2026-12-01; check the date/);
  assert.equal(withinMonths("2026-06-01", "2026-12-01", 12, "Completed").ok, true);
});
