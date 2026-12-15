// Read an OSCAL plan of action and milestones or assessment results (JSON, OSCAL 1.0 or 1.1) and plan what it would
// change in a system. Pure. Field names and allowed values follow NIST's OSCAL metaschema (usnistgov/OSCAL,
// oscal_assessment-common_metaschema.xml): risk-status open, investigating, remediating, deviation-requested,
// deviation-approved, closed; finding target type objective-id or statement-id with status state satisfied or
// not-satisfied (reason pass, fail, other). Built for exchange with GRC tools (docs/GRC-SYNC-DESIGN.md): every import is a
// plan, records keep the other tool's UUID, and nothing that needs an approval in RAMP is applied without one.

import { isDate } from "./accred-core.ts";

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** The calendar day an OSCAL date or date-time names; null for anything that isn't a real date (2026-02-30). */
const day = (v: unknown) => { const m = str(v).match(/^(\d{4}-\d{2}-\d{2})/); return m && isDate(m[1]) ? m[1] : null; };
/** The first of each UUID: a second item with the same UUID would be imported twice and then match neither on update. */
const firstByUuid = <T extends { uuid: string }>(xs: T[]) => { const seen = new Set<string>(); return xs.filter((x) => !seen.has(x.uuid) && !!seen.add(x.uuid)); };
const prop = (o: J, name: string) => str(arr(o.props).find((p) => str(p.name).toLowerCase() === name)?.value);
/** "AC-2(1)", "ac-2.1", "ac-2_obj.a" → "ac-2.1" / "ac-2"; "" when not a control id. */
export function controlFrom(v: string): string {
  const t = v.trim().toLowerCase();
  const m = t.match(/^([a-z]{2})-(\d+)(?:[.(](\d+)\)?)?/);
  return m ? `${m[1]}-${m[2]}${m[3] ? `.${m[3]}` : ""}` : "";
}

const RISK_SCALE = ["Very Low", "Low", "Moderate", "High", "Very High"];
/** OSCAL risk-status → RAMP POA&M status. Deviation-requested stays Ongoing: RAMP records acceptance only when decided. */
export const STATUS_FROM_OSCAL: Record<string, string> = { open: "Open", investigating: "Open", remediating: "Ongoing", "deviation-requested": "Ongoing", "deviation-approved": "Risk Accepted", closed: "Completed" };

export type OscalPoamItem = {
  uuid: string; title: string; description: string; control: string | null; severity: string | null; likelihood?: string | null; impact?: string | null; status: string | null; statusOrig: string;
  deadline: string | null; remediation: string; milestones: { title: string; date: string | null }[]; remarks: string; ownId: number | null;
};
export type ParsedPoam = { title: string; oscalVersion: string; items: OscalPoamItem[]; warnings: string[] };

export function parsePoam(json: unknown): ParsedPoam {
  const root = obj(obj(json)["plan-of-action-and-milestones"]);
  if (!Object.keys(root).length) throw new Error('Not an OSCAL plan of action and milestones: there is no "plan-of-action-and-milestones" object. XML and YAML need converting to JSON first.');
  const md = obj(root.metadata), warnings: string[] = [];
  const risks = new Map(arr(root.risks).map((r) => [str(r.uuid), r]));
  let unknownStatus = 0, noSeverity = 0, dangling = 0, fromRisk = 0;
  const oddFacet = new Set<string>();
  /**
   * Likelihood, impact, severity and risk facets of a risk's characterizations (NIST's names; FedRAMP uses likelihood,
   * impact and risk). Values count only when they are RAMP levels; a facet marked state=adjusted (residual) wins.
   */
  const facets = (rk: J) => {
    const out: Record<string, { v: string; adjusted: boolean }> = {};
    for (const ch of arr(rk.characterizations)) for (const f of arr(ch.facets)) {
      const name = str(f.name).toLowerCase(); if (!["likelihood", "impact", "severity", "risk"].includes(name)) continue;
      const raw = str(f.value), v = RISK_SCALE.find((x) => x.toLowerCase() === raw.toLowerCase());
      if (!v) { if (raw) oddFacet.add(`${name} "${raw}"`); continue; }
      const adjusted = arr(f.props).some((pp) => str(pp.name) === "state" && str(pp.value) === "adjusted");
      if (!out[name] || adjusted || !out[name].adjusted) out[name] = { v, adjusted };
    }
    return out;
  };
  const items: OscalPoamItem[] = arr(root["poam-items"]).map((it) => {
    const refs = arr(it["related-risks"]).map((x) => str(x["risk-uuid"])).filter(Boolean);
    if (refs.some((u) => !risks.has(u))) dangling++;
    const rk = refs.map((u) => risks.get(u)).find(Boolean) ?? {};
    const fc = facets(rk);
    const st = str(rk.status).toLowerCase();
    const status = st ? STATUS_FROM_OSCAL[st] ?? null : null;
    if (st && !status) unknownStatus++;
    const sevRaw = prop(rk, "severity") || prop(it, "severity");
    let severity = RISK_SCALE.find((x) => x.toLowerCase() === sevRaw.toLowerCase()) ?? fc.severity?.v ?? null;
    if (!severity && fc.risk) { severity = fc.risk.v; fromRisk++; }
    if (!severity) noSeverity++;
    const rem = arr(rk.remediations)[0] ?? {};
    const own = arr(it.props).find((p) => str(p.name) === "POAM-ID" && str(p.ns) === "https://fedramp.gov/ns/oscal");
    return {
      uuid: str(it.uuid), title: (str(it.title) || str(rk.title)).slice(0, 300), description: str(it.description) || str(rk.description),
      control: controlFrom(prop(rk, "control-id") || prop(it, "control-id")) || null, severity, likelihood: fc.likelihood?.v ?? null, impact: fc.impact?.v ?? null, status, statusOrig: st,
      deadline: day(rk.deadline), remediation: str(rem.description).slice(0, 4000),
      milestones: arr(rem.tasks).filter((t) => !str(t.type) || str(t.type) === "milestone").map((t) => ({ title: str(t.title).slice(0, 500), date: day(obj(obj(t.timing)["on-date"]).date) })).filter((m) => m.title),
      remarks: str(it.remarks), ownId: own && /^\d+$/.test(str(own.value)) ? Number(str(own.value)) : null,
    };
  }).filter((i) => i.uuid && i.title);
  const unique = firstByUuid(items);
  if (unique.length < items.length) warnings.push(`${items.length - unique.length} item(s) repeat a UUID used earlier in the file; only the first of each is read.`);
  items.splice(0, items.length, ...unique);
  if (!items.length) warnings.push("The file has no POA&M items with a UUID and a title.");
  if (unknownStatus) warnings.push(`${unknownStatus} item(s) have a risk status outside OSCAL's list; their status is left as it is here (new items start Open).`);
  if (dangling) warnings.push(`${dangling} item(s) point at a risk the file doesn't contain; their status, severity and due date come only from what is there.`);
  if (fromRisk) warnings.push(`${fromRisk} item(s) have no severity, so their risk rating (the risk's "risk" facet) is used as the severity.`);
  if (oddFacet.size) warnings.push(`Likelihood, impact or risk ratings that aren't RAMP levels (Very Low to Very High), left out: ${[...oddFacet].slice(0, 8).join(", ")}.`);
  if (noSeverity) warnings.push(`${noSeverity} item(s) have no severity RAMP recognizes (Very Low to Very High); new items start Moderate and existing ones keep theirs.`);
  return { title: str(md.title), oscalVersion: str(md["oscal-version"]), items, warnings };
}

export type LocalPoam = { id: number; weakness: string; description: string; control_id: string | null; severity: string; likelihood?: string | null; impact?: string | null; status: string; scheduled_completion: string | null; remediation_plan: string; ext_id: string | null };
export type PoamChange = { field: "weakness" | "description" | "control_id" | "severity" | "likelihood" | "impact" | "scheduled_completion" | "remediation_plan"; from: string; to: string };
export type PoamPlanRow = {
  item: OscalPoamItem; action: "Import" | "Update" | "Same" | "Own"; localId?: number; changes: PoamChange[];
  /** A status the item would move to: applied directly, or as a closure request when RAMP needs one. */
  status?: { from: string; to: string } | null; reason?: string;
};

/**
 * Items carrying a UUID already linked here update that item; items RAMP exported itself are recognized and left alone;
 * the rest are imported. "fill" changes only empty local fields, "overwrite" replaces them. Status is never part of a
 * field change: an open-to-closed move is planned separately so the apply step can route it through closure approval.
 */
export function poamPlan(items: OscalPoamItem[], local: LocalPoam[], mode: "fill" | "overwrite", ownUuid: (id: number) => string): PoamPlanRow[] {
  const byExt = new Map(local.filter((l) => l.ext_id).map((l) => [l.ext_id!, l]));
  const ids = new Map(local.map((l) => [l.id, l]));
  return items.map((item) => {
    if (item.ownId != null && ids.has(item.ownId) && ownUuid(item.ownId) === item.uuid) return { item, action: "Own", localId: item.ownId, changes: [], reason: "Exported from this system by RAMP" };
    const l = byExt.get(item.uuid);
    if (!l) return { item, action: "Import", changes: [] };
    const want: [PoamChange["field"], string | null | undefined][] = [["weakness", item.title], ["description", item.description], ["control_id", item.control], ["severity", item.severity], ["likelihood", item.likelihood], ["impact", item.impact], ["scheduled_completion", item.deadline], ["remediation_plan", item.remediation]];
    const changes: PoamChange[] = [];
    for (const [field, to] of want) {
      if (!to) continue;
      const from = (field === "control_id" ? (l.control_id ?? "").replace(/^r4_/, "") : String((l as Record<string, unknown>)[field] ?? "")).trim();
      if (from === to || (mode === "fill" && from)) continue;
      changes.push({ field, from, to });
    }
    const status = item.status && item.status !== l.status && !(l.status === "Closed" && item.status === "Completed") ? { from: l.status, to: item.status } : null;
    return { item, action: changes.length || status ? "Update" : "Same", localId: l.id, changes, status };
  });
}

/* ---------- assessment results ---------- */

export type OscalFinding = { uuid: string; control: string; objective: string; result: "Satisfied" | "Other Than Satisfied" | "Not Applicable"; finding: string; evidence: string };
export type OscalResult = { uuid: string; title: string; description: string; start: string | null; end: string | null; findings: OscalFinding[]; skipped: number };
export type ParsedAr = { title: string; oscalVersion: string; results: OscalResult[]; warnings: string[] };

/** A finding's target: an objective-id ("ac-2_obj.a") is kept as the objective; a bare control or statement-id is the whole control. */
export function targetOf(type: string, id: string): { control: string; objective: string } | null {
  const control = controlFrom(id);
  if (!control) return null;
  const t = id.trim().toLowerCase();
  // NIST catalogs name a control's objective root "<control>_obj"; RAMP records that as the whole control.
  return { control, objective: type === "objective-id" && t.startsWith(`${control}_obj`) && t !== `${control}_obj` ? t : "" };
}

export function parseAr(json: unknown): ParsedAr {
  const root = obj(obj(json)["assessment-results"]);
  if (!Object.keys(root).length) throw new Error('Not OSCAL assessment results: there is no "assessment-results" object. XML and YAML need converting to JSON first.');
  const md = obj(root.metadata), warnings: string[] = [];
  let noTarget = 0;
  const results: OscalResult[] = arr(root.results).map((r) => {
    const obs = new Map(arr(r.observations).map((o) => [str(o.uuid), str(o.description)]));
    let skipped = 0;
    const findings: OscalFinding[] = [];
    for (const f of arr(r.findings)) {
      const tg = obj(f.target), t = targetOf(str(tg.type), str(tg["target-id"]));
      const state = str(obj(tg.status).state), reason = str(obj(tg.status).reason);
      if (!t || (state !== "satisfied" && state !== "not-satisfied")) { skipped++; noTarget++; continue; }
      const result = reason === "not-applicable" ? "Not Applicable" : state === "satisfied" ? "Satisfied" : "Other Than Satisfied";
      const evidence = arr(f["related-observations"]).map((x) => obs.get(str(x["observation-uuid"]))).filter(Boolean).join("\n").slice(0, 8000);
      findings.push({ uuid: str(f.uuid), control: t.control, objective: t.objective, result, finding: result === "Other Than Satisfied" ? (str(f.description) || str(f.title)).slice(0, 8000) : "", evidence });
    }
    return { uuid: str(r.uuid), title: (str(r.title) || "Imported assessment").slice(0, 300), description: str(r.description), start: day(r.start), end: day(r.end), findings, skipped };
  }).filter((r) => r.uuid);
  const unique = firstByUuid(results);
  if (unique.length < results.length) warnings.push(`${results.length - unique.length} result(s) repeat a UUID used earlier in the file; only the first of each is read.`);
  results.splice(0, results.length, ...unique);
  if (!results.length) warnings.push("The file has no results with a UUID.");
  if (noTarget) warnings.push(`${noTarget} finding(s) don't target a control objective or statement with a satisfied / not-satisfied state, and are left out.`);
  return { title: str(md.title), oscalVersion: str(md["oscal-version"]), results, warnings };
}

export type LocalAssessment = { id: number; status: string; ext_id: string | null };
export type ArPlanRow = { result: OscalResult; action: "Create" | "Update" | "Skip" | "Own"; localId?: number | undefined; inScope: number; outOfScope: string[]; reason?: string };

/**
 * Each result becomes one assessment, In Progress, so control status changes only when someone marks it Complete in RAMP.
 * A result already imported updates its assessment unless that is Complete; results RAMP exported itself are left alone.
 * Findings for controls not selected for the system are listed and left out.
 */
export function arPlan(results: OscalResult[], local: LocalAssessment[], selected: Set<string>, ownUuid: (id: number) => string): ArPlanRow[] {
  const byExt = new Map(local.filter((l) => l.ext_id).map((l) => [l.ext_id!, l]));
  return results.map((result) => {
    const own = local.find((l) => ownUuid(l.id) === result.uuid);
    const outOfScope = [...new Set(result.findings.filter((f) => !selected.has(f.control)).map((f) => f.control))];
    const inScope = result.findings.filter((f) => selected.has(f.control)).length;
    if (own) return { result, action: "Own", localId: own.id, inScope, outOfScope, reason: "Exported from this system by RAMP" };
    const l = byExt.get(result.uuid);
    if (!inScope) return { result, action: "Skip", localId: l?.id, inScope, outOfScope, reason: "No finding is for a control selected for this system" };
    if (!l) return { result, action: "Create", inScope, outOfScope };
    if (l.status === "Complete") return { result, action: "Skip", localId: l.id, inScope, outOfScope, reason: "Already imported, and that assessment is Complete; reopen it to change results" };
    return { result, action: "Update", localId: l.id, inScope, outOfScope };
  });
}
