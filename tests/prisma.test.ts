import { test } from "node:test";
import assert from "node:assert/strict";
import { fromPrismaAlerts, prismaPage } from "../src/lib/integ-prisma-core.ts";

const al = (o: Record<string, unknown>) => ({ id: "P-1", status: "open", alertTime: 1764460800000, firstSeen: 1764460800000, lastSeen: 1764547200000, lastUpdated: 1764547200000, reason: "SCHEDULED",
  policy: { name: "TEST S3 bucket is publicly readable", severity: "high", policyType: "config", description: "TEST desc", recommendation: "TEST block public access",
    complianceMetadata: [{ standardName: "NIST 800-53 Rev5", requirementId: "AC-3", sectionId: "AC-3(7)" }, { standardName: "CIS v1.4.0 (AWS)", requirementId: "2.1.5" }] },
  resource: { id: "arn:aws:s3:::test-bucket", rrn: "rrn:aws:s3:us-east-1:123:bucket:test-bucket", name: "test-bucket", cloudType: "aws", accountId: "123", regionId: "us-east-1", resourceType: "S3 Bucket" }, ...o });

test("Prisma Cloud alerts: config as configuration findings, others as alerts; statuses; 800-53 controls kept from compliance metadata", () => {
  const b = fromPrismaAlerts([al({}), al({ id: "P-2", status: "resolved", policy: { name: "TEST port scan", severity: "informational", policyType: "network" } }), al({ id: "P-3", status: "snoozed" }), al({ id: "P-4", status: "dismissed", dismissalNote: "TEST accepted" }), { status: "open" }], "TEST");
  assert.equal(b.assets.length, 1); assert.deepEqual([b.assets[0].ref, b.assets[0].kind, b.assets[0].cloudId], ["prisma:rrn:aws:s3:us-east-1:123:bucket:test-bucket", "cloud", "arn:aws:s3:::test-bucket"]);
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.type, o.open, o.severity]), [["P-1", "configuration", true, "high"], ["P-2", "alert", false, "info"], ["P-3", "configuration", null, "high"], ["P-4", "configuration", false, "high"]]);
  assert.deepEqual(b.obs[0].controls, ["AC-3", "AC-3(7)"], "only SP 800-53 identifiers become controls");
  assert.match(b.obs[0].description, /Compliance: NIST 800-53 Rev5 AC-3 AC-3\(7\); CIS v1\.4\.0 \(AWS\) 2\.1\.5/);
  assert.deepEqual([b.obs[0].firstSeen, b.obs[0].remediation, b.obs[2].reviewNeeded, b.obs[3].statusOrig], ["2025-11-30T00:00:00.000Z", "TEST block public access", true, "dismissed, TEST accepted"]);
  assert.ok(b.warnings.some((w) => /without an id/.test(w)));
  assert.deepEqual(prismaPage({ items: [], nextPageToken: "" }), { items: [], next: null });
  assert.throws(() => prismaPage({}), /alerts response/);
});
