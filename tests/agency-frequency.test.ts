// Agency assessment frequencies (CMS ARS, DHS 4300A core controls), comparing baselines, and the CMS HVA registration checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { freqDays, agencyFrequencyPlan } from "../src/lib/agency-frequency-core.ts";
import { compareBaselines } from "../src/lib/baseline-core.ts";
import { checks, EMPTY } from "../src/lib/registration-core.ts";
import type { CmsData } from "../src/lib/cms-ars-core.ts";
import type { DhsData } from "../src/lib/dhs-baselines-core.ts";

const cms = JSON.parse(fs.readFileSync("data/cms/cms-ars-5.2.json", "utf8")) as CmsData;
const dhs = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8")) as DhsData;
const row = (control_id: string, days = 365, included = 1) => ({ control_id, assess_frequency_days: days, included });

test("ARS frequencies in days; every assessment frequency in the ARS is read or knowingly unset", () => {
  assert.deepEqual(["Annually (365 Days)", "Annually (365 days)", "Three (3) Years", "Quarterly", "Monthly", "Not Specified", "System", ""].map(freqDays), [365, 365, 1095, 90, 30, null, null, null]);
  const seen = new Set(Object.values(cms.controls).map((c) => c.assess ?? ""));
  for (const t of seen) assert.ok(freqDays(t) !== null || /^(not specified|system)?$/i.test(t), `"${t}" is read`);
});

test("CMS plan: tighten what's assessed less often, offer to lengthen what's assessed more often, skip tailored-out and unset", () => {
  const monthly = Object.entries(cms.controls).find(([, c]) => freqDays(c.assess) === 30)![0];
  const triennial = Object.entries(cms.controls).find(([, c]) => freqDays(c.assess) === 1095)![0];
  const unset = Object.entries(cms.controls).find(([, c]) => freqDays(c.assess) === null)?.[0];
  const tailored = Object.entries(cms.controls).find(([id, c]) => freqDays(c.assess) === 30 && id !== monthly)![0];
  const rows = [row(monthly), row(triennial), row("ac-2.3", 365), row(tailored, 400, 0), ...(unset ? [row(unset)] : [])];
  const p = agencyFrequencyPlan("cms-moderate", rows, { cms })!;
  assert.equal(p.source, "CMS ARS 5.2");
  assert.deepEqual(p.tighten.map((c) => [c.control_id, c.from, c.to]), [[monthly, 365, 30]]);
  assert.deepEqual(p.lengthen.map((c) => [c.control_id, c.to]), [[triennial, 1095]]);
  assert.equal(p.unset, unset ? 1 : 0, "a control CMS gives no frequency keeps its own");
  assert.ok(!p.tighten.concat(p.lengthen).some((c) => c.control_id === tailored), "tailored-out controls are left alone");
});

test("DHS plan: core controls annually, never lengthened; other baselines get no plan", () => {
  const core = dhs.core[0].id;
  const p = agencyFrequencyPlan("dhs-high", [row(core, 1095), row("ac-2.3", 1095), row(dhs.core[1].id, 90)], { dhs })!;
  assert.deepEqual(p.tighten.map((c) => [c.control_id, c.to]), [[core, 365]]);
  assert.deepEqual(p.lengthen, [], "a core control assessed quarterly stays quarterly");
  assert.equal(p.unset, 1);
  assert.equal(agencyFrequencyPlan("nist-moderate", [row("ac-2")], { cms, dhs }), null);
  assert.equal(agencyFrequencyPlan("cms-moderate", [row("ac-2")], { dhs }), null, "no CMS data (module off): no plan");
});

test("comparing baselines: only in A, only in B, in both, in catalog order", () => {
  const c = (id: string) => ({ id });
  const r = compareBaselines([c("ac-1"), c("ac-2"), c("ac-2.5")], [c("ac-1"), c("ac-2"), c("sc-7.18")]);
  assert.deepEqual([r.onlyA.map((x) => x.id), r.onlyB.map((x) => x.id), r.both], [["ac-2.5"], ["sc-7.18"], 2]);
});

test("registration: CMS HVA overlay against the HVA designation", () => {
  const sys = (x: object) => ({ impact: "Moderate", conf: "Moderate", avail: "Moderate", baseline: "cms-moderate", registered: true, ...x });
  const texts = (cs: { level: string; text: string }[]) => cs.map((c) => c.text).join("\n");
  const hva = { ...EMPTY, hva: true, hva_id: "HVA-1" };
  assert.match(texts(checks(hva, sys({ cmsHvaMissing: 12 }), "2026-12-04")), /high value asset on a CMS ARS baseline, but 12 controls of CMS's HVA overlay are not selected/);
  assert.doesNotMatch(texts(checks(hva, sys({ cmsHvaMissing: 0 }), "2026-12-04")), /CMS's HVA overlay/);
  assert.doesNotMatch(texts(checks(hva, sys({ baseline: "nist-moderate", cmsHvaMissing: 12 }), "2026-12-04")), /CMS's HVA overlay/, "only on a CMS baseline");
  assert.match(texts(checks({ ...EMPTY }, sys({ cmsHvaApplied: true }), "2026-12-04")), /HVA overlay is applied, but the system is not designated a high value asset/);
});
