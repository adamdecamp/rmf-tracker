// HTTPS front end with CAC/PIV (client certificate) support.
//
// Without RMF_TLS_CERT/RMF_TLS_KEY (or RMF_TLS_PFX) this simply runs the app over HTTP.
// With them, it listens on PORT with TLS, asks browsers for a client certificate, and proxies to the
// app on 127.0.0.1. The certificate is forwarded in x-rmf-client-cert with an HMAC signature keyed
// by a secret generated at startup, so neither clients nor other local processes can forge it.
// The app validates the chain, CRL and key usage itself (see src/lib/pki-core.ts).
//
//   node tls-front.mjs          production (bundle server.js or `next start`)
//   node tls-front.mjs --dev    development (`next dev`)
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.existsSync(path.join(here, "server.js")) ? here : path.resolve(here, "..");
process.chdir(root);
const dev = process.argv.includes("--dev");
const PORT = Number(process.env.PORT || 3100);
const HOST = process.env.HOSTNAME || "0.0.0.0";
const tlsOn = !!((process.env.RMF_TLS_CERT && process.env.RMF_TLS_KEY) || process.env.RMF_TLS_PFX);
const INTERNAL = Number(process.env.RMF_INTERNAL_PORT || PORT + 1);
const hmacKey = crypto.randomBytes(32).toString("base64");

const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", RMF_APP_ROOT: root };
if (tlsOn) Object.assign(env, { RMF_CERT_HMAC_KEY: hmacKey, RMF_SECURE_COOKIES: "1", PORT: String(INTERNAL), HOSTNAME: "127.0.0.1" });
else delete env.RMF_CERT_HMAC_KEY;

const bundle = fs.existsSync(path.join(root, "server.js"));
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const port = String(tlsOn ? INTERNAL : PORT), host = tlsOn ? "127.0.0.1" : HOST;
const args = bundle ? ["server.js"] : [nextBin, dev ? "dev" : "start", "-p", port, "-H", host];
if (bundle) Object.assign(env, { PORT: port, HOSTNAME: host });
const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(sig, () => child.kill(sig));
process.on("exit", () => { if (child.exitCode === null) child.kill(); });

if (tlsOn) {
  const dataDir = path.resolve(process.env.RMF_DATA_DIR ?? path.join(root, "data", "runtime"));
  const trustDir = path.join(dataDir, "pki", "trust");
  // Advertise imported CAs so browsers offer only matching card certificates.
  const caList = () => (fs.existsSync(trustDir) ? fs.readdirSync(trustDir).filter((f) => f.endsWith(".pem")).map((f) => fs.readFileSync(path.join(trustDir, f), "utf8")) : []);
  const secure = () => ({
    ...(process.env.RMF_TLS_PFX ? { pfx: fs.readFileSync(process.env.RMF_TLS_PFX), passphrase: process.env.RMF_TLS_PFX_PASSPHRASE } : { cert: fs.readFileSync(process.env.RMF_TLS_CERT), key: fs.readFileSync(process.env.RMF_TLS_KEY) }),
    ...(caList().length ? { ca: caList() } : {}),
  });
  const server = https.createServer({ ...secure(), requestCert: true, rejectUnauthorized: false, minVersion: "TLSv1.2" });
  setInterval(() => { try { server.setSecureContext(secure()); } catch (e) { console.error("TLS reload failed:", e.message); } }, 60_000).unref();

  const sanitize = (req) => {
    const h = { ...req.headers };
    for (const k of Object.keys(h)) if (k.startsWith("x-rmf-") || k === "x-forwarded-proto" || k === "x-forwarded-for") delete h[k];
    const peer = req.socket.getPeerCertificate?.(false);
    if (peer && peer.raw) {
      h["x-rmf-client-cert"] = peer.raw.toString("base64");
      h["x-rmf-client-cert-sig"] = crypto.createHmac("sha256", hmacKey).update(peer.raw).digest("base64");
    }
    h["x-forwarded-proto"] = "https";
    h["x-forwarded-for"] = req.socket.remoteAddress ?? "";
    return h;
  };

  server.on("request", (req, res) => {
    const up = http.request({ host: "127.0.0.1", port: INTERNAL, method: req.method, path: req.url, headers: sanitize(req) }, (r) => {
      const h = { ...r.headers, "strict-transport-security": "max-age=31536000; includeSubDomains" };
      res.writeHead(r.statusCode ?? 502, h);
      r.pipe(res);
    });
    up.on("error", () => { if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }); res.end("The application is starting or unavailable. Try again shortly."); });
    req.pipe(up);
  });
  server.on("upgrade", (req, socket, head) => {
    const up = net.connect(INTERNAL, "127.0.0.1", () => {
      const h = sanitize(req);
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`)).join("\r\n")}\r\n\r\n`);
      if (head?.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    });
    up.on("error", () => socket.destroy()); socket.on("error", () => up.destroy());
  });
  server.on("tlsClientError", () => {});
  server.listen(PORT, HOST, () => console.log(`RMF Tracker (TLS, CAC/PIV enabled) on https://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`));
}
