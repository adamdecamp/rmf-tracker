import "server-only";
import { all, get, run } from "./db";
import { audit, assertRole, type User } from "./auth";

// POA&M ownership per system (docs/GRC-SYNC-DESIGN.md, decided 2026-11-30): RAMP by default, or a GRC tool named by the
// source of its OSCAL imports. When a tool owns the POA&M, the items imported from it are read-only here and its later
// imports are applied as the record of authority; items created in RAMP stay editable.

/** The tool that owns this system's POA&M, or null when RAMP does. */
export const poamOwner = (systemId: number) => get<{ poam_owner: string | null }>("SELECT poam_owner FROM systems WHERE id = ?", systemId)?.poam_owner ?? null;

/** Pure rule: an item is read-only when its system's POA&M owner is the tool it was imported from. */
export function lockReason(owner: string | null, extSource: string | null | undefined): string | null {
  return owner && extSource && owner === extSource ? `This item is owned by ${owner}: change it there and import the update.` : null;
}

export function poamLock(poamId: number): string | null {
  const r = get<{ poam_owner: string | null; ext_source: string | null }>("SELECT s.poam_owner, p.ext_source FROM poam_items p JOIN systems s ON s.id = p.system_id WHERE p.id = ?", poamId);
  return r ? lockReason(r.poam_owner, r.ext_source) : null;
}

/** Throws when the item is owned by a GRC tool. */
export function assertPoamEditable(poamId: number) {
  const why = poamLock(poamId);
  if (why) throw new Error(why);
}

/** Sources this system has imported POA&M items from: the tools that can be named as owner. */
export const poamSources = (systemId: number) => all<{ ext_source: string; n: number }>("SELECT ext_source, COUNT(*) n FROM poam_items WHERE system_id = ? AND ext_source IS NOT NULL GROUP BY ext_source ORDER BY ext_source", systemId);

/** Set the owner: "" for RAMP, or a tool this system has imported from. The system's ISSO or an admin decides. */
export function setPoamRecordOwner(u: User, systemId: number, owner: string) {
  assertRole(u, systemId, ["ISSO"], "choose who owns the POA&M");
  const v = owner.trim();
  if (v && !poamSources(systemId).some((s) => s.ext_source === v)) throw new Error("Choose RAMP, or a tool this system has imported POA&M items from.");
  const before = poamOwner(systemId);
  if ((before ?? "") === v) return;
  run("UPDATE systems SET poam_owner = ? WHERE id = ?", v || null, systemId);
  audit(u, "Set POA&M owner", { system: systemId, details: { from: before ?? "RAMP", to: v || "RAMP" } });
}
