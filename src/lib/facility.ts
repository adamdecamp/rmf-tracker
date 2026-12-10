import "server-only";
import { all, get } from "./db";
import { systemRows } from "./org-batch";
import { visibleSystemIds, type User } from "./auth";
import { checkFacility, facilityProblems, type Facility, type FacilityCheck } from "./facility-core";
export * from "./facility-core";

export type FacilityRow = Facility & { id: number; system_id: number; created_at: string; owner_name: string | null; artifact_title?: string | null };

export const facilities = (systemId: number) => systemRows<FacilityRow>("facilities", systemId, "f.system_id", (where, by) =>
  `SELECT f.*, o.display_name AS owner_name, o.active AS owner_active, a.title AS artifact_title, a.superseded_at AS artifact_superseded FROM facilities f LEFT JOIN users o ON o.id = f.owner_id LEFT JOIN artifacts a ON a.id = f.artifact_id WHERE ${where} ORDER BY ${by}f.status = 'Retired', f.status = 'Planned', f.name COLLATE NOCASE`);
export const facility = (systemId: number, id: number) => get<FacilityRow>("SELECT f.*, NULL AS owner_name FROM facilities f WHERE f.system_id = ? AND f.id = ?", systemId, id);

export function facilityPicture(systemId: number) {
  const classification = get<{ classification: string }>("SELECT classification FROM registrations WHERE system_id = ?", systemId)?.classification ?? "";
  const day = new Date().toISOString().slice(0, 10);
  const rows = facilities(systemId).map((f) => ({ f, k: checkFacility(f, classification, day) as FacilityCheck }));
  return { classification, rows, problems: facilityProblems(classification, rows) };
}

/** Facilities in use on every active system the user can see, soonest review first, with each system's classification. */
export function facilitiesAcross(u: User) {
  const ids = visibleSystemIds(u), day = new Date().toISOString().slice(0, 10);
  const systems = all<{ id: number; name: string; acronym: string | null; classification: string | null }>(
    "SELECT s.id, s.name, s.acronym, g.classification FROM systems s LEFT JOIN registrations g ON g.system_id = s.id WHERE s.disposed_at IS NULL ORDER BY s.name").filter((s) => ids === "all" || ids.includes(s.id));
  return systems.flatMap((s) => facilities(s.id).filter((f) => f.status === "In use").map((f) => ({ s, f, k: checkFacility(f, s.classification ?? "", day) })))
    .sort((a, b) => (a.f.review_due ?? "9999").localeCompare(b.f.review_due ?? "9999") || a.s.name.localeCompare(b.s.name));
}

/** Classified systems the user can see with no facility in use: a problem the facility list itself can't show. */
export function classifiedWithoutFacility(u: User) {
  const ids = visibleSystemIds(u);
  return all<{ id: number; name: string; acronym: string | null; classification: string }>(
    `SELECT s.id, s.name, s.acronym, g.classification FROM systems s JOIN registrations g ON g.system_id = s.id
     WHERE s.disposed_at IS NULL AND g.classification IN ('Confidential', 'Secret', 'Top Secret')
       AND NOT EXISTS (SELECT 1 FROM facilities f WHERE f.system_id = s.id AND f.status = 'In use') ORDER BY s.name`).filter((s) => ids === "all" || ids.includes(s.id));
}

/** Facilities in use that the user owns and that need attention (a problem, or a review coming due), for My work. */
export function myFacilities(u: User) {
  const day = new Date().toISOString().slice(0, 10);
  return all<FacilityRow & { system: string; acronym: string | null; classification: string | null }>(
    `SELECT f.*, NULL AS owner_name, s.name AS system, s.acronym, g.classification FROM facilities f JOIN systems s ON s.id = f.system_id LEFT JOIN registrations g ON g.system_id = s.id
     WHERE f.owner_id = ? AND f.status = 'In use' AND s.disposed_at IS NULL ORDER BY f.review_due IS NULL, f.review_due`, u.id)
    .map((f) => ({ f, k: checkFacility(f, f.classification ?? "", day) }))
    .filter(({ k }) => k.tone !== "ok");
}
