import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRoot, collectionId, objectsUrl, collectionsUrl, parseEnvelope, parseCollections, authHeader, taxiiTime } from "../src/lib/taxii-core.ts";
import { syslogConfig, senderAllowed, tcpFrames, keepLine, expiredSpools, parseCursor, MAX_LINE } from "../src/lib/syslog-rx-core.ts";

test("TAXII: API root and collection ID are checked before they go into a URL", () => {
  assert.equal(apiRoot("https://taxii.example.org/api1"), "https://taxii.example.org/api1/");
  assert.throws(() => apiRoot("http://taxii.example.org/api1/"), /HTTPS/);
  assert.throws(() => apiRoot("https://user:pw@taxii.example.org/api1/"), /credentials/);
  assert.throws(() => apiRoot("https://taxii.example.org/api1/?x=1"), /query/);
  assert.equal(collectionId("91A7B528-80EB-42ED-A74D-C6FBD5A26116"), "91a7b528-80eb-42ed-a74d-c6fbd5a26116");
  assert.throws(() => collectionId("../admin"), /UUID/);
});

test("TAXII: objects URL with added_after, limit and next; collections URL", () => {
  const root = "https://taxii.example.org/api1/", c = "91a7b528-80eb-42ed-a74d-c6fbd5a26116";
  assert.equal(objectsUrl(root, c, { addedAfter: "2026-01-01T00:00:00.000Z", limit: 500, next: "abc 1" }),
    `${root}collections/${c}/objects/?added_after=2026-01-01T00%3A00%3A00.000Z&limit=500&next=abc+1`);
  assert.equal(objectsUrl(root, c, {}), `${root}collections/${c}/objects/`);
  assert.equal(collectionsUrl(root), `${root}collections/`);
});

test("TAXII: envelope, collections, timestamps and authentication", () => {
  assert.deepEqual(parseEnvelope({ more: true, next: "2", objects: [{ type: "indicator" }, 5, null] }), { objects: [{ type: "indicator" }], more: true, next: "2" });
  assert.deepEqual(parseEnvelope({}), { objects: [], more: false, next: null }, "an empty envelope is no objects");
  assert.throws(() => parseEnvelope([]), /envelope/);
  assert.throws(() => parseEnvelope({ objects: {} }), /not a list/);
  assert.deepEqual(parseCollections({ collections: [{ id: "x", title: "T", can_read: true }] }), [{ id: "x", title: "T", description: "", canRead: true }]);
  assert.deepEqual(parseCollections({}), []);
  assert.equal(taxiiTime("2026-11-30T01:02:03.123456Z"), "2026-11-30T01:02:03.123456Z");
  assert.equal(taxiiTime("yesterday"), null);
  assert.deepEqual(authHeader("none", null, null), {});
  assert.deepEqual(authHeader("bearer", null, "tok"), { Authorization: "Bearer tok" });
  assert.deepEqual(authHeader("basic", "u", "p"), { Authorization: `Basic ${Buffer.from("u:p").toString("base64")}` });
  assert.throws(() => authHeader("basic", "u", null), /secret/);
});

test("syslog receiver settings: off by default, loopback by default, an allow list needed off loopback", () => {
  assert.equal(syslogConfig({}), null);
  assert.deepEqual(syslogConfig({ RMF_SYSLOG_IN_UDP_PORT: "5514" }), { udp: 5514, tcp: null, bind: "127.0.0.1", allow: [], maxBytes: 200 * 1024 * 1024, keepDays: 14 });
  assert.throws(() => syslogConfig({ RMF_SYSLOG_IN_TCP_PORT: "5514", RMF_SYSLOG_IN_BIND: "0.0.0.0" }), /RMF_SYSLOG_IN_ALLOW must list/);
  assert.equal(syslogConfig({ RMF_SYSLOG_IN_TCP_PORT: "5514", RMF_SYSLOG_IN_BIND: "0.0.0.0", RMF_SYSLOG_IN_ALLOW: "10.0.0.0/8, 192.0.2.7" })!.allow.length, 2);
  assert.throws(() => syslogConfig({ RMF_SYSLOG_IN_UDP_PORT: "70000" }), /port number/);
  assert.throws(() => syslogConfig({ RMF_SYSLOG_IN_UDP_PORT: "514", RMF_SYSLOG_IN_ALLOW: "not-an-ip" }), /not an IP/);
  assert.throws(() => syslogConfig({ RMF_SYSLOG_IN_UDP_PORT: "514", RMF_SYSLOG_IN_MAX_MB: "0" }), /MAX_MB/);
});

test("syslog receiver: sender allow list with CIDR and IPv4-mapped IPv6", () => {
  const allow = ["10.1.0.0/16", "192.0.2.7", "::1"];
  assert.equal(senderAllowed("10.1.200.3", allow), true);
  assert.equal(senderAllowed("::ffff:10.1.0.1", allow), true);
  assert.equal(senderAllowed("10.2.0.1", allow), false);
  assert.equal(senderAllowed("192.0.2.7", allow), true);
  assert.equal(senderAllowed("192.0.2.8", allow), false);
  assert.equal(senderAllowed("::1", allow), true);
  assert.equal(senderAllowed("203.0.113.1", []), true, "empty list: any sender (loopback bind only)");
  assert.equal(senderAllowed("203.0.113.1", ["0.0.0.0/0"]), true);
});

test("syslog receiver: TCP framing, kept lines, spool expiry and cursors", () => {
  const cef = "<134>Nov 30 10:00:00 fw CEF:0|V|P|1|S|N|5|src=192.0.2.1";
  const a = tcpFrames(`${cef}\n${cef.length} ${cef}partial`);
  assert.deepEqual(a.messages, [cef, cef]); assert.equal(a.rest.toString(), "partial"); assert.equal(a.overflow, false);
  assert.deepEqual(tcpFrames("12 short").messages, [], "an octet count waits for the whole message");
  assert.equal(tcpFrames("x".repeat(MAX_LINE + 1)).overflow, true);
  assert.equal(tcpFrames(`99999 x`).overflow, true, "a count over the limit closes the connection");
  const full = "C".repeat(MAX_LINE), waiting = tcpFrames(`${MAX_LINE} ${full.slice(0, -1)}`);
  assert.equal(waiting.overflow, false, "a largest-size message still arriving is not an overflow");
  assert.deepEqual(tcpFrames(Buffer.concat([waiting.rest, Buffer.from("C")])).messages, [full]);
  assert.equal(keepLine(`${cef}\u0007\r\n`), cef);
  assert.equal(keepLine("<13>Nov 30 host sshd[1]: accepted"), null);
  assert.equal(keepLine("LEEF:1.0|V|P|1|E|cat=x"), "LEEF:1.0|V|P|1|E|cat=x");
  assert.deepEqual(expiredSpools(["2026-11-01.log", "2026-11-20.log", "notes.txt"], new Date("2026-11-30T12:00:00Z"), 14), ["2026-11-01.log"]);
  assert.deepEqual(parseCursor('{"file":"2026-11-30.log","offset":12}'), { file: "2026-11-30.log", offset: 12 });
  assert.equal(parseCursor('{"file":"../etc/passwd","offset":0}'), null);
  assert.equal(parseCursor("junk"), null);
});

test("syslog TCP: octet counts are bytes, so multi-byte characters don't shift the next frame", () => {
  const m1 = "<134>CEF:0|V|P|1|1|User José logged in|3|suser=José", m2 = "<134>CEF:0|V|P|1|2|Second|3|";
  const wire = `${Buffer.byteLength(m1)} ${m1}${Buffer.byteLength(m2)} ${m2}`;
  assert.deepEqual(tcpFrames(wire).messages, [m1, m2]);
  // Split mid-character across two TCP chunks: nothing is decoded until the frame is whole.
  const b = Buffer.from(wire), cut = b.indexOf(Buffer.from("é")) + 1;
  const first = tcpFrames(b.subarray(0, cut));
  assert.deepEqual(first.messages, []);
  assert.deepEqual(tcpFrames(Buffer.concat([first.rest, b.subarray(cut)])).messages, [m1, m2]);
});
