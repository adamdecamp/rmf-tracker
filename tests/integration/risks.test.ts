// The system risk register in the database: who may edit and accept, what voids an acceptance, and the POA&M link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { saveRisk, acceptRisk, reviewRisk, riskPoam, riskById, riskPicture, type RiskInput } from "../../src/lib/risks.ts";
import { user, system, role } from "./fixtures.ts";

const input = (o: Partial<RiskInput> = {}): RiskInput => ({
  title: "TEST risk", threat: "TEST threat", threat_type: "", vulnerability: "TEST weakness", likelihood: "High", impact: "Moderate",
  response: "Accept", response_plan: "", owner: "", status: "Open", controls: "", notes: "", residual_likelihood: "", residual_impact: "", ...o,
} as RiskInput);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("editors add and rate risks; the AO accepts; changing the accepted rating voids the acceptance", async () => {
  const sid = system("TEST risks"), isso = user(), ao = user(), outsider = user();
  role(isso, sid, "ISSO"); role(ao, sid, "AO");
  await assert.rejects(saveRisk(outsider, sid, 0, input()), /need a system role/);
  await assert.rejects(saveRisk(isso, sid, 0, input({ title: " " })), /Name the risk/);
  await assert.rejects(saveRisk(isso, sid, 0, input({ residual_likelihood: "Low" })), /both the residual likelihood and impact/);
  const { id } = await saveRisk(isso, sid, 0, input());
  assert.equal(riskById(id)!.risk, "Moderate", "SP 800-30 Table I-2: High likelihood, Moderate impact");

  await assert.rejects(acceptRisk(isso, id, "Within tolerance for this mission.", inDays(90)), /Only the AO or AODR/);
  await assert.rejects(acceptRisk(ao, id, "ok", inDays(90)), /rationale/);
  await acceptRisk(ao, id, "Within tolerance for this mission.", inDays(90));
  const accepted = riskById(id)!;
  assert.equal(accepted.accepted_by, ao.id);
  assert.equal(accepted.status, "Monitoring", "an open risk moves to Monitoring once accepted");
  assert.equal(riskPicture(sid).unaccepted, 0);

  assert.equal((await saveRisk(isso, sid, id, input({ notes: "more detail", status: "Monitoring" }))).voided, false, "notes don't void it");
  assert.ok(riskById(id)!.accepted_at);
  assert.equal((await saveRisk(isso, sid, id, input({ impact: "High", status: "Monitoring" }))).voided, true, "a new rating does");
  const after = riskById(id)!;
  assert.equal(after.accepted_at, null);
  assert.equal(after.acceptance_expires, null);
  assert.equal(riskPicture(sid).unaccepted, 1);

  const other = system("TEST other");
  role(isso, other, "ISSO");
  await assert.rejects(saveRisk(isso, other, id, input()), /Risk not found/, "a risk can't be edited through another system");
  await assert.rejects(acceptRisk(ao, (await saveRisk(isso, sid, 0, input({ response: "Mitigate" }))).id, "Within tolerance for this mission.", inDays(30)), /response to "Accept"/);
});

test("a risk becomes one linked POA&M item, and reviewing it is recorded", async () => {
  const sid = system("TEST risk poam"), isso = user();
  role(isso, sid, "ISSO");
  const { id } = await saveRisk(isso, sid, 0, input({ likelihood: "Very High", impact: "High", response: "Mitigate", response_plan: "Patch" }));
  const pid = await riskPoam(isso, "rev5", id);
  const p = get<{ system_id: number; weakness: string; severity: string; status: string; remediation_plan: string; source: string }>("SELECT system_id, weakness, severity, status, remediation_plan, source FROM poam_items WHERE id = ?", pid)!;
  assert.deepEqual({ ...p }, { system_id: sid, weakness: "Risk: TEST risk", severity: "High", status: "Open", remediation_plan: "Patch", source: "Risk Assessment" });
  assert.equal(riskById(id)!.poam_id, pid);
  await assert.rejects(riskPoam(isso, "rev5", id), new RegExp(`#${pid} already tracks`));
  assert.equal(riskById(id)!.reviewed_at, null);
  await reviewRisk(isso, id);
  assert.ok(riskById(id)!.reviewed_at);
});
