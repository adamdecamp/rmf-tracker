import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./db";
import { cmsIds, cmsGuidance, type CmsData, type CmsLevel } from "./cms-ars-core";

const FILE = path.join(APP_ROOT, "data", "cms", "cms-ars-5.2.json");
let cache: CmsData | undefined;

/** The bundled CMS ARS (read once). */
export function cmsData(): CmsData {
  return (cache ??= JSON.parse(fs.readFileSync(FILE, "utf8")) as CmsData);
}
export const cmsBaseline = (level: CmsLevel) => cmsIds(cmsData(), level);
export const cmsHva = () => cmsData().hva;
export const cmsFor = (baseline: string | null, id: string) => cmsGuidance(cmsData(), baseline, id);
