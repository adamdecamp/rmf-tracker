// Minimal SMTP client (RFC 5321) for plain-text notifications: implicit TLS, STARTTLS or none; AUTH PLAIN or LOGIN.
// No third-party dependency, so it works on air-gapped installs that relay through an enclave mail server.
import net from "node:net";
import tls from "node:tls";
import os from "node:os";
import crypto from "node:crypto";

export type SmtpSecurity = "starttls" | "tls" | "none";
export type SmtpConfig = {
  host: string; port: number; security: SmtpSecurity; from: string;
  user?: string | undefined; pass?: string | undefined; verifyTls?: boolean; timeoutMs?: number; heloName?: string;
};
export type Mail = { to: string[]; subject: string; text: string };

const ADDR = /^[^\s@<>()",;:\\[\]]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
export const validAddress = (a: string) => ADDR.test(a.trim());
const noCrlf = (s: string) => s.replace(/[\r\n]+/g, " ");

function encodeHeader(v: string) {
  const clean = noCrlf(v);
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

/** RFC 5322 message with a base64 UTF-8 text body. */
export function buildMessage(from: string, m: Mail, date = new Date()) {
  const domain = from.split("@")[1] ?? "localhost";
  const body = Buffer.from(m.text.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n");
  return [
    `From: ${from}`, `To: ${m.to.join(", ")}`, `Subject: ${encodeHeader(m.subject)}`, `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64",
    "Auto-Submitted: auto-generated", "", body,
  ].join("\r\n");
}

class Conn {
  private buf = "";
  private waiters: ((line: string | Error) => void)[] = [];
  private lines: string[] = [];
  private err: Error | null = null;
  sock: net.Socket | tls.TLSSocket;
  constructor(sock: net.Socket | tls.TLSSocket, timeoutMs: number) { this.sock = sock; this.attach(sock, timeoutMs); }
  attach(sock: net.Socket | tls.TLSSocket, timeoutMs: number) {
    this.sock = sock;
    this.buf = "";
    sock.setTimeout(timeoutMs, () => this.fail(new Error("SMTP server timed out.")));
    sock.on("data", (d: Buffer) => {
      this.buf += d.toString("utf8");
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) { const line = this.buf.slice(0, i).replace(/\r$/, ""); this.buf = this.buf.slice(i + 1); const w = this.waiters.shift(); if (w) w(line); else this.lines.push(line); }
    });
    sock.on("error", (e) => this.fail(e));
    sock.on("close", () => this.fail(new Error("SMTP connection closed.")));
  }
  private fail(e: Error) { if (this.err) return; this.err = e; for (const w of this.waiters.splice(0)) w(e); }
  private line(): Promise<string> {
    const l = this.lines.shift();
    if (l !== undefined) return Promise.resolve(l);
    if (this.err) return Promise.reject(this.err);
    return new Promise((res, rej) => this.waiters.push((v) => (v instanceof Error ? rej(v) : res(v))));
  }
  /** Read a (possibly multi-line) reply and check its code. */
  async reply(expect: number[]): Promise<{ code: number; text: string[] }> {
    const text: string[] = [];
    for (;;) {
      const l = await this.line();
      text.push(l.slice(4));
      if (l[3] !== "-") {
        const code = Number(l.slice(0, 3));
        if (!expect.includes(code)) throw new Error(`SMTP server replied ${l.slice(0, 200)}`);
        return { code, text };
      }
    }
  }
  write(s: string) { this.sock.write(s + "\r\n"); }
  async cmd(s: string, expect: number[]) { this.write(s); return this.reply(expect); }
  /**
   * Hand the socket to TLS. Anything the server sent after its STARTTLS reply arrived in plaintext, where a machine in
   * the middle could have added it, and would otherwise be read as the first replies over TLS: refuse the connection.
   */
  detachForTls() {
    if (this.lines.length || this.buf) throw new Error("The SMTP server sent data after its STARTTLS reply before TLS began; refusing the connection.");
    this.sock.removeAllListeners("data"); this.sock.removeAllListeners("error"); this.sock.removeAllListeners("close"); this.sock.setTimeout(0);
  }
}

function connect(cfg: SmtpConfig): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((res, rej) => {
    const opts = { host: cfg.host, port: cfg.port };
    const s = cfg.security === "tls"
      ? tls.connect({ ...opts, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.verifyTls !== false }, () => res(s))
      : net.connect(opts, () => res(s));
    s.once("error", rej);
    s.setTimeout(cfg.timeoutMs ?? 20_000, () => { s.destroy(); rej(new Error(`Could not reach ${cfg.host}:${cfg.port}.`)); });
  });
}

/** Send one message. Throws with the server's reply on failure. */
export async function sendMail(cfg: SmtpConfig, m: Mail): Promise<void> {
  if (!cfg.host) throw new Error("No SMTP server is configured.");
  if (!validAddress(cfg.from)) throw new Error("The From address is not valid.");
  const to = m.to.map((a) => a.trim()).filter(Boolean);
  if (!to.length || !to.every(validAddress)) throw new Error("A recipient address is not valid.");
  const timeout = cfg.timeoutMs ?? 20_000;
  const c = new Conn(await connect(cfg), timeout);
  try {
    await c.reply([220]);
    const helo = noCrlf(cfg.heloName || os.hostname() || "localhost");
    let ehlo = await c.cmd(`EHLO ${helo}`, [250]);
    if (cfg.security === "starttls") {
      if (!ehlo.text.some((t) => /^STARTTLS\b/i.test(t))) throw new Error("The SMTP server does not offer STARTTLS.");
      await c.cmd("STARTTLS", [220]);
      c.detachForTls();
      const plain = c.sock as net.Socket;
      const secure = await new Promise<tls.TLSSocket>((res, rej) => {
        const t = tls.connect({ socket: plain, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.verifyTls !== false }, () => { t.setTimeout(0); res(t); });
        t.once("error", rej);
        // A server that never completes the handshake would otherwise hold the send (and the reminder run) forever.
        t.setTimeout(timeout, () => { t.destroy(); rej(new Error("The SMTP server did not complete the TLS handshake after STARTTLS.")); });
      });
      c.attach(secure, timeout);
      ehlo = await c.cmd(`EHLO ${helo}`, [250]);
    }
    if (cfg.user) {
      const mechs = ehlo.text.filter((t) => /^AUTH\b/i.test(t)).join(" ").toUpperCase();
      if (cfg.security === "none" && !/^(localhost|127\.0\.0\.1|::1)$/.test(cfg.host)) throw new Error("Refusing to send the SMTP password without TLS.");
      if (mechs.includes("PLAIN")) await c.cmd(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass ?? ""}`).toString("base64")}`, [235]);
      else if (mechs.includes("LOGIN")) { await c.cmd("AUTH LOGIN", [334]); await c.cmd(Buffer.from(cfg.user).toString("base64"), [334]); await c.cmd(Buffer.from(cfg.pass ?? "").toString("base64"), [235]); }
      else throw new Error("The SMTP server offers no supported AUTH mechanism (PLAIN or LOGIN).");
    }
    await c.cmd(`MAIL FROM:<${cfg.from}>`, [250]);
    for (const r of to) await c.cmd(`RCPT TO:<${r}>`, [250, 251]);
    await c.cmd("DATA", [354]);
    const msg = buildMessage(cfg.from, { ...m, to }).split("\r\n").map((l) => (l.startsWith(".") ? "." + l : l)).join("\r\n");
    c.write(msg + "\r\n.");
    await c.reply([250]);
    try { await c.cmd("QUIT", [221]); } catch { /* server may close first */ }
  } finally {
    c.sock.destroy();
  }
}
