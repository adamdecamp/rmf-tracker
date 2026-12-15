// eMASS-format exports: the POA&M import workbook and the control test result import workbook.
// Pure functions over plain rows so they can be tested without the database.
//
// Sources for the layout and rules:
// - POA&M column titles and order (columns C..AG, Navy layout; Army and Marine Corps variants):
//   C-PAT documentation, "POAM Exporting" (c-pat.readthedocs.io).
// - Allowed values and business rules (status values, Very Low..Very High risk scale, milestones required
//   for Ongoing/Completed, Risk Accepted without dates or milestones, character limits, test result
//   compliance values Compliant / Non-Compliant / Not Applicable): eMASS REST API OpenAPI specification
//   published in the MITRE emass_client project.
// eMASS instances vary by component and version, so the workbook carries a Notes sheet saying so.
import { riskOf } from "./risk-core.ts";
import type { Cell, Sheet } from "./xlsx.ts";

export type Branch = "navy" | "army" | "usmc";
export const BRANCHES: Record<Branch, string> = { navy: "Navy (default eMASS layout)", army: "Army", usmc: "Marine Corps" };

export type Milestone = { description: string; due_date: string | null; status: string; completed_at: string | null };
export type PoamIn = {
  id: number; weakness: string; description: string; control: string | null; source: string; assessment?: string | null;
  severity: string; likelihood: string | null; impact: string | null; status: string; poc: string; resources: string;
  scheduled_completion: string | null; remediation_plan: string; risk_acceptance: string; completed_at: string | null;
  acceptance_expires?: string | null;
  milestones: Milestone[];
};
export type Issue = { item: string; level: "Error" | "Warning"; message: string };

/** "ac-2.1" → "AC-2(1)"; "si-2" → "SI-2". */
export function controlAcronym(id: string | null | undefined) {
  if (!id) return "";
  const [base = "", ...enh] = id.replace(/^r4_/, "").split(".");
  return base.toUpperCase() + enh.map((e) => `(${e})`).join("");
}

/** eMASS dates in import workbooks: MM/DD/YYYY. */
export function usDate(d: string | null | undefined) {
  if (!d) return "";
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
}

/** RAMP POA&M status → eMASS POA&M status. */
export function emassStatus(s: string) {
  if (s === "Risk Accepted") return "Risk Accepted";
  if (s === "Completed" || s === "Closed") return "Completed";
  return "Ongoing";
}

const RISK = ["Very Low", "Low", "Moderate", "High", "Very High"];
const riskOr = (v: string | null | undefined) => (v && RISK.includes(v) ? v : "");

/** NIST SP 800-30 Table I-2 residual risk from likelihood and impact (shared with the risk register). */
export const residualRisk = (likelihood: string | null, impact: string | null): string => riskOf(likelihood, impact);

/** Security check IDs (STIG V-/SV- IDs, ACAS plugin IDs) named in a weakness. */
export function securityChecks(p: Pick<PoamIn, "weakness" | "description">) {
  const ids = new Set<string>();
  for (const m of p.weakness.matchAll(/\b(V-\d{4,})\b/g)) ids.add(m[1] ?? "");
  const plugin = p.weakness.match(/\bPlugin (\d+):/);
  if (plugin?.[1]) ids.add(plugin[1]);
  return [...ids].join("; ");
}

export const devicesAffected = (description: string) => (description.match(/^Affected hosts \(\d+\): (.*)$/m)?.[1] ?? "").split(", ").filter(Boolean).join("; ");

const COLS_NAVY = [
  "POA&M Item ID", "External UID",
  "Control Vulnerability Description", "Controls / APs", "Security Checks", "POA&M Status", "POA&M Scheduled Completion Date",
  "POA&M Requested Risk Accepted Expiration Date", "POA&M Completion Date", "Milestone ID", "Milestone Description", "Milestone Status",
  "Milestone Status Comments", "Milestone Scheduled Completion Date", "Milestone Completion Date", "Identification Source",
  "Identification Source Details", "Office/Org", "Resources Required", "Comments", "Raw Severity", "Devices Affected",
  "Mitigations (in-house and in conjunction with the Navy CSSP)", "Predisposing Conditions", "Severity", "Relevance of Threat",
  "Threat Description", "Likelihood", "Impact", "Impact Description", "Residual Risk Level", "Recommendations",
  "Resulting Residual Risk after Proposed Mitigations",
] as const;
type Col = (typeof COLS_NAVY)[number];
const OMIT: Record<Branch, Col[]> = {
  navy: [],
  usmc: ["Resulting Residual Risk after Proposed Mitigations"],
  army: ["Predisposing Conditions", "Threat Description", "Resulting Residual Risk after Proposed Mitigations"],
};
export const poamColumns = (b: Branch): string[] => COLS_NAVY.filter((c) => !OMIT[b].includes(c)).map((c) => (b !== "navy" && c.startsWith("Mitigations") ? "Mitigations" : c));

const LIMIT = 2000;

/** Problems eMASS would reject (Error) or that reviewers will question (Warning). */
export function poamIssues(p: PoamIn, org: string): Issue[] {
  const item = `#${p.id} ${p.weakness.slice(0, 60)}`;
  const st = emassStatus(p.status), out: Issue[] = [];
  const add = (level: Issue["level"], message: string) => out.push({ item, level, message });
  if (!org && !p.poc) add("Error", "No Office/Org: set the organization name in Settings or a point of contact on the item.");
  if (!p.resources.trim()) add("Error", "Resources Required is empty; eMASS requires it on every POA&M item.");
  if (p.resources.length > 250) add("Error", "Resources Required is longer than 250 characters.");
  if ((st === "Ongoing" || st === "Completed") && !p.milestones.length) add("Error", `${st} items need at least one milestone in eMASS.`);
  if ((st === "Ongoing" || st === "Completed") && !p.scheduled_completion) add("Error", `${st} items need a scheduled completion date.`);
  if (st === "Completed" && !p.completed_at) add("Error", "Completed item has no completion date.");
  if ((st === "Completed" || st === "Risk Accepted") && !(p.risk_acceptance || p.remediation_plan)) add("Error", `${st} items need comments; add a risk acceptance rationale or remediation plan.`);
  if (st === "Risk Accepted" && !p.acceptance_expires) add("Warning", "No risk acceptance expiry is recorded, so the requested risk accepted expiration date is blank. The AO sets one on the item.");
  if (st === "Risk Accepted" && (p.milestones.length || p.scheduled_completion)) add("Warning", "Risk Accepted items cannot carry a scheduled completion date or milestones in eMASS; they are left out of the export.");
  if (p.scheduled_completion) for (const m of p.milestones) if (m.due_date && m.due_date > p.scheduled_completion) { add("Warning", `Milestone "${m.description.slice(0, 40)}" is due after the item's scheduled completion; eMASS will not save it until the item is approved.`); break; }
  if (vulnDescription(p).length > LIMIT) add("Warning", `Control Vulnerability Description is cut to ${LIMIT} characters.`);
  if (!RISK.includes(p.severity)) add("Warning", `Severity "${p.severity}" is not on the eMASS scale (Very Low to Very High).`);
  if (!p.control) add("Warning", "No control is linked; Controls / APs will be blank.");
  return out;
}

/** Weakness plus description, without repeating the weakness when the description already starts with it. */
export function vulnDescription(p: Pick<PoamIn, "weakness" | "description">) {
  const first = (p.description.split("\n")[0] ?? "").trim();
  if (!p.description.trim() || p.description.startsWith(p.weakness)) return p.description.trim() || p.weakness;
  if (first && p.weakness.endsWith(first)) return [p.weakness, ...p.description.split("\n").slice(1)].join("\n").trim();
  return `${p.weakness}\n${p.description}`;
}
const clip = (s: string, n = LIMIT) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Rows for the POA&M worksheet: one row per milestone, item columns repeated; items without milestones get one row. */
export function poamRows(items: PoamIn[], o: { branch: Branch; org: string; systemTag: string }) {
  const cols = poamColumns(o.branch);
  const rows: Cell[][] = [];
  for (const p of items) {
    const st = emassStatus(p.status), ra = st === "Risk Accepted";
    const comments = [ra ? p.risk_acceptance : "", st === "Completed" ? `Completed ${p.completed_at?.slice(0, 10) ?? ""}.` : "", `RAMP item ${o.systemTag}-${p.id}.`].filter(Boolean).join("\n");
    const base: Record<string, Cell> = {
      "POA&M Item ID": "", "External UID": `${o.systemTag}-${p.id}`,
      "Control Vulnerability Description": clip(vulnDescription(p)), "Controls / APs": controlAcronym(p.control), "Security Checks": securityChecks(p),
      "POA&M Status": st, "POA&M Scheduled Completion Date": ra ? "" : usDate(p.scheduled_completion),
      "POA&M Requested Risk Accepted Expiration Date": ra ? usDate(p.acceptance_expires) : "", "POA&M Completion Date": st === "Completed" ? usDate(p.completed_at) : "",
      "Identification Source": clip([p.source, p.assessment].filter(Boolean).join(": "), 2000), "Identification Source Details": "",
      "Office/Org": clip([o.org, p.poc].filter(Boolean).join(" / "), 100), "Resources Required": clip(p.resources, 250), "Comments": clip(comments),
      "Raw Severity": riskOr(p.severity), "Devices Affected": devicesAffected(p.description), "Mitigations": "", "Predisposing Conditions": "",
      "Severity": riskOr(p.severity), "Relevance of Threat": "", "Threat Description": "", "Likelihood": riskOr(p.likelihood), "Impact": riskOr(p.impact),
      "Impact Description": "", "Residual Risk Level": residualRisk(p.likelihood, p.impact), "Recommendations": clip(p.remediation_plan),
      "Resulting Residual Risk after Proposed Mitigations": "",
    };
    const ms = ra ? [] : p.milestones;
    const one = (m: Milestone | null, i: number) => cols.map((c) => {
      const k = c.startsWith("Mitigations") ? "Mitigations" : c;
      if (!m) return k.startsWith("Milestone") ? "" : base[k];
      switch (k) {
        case "Milestone ID": return i + 1;
        case "Milestone Description": return clip(m.description);
        case "Milestone Status": return m.status;
        case "Milestone Status Comments": return "";
        case "Milestone Scheduled Completion Date": return usDate(m.due_date);
        case "Milestone Completion Date": return m.status === "Completed" ? usDate(m.completed_at ?? m.due_date) : "";
        default: return base[k];
      }
    });
    if (!ms.length) rows.push(one(null, 0));
    else ms.forEach((m, i) => rows.push(one(m, i)));
  }
  return { cols, rows };
}

export type TestIn = { control: string; ccis: string[]; result: string; date: string; testedBy: string; methods: string; evidence: string; finding: string };

/** RAMP result → eMASS compliance status. */
export const compliance = (r: string) => (r === "Satisfied" ? "Compliant" : r === "Not Applicable" ? "Not Applicable" : "Non-Compliant");

/** "Joe Smith" → "Smith, Joe" (eMASS testedBy is "Last, First"); names already in that form pass through. */
export function lastFirst(name: string) {
  const t = name.trim();
  if (!t || t.includes(",")) return t;
  const parts = t.split(/\s+/);
  return parts.length < 2 ? t : `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}`;
}

export const TEST_COLS = ["Control Acronym", "CCI", "AP Acronym", "Compliance Status", "Date Tested", "Tested By", "Test Results"];

/** One row per CCI of each assessed control (eMASS records test results per CCI / assessment procedure). */
export function testRows(tests: TestIn[]) {
  const rows: Cell[][] = [];
  for (const t of tests) {
    const text = clip([t.methods ? `Method: ${t.methods}.` : "", t.evidence, t.finding ? `Finding: ${t.finding}` : ""].filter(Boolean).join("\n"), 4000) || `${compliance(t.result)} per RAMP assessment.`;
    const ccis = t.ccis.length ? t.ccis : [""];
    for (const c of ccis) rows.push([controlAcronym(t.control), c, "", compliance(t.result), usDate(t.date), lastFirst(t.testedBy), text]);
  }
  return rows;
}

export function notesSheet(lines: string[]): Sheet {
  return { name: "Notes", header: 1, rows: [["About this export"], ...lines.map((l) => [l])], widths: [140] };
}
