import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseKev, kevMatches, normCve } from "../src/lib/kev-core.ts";
import { effectiveDue } from "../src/lib/iavm-core.ts";

const json = fs.readFileSync(new URL("./fixtures/kev/kev-sample.json", import.meta.url), "utf8");

test("parsing the JSON feed", () => {
  const c = parseKev(json);
  assert.equal(c.version, "2026.11.20");
  assert.equal(c.released, "2026-11-20");
  assert.equal(c.entries.length, 3);
  assert.equal(c.skipped, 1);
  const e = c.entries.find((x) => x.cve === "CVE-2026-2222")!; // lower-case ID normalized
  assert.equal(e.due, "2026-12-06");
  assert.equal(c.entries.find((x) => x.cve === "CVE-2026-1111")!.ransomware, true);
});

test("parsing the CSV and rejecting other files", () => {
  const csv = 'cveID,vendorProject,product,vulnerabilityName,dateAdded,shortDescription,requiredAction,dueDate,knownRansomwareCampaignUse,notes\nCVE-2026-4444,V,P,"Name, with comma",2026-10-01,d,a,2026-10-22,Unknown,\n';
  const c = parseKev(csv);
  assert.equal(c.entries[0].name, "Name, with comma");
  assert.equal(c.released, "2026-10-01");
  assert.throws(() => parseKev("{\"foo\": 1}"), /CISA KEV/);
  assert.throws(() => parseKev("a,b\n1,2"), /cveID and dueDate/);
  assert.throws(() => parseKev("{oops"), /valid JSON/);
  assert.equal(normCve(" cve-2021-44228 "), "CVE-2021-44228");
  assert.equal(normCve("CVE-21-1"), null);
});

test("matching findings and deadlines", () => {
  const kev = new Map(parseKev(json).entries.map((e) => [e.cve, e]));
  assert.deepEqual(kevMatches(["CVE-2026-3333", "cve-2026-1111", "CVE-2020-0001"], kev).map((e) => e.cve), ["CVE-2026-1111", "CVE-2026-3333"]);
  // A CAT II found 2026-11-10 is normally due in 90 days; the KEV date is earlier.
  const d = effectiveDue("2026-11-10", "medium", [], new Map(), ["CVE-2026-2222"], kev);
  assert.deepEqual(d, { due: "2026-12-06", basis: "CISA KEV CVE-2026-2222", iav: null, kev: "CVE-2026-2222" });
  // The CAT window wins when it is earlier.
  assert.equal(effectiveDue("2026-11-10", "high", [], new Map(), ["CVE-2026-3333"], kev).basis, "CAT window");
  // Without the catalog nothing changes.
  assert.equal(effectiveDue("2026-11-10", "medium", [], new Map(), ["CVE-2026-2222"]).basis, "CAT window");
});

test("scheduled KEV download: daily, and at most one try an hour", async () => {
  const { kevRefreshDue } = await import("../src/lib/kev-core.ts");
  const now = new Date("2026-12-01T12:00:00Z"), h = (n: number) => new Date(now.getTime() + n * 3_600_000);
  assert.equal(kevRefreshDue(null, null, now), true);
  assert.equal(kevRefreshDue(h(-25), h(-25), now), true);
  assert.equal(kevRefreshDue(h(-3), h(-3), now), false);
  assert.equal(kevRefreshDue(null, h(-0.5), now), false, "a failed try half an hour ago: wait");
  assert.equal(kevRefreshDue(h(-30), h(-2), now), true);
});

test("a KEV entry with an impossible due date is skipped", () => {
  const k = parseKev(JSON.stringify({ catalogVersion: "x", dateReleased: "2026-02-30T00:00:00Z", vulnerabilities: [
    { cveID: "CVE-2026-0001", dateAdded: "2026-01-02", dueDate: "2026-02-30" },
    { cveID: "CVE-2026-0002", dateAdded: "2026-01-02", dueDate: "2026-01-23" },
  ] }));
  assert.deepEqual(k.entries.map((e) => e.cve), ["CVE-2026-0002"]);
  assert.equal(k.skipped, 1);
  assert.equal(k.released, "2026-01-02", "an impossible release date falls back to the latest date added");
});
