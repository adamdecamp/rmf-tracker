import "server-only";
import { all, get } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { getSystem, overallImpact } from "./systems";
import { checkInterconnection, partnerRecordDiffers, interconnectControlResult, needsAction, type Interconnection, type IcCheck } from "./interconnect-core";
import { ppsEntries } from "./ppsm";
import { registration } from "./registration";
import { privacyRecord } from "./privacy";
export * from "./interconnect-core";

/** A tracker system's authorization decision in the register's terms. */
export function atoTerm(status: string) {
  return status === "ATO" ? "Authorized (ATO)" : status === "ATO with Conditions" ? "Authorized with conditions" : status === "IATT" ? "Interim (IATT)" : "Not authorized";
}

/** Interconnections of a system. When the partner is another system in RAMP, its name, authorization and impact come from that system's record. */
export function interconnections(systemId: number): (Interconnection & { linked: boolean; artifact_title: string | null })[] {
  type Row = Interconnection & { artifact_title: string | null };
  const sql = (where: string, by: string) => `SELECT i.*, a.title AS artifact_title FROM interconnections i LEFT JOIN artifacts a ON a.id = i.artifact_id AND a.system_id = i.system_id ${where} ORDER BY ${by}i.status = 'Disconnected', i.name`;
  const rows = perSystem("interconnections", systemId, () => all<Row>(sql("WHERE i.system_id = ?", ""), systemId), () => bySystemId(all<Row & { system_id: number }>(sql("", "i.system_id, "))), []);
  return rows.map((r) => {
    const p = r.partner_system_id ? getSystem(r.partner_system_id) : undefined;
    if (!p) return { ...r, linked: false };
    return { ...r, linked: true, partner_system: p.acronym ? `${p.name} (${p.acronym})` : p.name, partner_ato: atoTerm(p.ato_status), partner_ato_expiration: p.ato_expiration ?? null, partner_impact: overallImpact(p) ?? r.partner_impact };
  });
}

/** Connections other systems in RAMP have recorded to this one. */
export const inboundLinks = (systemId: number) => all<{ id: number; system_id: number; system_name: string; name: string; agreement_type: string; status: string; expiration_date: string | null }>(
  "SELECT i.id, i.system_id, s.name AS system_name, i.name, i.agreement_type, i.status, i.expiration_date FROM interconnections i JOIN systems s ON s.id = i.system_id WHERE i.partner_system_id = ? AND i.system_id <> ? ORDER BY s.name", systemId, systemId);

export function interconnectPicture(systemId: number) {
  const today = new Date().toISOString().slice(0, 10);
  const list = interconnections(systemId);
  const registry = ppsEntries(systemId, false);
  const ctx = { registry, classification: registration(systemId).classification, ptaNoPii: privacyRecord(systemId)?.collects_pii === "No" };
  const check = new Map<number, IcCheck>(list.map((c) => [c.id, checkInterconnection(c, today, ctx)]));
  // When the partner is in RAMP and records the same connection back to this system, the agreements should match.
  for (const c of list) {
    if (!c.partner_system_id || c.status === "Disconnected") continue;
    const back = get<{ agreement_type: string; agreement_ref: string; signed_date: string | null; expiration_date: string | null; system: string }>(
      "SELECT i.agreement_type, i.agreement_ref, i.signed_date, i.expiration_date, s.name AS system FROM interconnections i JOIN systems s ON s.id = i.system_id WHERE i.system_id = ? AND i.partner_system_id = ? AND i.status <> 'Disconnected' ORDER BY i.id LIMIT 1",
      c.partner_system_id, systemId);
    if (back) check.get(c.id)!.issues.push(...partnerRecordDiffers(c, back));
  }
  const live = list.filter((c) => c.status !== "Disconnected");
  const count = (s: string) => live.filter((c) => check.get(c.id)!.state === s).length;
  return {
    list, check, today, result: interconnectControlResult(list, today),
    summary: {
      total: live.length, active: live.filter((c) => c.status === "Active").length, planned: live.filter((c) => c.status === "Planned").length,
      current: count("Current"), noAgreement: count("No agreement") + count("Unsigned"), expired: count("Expired"), expiring: count("Expiring"), review: count("Review due"),
      partner: live.filter((c) => check.get(c.id)!.partnerIssue).length, action: live.filter((c) => c.status === "Active" && needsAction(check.get(c.id)!)).length,
    },
  };
}
