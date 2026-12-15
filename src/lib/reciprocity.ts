import { isOneOf } from "./guards-core";
import "server-only";
import { isDate } from "./accred-core";
import { get, run } from "./db";
import { systemRows } from "./org-batch";
import { audit, type User } from "./auth";
import { RECIPROCITY_STATUSES, type Reciprocity } from "./reciprocity-core";

export type ReciprocityRow = Reciprocity & { system_id: number; updated_at: string };
export const reciprocityFor = (systemId: number) => systemRows<ReciprocityRow>("reciprocityFor", systemId, "system_id", (where, by) => `SELECT * FROM reciprocity WHERE ${where} ORDER BY ${by}status <> 'Accepted', status <> 'Requested', organization, id`);

const clip = (s: string, n: number) => s.trim().slice(0, n);
const date = (s: string) => (isDate(s) ? s : null);

export type ReciprocityInput = { organization: string; poc: string; status: string; requested_on: string; decided_on: string; expires_on: string; basis: string; conditions: string; notes: string };

/** Record or update an organization's reliance on this system's authorization. A decision needs its date. */
export function saveReciprocity(u: User, systemId: number, id: number | null, x: ReciprocityInput) {
  const v = {
    organization: clip(x.organization, 200), poc: clip(x.poc, 300), status: isOneOf(RECIPROCITY_STATUSES, x.status) ? x.status : "Requested",
    requested_on: date(x.requested_on), decided_on: date(x.decided_on), expires_on: date(x.expires_on), basis: clip(x.basis, 4000), conditions: clip(x.conditions, 4000), notes: clip(x.notes, 4000),
  };
  if (!v.organization) throw new Error("Name the organization.");
  if ((v.status === "Accepted" || v.status === "Declined") && !v.decided_on) throw new Error(`Give the date the organization ${v.status.toLowerCase()} the authorization.`);
  if (v.expires_on && v.decided_on && v.expires_on < v.decided_on) throw new Error("The acceptance ends before it was given.");
  if (id) {
    if (!get("SELECT 1 FROM reciprocity WHERE id = ? AND system_id = ?", id, systemId)) throw new Error("Record not found.");
    run(`UPDATE reciprocity SET organization = ?, poc = ?, status = ?, requested_on = ?, decided_on = ?, expires_on = ?, basis = ?, conditions = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
      v.organization, v.poc, v.status, v.requested_on, v.decided_on, v.expires_on, v.basis, v.conditions, v.notes, id);
  } else {
    id = Number(run(`INSERT INTO reciprocity(system_id, organization, poc, status, requested_on, decided_on, expires_on, basis, conditions, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      systemId, v.organization, v.poc, v.status, v.requested_on, v.decided_on, v.expires_on, v.basis, v.conditions, v.notes, u.id).lastInsertRowid);
  }
  audit(u, "Recorded reciprocity", { system: systemId, entity: "reciprocity", id, details: { organization: v.organization, status: v.status, decided_on: v.decided_on, expires_on: v.expires_on } });
  return id;
}
