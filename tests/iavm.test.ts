import { test } from "node:test";
import assert from "node:assert/strict";
import { normIav, noticesFromRows, effectiveDue, type Notice } from "../src/lib/iavm-core.ts";
import { scanControlResults } from "../src/lib/scan-core.ts";

test("IAV numbers", () => {
  assert.equal(normIav("IAVA #2026-A-0042"), "2026-A-0042");
  assert.equal(normIav("2026-b-42"), "2026-B-0042");
  assert.equal(normIav("2025 - T - 0007"), "2025-T-0007");
  assert.equal(normIav("CVE-2026-1111"), null);
});

test("notice list with Excel dates and bad rows", () => {
  const r = noticesFromRows([
    ["IAV Number", "Title", "Release Date", "Compliance Date"],
    ["2026-A-0042", "Microsoft Windows Security Update", "11/10/2026", "46011"],
    ["IAVB 2026-B-0007", "Apache Tomcat", "2026-10-01", "2026-11-01"],
    ["not-an-iav", "x", "", "2026-01-01"],
    ["2026-A-0050", "No date yet", "", "TBD"],
  ]);
  assert.deepEqual(r.notices.map((n) => [n.iav, n.compliance]), [["2026-A-0042", "2025-12-20"], ["2026-B-0007", "2026-11-01"], ["2026-A-0050", null]]);
  assert.equal(r.errors.length, 2);
  assert.match(noticesFromRows([["Name", "Date"]]).errors[0], /IAV number/);
});

test("due date: the earlier of the CAT window and the IAVM compliance date", () => {
  const notices = new Map<string, Notice>([["2026-A-0042", { iav: "2026-A-0042", title: "", released: null, compliance: "2026-12-10" }], ["2026-B-0007", { iav: "2026-B-0007", title: "", released: null, compliance: "2027-06-01" }]]);
  assert.deepEqual(effectiveDue("2026-11-20T00:00:00Z", "medium", ["2026-A-0042"], notices), { due: "2026-12-10", basis: "IAVA 2026-A-0042", iav: "2026-A-0042" });
  assert.deepEqual(effectiveDue("2026-11-20T00:00:00Z", "high", ["2026-B-0007"], notices), { due: "2026-12-20", basis: "CAT window", iav: null }, "a later IAVM date never loosens the CAT window");
  assert.equal(effectiveDue("2026-11-20T00:00:00Z", "low", ["2026-A-9999"], notices).basis, "CAT window", "unknown notice");
});

test("SI-2 uses the supplied due date", () => {
  const hosts = [{ key: "web01", credentialed: true, end: "2026-11-27T00:00:00Z" }];
  const [, , si2] = scanControlResults(hosts, [{ cat: "low", firstSeen: "2026-11-01T00:00:00Z", label: "IAVM finding", due: "2026-11-15" }], new Date("2026-11-28T00:00:00Z"));
  assert.equal(si2.result, "Other Than Satisfied", "IAVM compliance date passed although the CAT III window has not");
});
