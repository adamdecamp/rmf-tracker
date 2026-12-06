// Remediation timelines: reading the setting safely, the form, the audit wording, the agency lines, and POA&M days.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readTimelines, timelinesFromForm, timelineChanges, remediationLines, poamDays, DEFAULT_TIMELINES } from "../src/lib/remediation-core.ts";

test("the setting: defaults when missing, broken or out of range; values kept when valid", () => {
  assert.deepEqual(readTimelines(null), DEFAULT_TIMELINES);
  assert.deepEqual(readTimelines("not json"), DEFAULT_TIMELINES);
  const t = readTimelines(JSON.stringify({ poam: { High: 15, Low: 0, Moderate: 1.5 }, findings: { critical: 7, info: 99999 } }));
  assert.equal(t.poam.High, 15); assert.equal(t.poam.Low, 180, "0 is out of range"); assert.equal(t.poam.Moderate, 90, "not whole");
  assert.equal(t.findings.critical, 7); assert.equal(t.findings.info, 365, "over 3650");
});

test("the form: every field required, whole days from 1 to 3650", () => {
  const vals: Record<string, string> = {};
  for (const [k, v] of Object.entries(DEFAULT_TIMELINES.poam)) vals[`poam:${k}`] = String(v);
  for (const [k, v] of Object.entries(DEFAULT_TIMELINES.findings)) vals[`findings:${k}`] = String(v);
  assert.deepEqual(timelinesFromForm((k) => vals[k] ?? null), DEFAULT_TIMELINES);
  assert.throws(() => timelinesFromForm((k) => (k === "poam:High" ? "0" : vals[k])), /POA&M High: enter a whole number/);
  assert.throws(() => timelinesFromForm((k) => (k === "findings:critical" ? "7.5" : vals[k])), /Finding critical/);
  assert.throws(() => timelinesFromForm((k) => (k === "findings:info" ? "" : vals[k])), /Finding info/);
  assert.throws(() => timelinesFromForm((k) => (k === "poam:Low" ? "3651" : vals[k])), /3650/);
});

test("changes for the audit log, and POA&M days by severity", () => {
  const next = { poam: { ...DEFAULT_TIMELINES.poam, High: 15 }, findings: { ...DEFAULT_TIMELINES.findings, critical: 15 } };
  assert.deepEqual(timelineChanges(DEFAULT_TIMELINES, next), ["POA&M High: 30 -> 15 days", "Finding critical: 30 -> 15 days"]);
  assert.deepEqual(timelineChanges(next, next), []);
  assert.equal(poamDays(next, "High"), 15); assert.equal(poamDays(next, null), 90); assert.equal(poamDays(next, "Bogus"), 90);
  assert.equal(poamDays(DEFAULT_TIMELINES, "Very Low"), 180);
});

test("the agency lines: DHS and FedRAMP RA-5 (d) and SI-2 (c), as they word them", () => {
  const dhs = JSON.parse(fs.readFileSync("data/dhs/dhs-4300a-attachment-cc.json", "utf8"));
  const fr = JSON.parse(fs.readFileSync("data/fedramp/fedramp-rev5-legacy-baselines.json", "utf8"));
  const d = remediationLines(dhs.details.moderate["ra-5"].tier1);
  assert.equal(d.length, 1); assert.match(d[0], /^RA-5 \(d\) \[high-risk vulnerabilities mitigated within thirty \(30\) days/);
  assert.match(remediationLines(dhs.details.moderate["si-2"].tier1)[0], /^SI-2 \(c\)/);
  assert.match(remediationLines(fr.details.moderate["ra-5"].params)[0], /^RA-5 \(d\)/);
  assert.deepEqual(remediationLines(undefined), []);
});

test("timeline due date and days scheduled beyond it", async () => {
  const { timelineDue, beyondTimeline } = await import("../src/lib/remediation-core.ts");
  const t = DEFAULT_TIMELINES;
  assert.equal(timelineDue("2026-12-06 10:00:00", "High", t), "2027-01-05");
  assert.equal(timelineDue("2026-12-06", "Low", t), "2027-06-04");
  assert.equal(timelineDue("2026-12-06", "unknown", t), "2027-03-06", "unknown counts as Moderate");
  const i = (o: object) => ({ status: "Open", severity: "High", scheduled_completion: "2027-01-05", created_at: "2026-12-06 09:00:00", ...o });
  assert.equal(beyondTimeline(i({}), t), null, "on the due day is within");
  assert.equal(beyondTimeline(i({ scheduled_completion: "2027-01-15" }), t), 10);
  assert.equal(beyondTimeline(i({ scheduled_completion: "2027-01-15", status: "Ongoing" }), t), 10);
  assert.equal(beyondTimeline(i({ scheduled_completion: "2027-01-15", status: "Risk Accepted" }), t), null, "only open items");
  assert.equal(beyondTimeline(i({ scheduled_completion: null }), t), null);
  assert.equal(beyondTimeline(i({ scheduled_completion: "2027-01-15" }), { ...t, poam: { ...t.poam, High: 60 } }), null, "a longer timeline");
});
