import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine, cefExtension, sevFromCef, fromCefLeef } from "../src/lib/integ-cef-core.ts";

// Sanitized, hand-written lines in the documented formats (documentation addresses 192.0.2.0/24 and 198.51.100.0/24).
const CEF1 = "<134>Nov 30 10:00:00 fw01 CEF:0|Example Vendor|Example Firewall|9.1|THREAT-1001|Test intrusion signature|8|rt=1764496800000 src=198.51.100.7 dst=10.1.2.3 dhost=web01.example.mil spt=51515 dpt=443 proto=TCP act=deny msg=Blocked a test\\=probe cs1Label=rule cs1=Block outside";
const CEF2 = "CEF:0|Example Vendor|Example Firewall|9.1|THREAT-1001|Test intrusion signature|8|rt=1764500400000 src=198.51.100.7 dst=10.1.2.3 dhost=web01.example.mil dpt=443 proto=TCP act=deny";
const LEEF1 = "LEEF:1.0|Example Co|Example NAC|2.0|AUTH-FAIL|cat=Authentication\tsev=5\tsrc=10.9.8.7\tdst=10.1.1.1\tusrName=pat\tdevTime=2026-11-30T09:00:00Z";
const LEEF2 = "LEEF:2.0|Example Co|Example Proxy|1.0|BLOCK|^|cat=Web^sev=9^src=10.2.2.2^dst=203.0.113.9^devTime=2026-11-30T08:00:00Z";

test("CEF header and extension, with escapes and a syslog prefix", () => {
  const e = parseLine(CEF1)!;
  assert.equal(e.format, "CEF"); assert.equal(e.vendor, "Example Vendor"); assert.equal(e.signature, "THREAT-1001"); assert.equal(e.severity, "8");
  assert.equal(e.ext.msg, "Blocked a test=probe", "an escaped = stays in the value");
  assert.equal(e.ext.cs1, "Block outside", "a value with spaces runs to the next key");
  assert.deepEqual(cefExtension("a=1 b=two words c=x\\\\y"), { a: "1", b: "two words", c: "x\\y" });
  assert.equal(parseLine("CEF:0|only|three"), null);
});

test("an escaped backslash before n or r stays a backslash and the letter", () => {
  const e = cefExtension(String.raw`filePath=C:\\Windows\\notepad.exe dir=D:\\reports msg=line1\nline2\rend`);
  assert.equal(e.filePath, String.raw`C:\Windows\notepad.exe`);
  assert.equal(e.dir, String.raw`D:\reports`);
  assert.equal(e.msg, "line1\nline2\rend", "an escaped n or r is still a line break");
});

test("LEEF 1.0 (tab) and 2.0 (named delimiter)", () => {
  const a = parseLine(LEEF1)!, b = parseLine(LEEF2)!;
  assert.equal(a.format, "LEEF"); assert.equal(a.ext.usrName, "pat"); assert.equal(a.severity, "5"); assert.equal(a.name, "Authentication");
  assert.equal(b.version, "2.0"); assert.equal(b.ext.dst, "203.0.113.9"); assert.equal(b.severity, "9");
});

test("severity scales", () => {
  assert.deepEqual(["0", "3", "4", "6", "7", "8", "9", "10", "High", "Very-High", "11", ""].map(sevFromCef), ["low", "low", "medium", "medium", "high", "high", "critical", "critical", "high", "critical", null, null]);
});

test("a log file: one source per vendor and product, repeats grouped, the internal end as the asset, other lines counted", () => {
  const out = fromCefLeef([CEF1, CEF2, "random syslog noise", LEEF1, LEEF2, "CEF:0|broken"].join("\n"), "test.log");
  assert.deepEqual(out.map((x) => x.product).sort(), ["example_co_example_nac", "example_co_example_proxy", "example_vendor_example_firewall"]);
  const fw = out.find((x) => x.product === "example_vendor_example_firewall")!.batch;
  assert.equal(fw.obs.length, 1, "the same signature between the same addresses is one alert");
  const o = fw.obs[0];
  assert.equal(o.raw.occurrences, 2); assert.equal(o.assetRef, "web01.example.mil"); assert.equal(o.severity, "high"); assert.equal(o.port, 443);
  assert.equal(o.firstSeen, "2025-11-30T10:00:00.000Z"); assert.equal(o.lastSeen, "2025-11-30T11:00:00.000Z");
  assert.equal(fw.assets[0].ip, "10.1.2.3");
  const proxy = out.find((x) => x.product === "example_co_example_proxy")!.batch;
  assert.equal(proxy.obs[0].assetRef, "10.2.2.2", "outbound to the internet: the internal source is the asset");
  assert.ok(fw.warnings.some((w) => /1 line\(s\) were not CEF or LEEF/.test(w)));
  assert.ok(fw.warnings.some((w) => /1 CEF or LEEF line\(s\) could not be read/.test(w)));
  assert.throws(() => fromCefLeef("hello\nworld", "x"), /No line in the file is a CEF or LEEF event/);
});

test("fields the import does not normalize are named, and kept in the raw record", () => {
  const out = fromCefLeef("CEF:0|V|P|1|S1|Name|5|src=10.0.0.1 dst=10.0.0.2 cs1Label=Rule cs1=Allow-web flexString1=abc", "x.log");
  const b = out[0].batch;
  assert.ok(b.warnings.some((w) => /Fields not normalized.*cs1Label, cs1, flexString1/.test(w)));
  assert.deepEqual(b.obs[0].raw.extra, { cs1Label: "Rule", cs1: "Allow-web", flexString1: "abc" });
  const plain = fromCefLeef("CEF:0|V|P|1|S1|Name|5|src=10.0.0.1 dst=10.0.0.2", "y.log")[0].batch;
  assert.ok(!plain.warnings.some((w) => /Fields not normalized/.test(w)));
  assert.equal(plain.obs[0].raw.extra, undefined);
});
