import "server-only";
import { all, getSetting } from "./db";
import { cciMap } from "./stig";
import { bareId } from "./rev";
import type { System } from "./systems";
import { xlsx, type Sheet } from "./xlsx";
import { poamRows, poamIssues, testRows, notesSheet, TEST_COLS, BRANCHES, type Branch, type PoamIn, type Milestone, type TestIn } from "./emass-core";
export * from "./emass-core";

const tag = (s: System) => (s.acronym || `SYS${s.id}`).replace(/[^A-Za-z0-9_-]+/g, "_");

export function emassPoams(s: System) {
  const items = all<Omit<PoamIn, "milestones" | "control" | "assessment"> & { control_id: string | null; assessment: string | null }>(
    `SELECT p.*, a.name AS assessment FROM poam_items p LEFT JOIN assessments a ON a.id = p.assessment_id WHERE p.system_id = ? ORDER BY p.id`, s.id);
  const ms = all<Milestone & { poam_id: number }>("SELECT m.* FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ? ORDER BY m.due_date IS NULL, m.due_date, m.id", s.id);
  return items.map((p): PoamIn => ({ ...p, control: p.control_id ? bareId(p.control_id) : null, milestones: ms.filter((m) => m.poam_id === p.id) }));
}

export function emassPoamWorkbook(s: System, branch: Branch) {
  const org = getSetting("org_name") ?? "";
  const items = emassPoams(s);
  const { cols, rows } = poamRows(items, { branch, org, systemTag: tag(s) });
  const issues = items.flatMap((p) => poamIssues(p, org));
  const sheets: Sheet[] = [
    { name: "POA&M", header: 1, rows: [cols, ...rows], widths: cols.map((c) => (/Description|Comments|Recommendations|Mitigations|Source$/.test(c) ? 48 : /Date|Status|Severity|Risk|Likelihood|Impact$|ID$/.test(c) ? 16 : 22)) },
    { name: "Checks", header: 1, rows: [["Item", "Level", "Issue"], ...issues.map((i) => [i.item, i.level, i.message])], widths: [50, 10, 100] },
    notesSheet([
      `System: ${s.name}${s.acronym ? ` (${s.acronym})` : ""}. Exported ${new Date().toISOString().slice(0, 10)} from RAMP. ${items.length} POA&M item(s), ${issues.filter((i) => i.level === "Error").length} error(s) and ${issues.filter((i) => i.level === "Warning").length} warning(s) on the Checks sheet.`,
      `Layout: ${BRANCHES[branch]}. One row per milestone; item columns repeat on each row. Items without milestones are one row with blank milestone columns.`,
      "Columns C onward follow the eMASS POA&M template order. Column A (POA&M Item ID) is blank for new items; eMASS assigns it. Column B carries RAMP's own ID so the item can be matched later.",
      "Status mapping: Open and Ongoing → Ongoing; Completed and Closed → Completed; Risk Accepted → Risk Accepted (without scheduled date or milestones, as eMASS requires).",
      "Severity, likelihood and impact use the eMASS scale (Very Low to Very High). Residual Risk Level is derived from likelihood and impact (NIST SP 800-30 Table I-2). Relevance of Threat, Threat Description, Impact Description, Mitigations and Predisposing Conditions are left for the ISSO to complete.",
      "eMASS templates differ by DoD Component and eMASS release. If your instance's template has a header block or different columns, paste these columns into it. Fix the Errors on the Checks sheet first; eMASS rejects those rows.",
    ]),
  ];
  return xlsx(sheets, new Date(), getSetting("classification_banner") || "");
}

export function emassTestResults(s: System, assessmentId?: number): TestIn[] {
  const rows = all<{ control_id: string; result: string; methods: string; evidence: string; finding: string; assessed_at: string; assessment_id: number; end_date: string | null; tester: string | null }>(
    `SELECT r.control_id, r.result, r.methods, r.evidence, r.finding, r.assessed_at, r.assessment_id, a.end_date, COALESCE(u.display_name, au.display_name) AS tester
     FROM assessment_results r JOIN assessments a ON a.id = r.assessment_id LEFT JOIN users u ON u.id = r.assessed_by LEFT JOIN users au ON au.id = a.assessor_id
     WHERE a.system_id = ? ${assessmentId ? "AND a.id = ?" : ""} ORDER BY r.assessed_at DESC, r.id DESC`, ...(assessmentId ? [s.id, assessmentId] : [s.id]));
  // Latest assessment per control; objective-level rows roll up (any Other Than Satisfied wins, all N/A → N/A).
  const latest = new Map<string, number>();
  for (const r of rows) if (!latest.has(r.control_id)) latest.set(r.control_id, r.assessment_id);
  const map = cciMap(), key = s.control_rev === "rev4" ? "r4" : "r5";
  const byControl = new Map<string, string[]>();
  for (const [id, v] of Object.entries(map.items)) for (const c of v[key]) byControl.set(c, [...(byControl.get(c) ?? []), id]);
  const out: TestIn[] = [];
  for (const [cid, aid] of latest) {
    const rs = rows.filter((r) => r.control_id === cid && r.assessment_id === aid);
    const result = rs.some((r) => r.result === "Other Than Satisfied") ? "Other Than Satisfied" : rs.every((r) => r.result === "Not Applicable") ? "Not Applicable" : "Satisfied";
    const join = (k: "methods" | "evidence" | "finding") => [...new Set(rs.map((r) => r[k]).filter(Boolean))].join("\n");
    out.push({ control: bareId(cid), ccis: (byControl.get(bareId(cid)) ?? []).sort(), result, date: rs[0].end_date || rs[0].assessed_at, testedBy: rs[0].tester ?? "", methods: join("methods"), evidence: join("evidence"), finding: join("finding") });
  }
  return out.sort((a, b) => a.control.localeCompare(b.control, undefined, { numeric: true }));
}

export function emassTestWorkbook(s: System, assessmentId?: number) {
  const tests = emassTestResults(s, assessmentId);
  const rows = testRows(tests);
  const noCci = tests.filter((t) => !t.ccis.length).length;
  return xlsx([
    { name: "Test Results", header: 1, rows: [TEST_COLS, ...rows], widths: [14, 14, 12, 16, 12, 22, 90] },
    notesSheet([
      `System: ${s.name}${s.acronym ? ` (${s.acronym})` : ""}, SP 800-53 ${s.control_rev === "rev4" ? "Rev. 4" : "Rev. 5"}. ${tests.length} assessed control(s), ${rows.length} row(s). ${assessmentId ? `Assessment #${assessmentId} only.` : "Latest assessment of each control."}`,
      "Compliance Status: Satisfied → Compliant; Other Than Satisfied → Non-Compliant; Not Applicable → Not Applicable. Objective-level results roll up to the control; any Other Than Satisfied objective makes the control Non-Compliant.",
      `eMASS records test results per CCI (Rev. 4) or per assessment procedure. Each control's result is written to every CCI that the DISA CCI list (version ${cciMap().version}) maps to it.${noCci ? ` ${noCci} control(s) have no mapped CCI and appear once with CCI blank.` : ""}`,
      "AP Acronym is left blank: assessment procedure numbering is specific to your eMASS instance. Fill it from the instance's control export if the import requires it.",
      "Tested By is written Last, First as eMASS expects. Dates are MM/DD/YYYY.",
    ]),
  ], new Date(), getSetting("classification_banner") || "");
}
