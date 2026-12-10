// Audit forwarding (AU-4/AU-5/AU-6(4)): every audit entry after the cursor reaches the syslog server in order,
// the cursor moves only after delivery, and an outage is recorded once and closed once.
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { all, get, setSetting } from "../../src/lib/db.ts";
import { audit } from "../../src/lib/auth.ts";
import { forwardPending, syslogCursor, syslogBacklog, syslogState } from "../../src/lib/syslog.ts";

/** A loopback TCP syslog server that splits octet-counted frames. */
function receiver() {
  const got: string[] = [];
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const sp = buf.indexOf(0x20);
        if (sp < 0) break;
        const n = Number(buf.subarray(0, sp).toString("ascii"));
        if (buf.length < sp + 1 + n) break;
        got.push(buf.subarray(sp + 1, sp + 1 + n).toString("utf8"));
        buf = buf.subarray(sp + 1 + n);
      }
    });
  });
  return new Promise<{ got: string[]; port: number; close: () => Promise<void> }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ got, port: (server.address() as net.AddressInfo).port, close: () => new Promise((r) => server.close(() => r())) })));
}

const lastId = () => get<{ id: number }>("SELECT MAX(id) AS id FROM audit_log")!.id;
const actions = (since: number) => all<{ action: string }>("SELECT action FROM audit_log WHERE id > ? ORDER BY id", since).map((r) => r.action);

function configure(port: number) {
  setSetting("syslog_enabled", "1");
  setSetting("syslog_host", "127.0.0.1");
  setSetting("syslog_port", String(port));
  setSetting("syslog_transport", "tcp");
  setSetting("syslog_format", "rfc5424");
}

test("forwardPending is a no-op while forwarding is off", async () => {
  setSetting("syslog_enabled", "0");
  audit(null, "Syslog test: off");
  const before = syslogCursor();
  assert.deepEqual(await forwardPending(), { sent: 0 });
  assert.equal(syslogCursor(), before);
});

test("forwardPending sends every entry after the cursor, in order, and moves the cursor", async () => {
  const r = await receiver();
  try {
    configure(r.port);
    audit(null, "Syslog test: one");
    audit(null, "Syslog test: two");
    const backlog = syslogBacklog();
    assert.ok(backlog >= 2);
    const res = await forwardPending();
    assert.equal(res.error, undefined);
    assert.equal(res.sent, backlog);
    assert.equal(r.got.length, backlog);
    const i1 = r.got.findIndex((m) => m.includes("Syslog test: one"));
    const i2 = r.got.findIndex((m) => m.includes("Syslog test: two"));
    assert.ok(i1 >= 0 && i2 > i1, "entries arrive in order");
    assert.equal(syslogCursor(), lastId());
    assert.equal(syslogBacklog(), 0);
    const s = syslogState()!;
    assert.equal(s.ok, true);
    assert.equal(s.lastSentId, lastId());

    // Nothing new: nothing sent, state kept.
    assert.deepEqual(await forwardPending(), { sent: 0 });
    assert.equal(r.got.length, backlog);
  } finally { await r.close(); }
});

test("an outage keeps the cursor, is audited once, and the backlog (with the failure record) goes out when the server returns", async () => {
  // Find a port nothing listens on.
  const dead = await receiver();
  const port = dead.port;
  await dead.close();
  configure(port);
  const cursor = syslogCursor();
  const mark = lastId();
  audit(null, "Syslog test: during outage");

  const first = await forwardPending();
  assert.ok(first.error, "the failure is reported");
  assert.equal(first.sent, 0);
  assert.equal(syslogCursor(), cursor, "the cursor does not move past undelivered entries");
  const s1 = syslogState()!;
  assert.equal(s1.ok, false);
  assert.ok(s1.failingSince);
  assert.equal(s1.alerted, false, "no SMTP configured, so no alert was sent");
  assert.deepEqual(actions(mark), ["Syslog test: during outage", "Audit forwarding failed"]);
  const failed = get<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Audit forwarding failed' ORDER BY id DESC LIMIT 1")!;
  assert.equal(JSON.parse(failed.details).port, port);

  // Still down: no second failure record, and the outage keeps its start time.
  const second = await forwardPending();
  assert.ok(second.error);
  assert.deepEqual(actions(mark), ["Syslog test: during outage", "Audit forwarding failed"]);
  assert.equal(syslogState()!.failingSince, s1.failingSince);

  // Back up: the backlog, including the failure record, is delivered and the restore is audited.
  const r = await receiver();
  try {
    configure(r.port);
    const backlog = syslogBacklog();
    const res = await forwardPending();
    assert.equal(res.error, undefined);
    assert.equal(res.sent, backlog);
    assert.ok(r.got.some((m) => m.includes("Syslog test: during outage")));
    assert.ok(r.got.some((m) => m.includes("Audit forwarding failed")));
    const s = syslogState()!;
    assert.equal(s.ok, true);
    assert.equal(s.failingSince, undefined);
    const restored = all<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Audit forwarding restored'");
    assert.equal(restored.length, 1);
    assert.equal(JSON.parse(restored[0].details).failing_since, s1.failingSince);
    // The restore record itself is the only entry left to send.
    assert.equal(syslogBacklog(), 1);
    assert.equal((await forwardPending()).sent, 1);
    assert.ok(r.got.some((m) => m.includes("Audit forwarding restored")));
    assert.equal(syslogBacklog(), 0);
  } finally { await r.close(); setSetting("syslog_enabled", "0"); }
});
