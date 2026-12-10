import "server-only";
import { isDate } from "./accred-core";
import { all, get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { readTable, hasColumns } from "./table-core";
import { isoDate } from "./inventory-core";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { registrationPicture } from "./registration";
import { isDod } from "./registration-core";
import { cryptoItems, isValidated } from "./crypto";
import { checkIaProduct, iaSummary, iaControlResult, iaFromRows, IA_ROLES, NIAP_STATUSES, type IaProduct, type IaCheck } from "./niap-core";
export * from "./niap-core";

export type IaRow = IaProduct & { name: string; kind: string; vendor: string; version: string; model: string; updated_by_name: string | null; updated_at: string | null };

/** A system's IA and IA-enabled products, with the inventory component each one is. */
export const iaProducts = (systemId: number) => systemRows<IaRow>("iaProducts", systemId, "p.system_id", (where, by) =>
  `SELECT p.*, c.name, c.kind, c.vendor, c.version, c.model, u.display_name AS updated_by_name FROM ia_products p JOIN components c ON c.id = p.component_id
   LEFT JOIN users u ON u.id = p.updated_by WHERE ${where} ORDER BY ${by}c.name`);

/**
 * The products and where each stands. NIAP evaluation is required on national security systems (CNSSP 11) and DoD
 * systems (DoDI 8500.01), and recommended elsewhere. A product with no protection profile is checked against the
 * cryptography the cryptographic inventory records for its component.
 */
/** `reg`: the system's registration when the caller already has it (ConMon's posture), so it isn't read twice. */
export function iaPicture(systemId: number, today = new Date().toISOString().slice(0, 10), reg = registrationPicture(systemId).reg) {
  const list = iaProducts(systemId);
  const nss = !!reg.nss, dod = isDod(reg);
  // The cryptography is read only when there are IA products to check against it: ConMon runs this for every system.
  const crypto = list.length ? cryptoItems(systemId).filter((c) => c.status === "In use" && c.component_id) : [];
  const cryptoOk = (cid: number) => {
    const xs = crypto.filter((c) => c.component_id === cid);
    return xs.length ? xs.every((c) => (isValidated(c.validation) && c.cert_status !== "Revoked") || c.validation === "NSA-approved") : null;
  };
  const check = new Map<number, IaCheck>(list.map((p) => [p.component_id, checkIaProduct(p, today, cryptoOk(p.component_id))]));
  const checks = [...check.values()];
  return { list, check, nss, dod, required: nss || dod, summary: iaSummary(checks), result: iaControlResult(checks), today };
}

const assertEdit = (u: User, systemId: number) => {
  if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to record IA products.");
};

export function saveIaProduct(u: User, systemId: number, x: IaProduct) {
  assertEdit(u, systemId);
  const comp = get<{ id: number; name: string }>("SELECT id, name FROM components WHERE id = ? AND system_id = ?", x.component_id, systemId);
  if (!comp) throw new Error("Choose a component from this system's inventory.");
  if (!(IA_ROLES as readonly string[]).includes(x.role)) throw new Error("Choose whether it is an IA product or an IA-enabled product.");
  if (x.niap && !(NIAP_STATUSES as readonly string[]).includes(x.niap)) throw new Error("Choose its NIAP status.");
  if (x.maintenance_date && !isDate(x.maintenance_date)) throw new Error("The assurance maintenance date isn't a date.");
  if (x.waiver_expires && !isDate(x.waiver_expires)) throw new Error("The waiver expiry isn't a date.");
  const existed = !!get("SELECT 1 FROM ia_products WHERE component_id = ?", x.component_id);
  run(`INSERT INTO ia_products(component_id, system_id, role, technology, niap, pcl_id, pp, maintenance_date, waiver, waiver_expires, notes, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
       ON CONFLICT(component_id) DO UPDATE SET role = excluded.role, technology = excluded.technology, niap = excluded.niap, pcl_id = excluded.pcl_id, pp = excluded.pp,
         maintenance_date = excluded.maintenance_date, waiver = excluded.waiver, waiver_expires = excluded.waiver_expires, notes = excluded.notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    x.component_id, systemId, x.role, x.technology.trim().slice(0, 200), x.niap, x.pcl_id.trim().slice(0, 100), x.pp.trim().slice(0, 300), x.maintenance_date || null,
    x.waiver.trim().slice(0, 1000), x.waiver_expires || null, x.notes.trim().slice(0, 4000), u.id);
  audit(u, existed ? "Updated IA product" : "Recorded IA product", { system: systemId, entity: "ia_product", id: x.component_id, details: { component: comp.name, niap: x.niap || "not recorded" } });
  return comp.name;
}

/** Import IA products from a spreadsheet: new components are added, listed ones are updated from the file. */
export function importIaProducts(u: User, systemId: number, file: { name: string; data: Buffer }) {
  assertEdit(u, systemId);
  const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ? AND kind IN ('Hardware', 'Software')", systemId);
  const { items, errors, present } = iaFromRows(readTable(file.name, file.data, hasColumns(/component|product|^name$|^asset$/i)).rows, comps, isoDate);
  if (!items.length) throw new Error(errors[0] ?? "No products found.");
  let added = 0, updated = 0;
  tx(() => {
    for (const x0 of items) {
      // A listed product keeps what the file has no column for.
      const cur = get<IaProduct>("SELECT * FROM ia_products WHERE component_id = ?", x0.component_id);
      const keep = (["role", "technology", "niap", "pcl_id", "pp", "maintenance_date", "waiver", "waiver_expires", "notes"] as const).filter((k) => !present.includes(k));
      const x: IaProduct = cur ? { ...x0, ...Object.fromEntries(keep.map((k) => [k, cur[k]])) } : x0;
      if (cur) updated++; else added++;
      run(`INSERT INTO ia_products(component_id, system_id, role, technology, niap, pcl_id, pp, maintenance_date, waiver, waiver_expires, notes, updated_by, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
           ON CONFLICT(component_id) DO UPDATE SET role = excluded.role, technology = excluded.technology, niap = excluded.niap, pcl_id = excluded.pcl_id, pp = excluded.pp,
             maintenance_date = excluded.maintenance_date, waiver = excluded.waiver, waiver_expires = excluded.waiver_expires, notes = excluded.notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        x.component_id, systemId, x.role, x.technology, x.niap, x.pcl_id, x.pp, x.maintenance_date, x.waiver, x.waiver_expires, x.notes, u.id);
    }
  });
  audit(u, "Imported IA products", { system: systemId, entity: "ia_product", details: { file: file.name, added, updated, errors: errors.slice(0, 20) } });
  return { added, updated, errors };
}

export function removeIaProduct(u: User, systemId: number, componentId: number) {
  assertEdit(u, systemId);
  const r = get<{ name: string }>("SELECT c.name FROM ia_products p JOIN components c ON c.id = p.component_id WHERE p.component_id = ? AND p.system_id = ?", componentId, systemId);
  if (!r) throw new Error("That product isn't listed.");
  run("DELETE FROM ia_products WHERE component_id = ? AND system_id = ?", componentId, systemId);
  audit(u, "Removed IA product", { system: systemId, entity: "ia_product", id: componentId, details: { component: r.name } });
  return r.name;
}
