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
  assert.match(item(evaluate(ICD, f({ scaUsers: ["Avery AO"] }), {}, T), "assessor")!.check!.detail, /may not also be/);
  const dec = (impact: string, by: string) => item(evaluate(ICD, f({ impact }), { decision: S({ outcome: "Authorized for operation", by, date: T, rationale: "r" }) }, T), "decision")!;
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
