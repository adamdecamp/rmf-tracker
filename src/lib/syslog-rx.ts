import "server-only";
import dgram from "node:dgram";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";
import { syslogConfig, senderAllowed, tcpFrames, keepLine, spoolName, expiredSpools, parseCursor, type SyslogConfig, type SpoolCursor } from "./syslog-rx-core";

export const SPOOL_DIR = path.join(DATA_DIR, "syslog");

type Stats = { started_at: string | null; listening: string[]; error: string | null; received: number; kept: number; dropped_other: number; dropped_cap: number; refused_senders: number; last_at: string | null; last_refused: string | null };
type G = typeof globalThis & { __rmfSyslog?: { cfg: SyslogConfig | null; stats: Stats; buf: string[]; day: string; dayBytes: number; timer?: NodeJS.Timeout } };

const fresh = (): Stats => ({ started_at: null, listening: [], error: null, received: 0, kept: 0, dropped_other: 0, dropped_cap: 0, refused_senders: 0, last_at: null, last_refused: null });

function flush(st: NonNullable<G["__rmfSyslog"]>) {
  if (!st.buf.length) return;
  const lines = st.buf.splice(0);
  try {
    fs.mkdirSync(SPOOL_DIR, { recursive: true });
    fs.appendFileSync(path.join(SPOOL_DIR, spoolName(new Date())), lines.join("\n") + "\n", { mode: 0o600 });
  } catch (e) { st.stats.error = `Could not write the spool: ${e instanceof Error ? e.message : String(e)}`; }
}

function prune(cfg: SyslogConfig) {
  try { for (const f of expiredSpools(fs.readdirSync(SPOOL_DIR), new Date(), cfg.keepDays)) fs.rmSync(path.join(SPOOL_DIR, f), { force: true }); } catch { /* no spool yet */ }
}

/**
 * Start the receiver once per server process, when RMF_SYSLOG_IN_UDP_PORT or RMF_SYSLOG_IN_TCP_PORT is set. Kept lines
 * (CEF and LEEF events) are appended to a daily spool file under the data directory, at most RMF_SYSLOG_IN_MAX_MB a day.
 * Nothing is parsed or stored in the database here: a "Syslog receiver spool" connector imports the spool.
 */
export function ensureSyslogReceiver() {
  const g = globalThis as G;
  if (g.__rmfSyslog || process.env.NEXT_PHASE === "phase-production-build") return;
  const st: NonNullable<G["__rmfSyslog"]> = { cfg: null, stats: fresh(), buf: [], day: "", dayBytes: 0 };
  g.__rmfSyslog = st;
  try { st.cfg = syslogConfig(process.env); } catch (e) { st.stats.error = e instanceof Error ? e.message : String(e); console.error("[syslog]", st.stats.error); return; }
  const cfg = st.cfg;
  if (!cfg) return;
  st.stats.started_at = new Date().toISOString();
  const today = () => new Date().toISOString().slice(0, 10);
  const accept = (from: string, msg: string) => {
    st.stats.received++;
    if (!senderAllowed(from, cfg.allow)) { st.stats.refused_senders++; st.stats.last_refused = from; return; }
    const line = keepLine(msg);
    if (!line) { st.stats.dropped_other++; return; }
    const d = today();
    if (d !== st.day) {
      st.day = d;
      try { st.dayBytes = fs.statSync(path.join(SPOOL_DIR, spoolName(new Date()))).size; } catch { st.dayBytes = 0; }
      prune(cfg);
    }
    const bytes = Buffer.byteLength(line) + 1;
    if (st.dayBytes + bytes > cfg.maxBytes) { st.stats.dropped_cap++; return; }
    st.dayBytes += bytes;
    st.buf.push(line); st.stats.kept++; st.stats.last_at = new Date().toISOString();
    if (st.buf.length >= 500) flush(st);
  };
  st.timer = setInterval(() => flush(st), 1000); st.timer.unref?.();
  const fail = (what: string) => (e: Error) => { st.stats.error = `${what}: ${e.message}`; console.error("[syslog]", st.stats.error); };
  if (cfg.udp) {
    const sock = dgram.createSocket(cfg.bind.includes(":") ? "udp6" : "udp4");
    sock.on("message", (m, r) => accept(r.address, m.toString("utf8", 0, Math.min(m.length, 64 * 1024))));
    sock.on("error", fail(`UDP ${cfg.udp}`));
    sock.bind(cfg.udp, cfg.bind, () => st.stats.listening.push(`udp ${cfg.bind}:${cfg.udp}`));
    sock.unref();
  }
  if (cfg.tcp) {
    let open = 0;
    const srv = net.createServer((s) => {
      const from = s.remoteAddress ?? "";
      if (open >= 50 || !senderAllowed(from, cfg.allow)) { if (open < 50) { st.stats.refused_senders++; st.stats.last_refused = from; } s.destroy(); return; }
      open++;
      let rest: Buffer = Buffer.alloc(0);
      s.setTimeout(10 * 60_000, () => s.destroy());
      s.on("data", (chunk: Buffer) => {
        const r = tcpFrames(rest.length ? Buffer.concat([rest, chunk]) : chunk);
        for (const m of r.messages) accept(from, m);
        if (r.overflow) { st.stats.dropped_other++; s.destroy(); return; }
        rest = r.rest;
      });
      s.on("close", () => { open--; }); s.on("error", () => s.destroy());
    });
    srv.on("error", fail(`TCP ${cfg.tcp}`));
    srv.listen(cfg.tcp, cfg.bind, () => st.stats.listening.push(`tcp ${cfg.bind}:${cfg.tcp}`));
    srv.unref();
  }
}

export function syslogStatus() {
  const st = (globalThis as G).__rmfSyslog;
  let spool: { file: string; bytes: number }[] = [];
  try { spool = fs.readdirSync(SPOOL_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().map((f) => ({ file: f, bytes: fs.statSync(path.join(SPOOL_DIR, f)).size })); } catch { /* none */ }
  return { on: !!st?.cfg, cfg: st?.cfg ?? null, stats: st?.stats ?? fresh(), spool };
}

/**
 * Read spooled lines after a cursor, at most `max` bytes and only whole lines. Returns the text and the new cursor.
 * A cursor naming a file that has since been removed starts at the oldest remaining file.
 */
export function readSpool(cursor: SpoolCursor | null, max = 20 * 1024 * 1024): { text: string; cursor: SpoolCursor | null } {
  const st = (globalThis as G).__rmfSyslog; if (st) flush(st);
  let files: string[] = [];
  try { files = fs.readdirSync(SPOOL_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort(); } catch { return { text: "", cursor }; }
  const out: string[] = []; let used = 0, cur = cursor;
  for (const f of files) {
    if (cur && f < cur.file) continue;
    const p = path.join(SPOOL_DIR, f), size = fs.statSync(p).size, from = cur && cur.file === f ? Math.min(cur.offset, size) : 0;
    if (from >= size) { cur = { file: f, offset: size }; continue; }
    const len = Math.min(size - from, max - used);
    if (len <= 0) break;
    const fd = fs.openSync(p, "r");
    try {
      const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, from);
      const end = b.lastIndexOf(0x0a) + 1;
      if (end <= 0) break;
      out.push(b.subarray(0, end).toString("utf8")); used += end; cur = { file: f, offset: from + end };
    } finally { fs.closeSync(fd); }
    if (used >= max) break;
  }
  return { text: out.join(""), cursor: cur };
}

export { parseCursor };
