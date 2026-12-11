// The new read API routes, called as Next would call them, with real tokens: scope, visibility and shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setSetting } from "../../src/lib/db.ts";
import { createToken } from "../../src/lib/api.ts";
import { importProfile } from "../../src/lib/profiles.ts";
import { createAssessment, saveResult } from "../../src/lib/profile-assess.ts";
import { user, system, role } from "./fixtures.ts";
import * as profilesRoute from "../../src/app/api/v1/profiles/route.ts";
import * as profileRoute from "../../src/app/api/v1/profiles/[id]/route.ts";
import * as assessmentsRoute from "../../src/app/api/v1/profiles/assessments/route.ts";
import * as assessmentRoute from "../../src/app/api/v1/profiles/assessments/[aid]/route.ts";
import * as libraryRoute from "../../src/app/api/v1/control-library/route.ts";
import * as identitiesRoute from "../../src/app/api/v1/integrations/identities/route.ts";
import * as findingsRoute from "../../src/app/api/v1/integrations/findings/route.ts";

const call = async (h: { GET: (r: Request, x: any) => Promise<Response> }, path: string, token: string | null, params: Record<string, string> = {}) => {
  const r = await h.GET(new Request(`https://ramp.example.test${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }), { params: Promise.resolve(params) });
  return { status: r.status, body: await r.json() as any };
};

test("read API: profiles, assessments, library and identities, with scopes and the token owner's visibility", async () => {
  setSetting("api_enabled", "1");
  const admin = user({ admin: true }), issoA = user(), outsider = user();
  const a = system("TEST API A"), b = system("TEST API B");
  role(issoA, a, "ISSO"); role(outsider, b, "ISSO");
  const p = importProfile(admin, { family: "test-api", title: "TEST API profile", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST text\nR2,TEST two,TEST\n") });
  const onA = createAssessment(admin, { profile_id: p.id, system_id: a, name: "TEST on A", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  saveResult(admin, onA.id, "R1", { result: "Not satisfied", implementation: "Planned", evidence: "Not collected", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "Open", justification: "", note: "TEST gap" });
  const tA = createToken(issoA, "TEST read A", "read", 30), tOut = createToken(outsider, "TEST read B", "read", 30), tAdmin = createToken(admin, "TEST admin", "read", 30);

  assert.equal((await call(profilesRoute, "/api/v1/profiles", null)).status, 401);
  const list = await call(profilesRoute, "/api/v1/profiles?family=test-api", tA);
  assert.equal(list.status, 200); assert.equal(list.body.profiles[0].requirements, 2); assert.match(list.body.profiles[0].mapping_coverage.note, /not an assessment result/);
  assert.equal(list.body.profiles[0].issuer, null, "no issuer chosen and not a known family");
  const army = importProfile(admin, { family: "test-api-army", title: "TEST Army profile", publisher: "TEST", issuer: "Army", edition: "1", kind: "Agency policy", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "a.csv", data: Buffer.from("ID,Title,Text\nR1,TEST one,TEST text\n") });
  const byIssuer = await call(profilesRoute, "/api/v1/profiles?issuer=Army", tA);
  assert.deepEqual(byIssuer.body.profiles.map((x: any) => [x.id, x.issuer]), [[army.id, "Army"]]);
  const one = await call(profileRoute, `/api/v1/profiles/${p.id}`, tA, { id: String(p.id) });
  assert.deepEqual(one.body.requirements.map((r: any) => r.ref), ["R1", "R2"]);
  assert.equal((await call(profileRoute, "/api/v1/profiles/99999", tA, { id: "99999" })).status, 404);

  // The assessment on system A: visible to A's ISSO and to the administrator, not to someone on B.
  assert.deepEqual((await call(assessmentsRoute, `/api/v1/profiles/assessments?profile=${p.id}`, tA)).body.assessments.map((x: any) => x.name), ["TEST on A"]);
  assert.deepEqual((await call(assessmentsRoute, `/api/v1/profiles/assessments?profile=${p.id}`, tOut)).body.assessments, []);
  assert.equal((await call(assessmentRoute, `/api/v1/profiles/assessments/${onA.id}`, tOut, { aid: String(onA.id) })).status, 404);
  const det = await call(assessmentRoute, `/api/v1/profiles/assessments/${onA.id}`, tA, { aid: String(onA.id) });
  assert.equal(det.status, 200);
  assert.deepEqual(det.body.results.map((r: any) => [r.requirement, r.result]), [["R1", "Not satisfied"], ["R2", "Not assessed"]]);
  assert.ok(det.body.gaps.some((g: any) => g.requirement === "R1")); assert.match(det.body.standing[0], /NOT FINAL/);

  assert.equal((await call(libraryRoute, "/api/v1/control-library", tAdmin)).status, 200);
  assert.equal((await call(identitiesRoute, "/api/v1/integrations/identities", tA)).status, 200);
  // The findings endpoint now takes the page's filters (an unknown identity simply matches nothing).
  const f = await call(findingsRoute, "/api/v1/integrations/findings?identity=999999&status=all", tAdmin);
  assert.equal(f.status, 200); assert.deepEqual(f.body.findings, []);
});

import * as rulesRoute from "../../src/app/api/v1/profiles/review-rules/route.ts";
test("read API: review rules for visible systems, and the review trail on assessments", async () => {
  setSetting("api_enabled", "1");
  const admin = user({ admin: true }), isso = user();
  const mine = system("TEST API rule mine"), other = system("TEST API rule other");
  role(isso, mine, "ISSO");
  const t = createToken(isso, "TEST rules", "read", 30);
  const r = await call(rulesRoute, "/api/v1/profiles/review-rules", t);
  assert.equal(r.status, 200);
  assert.equal(r.body.rules[0].system_id, null);
  assert.equal(r.body.rules.find((x: any) => x.system_id === mine).rule, "two-person");
  assert.equal(r.body.rules.some((x: any) => x.system_id === other), false);
  const p = importProfile(admin, { family: "test-api-rule", title: "TEST API rule", publisher: "TEST", edition: "1", kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" },
    { name: "p.csv", data: Buffer.from("ID,Title,Text\nR1,TEST,TEST\n") });
  const a = createAssessment(admin, { profile_id: p.id, system_id: mine, name: "TEST API trail", type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null });
  const det = await call(assessmentRoute, `/api/v1/profiles/assessments/${a.id}`, t, { aid: String(a.id) });
  assert.deepEqual([det.body.review.rule_in_force, det.body.review.completed_under, det.body.review.submitted_by], ["two-person", null, null]);
});

test("read API: accreditation programs per system, one program's steps, and across systems", async () => {
  const accSys = await import("../../src/app/api/v1/systems/[id]/accreditation/route.ts");
  const accProg = await import("../../src/app/api/v1/systems/[id]/accreditation/[program]/route.ts");
  const accAll = await import("../../src/app/api/v1/accreditation/route.ts");
  const { saveItem } = await import("../../src/lib/accred.ts");
  setSetting("api_enabled", "1");
  const isso = user(), outsider = user();
  const a = system("TEST API accred A"), b = system("TEST API accred B");
  role(isso, a, "ISSO"); role(outsider, b, "ISSO");
  saveItem(isso, a, "txramp", "scope", { values: { cloud: "Yes", out: "No", confidential: "Yes", agency: "TEST agency" } });
  saveItem(isso, a, "txramp", "level", { values: { impact: "Moderate", path: "DIR assessment" } });
  saveItem(isso, a, "txramp", "prov", { values: { granted: "2025-01-15" } });
  const tok = createToken(isso, "TEST accred", "read", 7);
  const one = await call(accSys, `/api/v1/systems/${a}/accreditation`, tok, { id: String(a) });
  assert.equal(one.status, 200);
  assert.deepEqual(one.body.programs.map((p: any) => p.program), ["fedramp", "govramp", "txramp", "icd503", "jsig"]);
  const tx = one.body.programs.find((p: any) => p.program === "txramp");
  assert.equal(tx.applies, true);
  assert.ok(tx.due.some((d: any) => d.step === "prov" && d.overdue));
  const steps = await call(accProg, `/api/v1/systems/${a}/accreditation/txramp`, tok, { id: String(a), program: "txramp" });
  assert.equal(steps.status, 200);
  const level = steps.body.stages[0].steps.find((s: any) => s.id === "level");
  assert.deepEqual(level.values, { impact: "Moderate", path: "DIR assessment" });
  assert.ok(level.citations.includes("TX-RAMP 9"));
  assert.equal(level.recorded_by, isso.display_name);
  assert.equal((await call(accProg, `/api/v1/systems/${a}/accreditation/nope`, tok, { id: String(a), program: "nope" })).status, 404);
  assert.equal((await call(accSys, `/api/v1/systems/${b}/accreditation`, tok, { id: String(b) })).status, 404, "not the token owner's system");
  const across = await call(accAll, "/api/v1/accreditation?program=txramp", tok);
  assert.equal(across.status, 200);
  assert.deepEqual(across.body.programs.map((p: any) => p.system.id), [a]);
  assert.equal((await call(accAll, "/api/v1/accreditation?program=nope", tok)).status, 400);
  assert.equal((await call(accSys, `/api/v1/systems/${a}/accreditation`, null, { id: String(a) })).status, 401);
});

test("read API: a turned-off module's routes answer 404, and come back when it is turned on", async () => {
  const cryptoRoute = await import("../../src/app/api/v1/systems/[id]/crypto/route.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  setSetting("api_enabled", "1");
  const isso = user(), a = system("TEST API modules"); role(isso, a, "ISSO");
  const tok = createToken(isso, "TEST modules", "read", 7);
  assert.equal((await call(cryptoRoute, `/api/v1/systems/${a}/crypto`, tok, { id: String(a) })).status, 200);
  setModules(null, MODULE_IDS.filter((x) => x !== "crypto"));
  const off = await call(cryptoRoute, `/api/v1/systems/${a}/crypto`, tok, { id: String(a) });
  assert.equal(off.status, 404);
  assert.match(off.body.error, /Cryptographic inventory module is turned off/);
  setModules(null, [...MODULE_IDS]);
  assert.equal((await call(cryptoRoute, `/api/v1/systems/${a}/crypto`, tok, { id: String(a) })).status, 200);
});
