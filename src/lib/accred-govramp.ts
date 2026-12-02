// GovRAMP (StateRAMP dba GovRAMP) verification, as a workflow, from the Security Assessment Framework version 4.2 (April 2026)
// and GovRAMP's published program pages. Statuses build on one another: Core (assessed by the GovRAMP PMO), Ready (a 3PAO's
// Readiness Assessment Report, validated by the PMO), and Authorized (a 3PAO's Security Assessment Report, validated by the
// PMO and approved by a government sponsor or the Approvals Committee, which may instead assign Provisionally Authorized).
// Verified statuses last 12 months, renewed by an annual assessment; continuous monitoring is quarterly for Core and monthly
// above it. GovRAMP decides; RAMP records. Pure.

import { addMonthsIso, entered, mktFact, mktSays, signoffCheck, type Program, type Facts, type Check } from "./accred-core.ts";

const ok = (b: boolean, yes: string, no: string): Check => ({ ok: b, detail: b ? yes : no });
const sys = (f: Facts, p: string) => `/systems/${f.systemId}${p}`;
const target = (f: Facts) => entered(f)("target", "status");
const fast = (f: Facts) => (entered(f)("target", "fast") || "No").startsWith("Yes");
const above = (f: Facts) => !!target(f) && target(f) !== "Core";

export const GOVRAMP_OUTCOMES = ["Core", "Ready", "Provisionally Authorized", "Authorized", "Not verified", "Withdrawn"] as const;

export const GOVRAMP_PROGRAM: Program = {
  id: "govramp",
  name: "GovRAMP verification",
  authority: "GovRAMP PMO; for Authorized, a government sponsor or the GovRAMP Approvals Committee",
  summary: "A GovRAMP verified status for a cloud product serving state and local government: the target status and impact level, the assessment (by the PMO for Core, by a 3PAO for Ready and Authorized), the security package and PMO review, sponsorship for Authorized, the status award, then continuous monitoring and the annual assessment that keeps it.",
  source: { title: "GovRAMP Security Assessment Framework", url: "https://govramp.org/document-library/", version: "version 4.2, April 2026",
    note: "Core's evidence and membership steps also follow govramp.org's Core and Authorized pages. Control lists and templates are GovRAMP's and are not reproduced." },
  appliesTo: (f) => !!target(f),
  appliesNote: "a target status recorded in the first step",
  outcomes: GOVRAMP_OUTCOMES,
  decision: { item: "outcome", key: "outcome", granted: ["Core", "Ready", "Provisionally Authorized", "Authorized"] },
  stages: [
    { id: "target", title: "Membership and target status", summary: "Become a member, choose the status and, above Core, the impact level.", items: [
      { id: "member", title: "Active GovRAMP member", kind: "record", cite: [{ id: "govramp.org Security Program: Membership" }],
        help: "All service providers must be active GovRAMP members to take part in the Security Program.",
        fields: [{ key: "since", label: "Member since", kind: "date" }] },
      { id: "target", title: "Target status and impact level chosen", kind: "record", cite: [{ id: "SAF 1.5" }, { id: "SAF 1.5.4" }, { id: "SAF 1.8" }],
        help: "Ready and Authorized are assessed at Low, Moderate or High (from the FedRAMP Rev. 5 baselines), chosen with GovRAMP's Data Classification Tool. Fast Track takes a FedRAMP Ready, ATO or P-ATO package with no new audit.",
        fields: [{ key: "status", label: "Target status", kind: "choice", options: ["Core", "Ready", "Authorized"] }, { key: "impact", label: "Impact level", kind: "choice", options: ["Low", "Moderate", "High"], required: false },
          { key: "fast", label: "Fast Track", kind: "choice", options: ["No", "Yes: FedRAMP Ready", "Yes: FedRAMP ATO", "Yes: FedRAMP P-ATO"], required: false }],
        check: (_f, v) => {
          const s = v("target", "status");
          if (s && s !== "Core" && !v("target", "impact")) return { ok: false, detail: `${s} is assessed at an impact level; choose one.` };
          if (s === "Core" && v("target", "fast").startsWith("Yes")) return { ok: false, detail: "Fast Track is for Ready, Provisionally Authorized and Authorized (SAF 1.8)." };
          const m = mktFact(_f), ft = v("target", "fast");
          if (m && ft.startsWith("Yes")) {
            const okStatus = ft === "Yes: FedRAMP Ready" ? ["FedRAMP Ready", "FedRAMP Authorized"].includes(m.status) : m.status === "FedRAMP Authorized";
            if (!okStatus) return { ok: false, detail: `${mktSays(m)} Fast Track as chosen needs ${ft === "Yes: FedRAMP Ready" ? "FedRAMP Ready or Authorized" : "FedRAMP Authorized"}.` };
          }
          return { ok: true, detail: s ? `${s}${v("target", "impact") ? `, ${v("target", "impact")}` : ""}${v("target", "fast").startsWith("Yes") ? ", Fast Track" : ""}.` : "" };
        } },
    ] },
    { id: "assess", title: "Assessment", summary: "The PMO assesses Core; a GovRAMP 3PAO assesses Ready and Authorized (or, on Fast Track, the FedRAMP audit is reused).", items: [
      { id: "core-evidence", title: "Core evidence and documentation assembled", kind: "record", cite: [{ id: "SAF 1.5.3" }, { id: "govramp.org Core: steps 3-4" }], when: (f) => target(f) === "Core",
        help: "Evidence for every Core control, with the SSP, diagrams, policies and procedures, user guide, rules of behavior, plans, applicable laws, and 90 days of continuous monitoring data and the POA&M.",
        fields: [{ key: "package", label: "Evidence package", kind: "artifact" }, { key: "conmon", label: "90-day continuous monitoring data from", kind: "date" }] },
      { id: "3pao", title: "Assessed by a GovRAMP 3PAO", kind: "record", cite: [{ id: "SAF 1.4.3" }], when: (f) => above(f) && !fast(f),
        help: "GovRAMP requires 3PAOs accredited through the FedRAMP 3PAO program (A2LA). Assessments by other independent assessors may not be recognized.",
        fields: [{ key: "org", label: "3PAO", kind: "text" }, { key: "completed", label: "Assessment completed", kind: "date" }] },
      { id: "fedramp-pkg", title: "FedRAMP audit and package submitted for Fast Track", kind: "record", cite: [{ id: "SAF 1.8.1" }], when: (f) => above(f) && fast(f),
        fields: [{ key: "submitted", label: "Security Review Request submitted", kind: "date" }, { key: "package", label: "FedRAMP package", kind: "artifact", required: false }] },
      { id: "rar", title: "Readiness Assessment Report from the 3PAO, with boundary diagram, inventory and roles matrix", kind: "record", cite: [{ id: "SAF 1.5.5" }], when: (f) => target(f) === "Ready" && !fast(f),
        fields: [{ key: "rar", label: "RAR", kind: "artifact" }] },
      { id: "sar", title: "Security Assessment Report from the 3PAO, including penetration testing", kind: "record", cite: [{ id: "SAF 1.5.7" }], when: (f) => target(f) === "Authorized" && !fast(f),
        fields: [{ key: "sar", label: "SAR", kind: "artifact" }] },
      { id: "pentest", title: "Penetration test performed for the initial review", kind: "attest", cite: [{ id: "SAF 1.5.7" }], when: (f) => above(f) },
      { id: "poam", title: "POA&M for the weaknesses the assessment found", kind: "auto", cite: [{ id: "SAF 1.5.8" }], when: (f) => above(f),
        check: (f) => ok(((f.poamItems as number | undefined) ?? 0) > 0 || ((f.findings as number | undefined) ?? 0) === 0, `${(f.poamItems as number | undefined) ?? 0} POA&M item(s) recorded.`, "The assessment's findings need POA&M items."),
        link: (f) => sys(f, "/poam") },
    ] },
    { id: "submit", title: "Package and PMO review", summary: "Submit the package to the GovRAMP PMO, which validates it.", items: [
      { id: "signoff", title: "Package approved for submission (ISSM, then system owner)", kind: "signoff", workflow: "govramp_submit", cite: [{ id: "SAF 1.5.9" }],
        check: (f) => signoffCheck(f, "govramp_submit"), help: "RAMP's own sign-off before the package leaves the organization; GovRAMP does not require it." },
      { id: "package", title: "Security package submitted to the PMO", kind: "record", cite: [{ id: "SAF 1.5.9" }, { id: "govramp.org Core: step 5" }],
        help: "Ready and Authorized: the GovRAMP SR-SSP, the 3PAO's SR-SAP and SR-RAR (Ready) or SR-SAR (Authorized), and the POA&M. Core: the Core evidence through a Service Request.",
        fields: [{ key: "submitted", label: "Submitted on", kind: "date" }] },
      { id: "intake", title: "Initial intake call with the PMO completed (listed as Pending)", kind: "record", cite: [{ id: "SAF 1.5.10" }],
        fields: [{ key: "date", label: "Intake call on", kind: "date" }] },
    ] },
    { id: "sponsor", title: "Sponsorship", summary: "Authorized needs a government sponsor or the Approvals Committee, which serves as one.", when: (f) => target(f) === "Authorized", items: [
      { id: "sponsor", title: "Government sponsor or Approvals Committee", kind: "record", cite: [{ id: "SAF 1.2.6" }, { id: "SAF 1.5.7" }, { id: "SAF Appendix A: Government Sponsor" }],
        help: "A government sponsor is a SLED CISO or designee who is a GovRAMP member. The PMO sends its executive summary and recommendation to the sponsoring body, whose approval is the final step.",
        fields: [{ key: "body", label: "Sponsoring body", kind: "choice", options: ["Government sponsor", "Approvals Committee"] }, { key: "name", label: "Sponsor (organization, official)", kind: "text", required: false }],
        check: (_f, v) => ok(v("sponsor", "body") !== "Government sponsor" || !!v("sponsor", "name"), "Recorded.", "Name the sponsoring government and official.") },
    ] },
    { id: "decision", title: "Status award", summary: "The PMO (and, for Authorized, the sponsoring body) awards the status; it is listed on the Authorized Product List.", items: [
      { id: "outcome", title: "GovRAMP decision", kind: "record", cite: [{ id: "SAF 1.5.6" }, { id: "SAF 1.5.7" }, { id: "SAF 1.5.11" }],
        fields: [{ key: "outcome", label: "Outcome", kind: "choice", options: GOVRAMP_OUTCOMES }, { key: "date", label: "Date", kind: "date" }, { key: "basis", label: "Provisional basis and remediation timeframe", kind: "text", required: false }, { key: "letter", label: "Status letter", kind: "artifact", required: false }],
        check: (f, v) => {
          const o = v("outcome", "outcome"), t = target(f);
          if (o === "Provisionally Authorized" && t !== "Authorized") return { ok: false, detail: "Provisionally Authorized is assigned to a package submitted for Authorized (SAF 1.5.6)." };
          if (o === "Provisionally Authorized" && !v("outcome", "basis")) return { ok: false, detail: "Record why: an interconnected technology not GovRAMP or FedRAMP authorized (with a current Snapshot), or deficiencies tracked on the POA&M, and the agreed timeframe." };
          if (["Core", "Ready", "Authorized"].includes(o) && o !== t) return { ok: false, detail: `The outcome (${o}) differs from the target status (${t}).` };
          return { ok: true, detail: o ? `${o} on ${v("outcome", "date")}.` : "" };
        } },
    ] },
    { id: "maintain", title: "Continuous monitoring and renewal", summary: "Quarterly continuous monitoring for Core, monthly above it; the status lasts 12 months and is renewed by an annual assessment.",
      when: (f) => ["Core", "Ready", "Provisionally Authorized", "Authorized"].includes(entered(f)("outcome", "outcome")), items: [
      { id: "conmon", title: "Continuous monitoring deliverables current", kind: "auto", cite: [{ id: "SAF 1.5.3" }, { id: "SAF 1.7.1" }, { id: "SAF 1.7.2" }], link: (f) => sys(f, "/conmon"),
        due: (f, v, today) => { const last = f.lastConmon as string | null | undefined, m = v("outcome", "outcome") === "Core" ? 3 : 1; return last ? addMonthsIso(`${last}-01`, m + 1) : v("outcome", "date") ? addMonthsIso(v("outcome", "date"), m) : today; },
        help: "Core: quarterly evidence, web application, vulnerability and policy compliance scans and the POA&M. Above Core: a monthly executive summary, POA&M update and vulnerability scans.",
        check: (f, v, today) => {
          const months = v("outcome", "outcome") === "Core" ? 3 : 1, last = f.lastConmon as string | null | undefined;
          if (!last) { const first = v("outcome", "date") ? addMonthsIso(v("outcome", "date"), months) : ""; return first && today <= first ? { ok: true, detail: `First report due by ${first}.` } : { ok: false, detail: "No continuous monitoring report is recorded." }; }
          const due = addMonthsIso(`${last}-01`, months + 1);
          return ok(today < due, `Latest report: ${last} (${months === 1 ? "monthly" : "quarterly"}).`, `Latest report: ${last}; ${months === 1 ? "monthly" : "quarterly"} reporting is overdue.`);
        } },
      { id: "annual", title: "Annual assessment before the status expires", kind: "record", cite: [{ id: "SAF 1.5.3" }, { id: "SAF 1.7.1" }],
        help: "Verified statuses are valid for 12 months and extended 12 months by an annual assessment before they expire; above Core, a 3PAO assesses roughly a third of the controls each year.",
        fields: [{ key: "date", label: "Latest annual assessment", kind: "date", required: false }],
        due: (_f, v) => { const base = [v("annual", "date"), v("outcome", "date")].filter(Boolean).sort().pop(); return base ? addMonthsIso(base, 12) : null; },
        check: (_f, v, today) => {
          const base = [v("annual", "date"), v("outcome", "date")].filter(Boolean).sort().pop();
          if (!base) return { ok: false, detail: "Record the status award date." };
          const exp = addMonthsIso(base, 12);
          return ok(today <= exp, `Valid through ${exp}.`, `The status expired on ${exp}; record the annual assessment.`);
        } },
    ] },
  ],
};
