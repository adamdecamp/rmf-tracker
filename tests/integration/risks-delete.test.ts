// Risk register through the database: editing voids an acceptance, and an accepted risk is the AO's to delete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { saveRisk, acceptRisk, deleteRiskRow, riskById, type RiskInput } from "../../src/lib/risks.ts";
import { user, system, role } from "./fixtures.ts";

const input = (o: Partial<RiskInput> = {}): RiskInput => ({ title: "Phishing", threat: "", threat_type: "", vulnerability: "", likelihood: "High", impact: "High", response: "Accept", response_plan: "",
  owner: "", status: "Open", controls: "", notes: "", residual_likelihood: null, residual_impact: null, ...o } as RiskInput);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("an accepted risk can be deleted only by the AO or AODR; an unaccepted one by any editor", async () => {
  const sid = system("TEST risks"), isso = user(), ao = user();
  role(isso, sid, "ISSO"); role(ao, sid, "AO");
  const { id } = await saveRisk(isso, sid, 0, input());
  await acceptRisk(ao, id, "Compensating training in place.", inDays(90));
  assert.ok(riskById(id)!.accepted_at);
  await assert.rejects(deleteRiskRow(isso, id), /only the AO or AODR/);
  assert.ok(riskById(id), "still there");
  await deleteRiskRow(ao, id);
  assert.equal(riskById(id), null);

  const { id: other } = await saveRisk(isso, sid, 0, input({ title: "Not accepted" }));
  await deleteRiskRow(isso, other);
  assert.equal(get("SELECT id FROM risk_assessments WHERE id = ?", other), undefined);
});

test("changing the accepted rating voids the acceptance; renaming it doesn't", async () => {
  const sid = system("TEST risks void"), isso = user(), ao = user();
  role(isso, sid, "ISSO"); role(ao, sid, "AO");
  const { id } = await saveRisk(isso, sid, 0, input());
  await acceptRisk(ao, id, "Compensating training in place.", inDays(90));
  assert.equal((await saveRisk(isso, sid, id, input({ title: "Phishing (email)" }))).voided, false);
  assert.ok(riskById(id)!.accepted_at);
  assert.equal((await saveRisk(isso, sid, id, input({ title: "Phishing (email)", impact: "Low" }))).voided, true);
  assert.equal(riskById(id)!.accepted_at, null);
  await assert.rejects(saveRisk(isso, system("TEST risks elsewhere"), id, input()), /role|not found/);
});
