// Import from eMASS: map GET /api/systems/{id}, /controls and /poams responses (API v3.22) onto RAMP records,
// and plan what would change. Pure; no network or database.
import { controlAcronym } from "./emass-core.ts";
import { readItems } from "./guards-core.ts";

export const fromUnix = (n: unknown) => (typeof n === "number" && n > 0 ? new Date(n * 1000).toISOString().slice(0, 10) : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const RISK = ["Very Low", "Low", "Moderate", "High", "Very High"];

/** "AC-2(1)" → "ac-2.1"; returns "" for anything that is not a control acronym. */
export function acronymToId(a: string) {
  const m = a.trim().toUpperCase().match(/^([A-Z]{2})-(\d+)(?:\s*\((\d+)\))?$/);
  return m ? `${(m[1] ?? "").toLowerCase()}-${Number(m[2])}${m[3] ? `.${Number(m[3])}` : ""}` : "";
}

/** eMASS authorizationStatus (free text) → RAMP decision, or null when not an authorization. */
export function decisionFromEmass(s: string): "ATO" | "ATO with Conditions" | "IATT" | "DATO" | null {
  const t = s.toLowerCase();
  if (!t) return null;
  if (/denial|\bdato\b/.test(t)) return "DATO";
  if (/interim|\biatt\b/.test(t)) return "IATT";
  if (/condition|\batoc\b|\bawc\b/.test(t)) return "ATO with Conditions";
  if (/not yet|decommission|none/.test(t)) return null;
  if (/\bato\b|authority to operate|authorization to operate/.test(t)) return "ATO";
  return null;
}

/* ---------- system profile ---------- */

export type RemoteSystem = { systemId: number; name?: string | null; acronym?: string | null; description?: string | null; confidentiality?: string | null; integrity?: string | null; availability?: string | null; authorizationStatus?: string | null; authorizationDate?: number | null; authorizationTerminationDate?: number | null };
export type LocalSystem = { acronym: string | null; description: string; conf: string | null; integ: string | null; avail: string | null; ato_status: string; ato_date: string | null; ato_expiration: string | null };
export type ProfileChange = { field: "acronym" | "description" | "cia" | "ato"; label: string; local: string; remote: string; note?: string };

export function profilePlan(l: LocalSystem, r: RemoteSystem): ProfileChange[] {
  const out: ProfileChange[] = [];
  if (!l.acronym && str(r.acronym)) out.push({ field: "acronym", label: "Acronym", local: "", remote: str(r.acronym) });
  if (!l.description.trim() && str(r.description)) out.push({ field: "description", label: "Description", local: "", remote: str(r.description).slice(0, 4000) });
  const cia = [r.confidentiality, r.integrity, r.availability].map((x) => (["Low", "Moderate", "High"].includes(String(x)) ? String(x) : ""));
  if (!l.conf && !l.integ && !l.avail && cia.every(Boolean)) out.push({ field: "cia", label: "Security categorization (C/I/A)", local: "Not categorized", remote: cia.join(" / "), note: "Filled only because the system is not categorized here yet. Add information types on the Categorize step to document it." });
  const d = decisionFromEmass(str(r.authorizationStatus));
  const date = fromUnix(r.authorizationDate), term = fromUnix(r.authorizationTerminationDate);
  if (d && date && (l.ato_status !== (d === "DATO" ? "Denied" : d) || l.ato_date !== date || l.ato_expiration !== term)) {
    out.push({ field: "ato", label: "Authorization", local: `${l.ato_status}${l.ato_date ? ` ${l.ato_date}` : ""}${l.ato_expiration ? ` to ${l.ato_expiration}` : ""}`, remote: `${d} ${date}${term ? ` to ${term}` : ""}`, note: `eMASS reports "${str(r.authorizationStatus)}". Recorded as an imported decision in the authorization history.` });
  }
  return out;
}

/* ---------- controls ---------- */

export type RemoteControl = { acronym?: string; implementationStatus?: string | null; implementationNarrative?: string | null; responsibleEntities?: string | null; controlDesignation?: string | null; estimatedCompletionDate?: number | null; naJustification?: string | null };
export type LocalControlRow = { control_id: string; impl_status: string; impl_statement: string; responsible_role: string; control_type: string; inherited_from: number | null; planned_date: string | null };
export type ControlField = "impl_status" | "impl_statement" | "responsible_role" | "control_type" | "planned_date";
export type ControlImport = { control: string; acronym: string; action: "Update" | "Same" | "Not selected here" | "Skipped"; changes: Partial<Record<ControlField, [string, string]>>; reason?: string };

const IMPL: Record<string, string> = { Planned: "Planned", Implemented: "Implemented", "Not Applicable": "Not Applicable", Inherited: "Implemented", "Manually Inherited": "Implemented" };

/** Compare eMASS control details with local ones. "fill" sets only empty local fields (Planned counts as empty for status); "overwrite" takes eMASS's values. */
export function controlImportPlan(local: LocalControlRow[], remote: RemoteControl[], mode: "fill" | "overwrite"): ControlImport[] {
  const byId = new Map(local.map((c) => [c.control_id, c]));
  const out: ControlImport[] = [];
  for (const r of remote) {
    const id = acronymToId(str(r.acronym));
    if (!id) continue;
    const acronym = controlAcronym(id);
    const l = byId.get(id);
    if (!l) { out.push({ control: id, acronym, action: "Not selected here", changes: {} }); continue; }
    if (l.control_type === "Common" && l.inherited_from) { out.push({ control: id, acronym, action: "Skipped", changes: {}, reason: "Inherited from a common control provider tracked here." }); continue; }
    const status = IMPL[str(r.implementationStatus)] ?? "";
    const inherited = /inherited/i.test(str(r.implementationStatus));
    const want: Record<ControlField, string> = {
      impl_status: status,
      impl_statement: (str(r.implementationNarrative) || (status === "Not Applicable" ? str(r.naJustification) : "")).slice(0, 8000),
      responsible_role: str(r.responsibleEntities).slice(0, 300),
      control_type: inherited ? "Common" : ["Common", "Hybrid", "System-Specific"].includes(str(r.controlDesignation)) ? str(r.controlDesignation) : "",
      planned_date: fromUnix(r.estimatedCompletionDate) ?? "",
    };
    const have: Record<ControlField, string> = { impl_status: l.impl_status, impl_statement: l.impl_statement, responsible_role: l.responsible_role, control_type: l.control_type, planned_date: l.planned_date ?? "" };
    const empty: Record<ControlField, boolean> = { impl_status: l.impl_status === "Planned", impl_statement: !l.impl_statement.trim(), responsible_role: !l.responsible_role.trim(), control_type: l.control_type === "System-Specific", planned_date: !l.planned_date };
    const changes: ControlImport["changes"] = {};
    for (const k of Object.keys(want) as ControlField[]) {
      if (!want[k] || want[k] === have[k]) continue;
      if (mode === "fill" && !empty[k]) continue;
      changes[k] = [have[k], want[k]];
    }
    out.push({ control: id, acronym, action: Object.keys(changes).length ? "Update" : "Same", changes });
  }
  return out;
}

/* ---------- POA&Ms ---------- */

export type RemotePoamFull = { poamId: number; displayPoamId?: number | undefined; externalUid?: string | null; status?: string; vulnerabilityDescription?: string; sourceIdentifyingVulnerability?: string; pocOrganization?: string; pocFirstName?: string; pocLastName?: string;
  resources?: string; controlAcronym?: string; severity?: string; likelihood?: string; impact?: string; scheduledCompletionDate?: number | null; completionDate?: number | null; comments?: string; recommendations?: string; mitigations?: string };
/** Readers for eMASS control and POA&M lists: a POA&M without a numeric poamId is dropped, and a field of the wrong type is left out. */
export const readControls = (items: unknown[]): RemoteControl[] => readItems(items, {}, {
  acronym: "string", implementationStatus: "string|null", implementationNarrative: "string|null", responsibleEntities: "string|null",
  controlDesignation: "string|null", estimatedCompletionDate: "number|null", naJustification: "string|null" });
export const readPoamsFull = (items: unknown[]): RemotePoamFull[] => readItems(items, { poamId: "number" }, {
  displayPoamId: "number", externalUid: "string|null", status: "string", vulnerabilityDescription: "string", sourceIdentifyingVulnerability: "string",
  pocOrganization: "string", pocFirstName: "string", pocLastName: "string", resources: "string", controlAcronym: "string", severity: "string",
  likelihood: "string", impact: "string", scheduledCompletionDate: "number|null", completionDate: "number|null", comments: "string",
  recommendations: "string", mitigations: "string" });
export type PoamDraftIn = { weakness: string; description: string; control: string | null; source: string; severity: string; likelihood: string | null; impact: string | null; status: string; poc: string; resources: string; scheduled_completion: string | null; remediation_plan: string; risk_acceptance: string; completed_at: string | null };
export type PoamImport = { remote: RemotePoamFull; action: "Import" | "Link" | "Linked"; localId?: number; draft?: PoamDraftIn };

export function poamStatusFromEmass(s: string) {
  if (s === "Risk Accepted") return "Risk Accepted";
  if (s === "Completed") return "Completed";
  if (s === "Not Applicable" || s === "Archived") return "Closed";
  return "Ongoing";
}

export function poamDraft(r: RemotePoamFull): PoamDraftIn {
  const desc = str(r.vulnerabilityDescription);
  const [first, ...rest] = desc.split("\n");
  const st = poamStatusFromEmass(str(r.status));
  const sev = RISK.includes(str(r.severity)) ? str(r.severity) : "Moderate";
  const poc = [str(r.pocFirstName), str(r.pocLastName)].filter(Boolean).join(" ") || str(r.pocOrganization);
  return {
    weakness: (first || `eMASS POA&M ${r.displayPoamId ?? r.poamId}`).slice(0, 300), description: rest.join("\n").trim(),
    control: acronymToId(str(r.controlAcronym)) || null, source: str(r.sourceIdentifyingVulnerability).slice(0, 300) || "eMASS",
    severity: sev, likelihood: RISK.includes(str(r.likelihood)) ? str(r.likelihood) : null, impact: RISK.includes(str(r.impact)) ? str(r.impact) : null,
    status: st, poc: poc.slice(0, 200), resources: str(r.resources).slice(0, 250),
    scheduled_completion: fromUnix(r.scheduledCompletionDate), remediation_plan: (str(r.recommendations) || str(r.mitigations)).slice(0, 4000),
    risk_acceptance: st === "Risk Accepted" ? str(r.comments).slice(0, 4000) : "", completed_at: st === "Completed" ? fromUnix(r.completionDate) : null,
  };
}

/** Remote items not yet tracked here are imported; ones carrying this system's External UID are linked to the local item. */
export function poamImportPlan(local: { id: number; emass_poam_id: number | null }[], remote: RemotePoamFull[], tag: string): PoamImport[] {
  const linked = new Set(local.map((l) => l.emass_poam_id).filter(Boolean));
  // A local item takes one link: never over one it already has, and not twice in one import. An item naming a local
  // item that is already linked is a copy of it, so it counts as tracked (not imported as a second item).
  const ids = new Set(local.map((l) => l.id));
  const free = new Set(local.filter((l) => !l.emass_poam_id).map((l) => l.id));
  return remote.map((r) => {
    if (linked.has(r.poamId)) return { remote: r, action: "Linked" };
    const m = str(r.externalUid).match(new RegExp(`^${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`));
    if (m && free.delete(Number(m[1]))) return { remote: r, action: "Link", localId: Number(m[1]) };
    if (m && ids.has(Number(m[1]))) return { remote: r, action: "Linked", localId: Number(m[1]) };
    return { remote: r, action: "Import", draft: poamDraft(r) };
  });
}
