import "server-only";
import { ctlEvidenceRows } from "./ctl-evidence";
import { evidenceGap } from "./ctl-evidence-core";
import { planState } from "./impl-plan-core";
import crypto from "node:crypto";
import { all, getSetting } from "./db";
import { systemControls, overallImpact, effImpl, effAssess, baselineName, type System } from "./systems";
import { bareId } from "./rev";
import { roleName } from "./rmf";
import { facilities, facilityLocation } from "./facility";

import { csv } from "./table-core";
import { agencyMarksFor } from "./agency-frequency";
import { markLabels } from "./agency-marks-core";
const OSCAL_VERSION = "1.1.2";
/** Stable UUIDs (RFC 4122 v5-style) so repeated exports keep identifiers. */
export function uuidFor(...parts: (string | number)[]) {
  const h = crypto.createHash("sha1").update("rmf-tracker:" + parts.join(":")).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
const now = () => new Date().toISOString();
const fips = (v: string | null) => (v ? `fips-199-${v.toLowerCase()}` : "fips-199-low");
const IMPL: Record<string, string> = { Implemented: "implemented", "Partially Implemented": "partial", Planned: "planned", "Alternative Implementation": "alternative", "Not Applicable": "not-applicable", "Not Implemented": "planned" };
/** NIST's baseline profile at the system's level; FedRAMP's LI-SaaS is tailored from Low. */
const profileLevel = (b: string | null, overall?: string | null) => { const l = b?.split("-").slice(1).join("-") ?? "moderate"; return (l === "li-saas" ? "low" : l === "cia" ? (overall ?? "moderate").toLowerCase() : l).toUpperCase(); };
/** OSCAL's identifier for SP 800-60 Vol. 2 Rev. 1 as an information type categorization system. */
export const SP80060 = "https://doi.org/10.6028/NIST.SP.800-60v2r1";
const PROFILE_HREF = (s: System) => s.control_rev === "rev4"
  ? `https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev4/json/NIST_SP-800-53_rev4_${profileLevel(s.baseline, overallImpact(s))}-baseline_profile.json`
  : `https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_${profileLevel(s.baseline, overallImpact(s))}-baseline_profile.json`;

/**
 * Remarks on import-profile when the system's baseline isn't NIST's: CNSSI publishes no OSCAL profile, and FedRAMP's are no
 * longer at a stable published location, so the href stays NIST's profile and these say what actually selected the controls.
 */
export const profileRemarks = (s: Pick<System, "baseline" | "control_rev"> & Parameters<typeof overallImpact>[0]) => {
  const b = s.baseline;
  if (!b || b.startsWith("nist-") || b.startsWith("rev4-")) return undefined;
  const lvl = profileLevel(b, overallImpact(s)).toLowerCase();
  const src = b.startsWith("cnssi-") ? "CNSSI 1253 Appendix D (2022)" : b.startsWith("fedramp-") ? "FedRAMP's legacy Rev. 5 baseline workbook" : b.startsWith("dhs-") ? "DHS 4300A Attachment CC" : b.startsWith("cms-") ? "CMS's Acceptable Risk Safeguards workbook" : "the baseline named";
  return `Controls were selected with ${baselineName(b)}, from ${src}, not NIST's ${lvl} baseline profile referenced here; the control-implementation lists the controls actually selected and tailored.`;
};

/** Document metadata. Responsible parties are the active holders of the system's roles; a disabled account no longer holds the role in practice. */
function metadata(s: System, title: string) {
  const roles = all<{ role: string; user_id: number; display_name: string; email: string | null }>("SELECT r.role, r.user_id, u.display_name, u.email FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1", s.id);
  const parties = [...new Map(roles.map((r) => [r.user_id, r])).values()].map((r) => ({ uuid: uuidFor("party", r.user_id), type: "person", name: r.display_name, ...(r.email ? { "email-addresses": [r.email] } : {}) }));
  const roleIds = [...new Set(roles.map((r) => r.role))];
  const marking = (getSetting("classification_banner") || "").trim();
  return {
    title, "last-modified": now(), version: now().slice(0, 10), "oscal-version": OSCAL_VERSION,
    ...(marking ? { props: [{ name: "marking", value: marking }] } : {}),
    // NIST's schema: roles and responsible-parties, when present, hold at least one entry.
    ...(roleIds.length ? { roles: roleIds.map((r) => ({ id: r.toLowerCase(), title: roleName(r) })) } : {}),
    parties: [{ uuid: uuidFor("org"), type: "organization", name: getSetting("org_name") ?? "Organization" }, ...parties],
    ...(roleIds.length ? { "responsible-parties": roleIds.map((r) => ({ "role-id": r.toLowerCase(), "party-uuids": roles.filter((x) => x.role === r).map((x) => uuidFor("party", x.user_id)) })) } : {}),
  };
}

export function oscalSsp(s: System) {
  const types = all<{ id: number; code: string; name: string; conf: string; integ: string; avail: string; pc: string; pi: string; pa: string; justification: string; sp: number }>(
    "SELECT s.id, t.code, t.name, s.conf, s.integ, s.avail, t.conf pc, t.integ pi, t.avail pa, s.justification, (t.source = 'SP 800-60 Vol. 2 Rev. 1' AND t.retired = 0) sp FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ?", s.id);
  const comps = all<{ id: number; name: string; kind: string; vendor: string; version: string; notes: string }>("SELECT * FROM components WHERE system_id = ?", s.id);
  const users = all<{ user_id: number; role: string }>("SELECT r.user_id, r.role FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1", s.id);
  const thisSystem = uuidFor("component", s.id, "this-system");
  const ctrls = systemControls(s.id).filter((r) => r.included);
  return {
    "system-security-plan": {
      uuid: uuidFor("ssp", s.id, now()),
      metadata: (() => {
        // Where the system runs (PE-2, PE-3): facilities in use or planned, as OSCAL locations.
        const locs = facilities(s.id).filter((f) => f.status !== "Retired").map((f) => facilityLocation(f, uuidFor("location", s.id, f.id)));
        return { ...metadata(s, `${s.name} System Security Plan`), ...(locs.length ? { locations: locs } : {}) };
      })(),
      "import-profile": (() => { const r = profileRemarks(s); return { href: PROFILE_HREF(s), ...(r ? { remarks: r } : {}) }; })(),
      "system-characteristics": {
        "system-ids": [{ "identifier-type": "https://ietf.org/rfc/rfc4122", id: uuidFor("system", s.id) }],
        "system-name": s.name, ...(s.acronym ? { "system-name-short": s.acronym } : {}),
        description: s.description || s.name,
        "security-sensitivity-level": fips(overallImpact(s)),
        "system-information": {
          "information-types": (types.length ? types : [{ id: 0, code: "", name: "Uncategorized", conf: "Low", integ: "Low", avail: "Low", pc: "Low", pi: "Low", pa: "Low", justification: "", sp: 0 }]).map((t) => {
            // An SP 800-60 identifier only for types that are SP 800-60's (not custom, organization-defined or retired ones);
            // a level changed from the provisional one carries the system's rationale.
            const adjusted = t.pc !== t.conf || t.pi !== t.integ || t.pa !== t.avail;
            const impact = (base: string, sel: string) => ({ base: fips(base), selected: fips(sel), ...(base !== sel && t.justification ? { "adjustment-justification": t.justification } : {}) });
            return {
              uuid: uuidFor("infotype", s.id, t.id), title: t.name,
              description: [t.sp ? `${t.code} ${t.name} (SP 800-60 Vol. 2 Rev. 1).` : t.code ? `${t.code} ${t.name} (organization-defined).` : t.name, adjusted ? "" : t.justification].filter(Boolean).join(" "),
              ...(t.sp ? { categorizations: [{ system: SP80060, "information-type-ids": [t.code] }] } : {}),
              "confidentiality-impact": impact(t.pc, t.conf), "integrity-impact": impact(t.pi, t.integ), "availability-impact": impact(t.pa, t.avail),
            };
          }),
        },
        "security-impact-level": { "security-objective-confidentiality": fips(s.conf), "security-objective-integrity": fips(s.integ), "security-objective-availability": fips(s.avail) },
        status: { state: s.disposed_at ? "disposition" : s.lifecycle === "Operations & Maintenance" ? "operational" : "under-development" },
        "authorization-boundary": { description: s.boundary || "Not documented." },
        ...(s.ato_date ? { "date-authorized": s.ato_date } : {}),
      },
      "system-implementation": {
        // OSCAL requires at least one user, and every role-id must name a role defined in metadata (NIST metaschema,
        // index-metadata-role-id): with no role assignments there are no roles, so the placeholder user names none.
        users: users.length ? users.map((u) => ({ uuid: uuidFor("user", s.id, u.user_id, u.role), title: roleName(u.role), "role-ids": [u.role.toLowerCase()] }))
          : [{ uuid: uuidFor("user", s.id, 0, "none"), title: "No roles assigned in RAMP" }],
        components: [
          { uuid: thisSystem, type: "this-system", title: s.name, description: s.description || s.name, status: { state: "operational" } },
          ...comps.map((c) => ({ uuid: uuidFor("component", s.id, c.id), type: c.kind === "Software" ? "software" : c.kind === "Service" ? "service" : c.kind === "Interconnection" ? "interconnection" : "hardware", title: c.name, description: [c.vendor, c.version, c.notes].filter(Boolean).join(" ") || c.name, status: { state: "operational" } })),
        ],
      },
      "control-implementation": {
        description: `Controls selected from ${s.control_rev === "rev4" ? "NIST SP 800-53 Rev. 4" : "NIST SP 800-53 Rev. 5"} (${s.baseline ? baselineName(s.baseline) : "no baseline"}) and tailored for this system.`,
        "implemented-requirements": ctrls.map((r) => {
          const pv: Record<string, string> = JSON.parse(r.param_values);
          return {
            uuid: uuidFor("ir", s.id, r.control_id), "control-id": bareId(r.control_id),
            ...(Object.keys(pv).length ? { "set-parameters": Object.entries(pv).map(([k, v]) => ({ "param-id": k, values: [v] })) } : {}),
            props: [{ name: "control-origination", ns: "https://fedramp.gov/ns/oscal", value: r.control_type === "Common" ? "inherited" : r.control_type === "Hybrid" ? "hybrid" : "sp-system" }],
            ...(r.responsible_role ? { remarks: `Responsible role: ${r.responsible_role}` } : {}),
            "by-components": [{
              "component-uuid": thisSystem, uuid: uuidFor("bc", s.id, r.control_id),
              description: r.impl_statement || "Implementation not yet documented.",
              "implementation-status": { state: IMPL[effImpl(r)] ?? "planned" },
              ...(r.control_type === "Common" && r.provider_name ? { inherited: [{ uuid: uuidFor("inh", s.id, r.control_id), description: `Inherited from common control provider ${r.provider_name}.` }] } : {}),
            }],
          };
        }),
      },
    },
  };
}

const RISK_STATUS: Record<string, string> = { Open: "open", Ongoing: "remediating", "Risk Accepted": "deviation-approved", Completed: "closed", Closed: "closed" };

/**
 * Why an export can't be written, or null. NIST's OSCAL 1.1.2 schemas require at least one implemented requirement in an
 * SSP, one poam-item in a POA&M and one result in assessment results, so an empty one would be an invalid file.
 */
export function oscalEmpty(s: System, kind: "ssp" | "poam" | "ar"): string | null {
  if (kind === "ssp" && !systemControls(s.id).some((r) => r.included)) return "This system has no selected controls, and an OSCAL SSP requires at least one implemented requirement, so there is no OSCAL SSP to export yet.";
  if (kind === "poam" && !all("SELECT 1 FROM poam_items WHERE system_id = ? LIMIT 1", s.id).length) return "This system has no POA&M items, and OSCAL requires at least one, so there is no OSCAL POA&M to export.";
  if (kind === "ar" && !all("SELECT 1 FROM assessments WHERE system_id = ? LIMIT 1", s.id).length) return "This system has no assessments, and OSCAL requires at least one result, so there are no OSCAL assessment results to export.";
  return null;
}

export function oscalPoam(s: System) {
  const items = all<{ id: number; control_id: string | null; weakness: string; description: string; source: string; severity: string; likelihood: string | null; impact: string | null; status: string; poc: string; scheduled_completion: string | null; remediation_plan: string; risk_acceptance: string; acceptance_expires: string | null; created_at: string }>("SELECT * FROM poam_items WHERE system_id = ?", s.id);
  const ms = all<{ poam_id: number; id: number; description: string; due_date: string | null; status: string }>("SELECT m.* FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ?", s.id);
  return {
    "plan-of-action-and-milestones": {
      uuid: uuidFor("poam", s.id, now()),
      metadata: metadata(s, `${s.name} Plan of Action and Milestones`),
      "system-id": { "identifier-type": "https://ietf.org/rfc/rfc4122", id: uuidFor("system", s.id) },
      observations: items.map((p) => ({ uuid: uuidFor("obs", p.id), description: p.description || p.weakness, methods: ["EXAMINE"], collected: p.created_at.replace(" ", "T") + "Z", ...(p.source ? { origins: [{ actors: [{ type: "party", "actor-uuid": uuidFor("org") }] }] } : {}) })),
      risks: items.map((p) => ({
        uuid: uuidFor("risk", p.id), title: p.weakness, description: p.description || p.weakness, statement: p.description || p.weakness,
        props: [{ name: "severity", value: p.severity }, ...(p.control_id ? [{ name: "control-id", value: bareId(p.control_id) }] : [])],
        status: RISK_STATUS[p.status] ?? "open",
        // Likelihood and impact as NIST facets (what RAMP reads back on import); the organization rated them.
        ...(p.likelihood || p.impact ? { characterizations: [{ origin: { actors: [{ type: "party", "actor-uuid": uuidFor("org") }] },
          facets: [...(p.likelihood ? [{ name: "likelihood", system: "http://csrc.nist.gov/ns/oscal", value: p.likelihood }] : []), ...(p.impact ? [{ name: "impact", system: "http://csrc.nist.gov/ns/oscal", value: p.impact }] : [])] }] } : {}),
        ...(p.scheduled_completion ? { deadline: `${p.scheduled_completion}T00:00:00Z` } : {}),
        ...(p.remediation_plan ? { remediations: [{ uuid: uuidFor("rem", p.id), lifecycle: "planned", title: "Remediation plan", description: p.remediation_plan,
          tasks: ms.filter((m) => m.poam_id === p.id).map((m) => ({ uuid: uuidFor("ms", m.id), type: "milestone", title: m.description, ...(m.due_date ? { timing: { "on-date": { date: `${m.due_date}T00:00:00Z` } } } : {}) })) }] } : {}),
      })),
      "poam-items": items.map((p) => ({
        uuid: uuidFor("poam-item", p.id), title: p.weakness, description: p.description || p.weakness,
        props: [{ name: "POAM-ID", ns: "https://fedramp.gov/ns/oscal", value: String(p.id) }],
        "related-observations": [{ "observation-uuid": uuidFor("obs", p.id) }],
        "related-risks": [{ "risk-uuid": uuidFor("risk", p.id) }],
        ...(p.risk_acceptance ? { remarks: `Risk acceptance${p.status === "Risk Accepted" && p.acceptance_expires ? ` (expires ${p.acceptance_expires})` : ""}: ${p.risk_acceptance}` } : {}),
      })),
    },
  };
}

export function oscalAssessmentResults(s: System) {
  const as = all<{ id: number; name: string; kind: string; status: string; start_date: string | null; end_date: string | null; summary: string; control_ids: string; created_at: string }>("SELECT * FROM assessments WHERE system_id = ? ORDER BY id", s.id);
  const res = all<{ assessment_id: number; id: number; control_id: string; objective_id: string; result: string; finding: string; evidence: string; methods: string; assessed_at: string }>("SELECT r.* FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id WHERE a.system_id = ?", s.id);
  return {
    "assessment-results": {
      uuid: uuidFor("ar", s.id, now()),
      metadata: metadata(s, `${s.name} Assessment Results`),
      "import-ap": { href: `#${uuidFor("ap", s.id)}` },
      results: as.map((a) => {
        const rs = res.filter((r) => r.assessment_id === a.id);
        return {
          uuid: uuidFor("result", a.id), title: a.name, description: a.summary || `${a.kind} assessment`,
          start: (a.start_date ?? a.created_at.slice(0, 10)) + "T00:00:00Z", ...(a.end_date && a.status === "Complete" ? { end: a.end_date + "T23:59:59Z" } : {}),
          // An assessment without a listed scope covers every selected control; OSCAL requires include-all or at least one include-control.
          "reviewed-controls": { "control-selections": [(() => { const ids = JSON.parse(a.control_ids || "[]") as string[]; return ids.length ? { "include-controls": ids.map((c) => ({ "control-id": bareId(c) })) } : { "include-all": {} }; })()] },
          // NIST's schema: observations and findings, when present, hold at least one entry; an assessment with no results yet has neither.
          ...(rs.length ? { observations: rs.map((r) => ({ uuid: uuidFor("ar-obs", r.id), description: r.evidence || r.result, methods: (r.methods || "EXAMINE").split(/,\s*/).map((m) => m.toUpperCase()), collected: r.assessed_at.replace(" ", "T") + "Z" })) } : {}),
          ...(rs.length ? { findings: rs.map((r) => ({
            uuid: uuidFor("finding", r.id), title: `${bareId(r.control_id).toUpperCase()}${r.objective_id ? " " + r.objective_id : ""}: ${r.result}`, description: r.finding || r.result,
            target: { type: "objective-id", "target-id": r.objective_id || `${bareId(r.control_id)}_obj`, status: { state: r.result === "Satisfied" ? "satisfied" : "not-satisfied", ...(r.result === "Not Applicable" ? { reason: "not-applicable" } : {}) } },
            "related-observations": [{ "observation-uuid": uuidFor("ar-obs", r.id) }],
          })) } : {}),
        };
      }),
    },
  };
}

/* ---------- CSV ---------- */

/** RFC 4180 CSV with spreadsheet formula injection neutralized. */
// csv() lives in the pure table module so tests can import it; re-exported here for existing callers.
export { csv };

export function controlsCsv(s: System) {
  const rows = systemControls(s.id), today = new Date().toISOString().slice(0, 10);
  // On a CMS ARS or DHS 4300A baseline, what the agency requires: its assessment frequency and its marks.
  const am = agencyMarksFor(s, rows.map((r) => r.control_id));
  const ev = new Map(ctlEvidenceRows(s.id).map((r) => [r.control_id, evidenceGap(r)]));
  return csv([
    ["Control ID", "Title", "Family", "Included", "Origin", "Control Type", "Inherited From", "Implementation Status", "Assessment Result", "Last Assessed", "Responsible Role", "Implementation Statement", "Tailoring Justification", "Assessment Frequency (days)", "Agency Assessment Frequency", "Agency Marks", "Planned Implementation", "Implementation Plan", "Evidence"],
    ...rows.map((r) => { const m = am?.marks[r.control_id]; return [r.label, r.title, r.family_id.toUpperCase(), r.included ? "Yes" : "No", r.origin, r.control_type, r.provider_name, effImpl(r), effAssess(r), r.last_assessed, r.responsible_role, r.impl_statement, r.tailoring_justification, r.assess_frequency_days, m?.assess ? `${m.assess} (${am!.source})` : "", markLabels(m).join("; "), (() => { const ps = planState({ ...r, impl_status: effImpl(r) }, today); return [ps ? r.planned_date ?? "" : "", ps ?? ""]; })(), ev.has(r.control_id) ? ev.get(r.control_id) ?? "Current" : ""].flat(); }),
  ]);
}

export function poamCsv(s: System) {
  const items = all<{ id: number; control_id: string | null; weakness: string; description: string; source: string; severity: string; status: string; poc: string; resources: string; scheduled_completion: string | null; remediation_plan: string; risk_acceptance: string; acceptance_expires: string | null; created_at: string; completed_at: string | null; milestones: string | null }>(
    "SELECT p.*, (SELECT group_concat(COALESCE(m.due_date,'') || ' ' || m.description || ' [' || m.status || ']', '; ') FROM poam_milestones m WHERE m.poam_id = p.id) milestones FROM poam_items p WHERE p.system_id = ? ORDER BY p.id", s.id);
  return csv([
    ["POA&M ID", "Control", "Weakness", "Description", "Source", "Severity", "Status", "POC", "Resources", "Scheduled Completion", "Milestones", "Remediation Plan", "Risk Acceptance", "Created", "Completed", "Risk Acceptance Expires"],
    ...items.map((p) => [p.id, p.control_id ? bareId(p.control_id).toUpperCase() : "", p.weakness, p.description, p.source, p.severity, p.status, p.poc, p.resources, p.scheduled_completion, p.milestones, p.remediation_plan, p.risk_acceptance, p.created_at, p.completed_at, p.status === "Risk Accepted" ? p.acceptance_expires : ""]),
  ]);
}
