// DoD Joint Special Access Program (SAP) Implementation Guide (JSIG), 11 April 2016 (NIST SP 800-53 Rev 4, CNSSI 1253 of
// March 2014), as a workflow. JSIG supplements SP 800-53 and CNSSI 1253 and is used with DoDM 5205.07 Volume 1; it tailors the
// six RMF steps for SAP information systems (chapter 2), sets the roles (chapter 1.5), makes AC-6(1), SA-22 and SC-28
// non-tailorable (waivable only by the component's SAP senior authorizing official, reported to the DoD SAPCO and DoD SAP CIO
// within 30 days), and in its CA overprints sets annual assessment, annual ISA review, and reauthorization at least every three
// years unless continuous monitoring keeps the authorization current. Steps cite the section, task or control. The cognizant
// SAP AO decides; RAMP records. DoDM 5205.07 Volume 1 (18 June 2015, Change 2 of 30 September 2020) adds who authorizes
// contractor systems, the program manager as IS Owner, the PSO's role, the workforce standard, and compliance inspections.
// Nothing here asks for program names or other SAP information. Pure.

import { addMonthsIso, daysBetween, entered, signoffCheck, vsAuthorization, withinMonths, type Program, type Facts, type Check } from "./accred-core.ts";

const ok = (b: boolean, yes: string, no: string): Check => ({ ok: b, detail: b ? yes : no });
const sys = (f: Facts, p: string) => `/systems/${f.systemId}${p}`;
const arr = <T = string>(f: Facts, k: string) => (f[k] as T[] | undefined) ?? [];
const num = (f: Facts, k: string) => (f[k] as number | undefined) ?? 0;
const e = (f: Facts) => entered(f);

/** The controls JSIG makes non-tailorable (Summary of Changes). */
export const JSIG_NON_TAILORABLE = ["AC-6(1)", "SA-22", "SC-28"] as const;
export const JSIG_DECISIONS = ["ATO", "IATT", "DATO"] as const;

export const JSIG_PROGRAM: Program = {
  id: "jsig",
  name: "JSIG authorization (DoD Special Access Programs)",
  authority: "The cognizant SAP Authorizing Official (or a DAO acting for them)",
  summary: "Authorizing a SAP information system under the JSIG's six RMF steps: categorization with SAP confidentiality rules and overlays, registration and roles, control selection with the non-tailorable controls, implementation, assessment by the SCA, the authorization package and the AO's ATO, IATT or DATO, and continuous monitoring with annual assessment and reauthorization.",
  source: { title: "DoD Joint Special Access Program (SAP) Implementation Guide (JSIG)", url: "", version: "11 April 2016 (NIST SP 800-53 Rev 4, CNSSI 1253 March 2014)",
    note: "Provided by the user; not bundled. With DoDM 5205.07 Volume 1, 18 June 2015, Change 2 (30 September 2020), cleared for public release. JSIG templates are on the JAFAN site, restricted to the DoD SAP community." },
  appliesTo: (f) => !!e(f)("scope", "basis"),
  appliesNote: "the scope step recorded",
  outcomes: JSIG_DECISIONS,
  decision: { item: "decision", key: "decision", granted: ["ATO", "IATT"] },
  stages: [
    { id: "categorize", title: "Step 1: Categorize", summary: "Scope, categorization with SAP rules and overlays, the ISSE, and registration with the SAP AO.", items: [
      { id: "scope", title: "SAP information system under the cognizant SAP AO", kind: "record", cite: [{ id: "JSIG 1.2" }, { id: "JSIG Policy" }],
        help: "Networks, systems, weapon systems and applications under the cognizant SAPCO, at any location, including contractor sites and organizations connecting to a SAP-managed network. Record nothing that identifies the program.",
        fields: [{ key: "basis", label: "Basis", kind: "choice", options: ["Processes SAP information", "Connects to a SAP-managed network"] }, { key: "ca", label: "Cognizant authority (CA) SAPCO", kind: "text", placeholder: "Service or agency" }] },
      { id: "nss", title: "Categorized as a national security system, confidentiality moderate or high", kind: "auto", cite: [{ id: "JSIG 1.2" }, { id: "JSIG 2.3.1.1" }, { id: "JSIG Task 1-1" }],
        check: (f) => {
          const c = f.conf as string | null | undefined;
          if (!f.nss) return { ok: false, detail: "All SAP systems are national security systems; mark the system NSS in the registration." };
          if (!c) return { ok: false, detail: "Record the confidentiality impact (Categorize step)." };
          return ok(c === "Moderate" || c === "High", `NSS; confidentiality ${c}.`, `Confidentiality is ${c}; for SAP systems it is moderate or high.`);
        }, link: (f) => sys(f, "/categorize") },
      { id: "access", title: "Accessibility scenario and overlays", kind: "record", cite: [{ id: "JSIG 2.3.1.1 Table 2-1" }, { id: "JSIG 2.3.1.5 Table 2-2" }],
        help: "The Classified Overlay is part of the JSIG baseline. Users lacking a formal access approval call for an overlay or tailoring; a validated access, transfer or multi-level CDS requirement calls for the Cross Domain Overlay; PII calls for the Privacy Overlay. For S//SAR or TS//SAR, confidentiality goes to high if any user lacks the required clearance or citizenship.",
        fields: [{ key: "scenario", label: "Accessibility", kind: "choice", options: ["All users have all clearances, approvals and need to know for all information", "All users have all clearances and approvals; need to know for some", "At least one user lacks a formal access approval", "Validated cross domain requirement"] },
          { key: "lacks", label: "Any user lacks the required clearance or citizenship?", kind: "choice", options: ["No", "Yes"] }, { key: "pii", label: "PII stored?", kind: "choice", options: ["No", "Yes"] },
          { key: "overlays", label: "Overlays applied", kind: "text", required: false }],
        check: (f, v) => {
          if (v("access", "lacks") === "Yes" && f.conf !== "High") return { ok: false, detail: "A user lacks the required clearance or citizenship: confidentiality goes to high (Table 2-1)." };
          const needs = [v("access", "scenario").startsWith("At least") && "an overlay or tailoring for formal access", v("access", "scenario").startsWith("Validated") && "the Cross Domain Overlay", v("access", "pii") === "Yes" && "the Privacy Overlay"].filter(Boolean) as string[];
          if (needs.length && !v("access", "overlays")) return { ok: false, detail: `Record the overlays applied: ${needs.join(", ")}.` };
          return { ok: true, detail: needs.length ? `Overlays: ${v("access", "overlays")}.` : "JSIG baseline (with the Classified Overlay)." };
        } },
      { id: "authorizer", title: "Who authorizes this system", kind: "record", cite: [{ id: "DoDM 5205.07-V1 Encl 2, 2.c.(2)" }, { id: "DoDM 5205.07-V1 Glossary: carve-out" }, { id: "JSIG 1.5.5" }],
        help: "DCSA (formerly DSS) authorizes classified contractor SAP systems unless the Secretary or Deputy Secretary of Defense approved a carve-out, in which case the cognizant authority's AO does.",
        fields: [{ key: "who", label: "Authorized by", kind: "choice", options: ["Government SAP AO (cognizant authority)", "DCSA (contractor system, not carved out)", "Cognizant authority's AO (contractor system, carved out)"] }] },
      { id: "owner", title: "IS Owner assigned (the Government Program Manager)", kind: "auto", cite: [{ id: "DoDM 5205.07-V1 Encl 3, 1.g" }, { id: "JSIG 1.5.12" }],
        check: (f) => { const o = arr(f, "soUsers"); return ok(o.length > 0, `System owner: ${o.join(", ")}.`, "No one holds the System Owner role; the program manager serves as IS Owner."); }, link: (f) => sys(f, "/prepare#roles") },
      { id: "workforce", title: "Cybersecurity personnel meet DoD 8570.01-M (or its DoDD 8140.01 replacement)", kind: "attest", cite: [{ id: "DoDM 5205.07-V1 Encl 2, 5.b" }, { id: "JSIG 2.1 references" }] },
      { id: "isse", title: "ISSE assigned where the AO requires one", kind: "record", cite: [{ id: "JSIG 2.3.1" }, { id: "JSIG 1.5.13" }],
        fields: [{ key: "isse", label: "ISSE", kind: "choice", options: ["Dedicated ISSE appointed in writing", "ISSM/ISSO fills the role (in the appointment letter)", "Not required by the AO"] }] },
      { id: "ao", title: "Authorizing Official assigned (a U.S. citizen and government employee)", kind: "auto", cite: [{ id: "JSIG 1.5.5" }, { id: "JSIG CA-6.a" }],
        check: (f) => { const a = arr(f, "aoUsers"); return ok(a.length > 0, `AO: ${a.join(", ")}.`, "No one holds the AO role on this system."); }, link: (f) => sys(f, "/prepare#roles") },
      { id: "register", title: "Registered with the SAP Service/Agency AO; SCA assigned in writing", kind: "record", cite: [{ id: "JSIG Task 1-3" }, { id: "JSIG 1.5.7" }],
        fields: [{ key: "date", label: "Registered on", kind: "date" }],
        check: (f) => {
          const s = arr(f, "scaUsers"), w = arr(f, "scaAppointed");
          if (!s.length) return { ok: false, detail: "Registration results in an SCA; assign the SCA role on this system." };
          return ok(w.length > 0, `SCA: ${s.join(", ")}, appointed in writing.`, `SCA: ${s.join(", ")}; record the AO's written appointment on Roles.`);
        }, link: (f) => sys(f, "/prepare#roles") },
    ] },
    { id: "select", title: "Step 2: Select", summary: "The JSIG baseline by CNSSI 1253's method, the non-tailorable controls, the continuous monitoring strategy, and SSP approval.", items: [
      { id: "baseline", title: "CNSSI 1253 baseline selected (JSIG Appendix C with the Classified Overlay)", kind: "auto", cite: [{ id: "JSIG Task 2-2" }],
        check: (f) => ok(String(f.baseline ?? "").startsWith("cnssi"), "A CNSSI 1253 baseline is selected.", "Select the CNSSI 1253 baseline for the system's categorization (Select step)."), link: (f) => sys(f, "/select") },
      { id: "nontailorable", title: "Non-tailorable controls in place: AC-6(1), SA-22, SC-28", kind: "record", cite: [{ id: "JSIG Summary of Changes" }, { id: "JSIG 1.5.1" }],
        help: "Only the component's SAP senior authorizing official may waive them; the waiver authority cannot be delegated, and waivers go to the DoD SAPCO and DoD SAP CIO within 30 days of approval.",
        due: (f, v) => { const w = v("nontailorable", "waived"); return arr(f, "nonTailorableMissing").length && w && !v("nontailorable", "reported") ? new Date(Date.parse(w) + 30 * 86400_000).toISOString().slice(0, 10) : null; },
        fields: [{ key: "waived", label: "Waiver approved on", kind: "date", required: false }, { key: "reported", label: "Waiver sent to DoD SAPCO and SAP CIO on", kind: "date", required: false }, { key: "waiver", label: "Waiver", kind: "artifact", required: false }],
        check: (f, v) => {
          const miss = arr(f, "nonTailorableMissing");
          if (!miss.length) return { ok: true, detail: "All three are on the system." };
          const w = v("nontailorable", "waived"), r = v("nontailorable", "reported");
          if (!w) return { ok: false, detail: `Not on the system: ${miss.join(", ")}. Add them, or record the SAP senior authorizing official's waiver.` };
          if (!r) return { ok: false, detail: `Waived ${w}; record when it went to the DoD SAPCO and DoD SAP CIO (within 30 days).` };
          if (r < w) return { ok: false, detail: `Reported ${r}, before the waiver was approved (${w}); check the dates.` };
          return ok(daysBetween(w, r) <= 30, `${miss.join(", ")} waived ${w}, reported ${r}.`, `Reported ${r}: more than 30 days after the waiver (${w}).`);
        }, link: (f) => sys(f, "/controls") },
      { id: "conmon", title: "Continuous monitoring strategy documented", kind: "auto", cite: [{ id: "JSIG Task 2-3" }],
        check: (f) => ok(!!f.conmonStrategy, "Recorded.", "Record the continuous monitoring strategy (Monitor step)."), link: (f) => sys(f, "/monitor") },
      { id: "ssp", title: "SSP/SCTM reviewed and approved by the AO, SCA or AO designee", kind: "record", cite: [{ id: "JSIG Task 2-4" }],
        help: "The AO concurs with the categorization and control set; any exceptions to baseline and overlay controls need the AO's approval.",
        fields: [{ key: "date", label: "Approved on", kind: "date" }, { key: "by", label: "Approved by", kind: "choice", options: ["AO", "SCA", "Other AO designee"] }] },
    ] },
    { id: "implement", title: "Step 3: Implement", summary: "Implement the controls and describe each implementation in the SCTM.", items: [
      { id: "impl", title: "Every selected control's implementation documented", kind: "auto", cite: [{ id: "JSIG Task 3-1" }, { id: "JSIG Task 3-2" }],
        check: (f) => { const n = num(f, "implMissing"); return ok(n === 0, "Every selected control has an implementation statement or is inherited.", `${n} selected control${n === 1 ? "" : "s"} without an implementation statement.`); },
        link: (f) => sys(f, "/implement") },
    ] },
    { id: "assess", title: "Step 4: Assess", summary: "The SCA approves the Security Assessment Plan, the controls are assessed, and the SAR records the findings and a recommendation.", items: [
      { id: "plan", title: "Security Assessment Plan approved by the SCA", kind: "record", cite: [{ id: "JSIG Task 4-1" }, { id: "JSIG 1.5.7.c" }],
        fields: [{ key: "date", label: "Approved on", kind: "date" }, { key: "plan", label: "Plan", kind: "artifact", required: false }] },
      { id: "iatt", title: "Testing connections authorized", kind: "record", cite: [{ id: "JSIG Task 4-2" }],
        help: "An IATT may be needed when the assessment connects to an operational system, network or RDT&E environment already under an ATO, and an ISA or authorization to connect when joining operational infrastructure.",
        fields: [{ key: "need", label: "Assessment connects to an operational system?", kind: "choice", options: ["No", "Yes: IATT and ISA or ATC obtained"] }] },
      { id: "sar", title: "Security Assessment Report with a recommended decision", kind: "record", cite: [{ id: "JSIG Task 4-3" }, { id: "JSIG 1.5.7.e" }],
        fields: [{ key: "date", label: "SAR dated", kind: "date" }, { key: "rec", label: "SCA recommendation", kind: "choice", options: ["ATO", "ATO with conditions", "DATO"] }, { key: "sar", label: "SAR", kind: "artifact", required: false }] },
      { id: "reassess", title: "Remediated controls reassessed; SAR updated, original results kept", kind: "attest", cite: [{ id: "JSIG Task 4-4" }] },
      { id: "pso", title: "Assessment coordinated with the cognizant authority's PSO", kind: "attest", cite: [{ id: "JSIG 1.5.5.h" }, { id: "DoDM 5205.07-V1 Encl 3, 2.e" }],
        help: "The PSO, appointed by the CA SAPCO, applies risk management to the SAP's security architecture with the counterintelligence activity." },
    ] },
    { id: "authorize", title: "Step 5: Authorize", summary: "POA&M, the package to the AO through the SCA, and the AO's decision.", items: [
      { id: "poam", title: "POA&M initiated from the SAR's findings", kind: "auto", cite: [{ id: "JSIG Task 5-1" }, { id: "JSIG CA-5" }],
        help: "POA&M entries are required even for weaknesses remediated during the assessment; once authorized, milestones change only in coordination with the AO.",
        check: (f) => { const n = num(f, "findings"), p = num(f, "poamItems"); return ok(n === 0 || p > 0, n ? `${n} control(s) other than satisfied; ${p} POA&M item(s).` : "No controls are recorded as other than satisfied.", `${n} control(s) other than satisfied but no POA&M items.`); },
        link: (f) => sys(f, "/poam") },
      { id: "signoff", title: "Package routed to the AO through the SCA (ISSM, then SCA)", kind: "signoff", workflow: "jsig_package", cite: [{ id: "JSIG Task 5-2" }, { id: "JSIG 1.5.7.h" }, { id: "JSIG 1.5.12.l" }],
        check: (f) => signoffCheck(f, "jsig_package"), help: "The ISO submits the package to the AO via the SCA, who submits it to the AO with a recommendation. The SCA's approval here records that hand-off." },
      { id: "package", title: "Security authorization package submitted to the AO through the SCA", kind: "record", cite: [{ id: "JSIG Task 5-2" }, { id: "JSIG 1.5.12.l" }, { id: "JSIG 2.2.3.4" }],
        help: "At minimum the SSP (with the SCTM, continuous monitoring strategy and risk assessment report), the SAR and the POA&M; the IA SOP with the SSP where one is used; common-control packages or references for inherited controls.",
        fields: [{ key: "date", label: "Submitted on", kind: "date" }] },
      { id: "decision", title: "Authorization decision document", kind: "record", link: (f) => sys(f, "/authorize"), cite: [{ id: "JSIG Task 5-4" }, { id: "JSIG CA-6" }],
        fields: [{ key: "decision", label: "Decision", kind: "choice", options: JSIG_DECISIONS }, { key: "date", label: "Date", kind: "date" }, { key: "terms", label: "Terms and conditions", kind: "text" },
          { key: "duration", label: "Duration", kind: "choice", options: ["Time driven", "Ongoing (continuous monitoring)"] }, { key: "expires", label: "Expires on", kind: "date", required: false }, { key: "letter", label: "Decision document", kind: "artifact", required: false }],
        check: (f, v) => {
          const d = v("decision", "date"), x = v("decision", "expires");
          if (v("decision", "duration") === "Time driven" && !x) return { ok: false, detail: "A time-driven authorization states its expiration date." };
          if (x && d && x > addMonthsIso(d, 36)) return { ok: false, detail: "Without continuous monitoring covering it, reauthorization is at least every three years (CA-6.c)." };
          if (v("decision", "duration").startsWith("Ongoing") && !f.conmonStrategy) return { ok: false, detail: "Ongoing authorization requires a robust, mature continuous monitoring plan." };
          const dd = v("decision", "decision"), vs = vsAuthorization(f, dd, d, dd === "ATO" ? ["ATO", "ATO with Conditions"] : dd ? [dd] : []);
          if (vs) return vs;
          return { ok: true, detail: dd ? `${dd} on ${d}${x ? `, expiring ${x}` : ""}; matches RAMP's authorization record.` : "" };
        } },
    ] },
    { id: "monitor", title: "Step 6: Monitor", summary: "Annual assessment, annual ISA review, change analysis, status reporting, and reauthorization.", when: (f) => e(f)("decision", "decision") === "ATO", items: [
      { id: "annual", title: "Controls assessed at least annually (or per the continuous monitoring program)", kind: "record", cite: [{ id: "JSIG CA-2.b" }, { id: "JSIG Task 6-2" }],
        fields: [{ key: "date", label: "Latest assessment", kind: "date", required: false }],
        due: (f, v) => { const d = v("annual", "date") || e(f)("decision", "date"); return d ? addMonthsIso(d, 12) : null; },
        check: (f, v, today) => { const c = e(f)("decision", "date"); if (!v("annual", "date") && c && today <= addMonthsIso(c, 12)) return { ok: true, detail: `First annual assessment due by ${addMonthsIso(c, 12)}.` }; return withinMonths(v("annual", "date"), today, 12, "Assessed"); } },
      { id: "isa", title: "Interconnection Security Agreements reviewed at least annually", kind: "auto", cite: [{ id: "JSIG CA-3.c" }, { id: "JSIG 2.2.3.1" }],
        help: "Interconnections with systems under a different AO are governed by ISAs; systems under the same AO describe the interface in their SSPs instead.",
        check: (f, _v, today) => {
          const xs = arr<{ name: string; agreement_type: string; last_review: string | null; signed_date: string | null }>(f, "interconnections").filter((x) => x.agreement_type);
          const stale = xs.filter((x) => { const d = x.last_review ?? x.signed_date; return !d || addMonthsIso(d, 12) < today; });
          if (!xs.length) return { ok: true, detail: "No interconnection agreements are recorded." };
          return ok(!stale.length, `${xs.length} agreement${xs.length === 1 ? "" : "s"} reviewed within the year.`, `Not reviewed within the year: ${stale.map((x) => x.name).join(", ")}.`);
        }, link: (f) => sys(f, "/interconnections") },
      { id: "changes", title: "Changes analyzed for security impact and approved by the PSO, configuration management followed, SCA notified, documents updated, status reported to the AO", kind: "attest",
        cite: [{ id: "JSIG Task 6-1" }, { id: "JSIG Task 6-4" }, { id: "JSIG Task 6-5" }, { id: "DoDM 5205.07-V1 Encl 3, 2.f" }, { id: "DoDM 5205.07-V1 Encl 3, 2.g" }] },
      { id: "selfinspect", title: "Annual self-inspection, results to the PSO within 30 days", kind: "record", cite: [{ id: "DoDM 5205.07-V1 Encl 9, 3" }, { id: "DoDM 5205.07-V1 Encl 9, 3.b" }],
        help: "By the GSSO or CPSO, on the security compliance inspection template, with a corrective action plan for deficiencies. Tell the PSO at once if it discloses a loss or compromise.",
        fields: [{ key: "done", label: "Completed on", kind: "date", required: false }, { key: "sent", label: "Sent to the PSO on", kind: "date", required: false }],
        due: (f, v) => { const d = v("selfinspect", "done") || e(f)("decision", "date"); return d ? addMonthsIso(d, 12) : null; },
        check: (_f, v, today) => {
          const d = v("selfinspect", "done"), s = v("selfinspect", "sent");
          if (!d) { const c = e(_f)("decision", "date"); return c && today <= addMonthsIso(c, 12) ? { ok: true, detail: `First self-inspection due by ${addMonthsIso(c, 12)}.` } : { ok: false, detail: "Record the latest self-inspection." }; }
          if (addMonthsIso(d, 12) < today) return { ok: false, detail: `Latest self-inspection ${d}: more than a year ago.` };
          return ok(!!s && daysBetween(d, s) <= 30 && s >= d, `Completed ${d}, sent to the PSO ${s}.`, s ? `Sent ${s}: more than 30 days after completion.` : "Record when the results went to the PSO.");
        } },
      { id: "inspection", title: "Core compliance inspection (cybersecurity included) at least every 2 years", kind: "record", cite: [{ id: "DoDM 5205.07-V1 Encl 9, 2.a.(1)" }, { id: "DoDM 5205.07-V1 Encl 9, 2.a.(3)" }, { id: "DoDM 5205.07-V1 Encl 9, 6" }],
        help: "Ratings are superior, commendable, satisfactory, marginal and unsatisfactory. A marginal or unsatisfactory area is re-inspected within 90 days of the final report; an unsatisfactory core inspection leads to a full scope inspection.",
        fields: [{ key: "report", label: "Final report issued", kind: "date" }, { key: "rating", label: "Overall rating", kind: "choice", options: ["Superior", "Commendable", "Satisfactory", "Marginal", "Unsatisfactory"] }, { key: "reinspected", label: "Re-inspected on", kind: "date", required: false }],
        due: (_f, v) => {
          const d = v("inspection", "report"), r = v("inspection", "rating");
          if (!d) return null;
          return (r === "Marginal" || r === "Unsatisfactory") && !v("inspection", "reinspected") ? new Date(Date.parse(d) + 90 * 86400_000).toISOString().slice(0, 10) : addMonthsIso(d, 24);
        },
        check: (_f, v, today) => {
          const d = v("inspection", "report"), r = v("inspection", "rating"), re = v("inspection", "reinspected");
          if (!d) return { ok: false, detail: "Record the latest core compliance inspection." };
          if (addMonthsIso(d, 24) < today) return { ok: false, detail: `Latest inspection ${d}: more than 2 years ago.` };
          if (r === "Marginal" || r === "Unsatisfactory") {
            const due = new Date(Date.parse(d) + 90 * 86400_000).toISOString().slice(0, 10);
            if (re) return ok(re <= due, `${r} on ${d}; re-inspected ${re}.`, `${r} on ${d}; re-inspected ${re}, after the 90-day limit (${due}).`);
            return ok(today <= due, `${r} on ${d}; re-inspection due by ${due}.`, `${r} on ${d}; the re-inspection was due by ${due}.`);
          }
          return { ok: true, detail: `${r} on ${d}; next by ${addMonthsIso(d, 24)}.` };
        } },
      { id: "reauth", title: "Authorization current", kind: "auto", cite: [{ id: "JSIG CA-6.c" }, { id: "JSIG Task 6-6" }],
        due: (f) => { const d = e(f)("decision", "date"), x = e(f)("decision", "expires"); if (e(f)("decision", "duration").startsWith("Ongoing") && f.conmonStrategy) return null; return x || (d ? addMonthsIso(d, 36) : null); },
        check: (f, _v, today) => {
          const d = e(f)("decision", "date"), x = e(f)("decision", "expires");
          if (e(f)("decision", "duration").startsWith("Ongoing") && f.conmonStrategy) return { ok: true, detail: "Ongoing authorization kept current by continuous monitoring; reauthorize after a significant breach or change." };
          const end = x || (d ? addMonthsIso(d, 36) : "");
          if (!end) return { ok: false, detail: "Record the decision date." };
          return ok(today <= end, `In force through ${end}.`, `Expired ${end}; reauthorize.`);
        } },
    ] },
  ],
};

