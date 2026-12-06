// What an agency baseline says about each control, for the controls list, the SSP and the controls CSV.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { agencyMarks, assessedTooRarely, markLabels } from "../src/lib/agency-marks-core.ts";
import type { CmsData } from "../src/lib/cms-ars-core.ts";
import type { DhsData } from "../src/lib/dhs-baselines-core.ts";

const cms = JSON.parse(fs.readFileSync("data/cms/cms-ars-5.2.json", "utf8")) as CmsData;
const dhs = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8")) as DhsData;

test("CMS: frequencies, HVA, supplemental, not in baseline, and the statement as values", () => {
  const monthly = cms.baselines.low.find((id) => /^monthly/i.test(cms.controls[id]?.assess ?? ""))!;
  const hvaOnly = cms.hva.find((id) => !cms.baselines.moderate.includes(id))!;
  const sup = cms.supplemental[0];
  const r = agencyMarks("cms-moderate", [monthly, hvaOnly, sup, "zz-99"], { cms })!;
  assert.equal(r.kind, "cms"); assert.equal(r.source, `CMS ARS ${cms.source.version}`);
  assert.equal(r.marks[monthly].days, 30);
  assert.ok(r.marks[monthly].values!.length > 0);
  assert.equal(r.marks[hvaOnly].hva, true); assert.equal(r.marks[hvaOnly].notInBaseline, true);
  assert.equal(r.marks[sup].supplemental, true);
  assert.equal(r.marks["zz-99"], undefined, "a control the ARS doesn't list has no mark");
  assert.deepEqual(markLabels(r.marks[hvaOnly]).slice(0, 1), ["HVA"]);
  assert.equal(assessedTooRarely(r.marks[monthly], 365), true);
  assert.equal(assessedTooRarely(r.marks[monthly], 30), false);
  assert.equal(assessedTooRarely(r.marks[monthly], 365, false), false, "tailored out");
});

test("DHS: core controls assessed yearly, values from Attachment CC, and controls outside the baseline", () => {
  const core = dhs.core.find((c) => dhs.baselines.moderate.includes(c.id))!.id;
  const withValues = dhs.baselines.moderate.find((id) => dhs.details.moderate[id]?.tier1)!;
  const outside = "zz-99";
  const r = agencyMarks("dhs-moderate", [core, withValues, outside], { dhs })!;
  assert.equal(r.kind, "dhs");
  assert.equal(r.marks[core].core, true); assert.equal(r.marks[core].days, 365);
  assert.ok(r.marks[withValues].values!.startsWith(`${dhs.columns.tier1}: `));
  assert.equal(r.marks[outside].notInBaseline, true);
  assert.equal(assessedTooRarely(r.marks[core], 1095), true);
});

test("no marks for other baselines or without the agency's data", () => {
  assert.equal(agencyMarks("nist-moderate", ["ac-2"], { cms, dhs }), null);
  assert.equal(agencyMarks("cms-low", ["ac-2"], { dhs }), null);
  assert.equal(agencyMarks(null, ["ac-2"], { cms, dhs }), null);
  assert.deepEqual(markLabels(undefined), []);
});
