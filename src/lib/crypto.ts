import "server-only";
import { all, run, tx } from "./db";
import { audit, type User } from "./auth";
import { readTable, hasColumns } from "./table-core";
import { isoDate } from "./inventory-core";
import { cryptoFromRows } from "./crypto-core";
import { registrationPicture } from "./registration";
import { checkCrypto, cryptoSummary, cryptoControlResult, type CryptoItem, type CryptoCheck } from "./crypto-core";
export * from "./crypto-core";

export type CryptoRow = CryptoItem & { component_name: string | null; updated_by_name: string | null; updated_at: string | null };

/** A system's cryptographic uses, retired ones last, with the inventory component each runs on. */
export const cryptoItems = (systemId: number) => all<CryptoRow>(
  `SELECT c.*, k.name AS component_name, u.display_name AS updated_by_name FROM crypto_items c LEFT JOIN components k ON k.id = c.component_id AND k.system_id = c.system_id
   LEFT JOIN users u ON u.id = c.updated_by WHERE c.system_id = ? ORDER BY c.status = 'Retired', c.name`, systemId);

const FIELDS = ["component_id", "name", "use", "protects_cui", "algorithms", "module", "vendor", "validation", "cmvp_cert", "cert_status", "sunset_date", "quantum", "pq_plan", "pq_target", "status", "notes"] as const;

/**
 * Import cryptographic uses from a spreadsheet (the inventory's own CSV, or the same columns). Names already listed are
 * skipped, so importing again is safe. The caller checks the person's role on the system.
 */
export function importCrypto(u: User, systemId: number, file: { name: string; data: Buffer }, via?: string) {
  const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ?", systemId);
  const { items, errors, notes } = cryptoFromRows(readTable(file.name, file.data, hasColumns(/^name$|^where/i)).rows, comps, isoDate);
  if (!items.length) throw new Error(errors[0] ?? "No cryptographic uses found.");
  let added = 0, skipped = 0;
  tx(() => {
    const have = new Set(all<{ name: string }>("SELECT name FROM crypto_items WHERE system_id = ?", systemId).map((r) => r.name.toLowerCase()));
    for (const c of items) {
      if (have.has(c.name.toLowerCase())) { skipped++; continue; }
      have.add(c.name.toLowerCase());
      run(`INSERT INTO crypto_items(system_id, ${FIELDS.join(", ")}, updated_by, updated_at) VALUES (?, ${FIELDS.map(() => "?").join(",")}, ?, datetime('now'))`, systemId, ...FIELDS.map((k) => c[k]), u.id);
      added++;
    }
  });
  audit(u, "Imported cryptographic inventory", { system: systemId, entity: "crypto", details: { file: file.name, added, skipped, errors: errors.slice(0, 20), notes: notes.slice(0, 20), ...(via ? { via } : {}) } });
  return { added, skipped, errors, notes };
}

export function cryptoPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const list = cryptoItems(systemId);
  const nss = registrationPicture(systemId).reg.nss;
  const check = new Map<number, CryptoCheck>(list.map((c) => [c.id, checkCrypto(c, today, { nss })]));
  return { list, check, today, nss, summary: cryptoSummary(list, today, { nss }), result: cryptoControlResult(list, today) };
}
