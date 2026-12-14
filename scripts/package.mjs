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
copy(path.join(root, "data", "attack"), path.join(out, "data", "attack"));
copy(path.join(root, "data", "threats"), path.join(out, "data", "threats"));
copy(path.join(root, "data", "cci"), path.join(out, "data", "cci"));
copy(path.join(root, "data", "frameworks"), path.join(out, "data", "frameworks"));
copy(path.join(root, "data", "profiles"), path.join(out, "data", "profiles"));
// The manual, which the app shows under Help.
fs.copyFileSync(path.join(root, "README.md"), path.join(out, "README.md"));
copy(path.join(root, "docs"), path.join(out, "docs"));
fs.rmSync(path.join(out, "data", "runtime"), { recursive: true, force: true });
// Source, dev scripts (including the test-account seeder) and tooling config are not needed to run.
for (const p of ["dist", "AGENTS.md", "pnpm-workspace.yaml", "tests", "src", "scripts", "public/__devtest", "tsconfig.json", "tsconfig.tsbuildinfo", "next.config.ts", "pnpm-lock.yaml", ".env", ".env.local"]) fs.rmSync(path.join(out, p), { recursive: true, force: true });

fs.copyFileSync(path.join(root, "scripts", "tls-front.mjs"), path.join(out, "tls-front.mjs"));
// tls-front.mjs runs plain HTTP unless RMF_TLS_CERT/RMF_TLS_KEY (or RMF_TLS_PFX) are set; then HTTPS with CAC/PIV.
fs.writeFileSync(path.join(out, "start.cmd"), '@echo off\r\ncd /d "%~dp0"\r\nnode tls-front.mjs\r\n');
fs.writeFileSync(path.join(out, "start.sh"), `#!/bin/sh
cd "$(dirname "$0")"
exec node tls-front.mjs
`, { mode: 0o755 });

// Checksums so the bundle can be verified after transfer across a cross-domain solution.
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } };
walk(out);
const sums = files.filter((f) => !f.endsWith("SHA256SUMS.txt")).map((f) => `${crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")}  ${path.relative(out, f).split(path.sep).join("/")}`);
fs.writeFileSync(path.join(out, "SHA256SUMS.txt"), sums.join("\n") + "\n");
console.log(`Bundle ready: ${out} (${files.length} files)`);
