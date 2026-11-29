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

test("import a destruction vendor's list or the log's own CSV", async () => {
  const { sanitizationFromRows, SANITIZE_CSV_HEAD, sanitizeCsvRow } = await import("../src/lib/sanitize-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const vendor = sanitizationFromRows([
    ["Serial Number", "Media", "Date Destroyed", "Method", "Vendor", "Witness"],
    ["ZA1A2B3C", "Hard disk drive", "11/02/2026", "Shredded", "SecureShred Inc.", "Sam Roe"],
    ["", "", "", "Destroy", "", ""],
    ["S5Y1NX0R", "Solid-state drive", "2026-11-02", "Recycled", "", ""],
    ["X9", "Tape", "2026-11-02", "", "", ""],
  ], [], isoDate);
  assert.deepEqual(vendor.errors, ["Row 3: no usable date.", "Row 4: the method must be Clear, Purge or Destroy.", "Row 5: the method must be Clear, Purge or Destroy."]);
  assert.deepEqual(vendor.items.map((x) => [x.serial, x.media_type, x.performed_on, x.method, x.technique, x.tool, x.verified_by]), [["ZA1A2B3C", "Hard disk drive", "2026-11-02", "Destroy", "Shred", "SecureShred Inc.", "Sam Roe"]]);
  const own = [r({}), r({ id: 2, serial: "S5Y1NX0R", media_type: "Solid-state drive", method: "Purge", technique: "Cryptographic erase", verified_by: "", verified_on: null, verification: "", destination: "Returned to vendor or lessor" })];
  const back = sanitizationFromRows([SANITIZE_CSV_HEAD, ...own.map((x) => sanitizeCsvRow({ ...x, component_name: null, artifact_title: null }))], [], isoDate);
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.items.map((x) => [x.serial, x.method, x.technique, x.performed_on, x.verified_by, x.destination]), [["ZA12345", "Purge", "Overwrite", "2026-11-02", "Sam Roe", "Recycled"], ["S5Y1NX0R", "Purge", "Cryptographic erase", "2026-11-02", "", "Returned to vendor or lessor"]]);
  assert.deepEqual(sanitizationFromRows([["Serial"]], [], isoDate).errors, ['Need a "Date" column and a "Method" (Clear, Purge or Destroy) column in the first row.']);
});

test("an import adds only what is not already logged", async () => {
  const { unloggedSanitization } = await import("../src/lib/sanitize-core.ts");
  const r = (serial: string, performed_on: string, o: Record<string, string> = {}) => ({ serial, performed_on, media_type: "Hard disk drive", method: "Destroy", description: "", tool: "ShredCo", ...o });
  const logged = [r("ZA1", "2026-11-20"), r("", "2026-11-21", { media_type: "USB flash drive" })];
  const { fresh, skipped } = unloggedSanitization(logged, [
    r("za1 ", "2026-11-20"), // logged: serial matched without case or spaces
    r("ZA1", "2026-11-25"), // the same drive on a later date is a new record
    r("ZB2", "2026-11-20"), r("ZB2", "2026-11-20"), // a repeated line in the file is taken once
    r("", "2026-11-21", { media_type: "USB flash drive" }), r("", "2026-11-21", { media_type: "USB flash drive" }), // one of two unlabeled drives is logged
  ]);
  assert.deepEqual(fresh.map((x) => `${x.serial}|${x.performed_on}|${x.media_type}`), ["ZA1|2026-11-25|Hard disk drive", "ZB2|2026-11-20|Hard disk drive", "|2026-11-21|USB flash drive"]);
  assert.equal(skipped, 3);
  assert.equal(unloggedSanitization([...logged, ...fresh], [...fresh, logged[1]]).fresh.length, 0, "importing the same rows again adds nothing");
});

test("an import reads the media, method and technique from a vendor's own words", async () => {
  const { sanitizationFromRows, checkSanitization } = await import("../src/lib/sanitize-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const { items, errors } = sanitizationFromRows([
    ["Date", "Media", "Description", "Method", "Technique"],
    ["2026-11-20", "SSD", "", "Degaussed", ""],
    ["2026-11-20", "Thumb drive", "", "Crushed", ""],
    ["2026-11-20", "", "Seagate 2TB HDD", "Wiped (3 pass)", ""],
    ["2026-11-20", "USB hard drive", "", "Purge", ""],
    ["2026-11-20", "LTO-8", "", "", "Degauss"],
    ["2026-11-20", "Box of printouts", "", "Pulped", ""],
    ["2026-11-20", "DVD-R", "", "Recycled", ""],
  ], [], isoDate);
  assert.deepEqual(items.map((x) => [x.media_type, x.method, x.technique]), [
    ["Solid-state drive", "Purge", "Degauss"], ["USB flash drive", "Destroy", "Pulverize"], ["Hard disk drive", "Clear", "Overwrite"],
    ["Hard disk drive", "Purge", ""], ["Magnetic tape", "Purge", "Degauss"], ["Paper", "Destroy", ""],
  ]);
  assert.deepEqual(errors, ["Row 8: the method must be Clear, Purge or Destroy."], "a word that names no method is not guessed");
  assert.match(checkSanitization({ ...items[0], id: 1, verified_by: "Sam Roe" }).join(" "), /Degaussing does not sanitize flash memory/, "a degaussed SSD is flagged");
});
