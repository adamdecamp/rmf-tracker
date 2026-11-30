import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { parseStixBundle, isNewer, type TiObject } from "./stix-core";
export * from "./stix-core";

export type TiRow = Omit<TiObject, "cves" | "attack_ids" | "labels"> & { id: number; cves: string; attack_ids: string; labels: string; source_file: string; imported_at: string };

export const tiObjects = (type: string) => all<TiRow>(`SELECT * FROM ti_objects ${type ? "WHERE type = ?" : ""} ORDER BY COALESCE(modified, imported_at) DESC LIMIT 1000`, ...(type ? [type] : []));
export const tiCounts = () => all<{ type: string; n: number }>("SELECT type, COUNT(*) n FROM ti_objects GROUP BY type ORDER BY type");

/** Intelligence that names any of these CVEs: context for a finding, shown with its source and dates. */
export function tiForCves(cves: string[]) {
  if (!cves.length) return [];
  return all<TiRow>(`SELECT DISTINCT t.* FROM ti_objects t, json_each(t.cves) c WHERE c.value IN (${cves.map(() => "?").join(",")}) ORDER BY COALESCE(t.modified, t.imported_at) DESC LIMIT 20`, ...cves.map((c) => c.toUpperCase()));
}

/** Import a STIX 2.1 bundle (administrators). A newer version of an object replaces the stored one; older ones are ignored. */
export function importBundle(u: User, file: { name: string; data: Buffer }) {
  if (!u.is_admin) throw new Error("Only an administrator imports threat intelligence.");
  let doc: unknown;
  try { doc = JSON.parse(file.data.toString("utf8").replace(/^\uFEFF/, "")); } catch { throw new Error("The file is not valid JSON."); }
  const r = parseStixBundle(doc);
  if (!r.objects.length) throw new Error(`Nothing was imported. ${r.errors.slice(0, 5).join(" ")}`);
  const sha = crypto.createHash("sha256").update(file.data).digest("hex");
  let added = 0, updated = 0, older = 0;
  tx(() => { for (const o of r.objects) {
    const cur = get<{ modified: string | null }>("SELECT modified FROM ti_objects WHERE stix_id = ?", o.stix_id);
    const vals = [o.type, o.spec_version, o.name, o.description, o.created, o.modified, o.valid_from, o.valid_until, JSON.stringify(o.cves), JSON.stringify(o.attack_ids), o.pattern, o.pattern_type, o.confidence, JSON.stringify(o.labels), o.marking, file.name.slice(0, 200), r.bundleId, sha, u.id];
    if (!cur) { run(`INSERT INTO ti_objects(type, spec_version, name, description, created, modified, valid_from, valid_until, cves, attack_ids, pattern, pattern_type, confidence, labels, marking, source_file, bundle_id, file_sha256, imported_by, stix_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...vals, o.stix_id); added++; }
    else if (isNewer(o.modified, cur.modified)) { run(`UPDATE ti_objects SET type = ?, spec_version = ?, name = ?, description = ?, created = ?, modified = ?, valid_from = ?, valid_until = ?, cves = ?, attack_ids = ?, pattern = ?, pattern_type = ?, confidence = ?, labels = ?, marking = ?, source_file = ?, bundle_id = ?, file_sha256 = ?, imported_by = ?, imported_at = datetime('now') WHERE stix_id = ?`, ...vals, o.stix_id); updated++; }
    else older++;
  } });
  const skipped = Object.entries(r.skipped).map(([k, n]) => `${n} ${k}`).join(", ");
  audit(u, "Imported STIX bundle", { entity: "ti_bundle", id: r.bundleId || undefined, details: { file: file.name.slice(0, 200), sha256: sha, added, updated, older, skipped: r.skipped, problems: r.errors.length } });
  return `Imported STIX 2.1 bundle: ${added} object(s) added, ${updated} updated to a newer version${older ? `, ${older} not newer than what is stored` : ""}.${skipped ? ` Not read: ${skipped}.` : ""}${r.errors.length ? ` ${r.errors.length} problem(s): ${r.errors.slice(0, 3).join(" ")}` : ""}`;
}
