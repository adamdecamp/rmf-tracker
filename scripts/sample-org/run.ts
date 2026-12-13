// pnpm sample [--dir <path>] [--fresh]: makes a sample organization in its own data directory (default data/sample) for
// trying RAMP out, and prints the sample accounts' passwords once. It never writes to data/runtime, and it refuses a
// directory that holds anything but a sample: --fresh replaces an earlier sample only. Start the app on it with
//   RMF_DATA_DIR=data/sample pnpm dev
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const at = args.indexOf("--dir");
const dir = path.resolve(at >= 0 && args[at + 1] ? args[at + 1] : path.join("data", "sample"));
const fresh = args.includes("--fresh");
/** The directory as the person would type it: relative when it is under the current one. */
const rel = path.relative(process.cwd(), dir).startsWith("..") ? dir : path.relative(process.cwd(), dir) || dir;
const fail = (msg: string) => { console.error(msg); process.exit(1); };

if (path.resolve(dir) === path.resolve("data", "runtime") || path.resolve(dir) === path.resolve(process.env.RMF_DATA_DIR ?? path.join("data", "runtime")))
  fail(`Refusing to use ${dir}: that is the app's own data directory. Give the sample a directory of its own (the default is data/sample).`);
const dbFile = path.join(dir, "rmf.db");
if (fs.existsSync(dbFile)) {
  // Open it read-only to see whether it is an earlier sample, without loading the app's modules (they would migrate it).
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(dbFile, { readOnly: true });
  let sample = false;
  try { sample = (db.prepare("SELECT value FROM settings WHERE key = 'sample_org'").get() as { value?: string } | undefined)?.value === "1"; } catch { sample = false; }
  db.close();
  if (!sample) fail(`Refusing to touch ${dir}: it holds a database that is not a sample organization.`);
  if (!fresh) fail(`${dir} already holds a sample organization. Start the app on it with RMF_DATA_DIR=${rel} pnpm dev, or run pnpm sample --fresh to make a new one (new passwords).`);
  fs.rmSync(dir, { recursive: true, force: true });
} else if (fs.existsSync(dir) && fs.readdirSync(dir).length) fail(`Refusing to use ${dir}: it is not empty.`);

fs.mkdirSync(dir, { recursive: true });
process.env.RMF_DATA_DIR = dir;
process.env.RMF_DISABLE_SCHEDULER = "1";
const { buildSampleOrg, SAMPLE_ORG_NAME } = await import(pathToFileURL(path.resolve("scripts/sample-org/build.ts")).href);
const accounts = buildSampleOrg() as { username: string; role: string; password: string }[];
console.log(`\n${SAMPLE_ORG_NAME} is ready in ${rel}. Everything in it is made up.\n`);
console.log("Start the app on it:\n  RMF_DATA_DIR=" + rel + " pnpm dev\n");
console.log("Sign in with any of these accounts. The passwords are shown only now; run pnpm sample --fresh for new ones.\n");
const w = Math.max(...accounts.map((a) => a.username.length));
for (const a of accounts) console.log(`  ${a.username.padEnd(w)}  ${a.password}  ${a.role}`);
console.log("");
