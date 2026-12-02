// Its own process: the receiver starts once per server process.
import { test } from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import { ensureSyslogReceiver, syslogStatus } from "../../src/lib/syslog-rx.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("receiver: a sender not on the allow list is refused and counted, and nothing it sent is kept", async () => {
  const udp = 50000 + Math.floor(Math.random() * 10000);
  process.env.RMF_SYSLOG_IN_UDP_PORT = String(udp); process.env.RMF_SYSLOG_IN_ALLOW = "192.0.2.10";
  try {
    ensureSyslogReceiver();
    for (let i = 0; i < 60 && !syslogStatus().stats.listening.length; i++) await wait(50);
    const sock = dgram.createSocket("udp4");
    await new Promise<void>((r) => sock.send("CEF:0|V|P|1|S|TEST refused|5|src=10.0.0.1", udp, "127.0.0.1", () => r()));
    sock.close();
    for (let i = 0; i < 60 && !syslogStatus().stats.refused_senders; i++) await wait(50);
    const s = syslogStatus().stats;
    assert.equal(s.refused_senders, 1); assert.equal(s.kept, 0); assert.equal(s.last_refused, "127.0.0.1");
  } finally { delete process.env.RMF_SYSLOG_IN_UDP_PORT; delete process.env.RMF_SYSLOG_IN_ALLOW; }
});
