import { test } from "node:test";
import assert from "node:assert/strict";
import { rfc5424, cef, frame, severity, signatureId, hostProblem, testMessage, type Origin } from "../src/lib/syslog-core.ts";
import type { ChainRow } from "../src/lib/audit-chain-core.ts";

const o: Origin = { hostname: "rmf01", appName: "rmf-tracker", procId: 1234, facility: 13 };
const row: ChainRow & { system?: string } = {
  id: 42, at: "2026-11-28 20:15:03", user_id: 3, username: "issm.jones", system_id: 7, system: 'Range "Ops" ]Net', action: "Failed sign-in",
  entity: "user", entity_id: "9", details: '{"why":"bad=password\\n","x":"a|b"}', prev_hash: "a".repeat(64), hash: "b".repeat(64),
};

test("RFC 5424: priority, timestamp, structured data escaping and BOM message", () => {
  const m = rfc5424(row, o);
  assert.ok(m.startsWith("<108>1 2026-11-28T20:15:03Z rmf01 rmf-tracker 1234 AUDIT [rmf@32473 "), m); // 13*8+4
  assert.match(m, /system="Range \\"Ops\\" \\]Net"/);
  assert.match(m, /eventId="42" user="issm.jones"/);
  assert.match(m, /hash="b{64}" prevHash="a{64}"\]/);
  assert.ok(m.includes("\uFEFFFailed sign-in: {"));
  assert.ok(!/[\r\n]/.test(m));
});

test("CEF: header and extension escaping, severity and fields", () => {
  const m = cef({ ...row, action: "Approved ATO | final" }, o, "1.2.0");
  const body = m.slice(m.indexOf("CEF:"));
  assert.ok(m.startsWith("<109>1 2026-11-28T20:15:03Z rmf01 rmf-tracker 1234 AUDIT - CEF:0|"), m); // notice
  assert.match(body, /^CEF:0\|RMF Tracker\|RMF Tracker\|1\.2\.0\|approved-ato-final\|Approved ATO \\\| final\|5\|/);
  assert.match(body, /rt=1795896903000 externalId=42 suser=issm.jones suid=3/);
  assert.match(body, /msg=\{"why":"bad\\=password\\\\n","x":"a\|b"\}/);
  assert.match(body, /cs1Label=System cs1=7 Range "Ops" \]Net/);
  assert.ok(!/[\r\n]/.test(m));
});

test("severity, signature ids, framing, host checks", () => {
  assert.equal(severity("Failed sign-in"), 4);
  assert.equal(severity("Account locked"), 4);
  assert.equal(severity("Updated user roles"), 5);
  assert.equal(severity("Viewed system"), 6);
  assert.equal(signatureId("Exported POA&M 12 for system 3"), "exported-poa-m-for-system");
  assert.equal(frame("héllo", "tcp").toString(), "6 héllo");
  assert.equal(frame("x", "udp").toString(), "x");
  assert.equal(hostProblem("siem.example.mil"), null);
  assert.equal(hostProblem("[::1]"), null);
  assert.ok(hostProblem("bad host"));
  assert.ok(hostProblem(""));
  assert.match(testMessage(o, "cef", "1.0", "admin.test"), /CEF:0\|.*\|syslog-test-message\|Syslog test message\|3\|/);
});
