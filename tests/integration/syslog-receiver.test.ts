// The syslog receiver on real sockets (loopback, test ports): what it keeps, what it drops, and the spool it writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import net from "node:net";
import { ensureSyslogReceiver, syslogStatus, readSpool } from "../../src/lib/syslog-rx.ts";
import { syslogConfig } from "../../src/lib/syslog-rx-core.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(50); return ok(); };

test("receiver: off by default, refuses an exposed bind without an allow list, and keeps only CEF and LEEF lines", async () => {
  assert.equal(syslogConfig({}), null);
  assert.throws(() => syslogConfig({ RMF_SYSLOG_IN_TCP_PORT: "5515", RMF_SYSLOG_IN_BIND: "0.0.0.0" }), /must list the senders/);
  const udp = 40000 + Math.floor(Math.random() * 10000), tcp = udp + 1;
  process.env.RMF_SYSLOG_IN_UDP_PORT = String(udp); process.env.RMF_SYSLOG_IN_TCP_PORT = String(tcp);
  try {
    ensureSyslogReceiver();
    assert.ok(await until(() => syslogStatus().stats.listening.length === 2), JSON.stringify(syslogStatus().stats));
    const cef = (s: string) => `<134>Nov 30 10:00:00 fw01 CEF:0|Example Vendor|Example Firewall|9.1|${s}|TEST ${s}|7|src=198.51.100.7 dst=10.40.0.1`;
    const sock = dgram.createSocket("udp4");
    await new Promise<void>((r) => sock.send(cef("U1"), udp, "127.0.0.1", () => r()));
    await new Promise<void>((r) => sock.send("<13>Nov 30 host sshd[1]: not an event", udp, "127.0.0.1", () => r()));
    sock.close();
    await new Promise<void>((resolve) => { const c = net.connect(tcp, "127.0.0.1", () => { const m = cef("T2"); c.end(`LEEF:2.0|Example Co|Example NAC|2.0|E|^|cat=x^sev=5\n${Buffer.byteLength(m)} ${m}`); }); c.on("close", () => resolve()); });
    assert.ok(await until(() => syslogStatus().stats.kept >= 3), JSON.stringify(syslogStatus().stats));
    const s = syslogStatus().stats;
    assert.equal(s.kept, 3); assert.equal(s.dropped_other, 1); assert.equal(s.refused_senders, 0);
    const { text } = readSpool(null);
    assert.match(text, /TEST U1/); assert.match(text, /TEST T2/); assert.match(text, /LEEF:2\.0/); assert.doesNotMatch(text, /sshd/);
  } finally { delete process.env.RMF_SYSLOG_IN_UDP_PORT; delete process.env.RMF_SYSLOG_IN_TCP_PORT; }
});
