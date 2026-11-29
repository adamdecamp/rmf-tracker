import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { createIncident, addNote, incident, isOpen, type IncidentInput } from "./incidents";
import { escalateBlocker, incidentDraft, type AlertForIncident } from "./integ-incident-core";

/** Alerts with what an incident record needs from them. Only findings on the given system are returned. */
export function alertsFor(systemId: number, fids: number[]): (AlertForIncident & { system_id: number | null; incident_id: number | null })[] {
  if (!fids.length) return [];
  return all<Omit<AlertForIncident, "sources"> & { sources: string | null; system_id: number | null; incident_id: number | null }>(
    `SELECT f.id, f.type, f.title, f.severity, f.status, f.first_seen, f.last_seen, f.marking, f.system_id, f.incident_id, a.name AS asset, a.ip AS asset_ip,
       CASE WHEN i.id IS NULL THEN NULL WHEN i.domain = '' THEN i.account ELSE i.domain || '\\' || i.account END AS identity,
       (SELECT group_concat(DISTINCT o.product) FROM integ_obs o WHERE o.finding_id = f.id) AS sources,
       COALESCE((SELECT o.description FROM integ_obs o WHERE o.finding_id = f.id ORDER BY o.id LIMIT 1), '') AS description
     FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id LEFT JOIN integ_identities i ON i.id = f.identity_id
     WHERE f.system_id = ? AND f.id IN (${fids.map(() => "?").join(",")}) ORDER BY f.first_seen, f.id`, systemId, ...fids)
    .map((r) => ({ ...r, sources: r.sources ? r.sources.split(",") : [] }));
}

/** The prefilled draft for a new incident from these alerts (shown on the form, editable before saving). */
export const draftFor = (systemId: number, fids: number[]) => incidentDraft(alertsFor(systemId, fids));

/** Alerts linked to an incident, for the incident page. */
export const incidentAlerts = (incidentId: number) => all<{ id: number; title: string; severity: string | null; status: string; asset: string | null; sources: string | null }>(
  `SELECT f.id, f.title, f.severity, f.status, a.name AS asset, (SELECT group_concat(DISTINCT o.product) FROM integ_obs o WHERE o.finding_id = f.id) AS sources
   FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id WHERE f.incident_id = ? ORDER BY f.first_seen`, incidentId);

/** Open incidents on a system an alert can be attached to. */
export const openIncidents = (systemId: number) => all<{ id: number; title: string; category: number; stage: string }>(
  "SELECT id, title, category, stage FROM incidents WHERE system_id = ? AND stage <> 'Closed' ORDER BY detected_at DESC", systemId);

function usable(systemId: number, fids: number[]) {
  const rows = alertsFor(systemId, fids);
  const skipped: string[] = [];
  if (rows.length < fids.length) skipped.push(`${fids.length - rows.length} not on this system`);
  const ok = rows.filter((r) => {
    const b = escalateBlocker(r, r.system_id);
    if (b) { skipped.push(`#${r.id}: ${b}`); return false; }
    if (r.incident_id) {
      const cur = get<{ stage: string }>("SELECT stage FROM incidents WHERE id = ?", r.incident_id);
      if (cur && isOpen(cur.stage)) { skipped.push(`#${r.id}: already on incident #${r.incident_id}`); return false; }
    }
    return true;
  });
  return { ok, skipped };
}

/**
 * Open a new incident from alerts. The category, impact and PII flag come from the person escalating: the reporting
 * deadline depends on them, so they are never inferred from a tool's severity.
 */
export function escalateNew(u: User, systemId: number, fids: number[], x: IncidentInput) {
  const { ok, skipped } = usable(systemId, fids);
  if (!ok.length) throw new Error(skipped[0] ?? "Choose at least one alert.");
  const id = createIncident(u, systemId, x);
  tx(() => { for (const r of ok) run("UPDATE integ_findings SET incident_id = ? WHERE id = ?", id, r.id); });
  addNote(u, systemId, id, `Escalated from security tool alerts: ${ok.map((r) => `#${r.id} ${r.title.slice(0, 80)}`).join("; ")}.`);
  audit(u, "Escalated alerts to an incident", { system: systemId, entity: "incident", id, details: { findings: ok.map((r) => r.id), skipped: skipped.slice(0, 10) } });
  return { id, linked: ok.length, skipped };
}

/** Attach alerts to an open incident on the same system; their hosts and accounts are added to its affected list. */
export function escalateAttach(u: User, systemId: number, fids: number[], incidentId: number) {
  const cur = incident(systemId, incidentId);
  if (!cur) throw new Error("Incident not found on this system.");
  if (!isOpen(cur.stage)) throw new Error("That incident is closed; open a new one.");
  const { ok, skipped } = usable(systemId, fids);
  if (!ok.length) throw new Error(skipped[0] ?? "Choose at least one alert.");
  const d = incidentDraft(ok);
  const have = new Set(cur.affected.split("\n").map((l) => l.trim()).filter(Boolean));
  const extra = d.affected.split("\n").filter((l) => l && !have.has(l));
  addNote(u, systemId, incidentId, `Linked security tool alerts: ${ok.map((r) => `#${r.id} ${r.title.slice(0, 80)}`).join("; ")}.`);
  tx(() => {
    for (const r of ok) run("UPDATE integ_findings SET incident_id = ? WHERE id = ?", incidentId, r.id);
    if (extra.length) run("UPDATE incidents SET affected = ? WHERE id = ?", [cur.affected.trim(), ...extra].filter(Boolean).join("\n").slice(0, 4000), incidentId);
  });
  audit(u, "Linked alerts to an incident", { system: systemId, entity: "incident", id: incidentId, details: { findings: ok.map((r) => r.id), skipped: skipped.slice(0, 10) } });
  return { linked: ok.length, skipped };
}
