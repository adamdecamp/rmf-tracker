// TX-RAMP certification (Texas Department of Information Resources), as a workflow, from the TX-RAMP Program Manual version
// 3.0 (effective 1 December 2023). The contracting state agency decides whether a cloud computing service is in scope and at
// which level (Level 1 for low impact, Level 2 for moderate or high, section 9); the provider then certifies through DIR's own
// assessment (request, Acknowledgment and Inventory, Provisional Certification for 18 months, the assessment questionnaire
// with the Security Plan Workbook and POA&Ms), the Fast Track (a SOC 2 Type 2, HITRUST or PCI DSS report from the past 24
// months), or a corresponding FedRAMP or GovRAMP (StateRAMP) status. Level 1 and 2 certifications last three years. DIR
// decides; RAMP records. Pure.

import { addMonthsIso, entered, mktFact, mktShort, mktSays, mktLevelOf, signoffCheck, type Program, type Facts, type Check } from "./accred-core.ts";

const ok = (b: boolean, yes: string, no: string): Check => ({ ok: b, detail: b ? yes : no });
const sys = (f: Facts, p: string) => `/systems/${f.systemId}${p}`;
const e = (f: Facts) => entered(f);
const path = (f: Facts) => e(f)("level", "path");
const dir = (f: Facts) => path(f) === "DIR assessment" || path(f) === "Fast Track";
const external = (f: Facts) => path(f).startsWith("Corresponding");
/** Level 1 for low impact; Level 2 for moderate or high (section 9). */
export const txLevel = (impact: string) => (impact === "Low" ? "Level 1" : impact === "Moderate" || impact === "High" ? "Level 2" : "");

/** What an external status yields under section 10.2: a certification level, or Provisional Certification. */
export function txExternal(program: string, status: string, impact: string): { yields: "Level 1" | "Level 2" | "Provisional" | "None"; note: string } {
  const corr = impact === "Low" ? "Level 1" : "Level 2";
  if (program === "FedRAMP") {
    if (status === "Authorized (LI-SaaS)") return { yields: "None", note: "TX-RAMP has no LI-SaaS equivalent; LI-SaaS does not carry over." };
    if (status === "Authorized") return { yields: corr, note: `FedRAMP Authorized at ${impact} gives TX-RAMP ${corr}.` };
    if (status === "Ready" || status === "In Process") return { yields: "Provisional", note: `FedRAMP ${status} gives Provisional Certification until authorized.` };
  }
  if (program === "GovRAMP (StateRAMP)") {
    if (status === "Authorized" || status === "Provisional") return { yields: corr, note: `GovRAMP ${status} at ${impact} gives TX-RAMP ${corr}.` };
    if (status === "Ready") return impact === "Low" ? { yields: "Level 1", note: "GovRAMP Ready gives TX-RAMP Level 1." } : { yields: "Provisional", note: "GovRAMP Ready gives Level 1 only; for Level 2 it gives Provisional Certification." };
    if (status === "Progressing Snapshot") return { yields: "Provisional", note: "The Progressing Snapshot gives Provisional Certification while enrolled." };
    if (status === "Single Snapshot") return { yields: "Provisional", note: "A single Snapshot gives Provisional Certification, still limited to 18 months." };
  }
  return { yields: "None", note: "That status is not one the manual accepts." };
}

export const TXRAMP_OUTCOMES = ["Level 1 certified", "Level 2 certified", "Not certified", "Withdrawn"] as const;

export const TXRAMP_PROGRAM: Program = {
  id: "txramp",
  name: "TX-RAMP certification (Texas)",
  authority: "Texas Department of Information Resources (DIR); the contracting state agency sets scope and level",
  summary: "TX-RAMP certification for a cloud computing service contracted by a Texas state agency: the agency's scope and level determination, the path (DIR assessment, Fast Track, or a corresponding FedRAMP or GovRAMP status), Provisional Certification, the assessment, DIR's decision, continuous monitoring, and recertification every three years.",
  source: { title: "TX-RAMP Program Manual", url: "https://dir.texas.gov/information-security/texas-risk-and-authorization-management-program-tx-ramp", version: "version 3.0, effective 1 December 2023",
    note: "Under Gov't Code 2054.0593 and 1 TAC 202. The control baselines (Appendix A) and questionnaires are DIR's and are not reproduced." },
  // Applies once the agency records the scope step, unless that determination is that certification is not required.
  appliesTo: (f) => e(f)("scope", "cloud") === "Yes" && e(f)("scope", "out") !== "Yes" && e(f)("scope", "confidential") !== "No",
  appliesNote: "a scope determination in the first step that TX-RAMP applies",
  outcomes: TXRAMP_OUTCOMES,
  decision: { item: "decision", key: "outcome", granted: ["Level 1 certified", "Level 2 certified"] },
  stages: [
    { id: "scope", title: "Scope and level (state agency)", summary: "The contracting agency decides whether TX-RAMP applies and the minimum level.", items: [
      { id: "scope", title: "TX-RAMP applies to this service", kind: "record", cite: [{ id: "TX-RAMP 5.1" }, { id: "TX-RAMP 6.1" }, { id: "TX-RAMP 7" }, { id: "TX-RAMP 9" }],
        help: "A cloud computing service (the five NIST SP 800-145 characteristics), not out of scope under section 7 (non-substantive confidential data, the listed categories, managed services, custom-developed applications), and processing or storing confidential information. The agency documents an out-of-scope determination.",
        fields: [{ key: "cloud", label: "Cloud computing service?", kind: "choice", options: ["Yes", "No"] }, { key: "out", label: "Out of scope under section 7?", kind: "choice", options: ["No", "Yes"] },
          { key: "confidential", label: "Processes or stores confidential information?", kind: "choice", options: ["Yes", "No"] }, { key: "agency", label: "Contracting state agency", kind: "text" }],
        check: (_f, v) => {
          if (v("scope", "cloud") === "No" || v("scope", "out") === "Yes" || v("scope", "confidential") === "No") return { ok: false, detail: "On this determination TX-RAMP certification is not required; the agency keeps the determination on record (section 7.2)." };
          return { ok: true, detail: "In scope for TX-RAMP." };
        } },
      { id: "level", title: "Agency's impact categorization, level and certification path", kind: "record", cite: [{ id: "TX-RAMP 8" }, { id: "TX-RAMP 9" }, { id: "TX-RAMP 10.1" }],
        fields: [{ key: "impact", label: "Agency's impact categorization", kind: "choice", options: ["Low", "Moderate", "High"] },
          { key: "path", label: "Certification path", kind: "choice", options: ["DIR assessment", "Fast Track", "Corresponding FedRAMP status", "Corresponding GovRAMP (StateRAMP) status"] }],
        check: (f, v) => {
          const lv = txLevel(v("level", "impact")), sysImpact = f.impact as string | null | undefined;
          if (!lv) return { ok: false, detail: "Choose the agency's impact categorization." };
          const note = sysImpact && sysImpact !== v("level", "impact") ? ` RAMP's categorization of this system is ${sysImpact}.` : "";
          return { ok: true, detail: `${lv} required.${note}` };
        }, link: (f) => sys(f, "/categorize") },
    ] },
    { id: "provisional", title: "Request and Provisional Certification", summary: "DIR's request form, the Acknowledgment and Inventory, and Provisional Certification for 18 months.", when: dir, items: [
      { id: "request", title: "TX-RAMP Assessment Request submitted", kind: "record", cite: [{ id: "TX-RAMP 12.1" }, { id: "TX-RAMP 12.2" }],
        help: "Completed by the service's actual developer (a SaaS provider names itself, not its IaaS). DIR vets it and creates the engagement record.",
        fields: [{ key: "date", label: "Submitted on", kind: "date" }] },
      { id: "ack", title: "Acknowledgment and Inventory approved by DIR", kind: "record", cite: [{ id: "TX-RAMP 12.3" }, { id: "TX-RAMP 15.1" }],
        help: "The provider's acknowledgment of Texas security requirements and its Information Security Documentation Inventory, with an information security point of contact.",
        fields: [{ key: "approved", label: "Approved on", kind: "date" }, { key: "poc", label: "Information security point of contact", kind: "text" }] },
      { id: "prov", title: "Provisional Certification in force", kind: "record", cite: [{ id: "TX-RAMP 4.3" }, { id: "TX-RAMP 11" }, { id: "TX-RAMP 13" }],
        help: "18 months from DIR's grant. DIR may extend it six months (then six, then three) at its discretion, and extends it six months automatically while it reviews a submitted assessment. A service that lapsed may not apply again.",
        fields: [{ key: "granted", label: "Granted on", kind: "date" }, { key: "extended", label: "Extended to", kind: "date", required: false }],
        due: (_f, v) => { const g = v("prov", "granted"); return g && !/^Level [12] certified$/.test(v("decision", "outcome")) ? [v("prov", "extended"), addMonthsIso(g, 18)].sort().pop()! : null; },
        check: (_f, v, today) => {
          const g = v("prov", "granted");
          if (!g) return { ok: false, detail: "Record when DIR granted Provisional Certification." };
          const exp = [v("prov", "extended"), addMonthsIso(g, 18)].sort().pop()!;
          if (/certified$/.test(v("decision", "outcome")) && !v("decision", "outcome").startsWith("Not")) return { ok: true, detail: `Granted ${g}; superseded by the certification.` };
          return ok(today <= exp, `Granted ${g}; in force through ${exp}.`, `Expired ${exp}; certification lapsed (section 11.2). Ask DIR about an extension (section 13).`);
        } },
    ] },
    { id: "assess", title: "Assessment", summary: "What DIR reviews: the questionnaire and Security Plan Workbook, a Fast Track report, or the external status.", items: [
      { id: "fasttrack", title: "Accepted third-party report from the past 24 months", kind: "record", cite: [{ id: "TX-RAMP 16.2" }, { id: "TX-RAMP 16.3" }, { id: "TX-RAMP 16.6" }], when: (f) => path(f) === "Fast Track",
        help: "For this service itself (not the underlying IaaS). DIR decides whether it qualifies and, for Level 2, sends a tailored questionnaire.",
        fields: [{ key: "type", label: "Report", kind: "choice", options: ["SOC 2 Type 2", "HITRUST validated assessment", "PCI DSS Report on Compliance", "Other report DIR lists"] }, { key: "date", label: "Report date", kind: "date" }, { key: "report", label: "Report", kind: "artifact", required: false }],
        check: (_f, v, today) => {
          const d = v("fasttrack", "date");
          if (!d) return { ok: false, detail: "Record the report's date." };
          return ok(addMonthsIso(d, 24) >= today, `Dated ${d}, within 24 months.`, `Dated ${d}: more than 24 months old, so it cannot be used.`);
        } },
      { id: "signoff", title: "Assessment approved for submission to DIR (ISSM, then system owner)", kind: "signoff", workflow: "txramp_submit", cite: [{ id: "TX-RAMP 12.5" }, { id: "TX-RAMP 5.3" }], when: dir,
        check: (f) => signoffCheck(f, "txramp_submit"), help: "RAMP's own sign-off before the provider submits; DIR does not require it, but it rejects incomplete submissions (12.6) and revokes for false or misleading information (20)." },
      { id: "questionnaire", title: "Assessment questionnaire and Security Plan Workbook submitted", kind: "record", cite: [{ id: "TX-RAMP 12.5" }, { id: "TX-RAMP 15.2" }, { id: "TX-RAMP 15.3" }], when: dir,
        help: "General questions, the boundary and data flow diagrams, and the Security Plan Workbook describing each baseline control's implementation. DIR does not review incomplete submissions and expects answers to its questions within 10 business days (section 17.1).",
        fields: [{ key: "submitted", label: "Submitted on", kind: "date" }, { key: "workbook", label: "Security Plan Workbook", kind: "artifact", required: false }] },
      { id: "poam", title: "A POA&M for each deficient control, in DIR's format", kind: "auto", cite: [{ id: "TX-RAMP 15.4" }], when: dir,
        check: (f) => {
          const n = (f.findings as number | undefined) ?? 0, p = (f.poamItems as number | undefined) ?? 0;
          return ok(n === 0 || p > 0, n ? `${n} control(s) other than satisfied; ${p} POA&M item(s).` : "No controls are recorded as other than satisfied.", `${n} control(s) other than satisfied but no POA&M items; TX-RAMP requires one per deficient control.`);
        }, link: (f) => sys(f, "/poam") },
      { id: "external", title: "Corresponding external status", kind: "record", cite: [{ id: "TX-RAMP 10.2" }, { id: "TX-RAMP 11.3" }], when: external,
        fields: [{ key: "status", label: "Status", kind: "choice", options: ["Authorized", "Authorized (LI-SaaS)", "Provisional", "Ready", "In Process", "Progressing Snapshot", "Single Snapshot"] }, { key: "impact", label: "At impact level", kind: "choice", options: ["Low", "Moderate", "High"] }],
        check: (f, v) => {
          const prog = path(f) === "Corresponding FedRAMP status" ? "FedRAMP" : "GovRAMP (StateRAMP)";
          const x = txExternal(prog, v("external", "status"), v("external", "impact")), need = txLevel(v("level", "impact"));
          const m = prog === "FedRAMP" ? mktFact(f) : null;
          if (!v("external", "status")) return { ok: false, detail: m ? `${mktSays(m)} Record it here.` : "Record the status." };
          if (m) {
            const s = mktShort(m), lv = mktLevelOf(m);
            if (s && s !== v("external", "status")) return { ok: false, detail: `${mktSays(m)} That differs from the status recorded here.` };
            if (lv && lv !== v("external", "impact")) return { ok: false, detail: `${mktSays(m)} That differs from the impact level recorded here.` };
          }
          if (x.yields === "None" || x.yields === "Provisional") return { ok: false, detail: x.note };
          const enough = need === "Level 1" || x.yields === "Level 2";
          const conf = m ? " Matches the Marketplace data." : prog === "FedRAMP" ? " Record the offering's FedRAMP ID in the registration to check it against the Marketplace data." : "";
          return ok(enough, `${x.note} It stays valid while that status is kept (section 10.2).${conf}`, `${x.note} ${need} is required.`);
        } },
    ] },
    { id: "decision", title: "DIR decision", summary: "DIR reviews in the order received and notifies the provider.", items: [
      { id: "decision", title: "Certification decision", kind: "record", cite: [{ id: "TX-RAMP 10" }, { id: "TX-RAMP 12.6" }, { id: "TX-RAMP 12.7" }, { id: "TX-RAMP 19.1" }],
        help: "A provider may appeal to the State CISO, then to DIR's Executive Director.",
        fields: [{ key: "outcome", label: "Outcome", kind: "choice", options: TXRAMP_OUTCOMES }, { key: "date", label: "Date", kind: "date" }, { key: "notice", label: "DIR notice", kind: "artifact", required: false }],
        check: (_f, v) => {
          const o = v("decision", "outcome"), need = txLevel(v("level", "impact"));
          if (o === "Level 1 certified" && need === "Level 2") return { ok: false, detail: "Level 1 does not meet the Level 2 the agency requires." };
          return { ok: true, detail: o ? `${o} on ${v("decision", "date")}.` : "" };
        } },
    ] },
    { id: "maintain", title: "Continuous monitoring and recertification", summary: "Vulnerability reports, breach and significant-change notices, and recertification within three years.",
      when: (f) => /^Level [12] certified$/.test(e(f)("decision", "outcome")), items: [
      { id: "vuln", title: "Vulnerability report to DIR current", kind: "record", cite: [{ id: "TX-RAMP 18.2" }], when: (f) => !external(f),
        help: "Through the SPECTRIM Vendor Portal: quarterly for Level 2, annually for Level 1, with counts by CVSS severity and remediation or mitigation for high and critical. Not required when certified through FedRAMP or GovRAMP (section 18.1).",
        fields: [{ key: "date", label: "Latest report", kind: "date", required: false }],
        due: (f, v) => { const d = v("vuln", "date"); return d ? addMonthsIso(d, e(f)("decision", "outcome").startsWith("Level 2") ? 3 : 12) : e(f)("decision", "date") ? addMonthsIso(e(f)("decision", "date"), e(f)("decision", "outcome").startsWith("Level 2") ? 3 : 12) : null; },
        check: (f, v, today) => {
          const m = e(f)("decision", "outcome").startsWith("Level 2") ? 3 : 12, d = v("vuln", "date");
          if (!d) { const c = e(f)("decision", "date"), first = c ? addMonthsIso(c, m) : ""; return first && today <= first ? { ok: true, detail: `First report due by ${first}.` } : { ok: false, detail: "Record the latest report." }; }
          const next = addMonthsIso(d, m);
          return ok(today <= next, `Latest ${d}; next due by ${next}.`, `Latest ${d}: the ${m === 3 ? "quarterly" : "annual"} report was due ${next}.`);
        } },
      { id: "notices", title: "Breach (48 hours) and significant change (30 days) notification procedures in place", kind: "attest", cite: [{ id: "TX-RAMP 18.3" }, { id: "TX-RAMP 18.4" }, { id: "TX-RAMP 20" }],
        help: "Breaches go to DIR within 48 hours (and, for 250 or more Texans, the Attorney General); significant changes to DIR within 30 days. Missing either is grounds for revocation." },
      { id: "recert", title: "Certification in force (three years)", kind: "auto", cite: [{ id: "TX-RAMP 21" }, { id: "TX-RAMP 13.4" }],
        due: (f) => (external(f) || !e(f)("decision", "date") ? null : addMonthsIso(e(f)("decision", "date"), 36)),
        check: (f, _v, today) => {
          if (external(f)) return { ok: true, detail: "Valid while the FedRAMP or GovRAMP status is kept; losing it revokes the certification automatically (section 20)." };
          const d = e(f)("decision", "date");
          if (!d) return { ok: false, detail: "Record the decision date." };
          const exp = addMonthsIso(d, 36), start = addMonthsIso(d, 24);
          if (today > exp) return { ok: false, detail: `Expired ${exp}; DIR may extend it up to six months (section 13.4).` };
          return { ok: true, detail: today >= start ? `Expires ${exp}; recertification can begin now (from 12 months before).` : `Expires ${exp}; recertification can begin from ${start}.` };
        } },
    ] },
  ],
};
