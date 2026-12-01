// FedRAMP incident communication: the evaluation, the Potential Agency Impact N-rating, and the three reports' content.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIecReport, iecProblem, ratePain, painInEffect, listOf, toIso, parseIec, EMPTY_IEC, type Iec } from "../src/lib/fedramp-iec-core.ts";

const inc = { id: 7, title: "Credential stuffing", description: "Login abuse", detected_at: "2026-11-30 14:02:00", root_cause: "Reused passwords", closed_at: null as string | null,
  events: [{ at: "2026-11-30 14:05:00", kind: "Stage", text: "Stage: Analyzing" }, { at: "2026-11-30 14:06:00", kind: "Note", text: "internal note" }] };
const x = (o: Partial<Iec>): Iec => ({ ...EMPTY_IEC, painHistory: [], agencies: [], iocs: [], cves: [], sent: [], reportable: "yes", evaluation: "Customer data at risk", ...o });

test("evaluation and rating checks", () => {
  assert.match(iecProblem(x({ evaluation: "" }))!, /Explain the evaluation/);
  assert.match(iecProblem(x({ pain: 0 }))!, /N1 to N5/);
  assert.match(iecProblem(x({ cves: ["CVE-26-1"] }))!, /isn't a CVE/);
  assert.match(iecProblem(x({ startedAt: "2026-11-30 13:00" }))!, /dates and times/);
  assert.equal(iecProblem(x({ pain: 3, cves: ["CVE-2026-12345"], startedAt: "2026-11-30T13:00:00.000Z" })), null);
});

test("ratings: unrated is N5 by default (IEC-CSO-DPR); a new rating keeps the earlier one as history", () => {
  assert.deepEqual(painInEffect(x({})), { rating: 5, assumed: true });
  const a = ratePain(x({}), 5, "t1"), b = ratePain(a, 3, "t2"), c = ratePain(b, 3, "t3");
  assert.deepEqual([b.pain, b.painHistory], [3, [{ at: "t2", rating: 5 }]]);
  assert.equal(c, b, "same rating: unchanged");
  assert.deepEqual(listOf("a, b\n b\n\n c"), ["a", "b", "c"]);
});

test("reports: initial fields only in the Initial report; Ongoing and Final add the OIR fields; Final needs the resolution", () => {
  const full = x({ pain: 3, painHistory: [{ at: "t", rating: 5 }], painNotes: "One agency", coordinator: "IR lead", detectionSource: "SIEM", evaluatedAt: "2026-11-30T15:00:00.000Z",
    functionalImpact: "Confidentiality", recoveryPlan: "Reset", agencies: ["Agency A"], observedActivity: "Logins", iocs: ["1.2.3.4"], cves: ["CVE-2026-12345"], responseActivities: "Blocked" });
  const ini = buildIecReport("Initial", inc, full, "https://e/x");
  assert.equal(ini.providerTrackingId, "INC-7");
  assert.equal(ini.incidentDescription, "Credential stuffing: Login abuse");
  assert.deepEqual(ini.timeline, { detectedAt: "2026-11-30T14:02:00.000Z", detectionSource: "SIEM", evaluationCompletedAt: "2026-11-30T15:00:00.000Z", milestones: [{ occurredAt: "2026-11-30T14:05:00.000Z", milestoneDescription: "Stage: Analyzing" }] });
  assert.deepEqual(ini.potentialImpact, { historicalRating: [5], currentRating: 3, evaluationNotes: "One agency" });
  assert.equal("observedActivity" in ini || "rootCause" in ini, false);
  const ong = buildIecReport("Ongoing", inc, full, "https://e/x");
  assert.deepEqual([ong.observedActivity, ong.indicatorsOfCompromise, ong.relatedCveIds, ong.rootCause, ong.responseAndRecoveryActivities], ["Logins", ["1.2.3.4"], ["CVE-2026-12345"], "Reused passwords", "Blocked"]);
  assert.throws(() => buildIecReport("Final", inc, full, "https://e/x"), /resolved/);
  assert.equal(buildIecReport("Final", { ...inc, closed_at: "2026-12-01 09:00:00" }, full, "https://e/x").resolvedAt, "2026-12-01T09:00:00.000Z", "closing time by default");
  assert.equal(buildIecReport("Final", inc, { ...full, resolvedAt: "2026-12-01T08:00:00.000Z" }, "https://e/x").resolvedAt, "2026-12-01T08:00:00.000Z");
  assert.match(buildIecReport("Initial", inc, x({}), "https://e/x").potentialImpact.evaluationNotes!, /N5 by default \(IEC-CSO-DPR\)/);
  assert.throws(() => buildIecReport("Initial", inc, x({ reportable: "no" }), "https://e/x"), /Only a FedRAMP Reportable Incident/);
  assert.equal(toIso("2026-11-30T14:02:00Z"), "2026-11-30T14:02:00.000Z");
  assert.equal(parseIec("bad").reportable, "");
});

test("the entry made when an incident is recorded isn't a milestone: it's dated at entry, and detectedAt has the detection time", () => {
  const r = buildIecReport("Initial", { ...inc, events: [{ at: "2026-12-01 19:53:00", kind: "Stage", text: "Detected: CAT 1 — Root-level intrusion, Moderate impact." }, ...inc.events] }, x({}), "https://e/x");
  assert.deepEqual(r.timeline.milestones, [{ occurredAt: "2026-11-30T14:05:00.000Z", milestoneDescription: "Stage: Analyzing" }]);
  assert.equal(r.timeline.detectedAt, "2026-11-30T14:02:00.000Z");
});
