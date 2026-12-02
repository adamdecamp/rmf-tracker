// Posture reports between installations: the file format, its checksum, freshness, combining and comparing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonical, sealed, checksum, reportProblem, freshness, combine, change, figure, type PostureReport } from "../src/lib/posture-report-core.ts";

const base = (o: Partial<PostureReport> = {}): Omit<PostureReport, "sha256"> => ({
  format: "ramp-posture-report", version: 1, organization: "TEST Org A", unit: null, fisma_only: false, as_of: "2026-11-30T12:00:00.000Z", produced_by: "Test User",
  classification: "", modules: ["fedramp"], systems_count: 3, attention: { red: 2, amber: 1, systems_red: 1 },
  metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Current authorization", value: 2, of: 3, better: "up" }, { key: "expired", label: "Expired", value: 1, better: "down" }] }],
  ...o,
});

test("the checksum ignores key order and catches any change", () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), canonical({ a: [{ c: 3, d: 2 }], b: 1 }));
  const r = sealed(base());
  assert.equal(reportProblem(JSON.parse(JSON.stringify(r))), null);
  assert.equal(checksum(r), r.sha256);
  const tampered = { ...r, metrics: [{ ...r.metrics[0], metrics: [{ ...r.metrics[0].metrics[0], value: 3 }] }] };
  assert.match(reportProblem(tampered)!, /checksum doesn't match/);
});

test("files that aren't posture reports are refused with a reason", () => {
  assert.match(reportProblem(null)!, /not a posture report/);
  assert.match(reportProblem({ format: "other" })!, /not a RAMP posture report/);
  assert.match(reportProblem(sealed(base({ version: 2 })))!, /version 2/);
  assert.match(reportProblem(sealed(base({ organization: " " })))!, /no organization/);
  assert.match(reportProblem(sealed(base({ as_of: "yesterday" })))!, /valid date/);
  assert.match(reportProblem(sealed(base({ metrics: [{ title: "X", metrics: [{ key: "k", label: "l", value: "1" as unknown as number }] }] })))!, /malformed/);
});

test("freshness: current, old after 45 days, stale after 90", () => {
  assert.deepEqual(freshness("2026-11-30", "2026-12-01"), { days: 1, state: "Current", tone: "ok" });
  assert.equal(freshness("2026-10-01", "2026-12-01").state, "Old");
  assert.equal(freshness("2026-08-01", "2026-12-01").state, "Stale");
});

test("combining adds figures across organizations and counts the reports that have each", () => {
  const a = base(), b = base({ organization: "TEST Org B", metrics: [{ title: "Authorization", metrics: [{ key: "authorized", label: "Current authorization", value: 4, of: 4, better: "up" }] }, { title: "Cryptography", metrics: [{ key: "crypto_uses", label: "Uses", value: 7 }] }] });
  const c = combine([a, b]);
  const auth = c.find((g) => g.title === "Authorization")!.metrics;
  assert.deepEqual(auth.find((m) => m.key === "authorized"), { key: "authorized", label: "Current authorization", value: 6, of: 7, better: "up", reports: 2 });
  assert.equal(auth.find((m) => m.key === "expired")!.reports, 1);
  assert.deepEqual(c.map((g) => g.title), ["Authorization", "Cryptography"]);
  assert.equal(figure(a, "authorized")!.value, 2);
  assert.equal(figure(a, "nope"), null);
});

test("change since the previous report: points for shares, better or worse by direction", () => {
  const m = { key: "authorized", label: "", value: 3, of: 4, better: "up" as const };
  assert.deepEqual(change(m, { ...m, value: 2 }), { text: "+25 pts", tone: "ok" });
  assert.deepEqual(change({ key: "expired", label: "", value: 2, better: "down" }, { key: "expired", label: "", value: 1, better: "down" }), { text: "+1", tone: "bad" });
  assert.deepEqual(change(m, m), { text: "no change", tone: "" });
  assert.equal(change(m, null), null);
});
