import { isOneOf } from "./guards-core";
import "server-only";
// Threat model worksheets for a system (threat-model-core.ts): models, entries, and turning an entry into a risk.
import { q } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { saveRisk } from "./risks";
import { attackData } from "./attack";
import {
  methodById, modelProblem, entryProblem, parseDread, dreadSuggestion, riskFromEntry, toRiskProblem, MODEL_STATUSES, TEXT_MAX,
  type Dread, type EntryInput, type Method,
} from "./threat-model-core";

export type ThreatModel = {
  id: number; system_id: number; method: string; title: string; scope: string; stage_notes: string; status: string;
  created_by: number | null; creator: string | null; created_at: string; updated_at: string; reviewed_by: number | null; reviewer: string | null; reviewed_at: string | null;
  entries?: number; open?: number;
};
export type ThreatEntry = {
  id: number; model_id: number; system_id: number; parent_id: number | null; gate: "AND" | "OR"; element: string; category: string; threat: string;
  attack_id: string; likelihood: string; impact: string; dread: string; mitigation: string; controls: string; status: string; risk_id: number | null;
  risk_title: string | null; created_at: string; updated_at: string;
};

const MODEL = `SELECT m.*, c.display_name AS creator, r.display_name AS reviewer FROM threat_models m
  LEFT JOIN users c ON c.id = m.created_by LEFT JOIN users r ON r.id = m.reviewed_by`;

/** Editors of the system and its assessor (SCA) keep its threat models, as they keep its risks. */
export const canEditThreats = (u: User, systemId: number) => hasRole(u, systemId, [...EDITOR_ROLES, "SCA"]);
const assertEdit = (u: User, systemId: number) => { if (!canEditThreats(u, systemId)) throw new Error("You need a system role (SO, ISSM, ISSO, CCP, PO or SCA) to edit threat models."); };

export async function modelsFor(systemId: number): Promise<ThreatModel[]> {
  return q.all<ThreatModel>(`SELECT m.*, c.display_name AS creator, r.display_name AS reviewer,
      (SELECT COUNT(*) FROM threat_entries e WHERE e.model_id = m.id) AS entries,
      (SELECT COUNT(*) FROM threat_entries e WHERE e.model_id = m.id AND e.status = 'Open') AS open
    FROM threat_models m LEFT JOIN users c ON c.id = m.created_by LEFT JOIN users r ON r.id = m.reviewed_by
    WHERE m.system_id = ? ORDER BY m.updated_at DESC, m.id DESC`, systemId);
}
export const modelById = async (id: number) => (await q.get<ThreatModel>(`${MODEL} WHERE m.id = ?`, id)) ?? null;
export async function entriesFor(modelId: number): Promise<ThreatEntry[]> {
  return q.all<ThreatEntry>(`SELECT e.*, r.title AS risk_title FROM threat_entries e LEFT JOIN risk_assessments r ON r.id = e.risk_id
    WHERE e.model_id = ? ORDER BY e.id`, modelId);
}

/** Names to pick an element from: the system's components and interconnections. */
export async function elementOptions(systemId: number): Promise<string[]> {
  const rows = await q.all<{ name: string }>("SELECT name FROM components WHERE system_id = ? UNION SELECT name FROM interconnections WHERE system_id = ? ORDER BY name", systemId, systemId);
  return rows.map((r) => r.name).filter(Boolean).slice(0, 500);
}

export async function saveModel(u: User, systemId: number, id: number, x: { method: string; title: string; scope: string }): Promise<number> {
  assertEdit(u, systemId);
  const p = modelProblem(x);
  if (p) throw new Error(p);
  if (id) {
    const cur = await modelById(id);
    if (!cur || cur.system_id !== systemId) throw new Error("Threat model not found.");
    if (cur.method !== x.method && ((await q.get<{ n: number }>("SELECT COUNT(*) AS n FROM threat_entries WHERE model_id = ?", id))?.n ?? 0) > 0) throw new Error("The method can't change once the model has entries.");
    await q.run("UPDATE threat_models SET method = ?, title = ?, scope = ?, updated_at = datetime('now') WHERE id = ?", x.method, x.title.trim(), x.scope.trim(), id);
    audit(u, "Updated threat model", { system: systemId, entity: "threat_model", id, details: { method: x.method } });
    return id;
  }
  const nid = (await q.get<{ id: number }>("INSERT INTO threat_models(system_id, method, title, scope, created_by) VALUES (?,?,?,?,?) RETURNING id", systemId, x.method, x.title.trim(), x.scope.trim(), u.id))!.id;
  audit(u, "Added threat model", { system: systemId, entity: "threat_model", id: nid, details: { method: x.method } });
  return nid;
}

async function ownModel(u: User, id: number) {
  const m = await modelById(id);
  if (!m) throw new Error("Threat model not found.");
  assertEdit(u, m.system_id);
  return m;
}

export async function saveStages(u: User, id: number, notes: Record<string, string>) {
  const m = await ownModel(u, id);
  const method = methodById(m.method)!;
  const keep = Object.fromEntries(method.stages.map((s) => [s.key, (notes[s.key] ?? "").trim().slice(0, TEXT_MAX)]).filter(([, v]) => v));
  await q.run("UPDATE threat_models SET stage_notes = ?, updated_at = datetime('now') WHERE id = ?", JSON.stringify(keep), id);
  audit(u, "Updated threat model notes", { system: m.system_id, entity: "threat_model", id });
}

/** Marks the model reviewed (or back to draft). Any change afterwards keeps the mark; the date says when. */
export async function setModelStatus(u: User, id: number, status: string) {
  const m = await ownModel(u, id);
  if (!isOneOf(MODEL_STATUSES, status)) throw new Error("Choose a status.");
  await q.run(`UPDATE threat_models SET status = ?, reviewed_by = ?, reviewed_at = ${status === "Reviewed" ? "datetime('now')" : "NULL"} WHERE id = ?`, status, status === "Reviewed" ? u.id : null, id);
  audit(u, status === "Reviewed" ? "Reviewed threat model" : "Reopened threat model", { system: m.system_id, entity: "threat_model", id });
}

export async function deleteModel(u: User, id: number) {
  const m = await ownModel(u, id);
  await q.run("DELETE FROM threat_models WHERE id = ?", id);
  audit(u, "Deleted threat model", { system: m.system_id, entity: "threat_model", id, details: { method: m.method } });
  return m;
}

export async function saveEntry(u: User, modelId: number, id: number, x: EntryInput, dreadRaw: Partial<Record<string, unknown>> | null): Promise<number> {
  const m = await ownModel(u, modelId);
  const method = methodById(m.method) as Method;
  const p = entryProblem(method, x, new Set(attackData().techniques.map((t) => t.id)));
  if (p) throw new Error(p);
  let dread: Dread | null = null;
  if (dreadRaw && Object.values(dreadRaw).some((v) => v !== "" && v != null)) {
    dread = parseDread(dreadRaw);
    if (!dread) throw new Error("Score each DREAD factor as a whole number from 0 to 10, or leave all five empty.");
  }
  if (x.parent_id != null) {
    const parent = await q.get<{ model_id: number }>("SELECT model_id FROM threat_entries WHERE id = ?", x.parent_id);
    if (!parent || parent.model_id !== modelId) throw new Error("The parent must be an entry of this model.");
    if (id && x.parent_id === id) throw new Error("An entry can't be its own parent.");
    // No loops: walk up from the new parent.
    let at: number | null = x.parent_id;
    for (let i = 0; at != null && i < 200; i++) {
      if (at === id) throw new Error("That parent sits under this entry.");
      at = (await q.get<{ parent_id: number | null }>("SELECT parent_id FROM threat_entries WHERE id = ?", at))?.parent_id ?? null;
    }
  }
  // A DREAD score fills a likelihood or impact left empty.
  const sug = dread ? dreadSuggestion(dread) : null;
  const likelihood = x.likelihood || sug?.likelihood || "", impact = x.impact || sug?.impact || "";
  const vals = [x.element.trim(), x.category, x.threat.trim(), x.attack_id, likelihood, impact, dread ? JSON.stringify(dread) : "", x.mitigation.trim(), x.controls.trim(), x.status, x.parent_id, method.tree ? x.gate : "OR"] as const;
  if (id) {
    const cur = await q.get<{ model_id: number }>("SELECT model_id FROM threat_entries WHERE id = ?", id);
    if (!cur || cur.model_id !== modelId) throw new Error("Entry not found.");
    await q.run(`UPDATE threat_entries SET element = ?, category = ?, threat = ?, attack_id = ?, likelihood = ?, impact = ?, dread = ?, mitigation = ?, controls = ?, status = ?, parent_id = ?, gate = ?,
      updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  } else {
    id = (await q.get<{ id: number }>(`INSERT INTO threat_entries(element, category, threat, attack_id, likelihood, impact, dread, mitigation, controls, status, parent_id, gate, model_id, system_id, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ...vals, modelId, m.system_id, u.id))!.id;
  }
  await q.run("UPDATE threat_models SET updated_at = datetime('now') WHERE id = ?", modelId);
  audit(u, "Saved threat model entry", { system: m.system_id, entity: "threat_entry", id, details: { model: modelId, category: x.category, status: x.status, attack: x.attack_id || undefined } });
  return id;
}

/** Deletes an entry; its children move up to its parent. */
export async function deleteEntry(u: User, id: number) {
  const e = await q.get<{ model_id: number; parent_id: number | null }>("SELECT model_id, parent_id FROM threat_entries WHERE id = ?", id);
  if (!e) throw new Error("Entry not found.");
  const m = await ownModel(u, e.model_id);
  await q.tx(async () => {
    await q.run("UPDATE threat_entries SET parent_id = ? WHERE parent_id = ?", e.parent_id, id);
    await q.run("DELETE FROM threat_entries WHERE id = ?", id);
  });
  audit(u, "Deleted threat model entry", { system: m.system_id, entity: "threat_entry", id, details: { model: e.model_id } });
  return e.model_id;
}

/** Records the entry in the system's risk register (RA-3) and links the two. Returns the new risk's id. */
export async function entryToRisk(u: User, id: number): Promise<number> {
  const e = await q.get<ThreatEntry>("SELECT e.*, NULL AS risk_title FROM threat_entries e WHERE id = ?", id);
  if (!e) throw new Error("Entry not found.");
  const m = await ownModel(u, e.model_id);
  if (e.risk_id && (await q.get("SELECT 1 AS x FROM risk_assessments WHERE id = ?", e.risk_id))) throw new Error("This entry is already in the risk register.");
  const problem = toRiskProblem(e);
  if (problem) throw new Error(problem);
  const r = riskFromEntry(methodById(m.method)!, e, m.title);
  // One transaction: a risk is never added without the entry pointing at it, which would let a second click add another.
  return q.tx(async () => {
    const { id: riskId } = await saveRisk(u, m.system_id, 0, { ...r, owner: "", status: "Open", residual_likelihood: null, residual_impact: null });
    await q.run("UPDATE threat_entries SET risk_id = ?, updated_at = datetime('now') WHERE id = ?", riskId, id);
    return riskId;
  });
}
