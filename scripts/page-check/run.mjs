// Page check: a production server on a temporary data directory, crawled as an administrator, an ISSO, an ISSM, an
// assessor, an AO and an account with no role, following every link (two pages of each kind). Fails on a server error,
// a link to a page that doesn't exist, or a session that stops working.
//
//   pnpm build                  (once, or after changes)
//   pnpm check:pages            (CHECK_PORT picks the port, 3400 by default)
//   pnpm check:scale            (the same with 500 more systems, timed: fails a page slower than two seconds on each of three tries)
//
// Everything runs in a temporary directory that is removed afterwards; nothing touches data/runtime.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeTestPki } from "../../tests/pki/make-test-pki.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
process.chdir(root);
if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) { console.error("No production build: run `pnpm build` first."); process.exit(2); }
const PORT = Number(process.env.CHECK_PORT || 3400);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ramp-page-check-"));
const pki = makeTestPki(path.join(tmp, "pki"));
// --scale N (pnpm check:scale): a large organization of N more systems, crawled as the administrator and an ISSO one
// page at a time, failing any page slower than CHECK_SLOW_MS (2000 by default) on its first load and each of
// CHECK_RETRIES (2) more. Each setting can still be overridden.
const scaleAt = process.argv.indexOf("--scale");
const scale = scaleAt > 0 ? { CHECK_SCALE: process.argv[scaleAt + 1] || "500", CHECK_WHO: "admin,isso", CHECK_WORKERS: "1", CHECK_SLOW_MS: "2000", CHECK_SLOWEST: "8" } : {};
const base = { ...scale, ...process.env, RMF_APP_ROOT: root, RMF_DISABLE_SCHEDULER: "1", E2E_DIR: tmp, RMF_DATA_DIR: path.join(tmp, "data"), NODE_EXTRA_CA_CERTS: path.join(pki, "bundle.pem") };
for (const k of Object.keys(base)) if (k.startsWith("RMF_INTEG_") || k === "RMF_POSTURE_SIGNING_KEY") delete base[k];
let server = null, failed = false;
try {
  execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", pathToFileURL(path.join(root, "scripts", "page-check", "load.mjs")).href, path.join(root, "scripts", "page-check", "driver.ts")], { env: base, stdio: "inherit" });
  const log = path.join(tmp, "server.log"), fd = fs.openSync(log, "w");
  server = spawn(process.execPath, [path.join(root, "scripts", "tls-front.mjs")], { env: { ...base, PORT: String(PORT), RMF_TLS_CERT: path.join(pki, "server.pem"), RMF_TLS_KEY: path.join(pki, "server.key") }, stdio: ["ignore", fd, fd] });
  await new Promise((ok, no) => {
    const t0 = Date.now();
    const poll = setInterval(() => {
      const out = fs.readFileSync(log, "utf8");
      if (/Ready in/.test(out) && /RAMP \(TLS/.test(out)) { clearInterval(poll); ok(); }
      else if (/EADDRINUSE/.test(out) || server.exitCode !== null || Date.now() - t0 > 60_000) { clearInterval(poll); no(new Error(`The server didn't start:\n${out.slice(-2000)}`)); }
    }, 300);
  });
  console.log(`Crawling https://localhost:${PORT}`);
  execFileSync(process.execPath, [path.join(root, "scripts", "page-check", "crawl.mjs")], { env: { ...base, CHECK_URL: `https://localhost:${PORT}` }, stdio: "inherit" });
  const errors = fs.readFileSync(log, "utf8").split("\n").filter((l) => /\b(Error|TypeError|ReferenceError)\b/.test(l));
  if (errors.length) throw new Error(`The server logged errors:\n${errors.slice(0, 20).join("\n")}`);
  console.log("Page check passed.");
} catch (e) {
  failed = true;
  console.error(`Page check FAILED${e instanceof Error && !/Command failed/.test(e.message) ? `: ${e.message}` : ""}`);
} finally {
  if (server) server.kill();
  await new Promise((r) => setTimeout(r, 1000));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { console.error(`Couldn't remove ${tmp}; remove it by hand.`); }
}
process.exit(failed ? 1 : 0);
