import { test } from "node:test";
import assert from "node:assert/strict";
import { cmmcReadiness, type ReadyFacts } from "../src/lib/cmmc-ready-core.ts";

const ready: ReadyFacts = {
  level: 2,
  plan: { state: "Current", due: "2027-06-01", documented: 110, total: 110 },
  scope: { total: 12, uncategorized: 0, gaps: 0 },
  assessment: { name: "2026 self-assessment", score: 110, max: 110, conditionalMin: 88, assessed: 110, total: 110, notMet: 0, ineligible: [], noEvidence: 0 },
  official: true, cage: true, crypto: { cui: 3, cuiNotValidated: 0 }, sanitization: 4, maintenance: { total: 6, noMfa: 0, unescorted: 0 },
};
const by = (f: ReadyFacts) => Object.fromEntries(cmmcReadiness(f).map((c) => [c.id, `${c.status} | ${c.detail}`]));

test("a ready Level 2 system passes every check", () => {
  assert.ok(cmmcReadiness(ready).every((c) => c.status === "pass"), JSON.stringify(cmmcReadiness(ready).filter((c) => c.status !== "pass")));
  assert.deepEqual(cmmcReadiness(ready).map((c) => c.id), ["ssp", "scope", "assessed", "score", "poam", "evidence", "official", "cage", "crypto", "sanitization", "maintenance"]);
});

test("what holds a Level 2 assessment back", () => {
  const x = by({ ...ready, plan: { state: "None", due: null, documented: 80, total: 110 }, scope: { total: 12, uncategorized: 2, gaps: 1 },
    assessment: { ...ready.assessment!, score: 80, assessed: 100, notMet: 5, ineligible: ["AC.L2-3.1.20", "SC.L2-3.13.11"], noEvidence: 7 }, official: false, cage: false, crypto: { cui: 2, cuiNotValidated: 1 }, sanitization: 0 });
  assert.match(x.ssp, /^fail \| No version of the SP 800-171 plan is published/);
  assert.equal(x.scope, "warn | 2 asset(s) without a category and 1 scoping gap(s) on the scope page.");
  assert.equal(x.assessed, 'fail | 10 of 110 requirements have no result in "2026 self-assessment".');
  assert.equal(x.score, "fail | 80 of 110; a Conditional status needs at least 88.");
  assert.equal(x.poam, "fail | Not permitted on a POA&M: AC.L2-3.1.20, SC.L2-3.13.11.");
  assert.equal(x.evidence, "warn | 7 assessed requirement(s) have no artifact linked as evidence.");
  assert.match(x.official, /^fail/);
  assert.match(x.cage, /^warn/);
  assert.equal(x.crypto, "fail | 1 cryptographic use(s) protect CUI without FIPS-validated cryptography.");
  assert.match(x.sanitization, /^warn \| Nothing in the media sanitization log/);
  assert.match(by({ ...ready, maintenance: { total: 0, noMfa: 0, unescorted: 0 } }).maintenance, /^warn \| Nothing in the maintenance log/);
  assert.equal(by({ ...ready, maintenance: { total: 5, noMfa: 2, unescorted: 1 } }).maintenance,
    "fail | The maintenance log shows 2 nonlocal session(s) without multifactor authentication (MA.L2-3.7.5) and 1 record(s) of work by people not on the authorized list with no escort (MA.L2-3.7.6).");
  assert.equal(by({ ...ready, maintenance: { total: 5, noMfa: 1, unescorted: 0 } }).maintenance, "fail | The maintenance log shows 1 nonlocal session(s) without multifactor authentication (MA.L2-3.7.5).");
  assert.equal(by({ ...ready, assessment: { ...ready.assessment!, score: 95, notMet: 4 } }).score, "warn | 95 of 110: Conditional, with a POA&M to close out within 180 days.");
  assert.equal(by({ ...ready, plan: { state: "Overdue", due: "2026-10-01", documented: 110, total: 110 } }).ssp, "fail | The plan was due for its yearly update by 2026-10-01 (32 CFR 170.4).");
  assert.equal(by({ ...ready, assessment: null }).assessed, "fail | No assessment of the requirements has been started.");
});

test("Level 1: no plan, score or POA&M checks; every requirement must be MET", () => {
  const l1: ReadyFacts = { ...ready, level: 1, assessment: { name: "L1", score: null, max: null, conditionalMin: null, assessed: 15, total: 15, notMet: 1, ineligible: [], noEvidence: 0 } };
  const ids = cmmcReadiness(l1).map((c) => c.id);
  assert.deepEqual(ids, ["scope", "assessed", "met", "evidence", "official", "cage", "sanitization"]);
  assert.equal(by(l1).met, "fail | 1 requirement(s) NOT MET; Level 1 allows no POA&M, so each must be met.");
  assert.match(by(l1).sanitization, /^pass/);
});

test("personnel screening and access when people leave (3.9.1, 3.9.2), counts only", () => {
  const ids = (f: ReadyFacts) => cmmcReadiness(f).map((c) => c.id);
  assert.ok(!ids(ready).includes("personnel"), "not shown when the fact isn't supplied");
  assert.equal(by({ ...ready, personnel: { holders: 4, unscreened: 0, disabledRoles: 0 } }).personnel, "pass | Every role holder (4) has a screening recorded, and no disabled account holds a role.");
  assert.equal(by({ ...ready, personnel: { holders: 4, unscreened: 1, disabledRoles: 0 } }).personnel, "warn | 1 of 4 role holder(s) have no screening (investigation) recorded under Personnel security; record it, or note where screening is documented.");
  assert.equal(by({ ...ready, personnel: { holders: 4, unscreened: 2, disabledRoles: 1 } }).personnel, "fail | 1 role(s) on the system are held by disabled accounts; remove or reassign them (PS.L2-3.9.2). Also, 2 role holder(s) have no screening recorded.");
  assert.match(by({ ...ready, personnel: { holders: 0, unscreened: 0, disabledRoles: 0 } }).personnel, /^warn \| No one holds a role/);
  assert.ok(!ids({ ...ready, level: 1, personnel: { holders: 4, unscreened: 4, disabledRoles: 0 } }).includes("personnel"), "Level 2 and up");
});
