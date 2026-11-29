import "server-only";
import { all, get } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { checkFacility, facilityProblems, type Facility, type FacilityCheck } from "./facility-core";
export * from "./facility-core";

export type FacilityRow = Facility & { id: number; system_id: number; created_at: string };

export const facilities = (systemId: number) => all<FacilityRow>(
  "SELECT * FROM facilities WHERE system_id = ? ORDER BY status = 'Retired', status = 'Planned', name COLLATE NOCASE", systemId);
export const facility = (systemId: number, id: number) => get<FacilityRow>("SELECT * FROM facilities WHERE system_id = ? AND id = ?", systemId, id);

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
