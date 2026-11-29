import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSanitization, sanitizationSummary, sanitizeCsvRow, SANITIZE_CSV_HEAD, type SanitizationRecord } from "../src/lib/sanitize-core.ts";

const r = (o: Partial<SanitizationRecord>): SanitizationRecord => ({
  id: 1, component_id: null, media_type: "Hard disk drive", description: "Seagate 2 TB", serial: "ZA12345", classification: "CUI", method: "Purge", technique: "Overwrite",
  tool: "DBAN 2.3", performed_on: "2026-11-02", performed_by: "Pat Lee", verified_on: "2026-11-03", verified_by: "Sam Roe", verification: "Full", destination: "Recycled", artifact_id: 9, notes: "", ...o,
});

test("a complete, verified purge needs nothing", () => {
  assert.deepEqual(checkSanitization(r({})), []);
});

test("what needs attention", () => {
  assert.deepEqual(checkSanitization(r({ verified_by: "" })), ["Not verified: record who verified the result and how (MP-6(1); SP 800-88)."]);
  assert.deepEqual(checkSanitization(r({ verified_by: "pat lee " })), ["Verified by the person who performed it; a second person usually validates the result."]);
  assert.deepEqual(checkSanitization(r({ method: "Clear" })), ["Clear is for media reused inside the organization; media leaving its control needs Purge or Destroy (SP 800-88)."]);
  assert.deepEqual(checkSanitization(r({ method: "Clear", destination: "Reused within the organization" })), []);
  assert.deepEqual(checkSanitization(r({ media_type: "Solid-state drive", technique: "Degauss" })), ["Degaussing does not sanitize flash memory; purge with a technique the device supports, or destroy it."]);
  assert.deepEqual(checkSanitization(r({ media_type: "Hard disk drive", technique: "Degauss" })), []);
  assert.deepEqual(checkSanitization(r({ method: "Destroy", technique: "Shred", destination: "Reused within the organization" })), ["Destroyed media cannot be reused; check the method or the destination."]);
  assert.deepEqual(checkSanitization(r({ classification: "Secret", method: "Clear", destination: "Stored" })), ["Classified media need NSA/CSS-approved purge or destruction (NSA/CSS Policy Manual 9-12)."]);
});

test("summary and CSV", () => {
  const s = sanitizationSummary([r({}), r({ id: 2, verified_by: "", artifact_id: null, method: "Destroy", performed_on: "2026-06-01" }), r({ id: 3, performed_on: "2025-01-15", method: "Clear", destination: "Stored" })], "2026-11-29");
  assert.deepEqual(s, { total: 3, lastYear: 2, unverified: 1, attention: 1, certificates: 2, last: "2026-11-02", byMethod: { Clear: 0, Purge: 1, Destroy: 1 } });
  const row = sanitizeCsvRow({ ...r({ verified_by: "" }), component_name: "db01", artifact_title: "Certificate 26-114" });
  assert.equal(row.length, SANITIZE_CSV_HEAD.length);
  assert.deepEqual([row[5], row[14], row[15]], ["db01", "Certificate 26-114", "Not verified: record who verified the result and how (MP-6(1); SP 800-88)."]);
});

test("unverified records reach the digest a week after the work", async () => {
  const { sanitizationReminders } = await import("../src/lib/sanitize-core.ts");
  const out = sanitizationReminders({ id: 3, name: "DMA" }, [r({ verified_by: "", performed_on: "2026-11-01" }), r({ id: 2, verified_by: "", performed_on: "2026-11-25" }), r({ id: 3, verified_by: "", performed_on: "2026-10-20" }), r({ id: 4 })], "2026-11-29");
  assert.deepEqual(out.map((x) => `${x.urgency} | ${x.title} | ${x.path} | ${x.roles.join(",")}`), ["Waiting | 2 media sanitization record(s) not verified, the oldest from 2026-10-20 (MP-6(1)). | /systems/3/inventory/sanitization | ISSO,ISSM"]);
  assert.deepEqual(sanitizationReminders({ id: 3, name: "DMA" }, [r({ verified_by: "", performed_on: "2026-11-25" })], "2026-11-29"), []);
});
