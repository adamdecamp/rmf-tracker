import "server-only";
import fs from "node:fs";
import path from "node:path";
import { APP_ROOT, all, getSetting, run, setSetting, tx } from "./db";
import { infoTypePlan, type InfoTypeData, type InfoTypeRow } from "./info-types-core";

const FILE = path.join(APP_ROOT, "data", "sp800-60", "sp800-60v2r1-info-types.json");
let cache: InfoTypeData | undefined;
export const infoTypeData = (): InfoTypeData => (cache ??= JSON.parse(fs.readFileSync(FILE, "utf8")) as InfoTypeData);

/** Bring the built-in information types in line with the bundled SP 800-60 data, once per data version. */
export function syncInfoTypes() {
  const d = infoTypeData();
  if (getSetting("info_types_source") === d.source.sha256) return;
  const plan = infoTypePlan(d.types, all<InfoTypeRow>("SELECT id, code, name, category, conf, integ, avail, custom, retired FROM info_types"));
  tx(() => {
    for (const { id, t } of plan.update) run("UPDATE info_types SET category = ?, conf = ?, integ = ?, avail = ?, retired = 0, source = 'SP 800-60 Vol. 2 Rev. 1' WHERE id = ?", t.line, t.conf, t.integ, t.avail, id);
    for (const t of plan.insert) run("INSERT INTO info_types(code, name, category, conf, integ, avail, source) VALUES (?,?,?,?,?,?, 'SP 800-60 Vol. 2 Rev. 1')", t.code, t.name, t.line, t.conf, t.integ, t.avail);
    for (const id of plan.retire) run("UPDATE info_types SET retired = 1 WHERE id = ?", id);
    setSetting("info_types_source", d.source.sha256);
  });
  return plan;
}

/** SP 800-60's special factors for a type it defines (by code), or null. */
export const specialFactors = (code: string) => infoTypeData().types.find((t) => t.code === code)?.factors ?? null;
