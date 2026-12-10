import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { saveRisk, acceptRisk, riskPoam, riskById, risksFor, type RiskInput } from "../../src/lib/risks.ts";
import { user, system, role } from "./fixtures.ts";

const base: RiskInput = {
  title: "TEST phishing", threat: "TEST actor", threat_type: "Adversarial", vulnerability: "TEST no MFA", likelihood: "High", impact: "High",
  response: "Accept", response_plan: "TEST plan", owner: "TEST owner", status: "Open", controls: "IA-2", notes: "", residual_likelihood: null, residual_impact: null,
} as RiskInput;
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test("risk register: editors save risks scored by SP 800-30 Table I-2; others and bad input are refused", async () => {
  const issm = user(), outsider = user();
  const sys = system("TEST risk save system");
  role(issm, sys, "ISSM");
  await assert.rejects(saveRisk(outsider, sys, 0, base), /need a system role/);
  await assert.rejects(saveRisk(issm, sys, 0, { ...base, title: " " }), /Name the risk/);
  await assert.rejects(saveRisk(issm, sys, 0, { ...base, likelihood: "Extreme" }), /likelihood and impact/);
  await assert.rejects(saveRisk(issm, sys, 0, { ...base, residual_likelihood: "Low" } as RiskInput), /both the residual/);
  await assert.rejects(saveRisk(issm, sys, 0, { ...base, response: "Ignore" }), /Choose a response/);
  const { id } = await saveRisk(issm, sys, 0, { ...base, residual_likelihood: "Low", residual_impact: "Moderate" } as RiskInput);
  const r = riskById(id)!;
  assert.equal(r.risk, "High");
  assert.equal(r.residual, "Low");
  assert.deepEqual(risksFor(sys).map((x) => x.id), [id]);
  // Another system's id is not reachable through this one.
  const other = system("TEST risk other system");
  role(issm, other, "ISSM");
  await assert.rejects(saveRisk(issm, other, id, base), /Risk not found/);
});

test("risk acceptance: only the AO or AODR accepts, only an Accept response, and changing the rating voids it", async () => {
  const issm = user(), ao = user();
  const sys = system("TEST risk accept system");
  role(issm, sys, "ISSM"); role(ao, sys, "AO");
  const { id } = await saveRisk(issm, sys, 0, { ...base, response: "Mitigate" });
  await assert.rejects(acceptRisk(issm, id, "TEST", inDays(90)), /Only the AO or AODR/);
  await assert.rejects(acceptRisk(ao, id, "TEST", inDays(90)), /response to "Accept"/);
  await saveRisk(issm, sys, id, base);
  await assert.rejects(acceptRisk(ao, id, "TEST", inDays(90)), /rationale/);
  await assert.rejects(acceptRisk(ao, id, "TEST tolerable", inDays(400)), /at most 365 days/);
  await assert.rejects(acceptRisk(ao, id, "TEST tolerable", inDays(-1)), /in the future/);
  await acceptRisk(ao, id, "TEST tolerable", inDays(90));
  let r = riskById(id)!;
  assert.equal(r.accepted_by, ao.id);
  assert.equal(r.acceptance_expires, inDays(90));
  assert.equal(r.status, "Monitoring");
  // Editing words keeps the acceptance; changing what was accepted (the rating) voids it.
  assert.equal((await saveRisk(issm, sys, id, { ...base, status: "Monitoring", notes: "TEST more" })).voided, false);
  assert.ok(riskById(id)!.accepted_at);
  assert.equal((await saveRisk(issm, sys, id, { ...base, status: "Monitoring", impact: "Very High" })).voided, true);
  r = riskById(id)!;
  assert.equal(r.accepted_at, null);
  assert.equal(r.acceptance_expires, null);
});

test("risk to POA&M: one item per risk, linked back, scheduled sooner for high risks", async () => {
  const issm = user();
  const sys = system("TEST risk poam system");
  role(issm, sys, "ISSM");
  const { id } = await saveRisk(issm, sys, 0, { ...base, response: "Mitigate" });
  const pid = await riskPoam(issm, "rev5", id);
  const p = get<{ system_id: number; weakness: string; severity: string; source: string; scheduled_completion: string }>("SELECT * FROM poam_items WHERE id = ?", pid)!;
  assert.equal(p.system_id, sys);
  assert.equal(p.weakness, "Risk: TEST phishing");
  assert.equal(p.severity, "High");
  assert.equal(p.source, "Risk Assessment");
  assert.ok(p.scheduled_completion <= inDays(93));
  assert.equal(riskById(id)!.poam_id, pid);
  await assert.rejects(riskPoam(issm, "rev5", id), /already tracks this risk/);
});
