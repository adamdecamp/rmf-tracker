import "server-only";
import { get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { audit, hasRole, requireAdmin, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { addMonths } from "./reviews-core";
import { riskOf, acceptanceProblem, acceptanceState, reviewDue, isHigh, LEVELS, THREAT_TYPES, RESPONSES, STATUSES } from "./risk-core";
export * from "./risk-core";

/** system_id 0 is the organization-level register (P-3, PM-28), kept by administrators. */
export type Risk = {
  id: number; system_id: number; title: string; threat: string; threat_type: string; vulnerability: string; likelihood: string; impact: string; risk: string;
  response: string; response_plan: string; owner: string; status: string; controls: string; notes: string; poam_id: number | null;
  residual_likelihood: string | null; residual_impact: string | null; residual: string | null;
  acceptance_rationale: string; accepted_by: number | null; accepter: string | null; accepted_at: string | null; acceptance_expires: string | null;
  reviewed_at: string | null; created_at: string; updated_at: string | null;
};
const SELECT = "SELECT r.*, u.username AS accepter FROM risk_assessments r LEFT JOIN users u ON u.id = r.accepted_by";
export const risksFor = (systemId: number) => systemRows<Risk>("risksFor", systemId, "r.system_id", (where, by) => `${SELECT} WHERE ${where} ORDER BY ${by}r.status = 'Closed', CASE COALESCE(r.residual, r.risk) WHEN 'Very High' THEN 0 WHEN 'High' THEN 1 WHEN 'Moderate' THEN 2 WHEN 'Low' THEN 3 ELSE 4 END, r.id DESC`);
export const riskById = (id: number) => get<Risk>(`${SELECT} WHERE r.id = ?`, id) ?? null;

async function assertEdit(u: User, systemId: number) {
  if (systemId === 0) { await requireAdmin(); return; }
  if (!hasRole(u, systemId, [...EDITOR_ROLES, "SCA"])) throw new Error("You need a system role (SO, ISSM, ISSO, CCP, PO or SCA) to edit risks.");
}

export type RiskInput = { title: string; threat: string; threat_type: string; vulnerability: string; likelihood: string; impact: string; response: string; response_plan: string; owner: string; status: string; controls: string; notes: string; residual_likelihood: string | null; residual_impact: string | null };
function check(x: RiskInput) {
  if (!x.title.trim()) throw new Error("Name the risk.");
  const lv = LEVELS as readonly string[];
  if (!lv.includes(x.likelihood) || !lv.includes(x.impact)) throw new Error("Choose a likelihood and impact.");
  if ((x.residual_likelihood && !lv.includes(x.residual_likelihood)) || (x.residual_impact && !lv.includes(x.residual_impact))) throw new Error("Choose a residual likelihood and impact.");
  if (!!x.residual_likelihood !== !!x.residual_impact) throw new Error("Give both the residual likelihood and impact, or neither.");
  if (x.threat_type && !(THREAT_TYPES as readonly string[]).includes(x.threat_type)) throw new Error("Choose a threat source type.");
  if (!(RESPONSES as readonly string[]).includes(x.response)) throw new Error("Choose a response.");
  if (!(STATUSES as readonly string[]).includes(x.status)) throw new Error("Choose a status.");
}

export async function saveRisk(u: User, systemId: number, id: number, x: RiskInput) {
  await assertEdit(u, systemId); check(x);
  const risk = riskOf(x.likelihood, x.impact), residual = x.residual_likelihood ? riskOf(x.residual_likelihood, x.residual_impact) : null;
  const vals = [x.title.trim(), x.threat, x.threat_type, x.vulnerability, x.likelihood, x.impact, risk, x.response, x.response_plan, x.owner, x.status, x.controls, x.notes, x.residual_likelihood, x.residual_impact, residual] as const;
  if (id) {
    const cur = riskById(id);
    if (!cur || cur.system_id !== systemId) throw new Error("Risk not found.");
    // Changing what was accepted voids the acceptance: the AO accepted a specific rating and response.
    const voids = cur.accepted_at && (cur.likelihood !== x.likelihood || cur.impact !== x.impact || cur.response !== x.response || cur.residual !== residual);
    run(`UPDATE risk_assessments SET title = ?, threat = ?, threat_type = ?, vulnerability = ?, likelihood = ?, impact = ?, risk = ?, response = ?, response_plan = ?, owner = ?, status = ?, controls = ?, notes = ?,
         residual_likelihood = ?, residual_impact = ?, residual = ?, updated_at = datetime('now')${voids ? ", accepted_by = NULL, accepted_at = NULL, acceptance_expires = NULL" : ""} WHERE id = ?`, ...vals, id);
    audit(u, "Updated risk", { system: systemId || null, entity: "risk", id, details: { risk, residual, response: x.response, status: x.status, acceptance_voided: voids || undefined } });
    return { id, voided: !!voids };
  }
  id = Number(run(`INSERT INTO risk_assessments(title, threat, threat_type, vulnerability, likelihood, impact, risk, response, response_plan, owner, status, controls, notes, residual_likelihood, residual_impact, residual, system_id, created_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`, ...vals, systemId, u.id).lastInsertRowid);
  audit(u, "Added risk", { system: systemId || null, entity: "risk", id, details: { title: x.title, risk, response: x.response } });
  return { id, voided: false };
}

/** Accept a risk (PM-9 risk tolerance): the AO or AODR for a system, an administrator (risk executive) for the organization. */
export async function acceptRisk(u: User, id: number, rationale: string, expires: string) {
  const r = riskById(id);
  if (!r) throw new Error("Risk not found.");
  if (r.system_id === 0) await requireAdmin();
  else if (!hasRole(u, r.system_id, ["AO", "AODR"])) throw new Error("Only the AO or AODR can accept a system risk.");
  if (r.response !== "Accept") throw new Error('Set the response to "Accept" before accepting the risk.');
  const p = acceptanceProblem({ rationale, expires, today: new Date().toISOString().slice(0, 10) });
  if (p) throw new Error(p);
  run("UPDATE risk_assessments SET acceptance_rationale = ?, accepted_by = ?, accepted_at = datetime('now'), acceptance_expires = ?, reviewed_at = datetime('now'), status = CASE WHEN status = 'Open' THEN 'Monitoring' ELSE status END WHERE id = ?", rationale.trim().slice(0, 4000), u.id, expires, id);
  audit(u, "Accepted risk", { system: r.system_id || null, entity: "risk", id, details: { risk: r.residual ?? r.risk, expires, rationale: rationale.trim().slice(0, 500) } });
}

/** Record that the risk was reviewed and its rating still holds (RA-3 d). */
export async function reviewRisk(u: User, id: number) {
  const r = riskById(id);
  if (!r) throw new Error("Risk not found.");
  await assertEdit(u, r.system_id);
  run("UPDATE risk_assessments SET reviewed_at = datetime('now') WHERE id = ?", id);
  audit(u, "Reviewed risk", { system: r.system_id || null, entity: "risk", id });
}

export async function deleteRiskRow(u: User, id: number) {
  const r = riskById(id);
  if (!r) throw new Error("Risk not found.");
  // An accepted risk is the AO's record (the authorization decision lists it), so only whoever may accept it may delete it.
  if (r.accepted_at && r.system_id !== 0) { if (!hasRole(u, r.system_id, ["AO", "AODR"])) throw new Error("This risk was accepted by the AO: only the AO or AODR can delete it. Close it instead."); }
  else await assertEdit(u, r.system_id);
  run("DELETE FROM risk_assessments WHERE id = ?", id);
  audit(u, "Deleted risk", { system: r.system_id || null, entity: "risk", id, details: { title: r.title } });
}

/** Mitigate through a POA&M item (system risks only), linked both ways. */
export async function riskPoam(u: User, _rev: string, id: number) {
  const r = riskById(id);
  if (!r || r.system_id === 0) throw new Error("Risk not found.");
  await assertEdit(u, r.system_id);
  if (r.poam_id) throw new Error(`POA&M item #${r.poam_id} already tracks this risk.`);
  const pid = tx(() => {
    const pid = Number(run("INSERT INTO poam_items(system_id, weakness, description, source, severity, likelihood, impact, status, remediation_plan, scheduled_completion) VALUES (?,?,?,?,?,?,?,?,?,?)",
      r.system_id, `Risk: ${r.title}`.slice(0, 300), [r.threat && `Threat: ${r.threat}`, r.vulnerability && `Vulnerability: ${r.vulnerability}`].filter(Boolean).join("\n"), "Risk Assessment", r.risk, r.likelihood, r.impact, "Open", r.response_plan,
      addMonths(new Date().toISOString().slice(0, 10), isHigh(r.risk) ? 3 : 6)).lastInsertRowid);
    run("UPDATE risk_assessments SET poam_id = ?, updated_at = datetime('now') WHERE id = ?", pid, id);
    return pid;
  });
  audit(u, "Created POA&M item from risk", { system: r.system_id, entity: "poam", id: pid, details: { risk: id } });
  return pid;
}

export function riskPicture(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const open = risksFor(systemId).filter((r) => r.status !== "Closed");
  return {
    open: open.length,
    high: open.filter((r) => isHigh(r.residual ?? r.risk)).length,
    acceptanceExpired: open.filter((r) => acceptanceState(r, today) === "Expired").length,
    unaccepted: open.filter((r) => r.response === "Accept" && acceptanceState(r, today) === "None").length,
    reviewOverdue: open.filter((r) => reviewDue(r) < today).length,
  };
}
