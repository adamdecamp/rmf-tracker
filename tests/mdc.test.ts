import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMdcAssessments, armValues } from "../src/lib/integ-mdc-core.ts";

const vm = "/subscriptions/s1/resourceGroups/rg1/providers/Microsoft.Compute/virtualMachines/TEST-VM1";
const a = (name: string, code: string, rd: Record<string, unknown> = { source: "Azure", id: vm }, extra: Record<string, unknown> = {}) => ({ id: `${vm}/providers/Microsoft.Security/assessments/${name}`, name, properties: { displayName: `TEST ${name}`, status: { code, cause: code === "Unhealthy" ? "TEST cause" : undefined }, resourceDetails: rd, links: { azurePortalUri: "portal.azure.com/#TEST" }, ...extra } });
const meta = [{ name: "k1", properties: { displayName: "TEST MFA should be enabled", severity: "High", description: "TEST desc", remediationDescription: "TEST fix", categories: ["IdentityAndAccess"] } }];

test("Defender for Cloud: Unhealthy open, Healthy closed, NotApplicable nothing; recommendation metadata joined by name; resources as assets", () => {
  const b = fromMdcAssessments([a("k1", "Unhealthy"), a("k1", "Healthy", { source: "Azure", id: vm.replace("VM1", "VM2") }), a("k2", "NotApplicable"),
    a("k3", "Unhealthy", { source: "OnPremise", machineName: "TEST-SRV", sourceComputerId: "SC-1" }), { name: "x" }], meta, "TEST");
  assert.deepEqual(b.obs.map((o) => [o.open, o.severity]), [[true, "high"], [false, "info"], [true, null]]);
  assert.equal(b.obs[0].title, "TEST MFA should be enabled (TEST-VM1)"); assert.equal(b.obs[0].remediation, "TEST fix"); assert.match(b.obs[0].description, /Categories: IdentityAndAccess/);
  assert.deepEqual([b.assets[0].kind, b.assets[0].hostname, b.assets[0].cloudId], ["host", "test-vm1", vm]);
  assert.deepEqual([b.assets[2].ref, b.assets[2].hostname, b.assets[2].agentId], ["onprem:sc-1", "test-srv", "SC-1"]);
  assert.ok(b.warnings.some((w) => /1 assessment\(s\) were NotApplicable/.test(w)) && b.warnings.some((w) => /no recommendation metadata/.test(w)) && b.warnings.some((w) => /without an id or name/.test(w)));
  assert.throws(() => armValues([1] as unknown as object) && armValues({}), /Resource Manager list response/);
});
