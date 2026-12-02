// Posture reports end to end: produced from one organization's records, imported at headquarters, grouped and compared.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

test("a posture report is produced from the records, imported once by an administrator, and grouped by organization", async () => {
  const { buildPostureReport, importPostureReport, latestPostureReports, postureHistory, deletePostureReport, sealed } = await import("../../src/lib/posture-report.ts");
  setSetting("org_name", "TEST Subordinate");
  const isso = user(), admin = user({ admin: true }), plain = user();
  const a = system("TEST posture A"), b = system("TEST posture B");
  role(isso, a, "ISSO"); role(isso, b, "ISSO");
  run("UPDATE systems SET ato_status = 'ATO', ato_expiration = '2020-01-01' WHERE id = ?", a);
  const r1 = buildPostureReport(isso, { unit: null, fismaOnly: false, systems: true }, new Date("2026-10-01T00:00:00Z"));
  assert.equal(r1.organization, "TEST Subordinate");
  assert.equal(r1.systems_count, 2);
  assert.ok(r1.attention.red >= 1, "the expired ATO is a red item");
  assert.deepEqual(r1.systems!.map((s) => s.name).sort(), ["TEST posture A", "TEST posture B"]);
  assert.ok(r1.metrics.some((g) => g.metrics.some((m) => m.key === "authorized")));
  assert.equal(buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false }).systems, undefined, "systems only when chosen");
  assert.throws(() => importPostureReport(plain, JSON.stringify(r1), "r1.json"), /administrators/);
  const imp = importPostureReport(admin, JSON.stringify(r1), "r1.json");
  assert.equal(imp.organization, "TEST Subordinate");
  assert.throws(() => importPostureReport(admin, JSON.stringify(r1), "again.json"), /already imported/);
  assert.throws(() => importPostureReport(admin, JSON.stringify({ ...r1, systems_count: 99 }), "bad.json"), /checksum/);
  assert.throws(() => importPostureReport(admin, "not json", "x.json"), /not valid JSON/);
  const r2 = buildPostureReport(isso, { unit: null, fismaOnly: false, systems: false }, new Date("2026-11-30T00:00:00Z"));
  importPostureReport(admin, "﻿" + JSON.stringify(r2), "r2.json");
  const other = sealed({ ...r2, organization: "TEST Sibling", sha256: undefined } as never);
  importPostureReport(admin, JSON.stringify(other), "sib.json");
  const orgs = latestPostureReports().filter((o) => o.latest.organization.startsWith("TEST "));
  const sub = orgs.find((o) => o.latest.organization === "TEST Subordinate")!;
  assert.equal(sub.latest.as_of.slice(0, 10), "2026-11-30");
  assert.equal(sub.previous!.as_of.slice(0, 10), "2026-10-01");
  assert.equal(sub.count, 2);
  assert.ok(orgs.some((o) => o.latest.organization === "TEST Sibling"));
  assert.equal(postureHistory(sub.latest).length, 2);
  deletePostureReport(admin, sub.latest.id);
  assert.equal(postureHistory(sub.previous!).length, 1);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action LIKE 'Removed posture report from TEST Subordinate%'"));
});

test("read API: the posture report over the token owner's systems", async () => {
  const route = await import("../../src/app/api/v1/posture-report/route.ts");
  const { createToken } = await import("../../src/lib/api.ts");
  const { reportProblem } = await import("../../src/lib/posture-report-core.ts");
  setSetting("api_enabled", "1");
  const u = user(), s = system("TEST posture API"); role(u, s, "ISSM");
  const tok = createToken(u, "TEST posture", "read", 7);
  const res = await route.GET(new Request("https://ramp.example.test/api/v1/posture-report?systems=1", { headers: { authorization: `Bearer ${tok}` } }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(reportProblem(body), null, "the API's report imports like the file");
  assert.deepEqual(body.systems.map((x: { name: string }) => x.name), ["TEST posture API"]);
  assert.equal((await route.GET(new Request("https://ramp.example.test/api/v1/posture-report"))).status, 401);
});
