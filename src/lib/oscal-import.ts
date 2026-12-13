import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { bareId, withRev } from "./rev";
import { parseSsp, sspPlan, type ParsedSsp, type LocalRow } from "./oscal-import-core";
export * from "./oscal-import-core";

export type StoredSsp = { id: number; filename: string; sha256: string; data: ParsedSsp };

export function readSspUpload(systemId: number, u: User, name: string, data: Buffer) {
  let json: unknown;
  try { json = JSON.parse(data.toString("utf8").replace(/^﻿/, "")); } catch { throw new Error("The file is not JSON. Export the SSP from the other tool as OSCAL JSON."); }
  const parsed = parseSsp(json);
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, "oscal-ssp", name.slice(0, 200), sha, JSON.stringify(parsed)).lastInsertRowid);
  audit(u, "Uploaded OSCAL SSP for import", { system: systemId, details: { file: name, sha256: sha, controls: parsed.controls.length } });
  return id;
}

export function storedSsp(systemId: number, id: number, userId: number): StoredSsp | null {
  const r = get<{ id: number; filename: string; sha256: string; data: string }>("SELECT id, filename, sha256, data FROM emass_file_imports WHERE id = ? AND system_id = ? AND user_id = ? AND kind = 'oscal-ssp' AND created_at >= datetime('now', '-1 day')", id, systemId, userId);
  return r ? { ...r, data: JSON.parse(r.data) } : null;
}

function context(systemId: number) {
  const s = getSystem(systemId)!;
  const local = all<LocalRow>("SELECT control_id, included, impl_status, impl_statement, responsible_role, control_type, inherited_from, param_values FROM system_controls WHERE system_id = ?", systemId).map((r) => ({ ...r, control_id: bareId(r.control_id) }));
  const known = new Set(all<{ id: string }>("SELECT id FROM controls WHERE rev = ? AND withdrawn = 0", s.control_rev).map((r) => bareId(r.id)));
  return { s, local, known };
}

/** Empty system fields the SSP would fill. */
export function profileFills(systemId: number, p: ParsedSsp) {
  const s = getSystem(systemId)!;
  const out: { field: string; label: string; value: string }[] = [];
  if (!s.acronym && p.shortName) out.push({ field: "acronym", label: "Acronym", value: p.shortName.slice(0, 40) });
  if (!s.description.trim() && p.description) out.push({ field: "description", label: "Description", value: p.description });
  if (!s.boundary.trim() && p.boundary) out.push({ field: "boundary", label: "Authorization boundary", value: p.boundary });
  if (!s.conf && !s.integ && !s.avail && p.cia) out.push({ field: "cia", label: "Security categorization (C/I/A)", value: p.cia.join(" / ") });
  const its = newInfoTypes(systemId, p);
  if (its.add.length) out.push({ field: "info-types", label: `Information types (${its.add.length} from SP 800-60${its.skipped.length ? `; ${its.skipped.length} without an SP 800-60 code skipped` : ""})`, value: its.add.map((x) => `${x.code} ${x.name}: ${x.conf}/${x.integ}/${x.avail}`).join("; ") });
  const locs = newLocations(systemId, p);
  if (locs.length) out.push({ field: "facilities", label: `Facilities (${locs.length} location${locs.length === 1 ? "" : "s"})`, value: locs.map((l) => l.title).join("; ") });
  return out;
}

/**
 * Information types to add when the system has none yet: those the SSP identifies by an SP 800-60 code that RAMP offers,
 * with the SSP's selected levels. Types without a code (custom or organization-defined in the other tool) are skipped.
 */
function newInfoTypes(systemId: number, p: ParsedSsp) {
  const none = { add: [] as { id: number; code: string; name: string; conf: string; integ: string; avail: string; justification: string }[], skipped: [] as string[] };
  if (!p.infoTypes?.length || get("SELECT 1 x FROM system_info_types WHERE system_id = ? LIMIT 1", systemId)) return none;
  const offered = new Map(all<{ id: number; code: string; name: string }>("SELECT id, code, name FROM info_types WHERE retired = 0 AND custom = 0 AND source IS NOT NULL").map((r) => [r.code, r]));
  const seen = new Set<number>();
  for (const t of p.infoTypes) {
    const r = t.code ? offered.get(t.code) : undefined;
    if (!r) { none.skipped.push(t.title || t.code || "untitled"); continue; }
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    none.add.push({ id: r.id, code: r.code, name: r.name, conf: t.conf, integ: t.integ, avail: t.avail, justification: t.justification });
  }
  return none;
}

/** Locations in the SSP whose name this system doesn't already list as a facility. */
function newLocations(systemId: number, p: ParsedSsp) {
  const have = new Set(all<{ name: string }>("SELECT name FROM facilities WHERE system_id = ?", systemId).map((r) => r.name.trim().toLowerCase()));
  const seen = new Set<string>();
  return (p.locations ?? []).filter((l) => { const k = l.title.trim().toLowerCase(); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true; });
}

export function sspPreview(systemId: number, imp: StoredSsp, mode: "fill" | "overwrite") {
  const { s, local, known } = context(systemId);
  const revWarning = imp.data.revision && imp.data.revision !== s.control_rev ? `The SSP is ${imp.data.revision === "rev4" ? "Rev. 4" : "Rev. 5"} but this system uses ${s.control_rev === "rev4" ? "Rev. 4" : "Rev. 5"}; controls are matched by number.` : null;
  return { plan: sspPlan(imp.data.controls, local, known, mode), profile: profileFills(systemId, imp.data), revWarning };
}

export function applySsp(systemId: number, imp: StoredSsp, u: User, mode: "fill" | "overwrite", opts: { addControls: boolean; profile: boolean; auditAction?: string; source?: string }) {
  const { s, local, known } = context(systemId);
  const plan = sspPlan(imp.data.controls, local, known, mode);
  const fills = opts.profile ? profileFills(systemId, imp.data) : [];
  let updated = 0, added = 0;
  tx(() => {
    for (const r of plan) {
      const cid = withRev(s.control_rev, r.id);
      if (r.action === "Update") {
        run(`UPDATE system_controls SET ${r.changes.map((c) => `${c.field} = ?`).join(", ")}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`, ...r.changes.map((c) => c.to), systemId, cid);
        updated++;
      } else if (r.action === "Add" && opts.addControls) {
        const c = r.control;
        run("INSERT INTO system_controls(system_id, control_id, origin, impl_status, impl_statement, responsible_role, control_type, param_values) VALUES (?,?, 'added', ?,?,?,?,?)",
          systemId, cid, c.status ?? "Planned", c.statement, c.responsible, c.controlType ?? "System-Specific", JSON.stringify(c.params));
        added++;
      }
    }
    for (const f of fills) {
      if (f.field === "facilities") {
        // Approvals for classified processing are recorded on purpose, never read from free text: remarks go to the notes.
        for (const l of newLocations(systemId, imp.data))
          run("INSERT INTO facilities(system_id, name, location, notes, created_by) VALUES (?,?,?,?,?)", systemId, l.title.slice(0, 300), (l.address === l.title ? "" : l.address).slice(0, 300), (l.remarks ? `From the imported SSP: ${l.remarks}` : "From the imported SSP.").slice(0, 4000), u.id);
        continue;
      }
      if (f.field === "info-types") {
        for (const t of newInfoTypes(systemId, imp.data).add)
          run("INSERT INTO system_info_types(system_id, info_type_id, conf, integ, avail, justification) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING", systemId, t.id, t.conf, t.integ, t.avail, t.justification ? `${t.justification} (from ${imp.filename})` : "");
        continue;
      }
      if (f.field === "cia") { const [c, i, a] = f.value.split(" / "); run("UPDATE systems SET conf = ?, integ = ?, avail = ?, categorization_justification = CASE WHEN categorization_justification = '' THEN ? ELSE categorization_justification END WHERE id = ? AND conf IS NULL AND integ IS NULL AND avail IS NULL", c, i, a, `From OSCAL SSP ${imp.filename}.`, systemId); }
      else run(`UPDATE systems SET ${f.field} = ? WHERE id = ?`, f.value, systemId);
    }
    run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
  });
  audit(u, opts.auditAction ?? "Imported OSCAL SSP", { system: systemId, details: { file: imp.filename, sha256: imp.sha256, ...(opts.source ? { source: opts.source } : {}), mode, updated, added, profile: fills.map((f) => f.field) } });
  return { updated, added, profile: fills.length };
}
