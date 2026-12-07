import { test } from "node:test";
import assert from "node:assert/strict";
import { blankPrivacy, determination, obligations, privacyControlResults, suggestImpact, reviewState, addYears, privacyConflicts, SSN, PHI, SELF, type Privacy } from "../src/lib/privacy-core.ts";

const today = "2026-11-27";
const ctx = { today, rev: "rev5", privacyBaseline: true };
const pia = (o: Partial<Privacy>): Privacy => ({
  ...blankPrivacy(), collects_pii: "Yes", subjects: ["Military members"], categories: ["Name", "DoD ID number (EDIPI)"], record_count: "1,000 – 9,999",
  retrieved_by_id: "No", authority: "10 U.S.C. 113", purpose: "Training records", pii_impact: "Low", retention: "GRS 2.6 item 010", pas: "Not required", ...o,
});
const state = (p: Privacy, key: string, c = ctx) => obligations(p, c).find((o) => o.key === key)?.state;

test("determination", () => {
  assert.equal(determination(blankPrivacy()).required, null);
  assert.equal(determination({ ...blankPrivacy(), collects_pii: "No" }).headline, "No PIA required");
  const d = determination(pia({ retrieved_by_id: "Yes", sources: [SELF], public_collection: "Yes", categories: [SSN], phi: "Yes" }));
  assert.equal(d.required, true);
  assert.ok(d.notes.some((n) => /SORN is required, and a Privacy Act Statement/.test(n)));
  assert.ok(d.notes.some((n) => /OMB control number/.test(n)));
  assert.ok(d.notes.some((n) => /DoDI 1000\.30/.test(n)));
  assert.ok(d.notes.some((n) => /HIPAA/.test(n)));
});

test("suggested PII confidentiality impact level", () => {
  assert.equal(suggestImpact(pia({ categories: ["Name", "Work contact information"] }))?.level, "Low");
  assert.equal(suggestImpact(pia({ categories: ["Name"], record_count: "100,000 – 999,999" }))?.level, "Moderate");
  assert.equal(suggestImpact(pia({ categories: [SSN] }))?.level, "Moderate");
  assert.equal(suggestImpact(pia({ categories: ["Name"], phi: "Yes", record_count: "10,000 – 99,999" }))?.level, "High");
  assert.equal(suggestImpact({ ...blankPrivacy(), collects_pii: "No" }), null);
});

test("review dates", () => {
  assert.equal(addYears("2024-02-29", 3), "2027-03-01");
  assert.equal(addYears("2026-11-27", 3), "2029-11-27");
  assert.equal(reviewState({ status: "Draft", next_review: null }, today), "Not approved");
  assert.equal(reviewState({ status: "Approved", next_review: "2026-11-01" }, today), "Overdue");
  assert.equal(reviewState({ status: "Approved", next_review: "2027-01-15" }, today), "Due soon");
  assert.equal(reviewState({ status: "Approved", next_review: "2029-11-27" }, today), "Current");
});

test("obligations follow the PTA answers", () => {
  assert.deepEqual(obligations(blankPrivacy(), ctx).map((o) => [o.key, o.state]), [["pta", "Open"]]);
  assert.deepEqual(obligations({ ...blankPrivacy(), collects_pii: "No" }, ctx).map((o) => [o.key, o.state]), [["pta", "Met"]]);
  const p = pia({});
  assert.equal(state(p, "pia"), "Open");
  assert.equal(state({ ...p, status: "Approved", approved_at: "2026-01-01", next_review: "2029-01-01" }, "pia"), "Met");
  assert.equal(state(p, "sorn"), "Not applicable");
  assert.equal(state({ ...p, retrieved_by_id: "Yes" }, "sorn"), "Open");
  assert.equal(state({ ...p, retrieved_by_id: "Yes", sorn_id: "DPR 39 DoD" }, "sorn"), "Met");
  assert.equal(state({ ...p, retrieved_by_id: "Yes", sources: [SELF] }, "pas"), "Open", "PAS needed for a system of records collecting from the individual");
  assert.equal(state({ ...p, retrieved_by_id: "Yes", sources: [SELF], pas: "Yes" }, "pas"), "Met");
  assert.equal(state(p, "ssn"), undefined);
  assert.equal(state({ ...p, categories: [SSN] }, "ssn"), "Open");
  assert.equal(state(p, "pra"), undefined);
  assert.equal(state({ ...p, subjects: ["Members of the public"] }, "pra"), "Open", "unanswered for a public collection");
  assert.equal(state({ ...p, public_collection: "Yes", omb_control: "0704-0123", omb_expiration: "2026-01-31" }, "pra"), "Open", "expired");
  assert.equal(state({ ...p, public_collection: "Yes", omb_control: "0704-0123", omb_expiration: "2028-01-31" }, "pra"), "Met");
  assert.equal(state({ ...p, sharing: ["Contractors"] }, "contract"), "Open");
  assert.equal(state(p, "baseline", { ...ctx, privacyBaseline: false }), "Open");
  assert.equal(state(p, "baseline", { ...ctx, rev: "rev4" }), "Not applicable");
  assert.equal(state({ ...p, pii_impact: "" }, "impact"), "Open");
  assert.match(obligations({ ...p, pii_impact: "Low", categories: [PHI] }, ctx).find((o) => o.key === "impact")!.detail, /suggest Moderate/);
  assert.equal(state({ ...p, status: "Approved", subjects: ["Members of the public"] }, "publish"), "Open");
});

test("RA-8 and PT control results", () => {
  assert.deepEqual(privacyControlResults(blankPrivacy(), ctx), []);
  const none = privacyControlResults({ ...blankPrivacy(), collects_pii: "No" }, ctx);
  assert.deepEqual(none.map((r) => r.result), ["Satisfied", "Not Applicable", "Not Applicable", "Not Applicable", "Not Applicable", "Not Applicable"]);
  const r = Object.fromEntries(privacyControlResults(pia({ retrieved_by_id: "Yes", categories: [SSN], pii_impact: "High" }), ctx).map((x) => [x.control, x]));
  assert.equal(r["ra-8"].result, "Other Than Satisfied", "PIA not approved");
  assert.equal(r["ra-8"].severity, "High");
  assert.equal(r["pt-2"].result, "Satisfied");
  assert.equal(r["pt-5"].result, "Not Applicable");
  assert.equal(r["pt-6"].result, "Other Than Satisfied");
  assert.match(r["pt-6"].finding, /SORN.*552a\(e\)\(4\)/);
  assert.equal(r["pt-7"].result, "Other Than Satisfied");
  const ok = Object.fromEntries(privacyControlResults(pia({ status: "Approved", approved_at: "2026-06-01", next_review: "2029-06-01" }), ctx).map((x) => [x.control, x.result]));
  assert.deepEqual(ok, { "ra-8": "Satisfied", "pt-2": "Satisfied", "pt-3": "Satisfied", "pt-5": "Not Applicable", "pt-6": "Not Applicable", "pt-7": "Not Applicable" });
});

test("other records that disagree with the PTA's answer about PII", () => {
  const none = { systemPii: false, piiConnections: [] as string[], piiIncidents: 0 };
  assert.deepEqual(privacyConflicts("", { systemPii: true, piiConnections: ["HR feed"], piiIncidents: 2 }), [], "nothing is asked before the PTA is answered");
  assert.deepEqual(privacyConflicts("No", none), []);
  assert.deepEqual(privacyConflicts("No", { systemPii: true, piiConnections: ["HR feed", "Payroll"], piiIncidents: 1 }), [
    "The system is marked as processing PII on the Prepare step, but the PTA finds it handles none.",
    "2 interconnections are marked as sharing PII (HR feed, Payroll), but the PTA finds the system handles none.",
    "An incident involved PII, but the PTA finds the system handles none.",
  ]);
  assert.deepEqual(privacyConflicts("Yes", none), ["The PTA finds PII, but the system is not marked as processing PII on the Prepare step."]);
  assert.deepEqual(privacyConflicts("Yes", { ...none, systemPii: true }), []);
});

test("information types that record PII against the PTA's answer", () => {
  const base = { systemPii: true, piiConnections: [] as string[], piiIncidents: 0 };
  assert.deepEqual(privacyConflicts("Yes", base), [], "not checked when the types aren't given");
  assert.match(privacyConflicts("Yes", { ...base, piiInfoTypes: [] }).join(), /no information type records it\. SP 800-60 documents Privacy Act information under C\.2\.8\.9/);
  assert.deepEqual(privacyConflicts("Yes", { ...base, piiInfoTypes: ["C.2.8.9 Personal Identity and Authentication Information"] }), []);
  assert.deepEqual(privacyConflicts("No", { ...base, systemPii: false, piiInfoTypes: ["PII Personally Identifiable Information (organization-defined)"] }),
    ["The Categorize step records PII Personally Identifiable Information (organization-defined), but the PTA finds the system handles no PII."]);
  assert.deepEqual(privacyConflicts("", { ...base, piiInfoTypes: [] }), [], "nothing before the PTA is answered");
});

test("across systems: state, open obligations, filters, most urgent first, and the CSV row", async () => {
  const { privacySummary, privacyMatches, privacyOrder, privacyFilterOf, privacyCsvRow } = await import("../src/lib/privacy-core.ts");
  const S = (p: Privacy | null, c = ctx) => privacySummary(p, c);
  const none = S(null), noPii = S({ ...blankPrivacy(), collects_pii: "No" });
  const draft = S(pia({})), submitted = S(pia({ status: "Submitted" }));
  const current = S(pia({ status: "Approved", approved_at: "2026-01-01", next_review: "2029-01-01" }));
  const soon = S(pia({ status: "Approved", next_review: "2027-01-15" })), over = S(pia({ status: "Approved", next_review: "2026-11-01" }));
  const sor = S(pia({ status: "Approved", next_review: "2029-01-01", retrieved_by_id: "Yes" }));
  assert.deepEqual([none, noPii, draft, submitted, current, soon, over].map((x) => x.state), ["PTA not done", "No PII", "Not approved", "Not approved", "Current", "Due soon", "Overdue"]);
  assert.equal(none.started, false);
  // The open count is the privacy page's: the obligations with state Open.
  for (const p of [blankPrivacy(), pia({}), pia({ retrieved_by_id: "Yes", sharing: ["Contractors"] })])
    assert.equal(S(p).open, obligations(p, ctx).filter((o) => o.state === "Open").length);
  assert.deepEqual(current.openLabels, []);
  assert.deepEqual(S(pia({}), { ...ctx, privacyBaseline: false }).openLabels, ["Privacy impact assessment approved and current", "Privacy controls selected"]);
  assert.deepEqual([sor.sor, sor.sorn, sor.openLabels], [true, "", ["System of records notice (SORN)"]]);
  assert.equal(S({ ...blankPrivacy(), collects_pii: "No", retrieved_by_id: "Yes" }).sor, false, "no PII, no system of records");

  const all = [none, noPii, draft, current, soon, over, sor];
  const m = (k: Parameters<typeof privacyMatches>[1]) => all.map((x) => privacyMatches(x, k));
  assert.deepEqual(m("attention"), [true, false, true, false, true, true, true]);
  assert.deepEqual(m("pta"), [true, false, false, false, false, false, false]);
  assert.deepEqual(m("unapproved"), [false, false, true, false, false, false, false]);
  assert.deepEqual(m("review"), [false, false, false, false, true, true, false]);
  assert.deepEqual(m("sor"), [false, false, false, false, false, false, true]);
  assert.deepEqual(m("pii"), [false, false, true, true, true, true, true]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([privacyFilterOf(null), privacyFilterOf("bogus"), privacyFilterOf("sor")], ["attention", "attention", "sor"]);
  assert.deepEqual([noPii, current, sor, soon, none, draft, over].sort(privacyOrder), [over, draft, none, soon, sor, current, noPii], "overdue, not approved, no PTA, due soon, then current with open items first, then no PII");
  assert.deepEqual(privacyCsvRow(sor), ["Current", "Approved", "2029-01-01", "Low", "Yes", "", "1", "System of records notice (SORN)"]);
  assert.deepEqual(privacyCsvRow(noPii).slice(0, 2), ["No PII", ""], "no PIA status for a system with no PII");
});
