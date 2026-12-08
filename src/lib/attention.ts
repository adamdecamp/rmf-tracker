import "server-only";
import { visibleSystemIds, type User } from "./auth";
import { all } from "./db";
import type { ModuleId } from "./modules-core";
import { enabledModules } from "./modules";
import { pentestsAcross, pentestMatches } from "./pentest";
import { contingencyAcross, cpMatches } from "./contingency";
import { scanAttention, scanNeedsAttention } from "./scan";
import { stigAcross, stigMatches } from "./stig";
import { ppsmAcross, ppsmMatches } from "./ppsm";
import { inventoryAcross, inventoryMatches } from "./inventory";
import { scrmAcross, scrmMatches } from "./scrm";
import { cryptoAcross, cryptoMatches } from "./crypto";
import { privacyAcross, privacyMatches } from "./privacy";

/** An org-wide module page: how many of the user's live systems its "Need attention" filter shows, of how many. */
export type ModuleAttention = { module: ModuleId; label: string; path: string; n: number; of: number };

/** Each page in sidebar order, with the count its default filter would show. Read only for modules that are on. */
const PAGES: { module: ModuleId; label: string; path: string; count: (u: User) => { n: number; of: number } }[] = [
  { module: "pentest", label: "Penetration tests", path: "/pentest", count: (u) => tally(pentestsAcross(u), (s) => pentestMatches(s, "attention")) },
  { module: "contingency", label: "Contingency plans", path: "/contingency", count: (u) => tally(contingencyAcross(u), (s) => cpMatches(s, "attention")) },
  // From scanAttention, not scanAcross: the full summaries read every finding, too slow for each dashboard visit.
  { module: "scans", label: "Vulnerability scans", path: "/scans", count: (u) => { const of = scanAttention(); return tally(liveVisible(u).map((id) => ({ sum: of(id) })), scanNeedsAttention); } },
  { module: "stigs", label: "STIG checklists", path: "/stigs", count: (u) => tally(stigAcross(u), (s) => stigMatches(s, "attention")) },
  { module: "ppsm", label: "Ports and protocols (PPSM)", path: "/ppsm", count: (u) => tally(ppsmAcross(u), (s) => ppsmMatches(s, "attention")) },
  { module: "inventory", label: "Inventory", path: "/inventory", count: (u) => tally(inventoryAcross(u), (s) => inventoryMatches(s, "attention")) },
  { module: "supply", label: "Supply chain", path: "/supply-chain", count: (u) => tally(scrmAcross(u), (s) => scrmMatches(s, "attention")) },
  { module: "crypto", label: "Cryptography", path: "/crypto", count: (u) => tally(cryptoAcross(u), (s) => cryptoMatches(s, "attention")) },
  { module: "privacy", label: "Privacy (PTA and PIA)", path: "/privacy", count: (u) => tally(privacyAcross(u), (s) => privacyMatches(s, "attention")) },
];

/** The live systems the user can see, as the across helpers list them. */
const liveVisible = (u: User) => { const ids = visibleSystemIds(u); return all<{ id: number }>("SELECT id FROM systems WHERE disposed_at IS NULL").map((s) => s.id).filter((id) => ids === "all" || ids.includes(id)); };

const tally = <S,>(rows: { sum: S }[], attention: (s: S) => boolean) => ({ n: rows.filter((x) => attention(x.sum)).length, of: rows.length });

/** For each module that is on, how many of the user's live systems its org-wide page lists as needing attention. */
export function moduleAttention(u: User, on: Set<ModuleId> = enabledModules()): ModuleAttention[] {
  return PAGES.filter((p) => on.has(p.module)).map(({ module, label, path, count }) => ({ module, label, path, ...count(u) }));
}
