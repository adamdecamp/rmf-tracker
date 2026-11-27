// Assembles a self-contained offline bundle in dist/rmf-tracker after `pnpm build`.
// Copy the folder to the target server (air-gapped or connected) and run start.cmd / start.sh.
// The target needs only Node.js >= 22.13; no package installs or network access.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) { console.error("Run `pnpm build` first."); process.exit(1); }
const out = path.join(root, "dist", "rmf-tracker");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true, filter: (src) => !src.includes(`${path.sep}data${path.sep}runtime`) });
copy(standalone, out);
copy(path.join(root, ".next", "static"), path.join(out, ".next", "static"));
copy(path.join(root, "data", "oscal"), path.join(out, "data", "oscal"));
copy(path.join(root, "data", "zt"), path.join(out, "data", "zt"));
fs.rmSync(path.join(out, "data", "runtime"), { recursive: true, force: true });
// Source, dev scripts (including the test-account seeder) and tooling config are not needed to run.
for (const p of ["tests", "src", "scripts", "public/__devtest", "tsconfig.json", "tsconfig.tsbuildinfo", "next.config.ts", "pnpm-lock.yaml", ".env", ".env.local"]) fs.rmSync(path.join(out, p), { recursive: true, force: true });

const env = "set NEXT_TELEMETRY_DISABLED=1\r\nif not defined PORT set PORT=3100\r\nif not defined HOSTNAME set HOSTNAME=0.0.0.0\r\n";
fs.writeFileSync(path.join(out, "start.cmd"), `@echo off\r\ncd /d "%~dp0"\r\n${env}set RMF_APP_ROOT=%~dp0\r\nnode --disable-warning=ExperimentalWarning server.js\r\n`);
fs.writeFileSync(path.join(out, "start.sh"), `#!/bin/sh\ncd "$(dirname "$0")"\nexport NEXT_TELEMETRY_DISABLED=1 PORT="\${PORT:-3100}" HOSTNAME="\${HOSTNAME:-0.0.0.0}" RMF_APP_ROOT="$(pwd)"\nexec node --disable-warning=ExperimentalWarning server.js\n`, { mode: 0o755 });

// Checksums so the bundle can be verified after transfer across a cross-domain solution.
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } };
walk(out);
const sums = files.filter((f) => !f.endsWith("SHA256SUMS.txt")).map((f) => `${crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")}  ${path.relative(out, f).split(path.sep).join("/")}`);
fs.writeFileSync(path.join(out, "SHA256SUMS.txt"), sums.join("\n") + "\n");
console.log(`Bundle ready: ${out} (${files.length} files)`);
