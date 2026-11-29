import "server-only";
import { all, get } from "./db";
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
