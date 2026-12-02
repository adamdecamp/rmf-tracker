// Two-installation check: a headquarters RAMP and the RAMP of an organization below it, each a production server with
// its own data directory behind TLS (a throwaway localhost certificate), pulling from each other through the real API.
//
//   pnpm build                  (once, or after changes)
//   pnpm check:two-installs     (HQ_PORT and SUB_PORT pick the ports, 3200 and 3300 by default)
//
// Covers: signed targets, directives and reports (each side refuses the other's key until it trusts it, then requires signatures),
// targets and passed-on directives pulled down, a repeat pull unchanged, a directive amended and one closed at
// headquarters reaching below, the posture report pulled up with directives on no system shown as such, and headquarters
// seeing the pulls, and the directives carried across as a signed file (air-gapped). Everything runs in a temporary directory that is removed afterwards; nothing touches data/runtime.
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeTestPki } from "../../tests/pki/make-test-pki.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
process.chdir(root);
if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) { console.error("No production build: run `pnpm build` first."); process.exit(2); }
const HQ_PORT = Number(process.env.HQ_PORT || 3200), SUB_PORT = Number(process.env.SUB_PORT || 3300);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ramp-two-installs-"));
const pki = makeTestPki(path.join(tmp, "pki"));
const base = { ...process.env, RMF_APP_ROOT: root, RMF_DISABLE_SCHEDULER: "1", E2E_DIR: tmp, HQ_PORT: String(HQ_PORT), SUB_PORT: String(SUB_PORT), NODE_EXTRA_CA_CERTS: path.join(pki, "bundle.pem") };
for (const k of Object.keys(base)) if (k.startsWith("RMF_INTEG_")) delete base[k];
const dataDir = (who) => path.join(tmp, who);
// Each installation signs what it serves with its own key (ECDSA P-384, as recommended), read from a file as in production.
const keyFile = (who) => path.join(tmp, `${who}-signing.key`);
for (const who of ["hq", "sub"]) fs.writeFileSync(keyFile(who), generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }));
const servers = [];

function step(who, name) {
  execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", pathToFileURL(path.join(root, "scripts", "two-installs", "load.mjs")).href, path.join(root, "scripts", "two-installs", "driver.ts"), name],
    { env: { ...base, RMF_DATA_DIR: dataDir(who), RMF_POSTURE_SIGNING_KEY: keyFile(who) }, stdio: "inherit" });
}

function serve(who, port) {
  const log = fs.openSync(path.join(tmp, `${who}.log`), "w");
  const child = spawn(process.execPath, [path.join(root, "scripts", "tls-front.mjs")], {
    env: { ...base, PORT: String(port), RMF_DATA_DIR: dataDir(who), RMF_POSTURE_SIGNING_KEY: keyFile(who), RMF_TLS_CERT: path.join(pki, "server.pem"), RMF_TLS_KEY: path.join(pki, "server.key") }, stdio: ["ignore", log, log] });
  servers.push(child);
  return new Promise((ok, no) => {
    const t0 = Date.now();
    const poll = setInterval(() => {
      const out = fs.readFileSync(path.join(tmp, `${who}.log`), "utf8");
      // Both the app and the TLS front in front of it must be up; a port already in use fails at once.
      if (/Ready in/.test(out) && /RAMP \(TLS/.test(out)) { clearInterval(poll); ok(); }
      else if (/EADDRINUSE/.test(out) || child.exitCode !== null || Date.now() - t0 > 60_000) { clearInterval(poll); no(new Error(`The ${who} server didn't start:\n${out.slice(-2000)}`)); }
    }, 300);
  });
}

let failed = false;
try {
  console.log(`Two installations in ${tmp}`);
  step("hq", "setup-hq");
  step("sub", "setup-sub");
  await Promise.all([serve("hq", HQ_PORT), serve("sub", SUB_PORT)]);
  console.log(`Headquarters on https://localhost:${HQ_PORT}, organization below on https://localhost:${SUB_PORT}`);
  step("sub", "sub-pull-1");
  step("sub", "sub-pull-2");
  step("hq", "hq-pull-1");
  step("hq", "hq-change");
  step("sub", "sub-pull-3");
  step("hq", "hq-pull-2");
  step("sub", "sub-signed");
  step("hq", "hq-file");
  step("sub", "sub-file");
  step("hq", "hq-signed");
  console.log("Two-installation check passed.");
} catch (e) {
  failed = true;
  console.error(`Two-installation check FAILED: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  for (const who of ["hq", "sub"]) { const f = path.join(tmp, `${who}.log`); if (fs.existsSync(f)) console.error(`--- ${who} server log (end) ---\n${fs.readFileSync(f, "utf8").slice(-1500)}`); }
} finally {
  for (const s of servers) s.kill();
  await new Promise((r) => setTimeout(r, 1000));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { console.error(`Couldn't remove ${tmp}; remove it by hand.`); }
}
process.exit(failed ? 1 : 0);
