// eMASS REST API push: request bodies, sync planning and response handling. Pure; no network or database.
// Contract: eMASS REST API OpenAPI specification v3.22 (MITRE emass_client, docs/eMASSRestOpenApi.yaml):
// - POST/PUT /api/systems/{systemId}/poams take arrays; required: status, vulnerabilityDescription,
//   sourceIdentifyingVulnerability, pocOrganization, resources (PUT also poamId, displayPoamId).
// - POST/PUT /api/systems/{systemId}/poams/{poamId}/milestones take arrays of {description, scheduledCompletionDate} (+ milestoneId on PUT).
// - POST /api/systems/{systemId}/test-results takes an array of {assessmentProcedure, testedBy, testDate, description, complianceStatus}.
// - Dates are Unix time. Responses: { meta, data: [{ success, errors, ... }] }.
import crypto from "node:crypto";
import { controlAcronym, emassStatus, residualRisk, securityChecks, vulnDescription, lastFirst, compliance, type PoamIn, type Milestone, type TestIn } from "./emass-core.ts";
import { readItems } from "./guards-core.ts";

export const BATCH = 50;
const RISK = ["Very Low", "Low", "Moderate", "High", "Very High"];
const risk = (v: string | null | undefined) => (v && RISK.includes(v) ? v : undefined);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** YYYY-MM-DD → Unix seconds at 12:00 UTC, so the date reads the same in every U.S. time zone. */
export function unixDate(d: string | null | undefined): number | undefined {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) / 1000 : undefined;
}

export const chunk = <T>(a: T[], n = BATCH): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export const hash = (o: unknown) => crypto.createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 32);

export type LocalMilestone = Milestone & { id: number; emass_milestone_id: number | null; emass_hash: string | null };
export type LocalPoam = Omit<PoamIn, "milestones"> & { emass_poam_id: number | null; emass_display_id: number | null; emass_hash: string | null; milestones: LocalMilestone[] };
export type RemotePoam = { poamId: number; displayPoamId?: number; externalUid?: string | null; status?: string; reviewStatus?: string };

type PoamBody = Record<string, string | number | boolean | undefined | { description: string; scheduledCompletionDate: number }[]>;

/** Fields common to POST and PUT. scheduledCompletionDate is only sent on create: eMASS locks it once an item exists. */
function poamFields(p: PoamIn, o: { org: string; uid: string }): PoamBody {
  const st = emassStatus(p.status);
  const comments = [st === "Risk Accepted" ? p.risk_acceptance : "", st === "Risk Accepted" && p.acceptance_expires ? `Risk acceptance expires ${p.acceptance_expires.slice(0, 10)}.` : "", st === "Completed" ? `Completed ${p.completed_at?.slice(0, 10) ?? ""}.` : "", `RAMP item ${o.uid}.`].filter(Boolean).join("\n");
  return {
    externalUid: o.uid,
    status: st,
    vulnerabilityDescription: clip(vulnDescription(p), 2000),
    sourceIdentifyingVulnerability: clip([p.source, p.assessment].filter(Boolean).join(": ") || "RAMP", 2000),
    pocOrganization: clip([o.org, p.poc].filter(Boolean).join(" / ") || o.org, 100),
    resources: clip(p.resources, 250),
    controlAcronym: controlAcronym(p.control) || undefined,
    securityChecks: securityChecks(p) || undefined,
    severity: risk(p.severity), rawSeverity: risk(p.severity), likelihood: risk(p.likelihood), impact: risk(p.impact),
    residualRiskLevel: residualRisk(p.likelihood, p.impact) || undefined,
    recommendations: p.remediation_plan ? clip(p.remediation_plan, 2000) : undefined,
    comments: clip(comments, 2000),
    completionDate: st === "Completed" ? unixDate(p.completed_at) : undefined,
  };
}

const strip = (o: PoamBody) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));

export const milestoneBody = (m: Milestone) => ({ description: clip(m.description, 2000), scheduledCompletionDate: unixDate(m.due_date)! });

export function poamPostBody(p: PoamIn, o: { org: string; uid: string }) {
  const st = emassStatus(p.status);
  const ra = st === "Risk Accepted";
  return strip({
    ...poamFields(p, o),
    scheduledCompletionDate: ra ? undefined : unixDate(p.scheduled_completion),
    milestones: ra ? undefined : p.milestones.filter((m) => m.due_date).map(milestoneBody),
  });
}

export function poamPutBody(p: PoamIn, o: { org: string; uid: string; systemId: number; poamId: number; displayPoamId: number }) {
  return strip({ systemId: o.systemId, poamId: o.poamId, displayPoamId: o.displayPoamId, ...poamFields(p, o) });
}

export type PoamProblem = { level: "Error" | "Warning"; message: string };

/** Problems that make eMASS reject the item (Error) or that change what is sent (Warning). */
export function poamProblems(p: PoamIn, org: string, existing: boolean): PoamProblem[] {
  const st = emassStatus(p.status), out: PoamProblem[] = [];
  const e = (m: string) => out.push({ level: "Error", message: m }), w = (m: string) => out.push({ level: "Warning", message: m });
  if (!org && !p.poc) e("No Office/Org: set the organization name in Settings or a point of contact.");
  if (!p.resources.trim()) e("Resources Required is empty.");
  if (!existing && (st === "Ongoing" || st === "Completed")) {
    if (!p.scheduled_completion) e("Needs a scheduled completion date.");
    if (!p.milestones.some((m) => m.due_date)) e("Needs at least one milestone with a due date.");
  }
  if (st === "Completed" && !p.completed_at) e("Completed item has no completion date.");
  if (st === "Completed" && p.completed_at && p.completed_at.slice(0, 10) > new Date().toISOString().slice(0, 10)) e("Completion date is in the future.");
  if (st === "Risk Accepted" && !p.risk_acceptance.trim()) e("Risk Accepted item needs the AO's risk acceptance rationale (sent as comments).");
  if (!risk(p.severity)) w(`Severity "${p.severity}" is not on the eMASS scale; it is left blank.`);
  if (p.resources.length > 250) w("Resources Required is cut to 250 characters.");
  if (st === "Risk Accepted" && (p.milestones.length || p.scheduled_completion)) w("Risk Accepted items are sent without a scheduled date or milestones, as eMASS requires.");
  if (p.milestones.some((m) => !m.due_date)) w("Milestones without a due date are not sent.");
  if (existing) w("The scheduled completion date is not changed on existing items; use an extension request in eMASS.");
  return out;
}

export type PoamAction = { item: LocalPoam; uid: string; action: "Create" | "Update" | "Unchanged" | "Blocked"; problems: PoamProblem[]; remote?: RemotePoam | undefined; body?: ReturnType<typeof poamPostBody>; bodyHash?: string;
  milestones: { create: LocalPoam["milestones"]; update: LocalPoam["milestones"] } };

/** Decide what to send for each local item. Remote items are matched by eMASS poamId, then by externalUid (items created from the import workbook carry the same UID). */
export function planPoams(items: LocalPoam[], remote: RemotePoam[], o: { org: string; tag: string; systemId: number }): PoamAction[] {
  const byId = new Map(remote.map((r) => [r.poamId, r]));
  const byUid = new Map(remote.filter((r) => r.externalUid).map((r) => [r.externalUid!, r]));
  const byDisplay = new Map(remote.filter((r) => r.displayPoamId).map((r) => [r.displayPoamId!, r]));
  return items.map((p) => {
    const uid = `${o.tag}-${p.id}`;
    const r = (p.emass_poam_id ? byId.get(p.emass_poam_id) : undefined) ?? (p.emass_display_id ? byDisplay.get(p.emass_display_id) : undefined) ?? byUid.get(uid);
    const problems = poamProblems(p, o.org, !!r);
    const ms = emassStatus(p.status) === "Risk Accepted" ? [] : p.milestones.filter((m) => m.due_date);
    const milestones = r
      ? { create: ms.filter((m) => !m.emass_milestone_id), update: ms.filter((m) => m.emass_milestone_id && m.emass_hash !== hash(milestoneBody(m))) }
      : { create: [], update: [] };
    if (problems.some((x) => x.level === "Error")) return { item: p, uid, action: "Blocked", problems, remote: r, milestones };
    if (!r) { const body = poamPostBody(p, { org: o.org, uid }); return { item: p, uid, action: "Create", problems, body, bodyHash: hash(poamPutBody(p, { org: o.org, uid, systemId: o.systemId, poamId: 0, displayPoamId: 0 })), milestones }; }
    if (r.status === "Archived") return { item: p, uid, action: "Blocked", problems: [...problems, { level: "Error", message: "The eMASS item is Archived and cannot be updated." }], remote: r, milestones };
    const put = poamPutBody(p, { org: o.org, uid, systemId: o.systemId, poamId: r.poamId, displayPoamId: r.displayPoamId ?? 0 });
    const h = hash({ ...put, poamId: 0, displayPoamId: 0 });
    const same = h === p.emass_hash && !milestones.create.length && !milestones.update.length;
    return { item: p, uid, action: same ? "Unchanged" : "Update", problems, remote: r, body: put as ReturnType<typeof poamPostBody>, bodyHash: h, milestones };
  });
}

export type ApiItemResult = { success?: boolean; errors?: unknown; poamId?: number; externalUid?: string; milestoneId?: number; cci?: string; acronym?: string };

/** Readable text from an eMASS errors value (array of strings or objects, or null). */
export function errorText(e: unknown): string {
  if (!e) return "";
  if (typeof e === "string") return e;
  if (Array.isArray(e)) return e.map(errorText).filter(Boolean).join("; ");
  if (typeof e === "object") return Object.values(e as Record<string, unknown>).map(errorText).filter(Boolean).join(" ");
  return String(e);
}

/** Pull the per-item results out of a response body; throws with eMASS's message when the call failed as a whole. */
export function responseItems(status: number, body: unknown): ApiItemResult[] {
  const b = body as { meta?: { code?: number; errorMessage?: string }; data?: unknown; code?: number; errorMessage?: string } | null;
  if (status >= 400 || !b) {
    const msg = b?.meta?.errorMessage ?? b?.errorMessage ?? "";
    const hint = status === 401 ? " Check the API key and client certificate." : status === 403 ? " The user-uid lacks permission on this system in eMASS." : status === 490 ? " The batch was too large." : "";
    throw new Error(`eMASS returned HTTP ${status}${msg ? `: ${msg}` : ""}.${hint}`);
  }
  return Array.isArray(b.data) ? (b.data as ApiItemResult[]) : [];
}

/* Readers for eMASS list responses: an item without its numeric ID is dropped, and a field of the wrong type is left out. */
export const readSystems = (items: unknown[]) => readItems(items, { systemId: "number" }, { name: "string|null", acronym: "string|null" });
export const readRemotePoams = (items: unknown[]): RemotePoam[] =>
  readItems(items, { poamId: "number" }, { displayPoamId: "number", externalUid: "string|null", status: "string", reviewStatus: "string" });
export const readMilestones = (items: unknown[]) => readItems(items, { milestoneId: "number", description: "string" }, { scheduledCompletionDate: "number|null" });

/* ---------- test results ---------- */

export type TestPlanRow = { control: string; cci: string; ap: string | null; body?: { assessmentProcedure: string; testedBy: string; testDate: number; description: string; complianceStatus: string }; hash?: string; action: "Send" | "Unchanged" | "No AP" | "Blocked"; problem?: string };

/** One row per CCI of each assessed control, sent against the eMASS assessment procedure mapped to that CCI. */
export function planTests(tests: TestIn[], apByCci: Map<string, string>, sent: Map<string, string>): TestPlanRow[] {
  const out: TestPlanRow[] = [];
  for (const t of tests) {
    const description = clip([t.methods ? `Method: ${t.methods}.` : "", t.evidence, t.finding ? `Finding: ${t.finding}` : ""].filter(Boolean).join("\n"), 4000) || `${compliance(t.result)} per RAMP assessment.`;
    const testDate = unixDate(t.date);
    const testedBy = clip(lastFirst(t.testedBy), 100);
    for (const cci of t.ccis.length ? t.ccis : [""]) {
      const ap = (cci && apByCci.get(cci)) || null;
      const control = controlAcronym(t.control);
      if (!ap) { out.push({ control, cci, ap, action: "No AP", problem: cci ? "No eMASS assessment procedure is mapped to this CCI." : "The control has no CCI in the DISA CCI list." }); continue; }
      if (!testDate || !testedBy) { out.push({ control, cci, ap, action: "Blocked", problem: !testDate ? "No test date." : "No tester name." }); continue; }
      const body = { assessmentProcedure: ap, testedBy, testDate, description, complianceStatus: compliance(t.result) };
      const h = hash(body);
      out.push({ control, cci, ap, body, hash: h, action: sent.get(ap) === h ? "Unchanged" : "Send" });
    }
  }
  return out;
}

/** CCI → assessment procedure pairs from a CSV with "CCI" and "AP Acronym" (or "Assessment Procedure") columns. */
export function apMapFromRows(rows: string[][]): { pairs: [string, string][]; error?: string } {
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const ci = head.findIndex((h) => h === "cci" || h === "cci number" || h === "cci id");
  const ai = head.findIndex((h) => /^(ap acronym|assessment procedure|ap|ap number)$/.test(h));
  if (ci < 0 || ai < 0) return { pairs: [], error: 'The CSV needs a "CCI" column and an "AP Acronym" column.' };
  const pairs: [string, string][] = [];
  for (const r of rows.slice(1)) {
    const raw = (r[ci] ?? "").trim(), ap = (r[ai] ?? "").trim();
    const m = raw.match(/^(?:CCI-)?(\d{1,6})$/i);
    if (m && /^[A-Z]{2,3}-\d+[\w().-]*$/i.test(ap) && ap.length <= 40) pairs.push([`CCI-${(m[1] ?? "").padStart(6, "0")}`, ap.toUpperCase()]);
  }
  return { pairs };
}

/* ---------- control implementation plan ---------- */
// PUT /api/systems/{systemId}/controls: required acronym, responsibleEntities, controlDesignation, estimatedCompletionDate,
// implementationNarrative; Planned/Implemented also need the six slcm* fields; Not Applicable needs naJustification.

export const SLCM_FREQUENCIES = ["Constantly", "Daily", "Weekly", "Monthly", "Quarterly", "Semi-Annually", "Annually", "Every Two Years", "Every Three Years", "Undetermined"] as const;
export const SLCM_METHODS = ["Automated", "Semi-Automated", "Manual", "Undetermined"] as const;
export type Slcm = { responsible: string; criticality: string; frequency: string; method: string; reporting: string; tracking: string; comments: string };
export const SLCM_FIELDS = ["responsible", "criticality", "frequency", "method", "reporting", "tracking", "comments"] as const;

export type ControlIn = { control_id: string; included: number; control_type: string; inherited_from: number | null; impl_status: string; impl_statement: string; responsible_role: string; planned_date: string | null; tailoring_justification: string; updated_at: string };

/** RAMP implementation status → eMASS implementationStatus. */
export function emassImplStatus(s: string) {
  if (s === "Implemented" || s === "Alternative Implementation") return "Implemented";
  if (s === "Not Applicable") return "Not Applicable";
  return "Planned";
}

export type ControlPlanRow = { control: string; acronym: string; action: "Send" | "Unchanged" | "Skipped" | "Blocked"; reason?: string; body?: Record<string, string | number>; hash?: string };

export function planControls(rows: ControlIn[], slcm: Slcm | null, sent: Map<string, string>): ControlPlanRow[] {
  return rows.map((r): ControlPlanRow => {
    const acronym = controlAcronym(r.control_id);
    const base = { control: r.control_id, acronym };
    if (!r.included) return { ...base, action: "Skipped", reason: "Tailored out of the baseline." };
    if (r.control_type === "Common" && r.inherited_from) return { ...base, action: "Skipped", reason: "Inherited from a common control provider; eMASS takes it from the provider's record." };
    const status = emassImplStatus(r.impl_status);
    const narrative = r.impl_statement.trim();
    const na = status === "Not Applicable";
    const problems: string[] = [];
    const responsible = r.responsible_role.trim() || slcm?.responsible.trim() || "";
    if (!responsible) problems.push("No responsible role, and no default responsible entities set.");
    if (!narrative && !(na && r.tailoring_justification.trim())) problems.push("No implementation statement.");
    const date = r.planned_date ?? (status !== "Planned" ? r.updated_at.slice(0, 10) : null);
    if (!date) problems.push("Planned control has no planned completion date.");
    if (!na && (!slcm || !slcm.criticality || !slcm.frequency || !slcm.method || !slcm.reporting || !slcm.tracking || !slcm.comments)) problems.push("Continuous monitoring (SLCM) defaults are not set.");
    if (problems.length) return { ...base, action: "Blocked", reason: problems.join(" ") };
    const body: Record<string, string | number> = {
      acronym, responsibleEntities: clip(responsible, 2000), controlDesignation: r.control_type === "Common" ? "Common" : r.control_type === "Hybrid" ? "Hybrid" : "System-Specific",
      estimatedCompletionDate: unixDate(date)!, implementationNarrative: clip(narrative || r.tailoring_justification.trim(), 2000), implementationStatus: status,
    };
    if (na) body.naJustification = clip(r.tailoring_justification.trim() || narrative, 2000);
    else Object.assign(body, { slcmCriticality: clip(slcm!.criticality, 2000), slcmFrequency: slcm!.frequency, slcmMethod: slcm!.method, slcmReporting: clip(slcm!.reporting, 2000), slcmTracking: clip(slcm!.tracking, 2000), slcmComments: clip(slcm!.comments, 4000) });
    const h = hash(body);
    return { ...base, action: sent.get(r.control_id) === h ? "Unchanged" : "Send", body, hash: h };
  });
}
