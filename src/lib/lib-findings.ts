import "server-only";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { visibleSql } from "./integ";
import { cciMap } from "./stig";
import { controlsForCcis } from "./stig-core";
import { cited80053, suggestLinks, summarize, freshness, isOpen } from "./lib-findings-core";
export * from "./lib-findings-core";

export type FindingLink = { id: number; control_id: number; control_ref: string; finding_id: number; note: string; linked_at: string; linker: string | null;
  title: string; type: string; status: string; severity: string | null; first_seen: string; last_seen: string | null; system_id: number | null; system: string | null; asset: string | null };

const today = () => new Date().toISOString().slice(0, 10);
const MANAGE = (u: User) => { if (!u.is_admin) throw new Error("Only an administrator links findings to library controls."); };

const SELECT = `SELECT l.id, l.control_id, c.ref control_ref, l.finding_id, l.note, l.linked_at, lu.display_name linker,
  f.title, f.type, f.status, f.severity, f.first_seen, f.last_seen, f.system_id, s.name system, a.name asset
  FROM lib_finding_links l JOIN lib_controls c ON c.id = l.control_id JOIN integ_findings f ON f.id = l.finding_id
  LEFT JOIN systems s ON s.id = f.system_id LEFT JOIN integ_assets a ON a.id = f.asset_id LEFT JOIN users lu ON lu.id = l.linked_by`;

/**
 * Links on a control, limited to findings the user may see. Findings on other systems are neither shown nor counted
 * (even a count would tell across an organization boundary); `partial` says only whether the list could be partial.
 */
export function linksForControl(u: User, cid: number) {
  const v = visibleSql(u, "f.system_id");
  const rows = all<FindingLink>(`${SELECT} WHERE l.control_id = ? AND (${v.sql} OR f.system_id IS NULL AND ?) ORDER BY CASE WHEN f.status IN ('Open','Fixed - pending verification') THEN 0 ELSE 1 END, COALESCE(f.risk, 0) DESC, l.id DESC`, cid, ...v.args, u.is_admin ? 1 : 0);
  return { rows: rows.map((r) => ({ ...r, fresh: freshness(r, today()) })), partial: !u.is_admin, summary: summarize(rows, today()) };
}

export function linksForFinding(fid: number) {
  return all<{ id: number; control_id: number; ref: string; title: string; note: string }>("SELECT l.id, l.control_id, c.ref, c.title, l.note FROM lib_finding_links l JOIN lib_controls c ON c.id = l.control_id WHERE l.finding_id = ? ORDER BY c.ref", fid);
}

/** Open-finding counts per control, for the library list: only findings on systems the user may see. */
export function openCounts(u: User) {
  const v = visibleSql(u, "f.system_id");
  return new Map(all<{ control_id: number; n: number }>(`SELECT l.control_id, COUNT(*) n FROM lib_finding_links l JOIN integ_findings f ON f.id = l.finding_id
    WHERE f.status IN ('Open','Fixed - pending verification') AND (${v.sql} OR f.system_id IS NULL AND ?) GROUP BY l.control_id`, ...v.args, u.is_admin ? 1 : 0).map((r) => [r.control_id, r.n]));
}

/**
 * Findings linked to the controls mapped (and accepted) to a requirement, for an assessment of that requirement.
 * Scoped to the assessment's system when it has one. Context only: it never sets the result.
 */
export function findingsForRequirement(u: User, profileId: number, reqRef: string, systemId: number | null) {
  const v = visibleSql(u, "f.system_id");
  const rows = all<FindingLink>(`${SELECT} JOIN lib_mappings m ON m.control_id = l.control_id AND m.profile_id = ? AND m.req_ref = ? AND m.review = 'Accepted'
    WHERE (${v.sql} OR f.system_id IS NULL AND ?) ${systemId ? "AND f.system_id = ?" : ""}`, profileId, reqRef, ...v.args, u.is_admin ? 1 : 0, ...(systemId ? [systemId] : []));
  return { rows, summary: summarize(rows, today()) };
}

export function linkFinding(u: User, cid: number, fid: number, note: string) {
  MANAGE(u);
  if (!get("SELECT 1 AS x FROM lib_controls WHERE id = ?", cid)) throw new Error("Control not found.");
  const f = get<{ title: string; system_id: number | null }>("SELECT title, system_id FROM integ_findings WHERE id = ?", fid);
  if (!f) throw new Error(`Finding ${fid || ""} not found. Use the number from the finding's page (Integrations → Findings).`);
  if (get("SELECT 1 AS x FROM lib_finding_links WHERE control_id = ? AND finding_id = ?", cid, fid)) throw new Error("That finding is already linked to this control.");
  const id = Number(run("INSERT INTO lib_finding_links(control_id, finding_id, note, linked_by) VALUES (?,?,?,?)", cid, fid, note.trim().slice(0, 1000), u.id).lastInsertRowid);
  audit(u, "Linked finding to library control", { system: f.system_id ?? undefined, entity: "lib_finding_link", id, details: { control_id: cid, finding_id: fid } });
}

export function unlinkFinding(u: User, id: number) {
  MANAGE(u);
  const l = get<{ control_id: number; finding_id: number }>("SELECT control_id, finding_id FROM lib_finding_links WHERE id = ?", id);
  if (!l) throw new Error("Link not found.");
  run("DELETE FROM lib_finding_links WHERE id = ?", id);
  audit(u, "Unlinked finding from library control", { entity: "lib_finding_link", id, details: l });
}

/**
 * Findings to consider linking: their sources name an SP 800-53 control, directly (such as Security Hub) or through
 * CCIs (STIG and SCAP results), that this control's title or statement cites. At most 50, open ones first.
 */
export function suggestedFindings(u: User, cid: number) {
  const c = get<{ title: string; statement: string }>("SELECT title, statement FROM lib_controls WHERE id = ?", cid);
  if (!c) return [];
  const cited = cited80053(`${c.title} ${c.statement}`);
  if (!cited.length) return [];
  const v = visibleSql(u, "f.system_id"), map = cciMap();
  const linked = new Set(all<{ finding_id: number }>("SELECT finding_id FROM lib_finding_links WHERE control_id = ?", cid).map((r) => r.finding_id));
  const rows = all<{ id: number; title: string; status: string; severity: string | null; system: string | null; controls: string; ccis: string }>(
    `SELECT f.id, f.title, f.status, f.severity, s.name system, (SELECT json_group_array(DISTINCT j.value) FROM integ_obs o, json_each(o.controls) j WHERE o.finding_id = f.id) controls,
      (SELECT json_group_array(DISTINCT j.value) FROM integ_obs o, json_each(o.ccis) j WHERE o.finding_id = f.id) ccis
     FROM integ_findings f LEFT JOIN systems s ON s.id = f.system_id WHERE (${v.sql} OR f.system_id IS NULL AND ?)
       AND EXISTS (SELECT 1 FROM integ_obs o WHERE o.finding_id = f.id AND (o.controls <> '[]' OR o.ccis <> '[]'))
     ORDER BY CASE WHEN f.status IN ('Open','Fixed - pending verification') THEN 0 ELSE 1 END, f.id DESC LIMIT 5000`, ...v.args, u.is_admin ? 1 : 0);
  const withControls = rows.map((r) => ({ ...r, all: [...new Set([...(JSON.parse(r.controls) as string[]), ...controlsForCcis(JSON.parse(r.ccis) as string[], map, "rev5"), ...controlsForCcis(JSON.parse(r.ccis) as string[], map, "rev4")])] }));
  const hits = suggestLinks(cited, withControls.map((r) => ({ id: r.id, controls: r.all })), linked);
  const by = new Map(withControls.map((r) => [r.id, r]));
  return hits.slice(0, 50).map((h) => { const r = by.get(h.id)!; return { id: r.id, title: r.title, status: r.status, severity: r.severity, system: r.system, open: isOpen(r.status), via: h.via }; });
}
