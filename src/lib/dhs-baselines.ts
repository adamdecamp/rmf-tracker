import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import { dhsIds, dhsGuidance, type DhsData, type DhsLevel } from "./dhs-baselines-core";

const FILE = path.join(APP_ROOT, "data", "dhs", "dhs-4300a-attachment-cc.json");
let cache: DhsData | undefined;

/** The bundled DHS 4300A Attachment CC baselines (read once). */
export function dhsData(): DhsData {
  return (cache ??= JSON.parse(fs.readFileSync(FILE, "utf8")) as DhsData);
}
export const dhsBaseline = (level: DhsLevel) => dhsIds(dhsData(), level);
export const dhsFor = (baseline: string | null, id: string) => dhsGuidance(dhsData(), baseline, id);
