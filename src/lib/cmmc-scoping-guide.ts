import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import type { Level } from "./cmmc-scope-core";
import type { ScopingGuide } from "./cmmc-scoping-guide-core";

const cache = new Map<number, ScopingGuide | null>();

/** DoD's CMMC Scoping Guide for a level, as bundled; null for a level without one (Level 3). */
export function scopingGuide(level: Level): ScopingGuide | null {
  if (!cache.has(level)) {
    const file = path.join(APP_ROOT, "data", "frameworks", `cmmc-scoping-l${level}.json`);
    cache.set(level, fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as ScopingGuide) : null);
  }
  return cache.get(level)!;
}
