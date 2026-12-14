import "server-only";
// Loads the bundled D3FEND, ATLAS, CAPEC and CWE files (threat-catalogs-core.ts), cached until a file changes.
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import type { Atlas, Capec, Catalogs, Cwe, D3fend, Engage } from "./threat-catalogs-core";

const DIR = path.join(APP_ROOT, "data", "threats");
type G = typeof globalThis & { __threatCatalogs?: Map<string, { mtime: number; data: unknown }> };

function load<T>(name: string): T {
  const file = path.join(DIR, name);
  const mtime = fs.statSync(file).mtimeMs;
  const g = globalThis as G;
  const cache = (g.__threatCatalogs ??= new Map());
  const hit = cache.get(name);
  if (hit && hit.mtime === mtime) return hit.data as T;
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as T;
  cache.set(name, { mtime, data });
  return data;
}

export const d3fendData = () => load<D3fend>("d3fend.json");
export const atlasData = () => load<Atlas>("atlas.json");
export const capecData = () => load<Capec>("capec.json");
export const cweData = () => load<Cwe>("cwe.json");
export const engageData = () => load<Engage>("engage.json");
export const threatCatalogs = (): Catalogs => ({ d3fend: d3fendData(), atlas: atlasData(), capec: capecData(), cwe: cweData(), engage: engageData() });
