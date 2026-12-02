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

test("CSV: one row per organization, a column for every figure any reports, blank where one doesn't", async () => {
  const { postureCsvRows } = await import("../src/lib/posture-report-core.ts");
  const a = sealed(base()), b = sealed(base({ organization: "TEST Org B", unit: "East", metrics: [{ title: "Cryptography", metrics: [{ key: "crypto_uses", label: "Uses", value: 7 }] }] }));
  const rows = postureCsvRows([a, b], "2026-12-01");
  assert.deepEqual(rows[0].slice(0, 6), ["Organization", "Unit", "As of", "Days old", "Freshness", "Systems"]);
  assert.ok(rows[0].includes("Authorization: Current authorization") && rows[0].includes("Cryptography: Uses"));
  const col = (r: string[], h: string) => r[rows[0].indexOf(h)];
  assert.equal(col(rows[1], "Authorization: Current authorization"), "2 of 3");
  assert.equal(col(rows[1], "Cryptography: Uses"), "");
  assert.equal(col(rows[2], "Cryptography: Uses"), "7");
  assert.deepEqual([col(rows[2], "Unit"), col(rows[2], "Days old"), col(rows[2], "Freshness")], ["East", "1", "Current"]);
  assert.equal(rows[1].at(-1), a.sha256);
});

test("reporting sources: what can be saved, and the report address they're pulled from", async () => {
  const { sourceProblem, sourceReportUrl } = await import("../src/lib/posture-report-core.ts");
  const ok = { name: "TEST Bn", url: "https://ramp.example.test", token_env: "RMF_INTEG_RAMP_BN", unit: "", fisma: false, systems: false };
  assert.equal(sourceProblem(ok), null);
  assert.match(sourceProblem({ ...ok, url: "http://ramp.example.test" })!, /https/);
  assert.match(sourceProblem({ ...ok, url: "https://u:p@ramp.example.test" })!, /without a user name/);
  assert.match(sourceProblem({ ...ok, url: "nonsense" })!, /address/);
  assert.match(sourceProblem({ ...ok, token_env: "MY_TOKEN" })!, /RMF_INTEG_/);
  assert.match(sourceProblem({ ...ok, unit: "east" })!, /number of an organization unit/);
  assert.match(sourceProblem({ ...ok, name: " " })!, /Name the organization/);
  assert.equal(sourceReportUrl(ok), "https://ramp.example.test/api/v1/posture-report");
  assert.equal(sourceReportUrl({ ...ok, url: "https://ramp.example.test/ramp/", unit: "4", fisma: true, systems: true }), "https://ramp.example.test/ramp/api/v1/posture-report?unit=4&fisma=1&systems=1");
});

test("reports passed on: checked at every level, limited in depth, flattened with the organization each came through", async () => {
  const { flattenIncludes, MAX_DEPTH, postureCsvRows, sourceReportUrl } = await import("../src/lib/posture-report-core.ts");
  const bn = sealed(base({ organization: "TEST Battalion" })), co = sealed(base({ organization: "TEST Company" }));
  const bnWithCo = sealed(base({ organization: "TEST Battalion", includes: [co] }));
  const bde = sealed(base({ organization: "TEST Brigade", includes: [bnWithCo] }));
  assert.equal(reportProblem(JSON.parse(JSON.stringify(bde))), null);
  assert.deepEqual(flattenIncludes(bde).map((x) => [x.report.organization, x.via]), [["TEST Battalion", "TEST Brigade"], ["TEST Company", "TEST Battalion"]]);
  // Changing a passed-on report breaks both its own checksum and the outer one.
  const bad = JSON.parse(JSON.stringify(bde)); bad.includes[0].systems_count = 99;
  assert.match(reportProblem(bad)!, /checksum/);
  const resealedOuter = sealed({ ...bad, sha256: undefined } as never);
  assert.match(reportProblem(resealedOuter)!, /A report it passes on, from TEST Battalion: The checksum/);
  let deep = sealed(base({ organization: "L0" }));
  for (let i = 1; i <= MAX_DEPTH + 1; i++) deep = sealed(base({ organization: `L${i}`, includes: [deep] }));
  assert.match(reportProblem(deep)!, /more than 4 levels/);
  assert.equal(reportProblem(sealed(base({ includes: "x" as never })))!.includes("malformed"), true);
  const rows = postureCsvRows([{ ...bn, came_through: "TEST Brigade" }], "2026-12-01");
  assert.equal(rows[1][rows[0].indexOf("Came through")], "TEST Brigade");
  assert.match(sourceReportUrl({ url: "https://r.example.test", unit: "", fisma: false, systems: false, include: true }), /\?include=1$/);
});
