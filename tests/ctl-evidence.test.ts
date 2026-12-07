import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceGap, evidenceSummary, evidenceLines, type CtlEvidenceRow } from "../src/lib/ctl-evidence-core.ts";

const r = (o: Partial<CtlEvidenceRow>): CtlEvidenceRow => ({ control_id: "ac-2", label: "AC-2", artifacts: 0, overdue: 0, note: false, ...o });

test("a Satisfied control needs a current artifact or evidence recorded with the result", () => {
  assert.equal(evidenceGap(r({})), "No evidence");
  assert.equal(evidenceGap(r({ note: true })), null, "the assessor's recorded evidence counts");
  assert.equal(evidenceGap(r({ artifacts: 2, overdue: 1 })), null, "one current artifact is enough");
  assert.equal(evidenceGap(r({ artifacts: 2, overdue: 2 })), "Evidence review overdue");
  assert.equal(evidenceGap(r({ artifacts: 1, overdue: 1, note: true })), "Evidence review overdue", "a stale document still needs its review");
});

test("summary and lines", () => {
  const s = evidenceSummary([r({ label: "AC-2" }), r({ control_id: "au-6", label: "AU-6", artifacts: 1, overdue: 1 }), r({ control_id: "cm-2", label: "CM-2", note: true })]);
  assert.equal(s.satisfied, 3);
  assert.deepEqual(evidenceLines(s), [
    "1 control assessed Satisfied has no linked artifact and no evidence recorded with the result (AC-2)",
    "1 control assessed Satisfied rests only on artifacts past their review date (AU-6)",
  ]);
  assert.deepEqual(evidenceLines(evidenceSummary([])), []);
});
