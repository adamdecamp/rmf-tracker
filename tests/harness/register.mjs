// Loaded with --import before database-backed tests: a fresh, empty data directory per test process, and the
// resolution hooks that let the server modules load outside Next.js. Nothing here touches data/runtime.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramp-int-"));
process.env.RMF_DATA_DIR = dir;
process.env.RMF_DISABLE_SCHEDULER = "1";
process.on("exit", () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } });
register("./hooks.mjs", import.meta.url);
