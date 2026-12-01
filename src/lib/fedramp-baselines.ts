import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import { fedrampIds, fedrampGuidance, type FedrampData, type FedrampLevel } from "./fedramp-baselines-core";

const FILE = path.join(APP_ROOT, "data", "fedramp", "fedramp-rev5-legacy-baselines.json");
let cache: FedrampData | undefined;

/** The bundled FedRAMP legacy baselines (read once). */
export function fedrampData(): FedrampData {
  return (cache ??= JSON.parse(fs.readFileSync(FILE, "utf8")) as FedrampData);
}
export const fedrampBaseline = (level: FedrampLevel) => fedrampIds(fedrampData(), level);
export const fedrampFor = (baseline: string | null, id: string) => fedrampGuidance(fedrampData(), baseline, id);
