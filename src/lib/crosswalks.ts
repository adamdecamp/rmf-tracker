import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { profile, profileReqs } from "./profiles";
import { readTable } from "./table-core";
import { parseCrosswalk, type XwRelation } from "./crosswalk-user-core";
export * from "./crosswalk-user-core";

const MANAGE = (u: User) => { if (!u.is_admin) throw new Error("Only an administrator imports or removes crosswalks."); };

export type Crosswalk = { id: number; title: string; from_profile_id: number; to_profile_id: number; from_name: string; to_name: string; source: string; license_note: string; file_name: string; file_sha256: string; imported_at: string; importer: string | null; pairs: number };

export const crosswalks = () => all<Crosswalk>(`SELECT x.*, pf.title || ' ' || pf.edition from_name, pt.title || ' ' || pt.edition to_name, u.display_name importer, (SELECT COUNT(*) FROM crosswalk_pairs c WHERE c.set_id = x.id) pairs
  FROM crosswalk_sets x JOIN profiles pf ON pf.id = x.from_profile_id JOIN profiles pt ON pt.id = x.to_profile_id LEFT JOIN users u ON u.id = x.imported_by ORDER BY x.title`);

/** Import a crosswalk between two loaded editions from a CSV or Excel sheet. All rows or none. */
export function importCrosswalk(u: User, x: { title: string; from_profile_id: number; to_profile_id: number; source: string; license_note: string }, file: { name: string; data: Buffer }, checkOnly: boolean) {
  MANAGE(u);
  const a = profile(x.from_profile_id), b = profile(x.to_profile_id);
  if (!a || !b) throw new Error("Choose two loaded profile editions.");
  if (a.id === b.id) throw new Error("A crosswalk is between two different profile editions.");
  if (!x.title.trim()) throw new Error("Name the crosswalk.");
  if (!x.source.trim()) throw new Error("Say where the crosswalk comes from (who wrote it, or the publication it is from), so reviewers can weigh it.");
  const refs = (pid: number) => new Set(profileReqs(pid).filter((r) => r.kind !== "Domain").map((r) => r.ref));
  const { rows } = readTable(file.name, file.data, () => true);
  const { pairs, errors } = parseCrosswalk(rows, refs(a.id), refs(b.id), { from: `${a.title} ${a.edition}`, to: `${b.title} ${b.edition}` });
  if (errors.length) throw new Error(`Nothing was imported. ${errors.length} problem(s): ${errors.slice(0, 6).join(" ")}${errors.length > 6 ? " …" : ""}`);
  if (!pairs.length) throw new Error("The file has no pairs.");
  if (checkOnly) return `Check only: ${pairs.length} pair(s) would be imported between ${a.title} ${a.edition} and ${b.title} ${b.edition}.`;
  const sha = crypto.createHash("sha256").update(file.data).digest("hex");
  const id = tx(() => {
    const sid = Number(run("INSERT INTO crosswalk_sets(title, from_profile_id, to_profile_id, source, license_note, file_name, file_sha256, imported_by) VALUES (?,?,?,?,?,?,?,?)",
      x.title.trim().slice(0, 200), a.id, b.id, x.source.trim().slice(0, 500), x.license_note.trim().slice(0, 1000), file.name.slice(0, 200), sha, u.id).lastInsertRowid);
    for (const p of pairs) run("INSERT INTO crosswalk_pairs(set_id, from_ref, to_ref, relation) VALUES (?,?,?,?)", sid, p.from_ref, p.to_ref, p.relation);
    return sid;
  });
  audit(u, "Imported crosswalk", { entity: "crosswalk", id, details: { from: `${a.family} ${a.edition}`, to: `${b.family} ${b.edition}`, pairs: pairs.length, sha256: sha } });
  return `Imported ${pairs.length} pair(s) between ${a.title} ${a.edition} and ${b.title} ${b.edition}.`;
}

export function deleteCrosswalk(u: User, id: number) {
  MANAGE(u);
  const x = get<{ title: string }>("SELECT title FROM crosswalk_sets WHERE id = ?", id);
  if (!x) throw new Error("Crosswalk not found.");
  run("DELETE FROM crosswalk_sets WHERE id = ?", id);
  audit(u, "Removed crosswalk", { entity: "crosswalk", id, details: x });
}

/** For one profile edition: every crosswalk it is on, as pairs seen from its side. */
export function pairsFor(profileId: number) {
  const sets = all<{ id: number; title: string; from_profile_id: number; to_profile_id: number }>("SELECT id, title, from_profile_id, to_profile_id FROM crosswalk_sets WHERE from_profile_id = ? OR to_profile_id = ?", profileId, profileId);
  return sets.map((s) => {
    const mineIsFrom = s.from_profile_id === profileId, other = mineIsFrom ? s.to_profile_id : s.from_profile_id;
    const pairs = all<{ from_ref: string; to_ref: string; relation: XwRelation }>("SELECT from_ref, to_ref, relation FROM crosswalk_pairs WHERE set_id = ?", s.id)
      .map((p) => ({ mine: mineIsFrom ? p.from_ref : p.to_ref, theirs: mineIsFrom ? p.to_ref : p.from_ref,
        // A subset seen from the other side is a superset.
        relation: (mineIsFrom ? p.relation : p.relation === "Subset of" ? "Superset of" : p.relation === "Superset of" ? "Subset of" : p.relation) as XwRelation }));
    return { id: s.id, title: s.title, other, pairs };
  });
}
