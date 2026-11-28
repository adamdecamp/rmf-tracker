import "server-only";
import { all, get } from "./db";
import { verifyChain, type ChainRow, type ChainResult } from "./audit-chain-core";
export * from "./audit-chain-core";

export type ChainStart = { at: string; sealed_existing: number; first_id: number | null };

const COLS = "id, at, user_id, username, system_id, action, entity, entity_id, details, prev_hash, hash";

export function chainRows(): ChainRow[] {
  return all<ChainRow>(`SELECT ${COLS} FROM audit_log ORDER BY id`);
}
export function chainStart(): ChainStart | null {
  const v = get<{ value: string }>("SELECT value FROM settings WHERE key = 'audit_chain_start'")?.value;
  try { return v ? (JSON.parse(v) as ChainStart) : null; } catch { return null; }
}
export function verifyAuditChain(): ChainResult & { total: number } {
  const rows = chainRows();
  return { ...verifyChain(rows), total: rows.length };
}
export function chainHead() {
  return get<{ id: number; hash: string }>("SELECT id, hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1") ?? null;
}
