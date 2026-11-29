import "server-only";
import { all } from "./db";
import { registrationPicture } from "./registration";
import { checkCrypto, cryptoSummary, cryptoControlResult, type CryptoItem, type CryptoCheck } from "./crypto-core";
export * from "./crypto-core";

export type CryptoRow = CryptoItem & { component_name: string | null; updated_by_name: string | null; updated_at: string | null };

/** A system's cryptographic uses, retired ones last, with the inventory component each runs on. */
export const cryptoItems = (systemId: number) => all<CryptoRow>(
  `SELECT c.*, k.name AS component_name, u.display_name AS updated_by_name FROM crypto_items c LEFT JOIN components k ON k.id = c.component_id AND k.system_id = c.system_id
   LEFT JOIN users u ON u.id = c.updated_by WHERE c.system_id = ? ORDER BY c.status = 'Retired', c.name`, systemId);

export function cryptoPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const list = cryptoItems(systemId);
  const nss = registrationPicture(systemId).reg.nss;
  const check = new Map<number, CryptoCheck>(list.map((c) => [c.id, checkCrypto(c, today, { nss })]));
  return { list, check, today, nss, summary: cryptoSummary(list, today, { nss }), result: cryptoControlResult(list, today) };
}
