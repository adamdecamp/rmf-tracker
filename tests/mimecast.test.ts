// Mimecast SIEM stream responses, sanitized and hand-written from the sample log lines in Mimecast's SIEM tutorial
// (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMimecastEvents, mimecastPage } from "../src/lib/integ-mimecast-core.ts";

test("Mimecast events: alerts on the recipient; blocked and held closed, impersonation not held open; other types left out", () => {
  const p = mimecastPage({ value: [
    { processingId: "p1", aggregateId: "a1", eventType: "url protect", url: "http://bad.example.test", recipients: "User.One@example.test", action: "Block", subType: "Block", urlCategory: "Phishing", senderEnvelope: "x@bad.example", route: "Inbound", timestamp: 1796000000000 },
    { processingId: "p2", aggregateId: "a2", eventType: "attachment protect", fileName: "tpsreport.docx", fileMime: "application/vnd.ms-excel.sheet.macroEnabled", sha256: "ab".repeat(32), recipients: "user.two@example.test", subject: "TEST", route: "Inbound", timestamp: 1796000001000 },
    { processingId: "p3", aggregateId: "a3", eventType: "impersonation protect", action: "None", policyDefinition: "TEST policy", itemsDetected: "2", taggedMalicious: "True", recipients: "user.one@example.test", subject: "Wire transfer", timestamp: 1796000002000 },
    { processingId: "p4", aggregateId: "a4", eventType: "impersonation protect", action: "Hold", recipients: "user.three@example.test", timestamp: 1796000003000 },
    { processingId: "p5", aggregateId: "a5", eventType: "receipt", action: "Acc", timestamp: 1796000004000 },
    { eventType: "url protect", timestamp: 1796000005000 },
  ], "@nextPage": "TEST-NEXT", pageSize: 100, isCaughtUp: false });
  assert.equal(p.nextPage, "TEST-NEXT"); assert.equal(p.caughtUp, false);
  const b = fromMimecastEvents(p.value, "mimecast");
  assert.deepEqual(b.obs.map((o) => [o.identityRef, o.open, o.severity]), [["user.one@example.test", false, "info"], ["user.two@example.test", false, "info"], ["user.one@example.test", true, "medium"], ["user.three@example.test", false, "info"]]);
  assert.equal(b.identities.length, 3);
  assert.equal(b.obs[0].title, "Blocked click to Phishing URL"); assert.match(b.obs[1].description, /SHA-256 abab/); assert.match(b.obs[2].description, /Policy TEST policy; 2 item\(s\) detected; tagged malicious\./);
  assert.equal(b.obs[0].firstSeen, new Date(1796000000000).toISOString());
  assert.ok(b.warnings.some((w) => /1 event\(s\) without an identifier/.test(w)) && b.warnings.some((w) => /1 event\(s\) of other types/.test(w)));
  assert.throws(() => mimecastPage({ data: [] }), /Expecting a Mimecast SIEM events response/);
});
