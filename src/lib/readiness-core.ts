// Authorization package readiness (R-1): what the AO's package still lacks, checked against the RMF tasks. Pure.

export type Facts = {
  registered: boolean; categorizationApproved: boolean; controls: number;
  statementsMissing: string[]; notImplemented: number; sspApproved: boolean; conmonStrategy: boolean;
  sapApproved: boolean; assessmentsComplete: number; notAssessed: number; otsWithoutPoam: string[];
  poamNoDate: number; poamNoMilestones: number; poamLate: number; risks: number;
  privacy: { started: boolean; required: boolean | null; piaApproved: boolean };
  interconnections: { active: number; withoutAgreement: number };
  contingencyGaps: number; components: number; unsupported: number; scanHosts: number; staleHosts: number; stigChecklists: number;
  registrationConflicts: number; reviewsOverdue: number; dod: boolean; csspCurrent: boolean;
  artifactsOverdue?: number | undefined;
  /** Selected controls whose statement was copied from another system or the organization's standard statements and has not been reviewed for this system. */
  statementsCopied?: string[] | undefined;
  /** Controls whose implementation statement an assessor would likely send back (statement-quality-core.ts), as "AC-2: Too short to assess". */
  statementQuality?: { checked: number; flagged: string[] } | undefined;
  /** Information types (P-12, used by C-2): how many, those from RAMP's earlier list that SP 800-60 doesn't define as named, and
   *  those whose levels differ from the provisional ones with no rationale. */
  infoTypes?: { total: number; retired: string[]; unjustified: string[] } | undefined;
  /** Controls the system's baseline selects now that aren't on the system (after recategorization or a baseline change). */
  baselineDrift?: { baseline: string; missing: string[]; extra: number; error?: string | undefined } | undefined;
  /** On a CMS ARS or DHS 4300A baseline: whose frequencies apply, and the controls assessed less often than they require. */
  agencyFrequency?: { source: string; short: string[] } | undefined;
  /** With a FedRAMP 2026 certification profile: MUST rules for providers with no response, and those recorded as not followed
   *  whose reason no senior official has accepted. */
  fedramp2026?: { rules: number; mustUnrecorded: string[]; notAccepted: string[] } | undefined;
  /** With a FedRAMP 2026 certification profile: overdue vulnerability records and those to be accepted (VER, VDR-TFR), findings
   *  without a record, overdue change notices (SCN), the Ongoing Certification Report due date, and Package Overview gaps. */
  fedrampOps?: { vulnsOverdue: string[]; mustAccept: string[]; withoutRecord: number; scnOverdue: string[]; ocrDue: string | null; ocrOverdue: boolean; ocrNone: boolean; cpoGaps: string[] } | undefined;
  /** Holders of roles the organization appoints in writing, and those without a current appointment. */
  appointments?: { required: number; missing: string[]; ended: string[] } | undefined;
  /** Cryptographic uses in service, and those that are neither FIPS-validated nor NSA-approved or have a revoked certificate. */
  crypto?: { inUse: number; failing: string[] } | undefined;
  /** IA and IA-enabled products listed, those not meeting SA-4(7), and whether NIAP evaluation is required (NSS or DoD). */
  ia?: { total: number; failing: string[]; required: boolean } | undefined;
  /** Open security directives that apply, those overdue or not acknowledged, and those reported not met (SI-5). */
  directives?: { open: number; late: string[]; notMet: string[] } | undefined;
  /** People holding the SCA role together with SO, ISSM or ISSO on the system (CA-2(1)). */
  assessorsNotIndependent?: string[] | undefined;
  /** Problems with internal common control providers the system inherits from (unauthorized, expired, decommissioned). */
  inheritance?: { providers: number; problems: string[] } | undefined;
  /** On a classified system, how many role holders lack eligibility at its level or a signed SF 312 (PS-3, PS-6). A count only: the records are PII. */
  personnel?: { classified: boolean; holders: number; notCleared: number } | undefined;
  /** On a classified system, problems with the facilities it runs in: none recorded, or not approved at its level (PE-3). */
  facilities?: { classified: boolean; problems: string[] } | undefined;
  /** PKI certificates in use, and the names of those expired. */
  certificates?: { inUse: number; expired: string[] } | undefined;
  /** POA&M risk acceptances expired or with no expiry, and open items scheduled beyond the remediation timeline. */
  poamRisk?: { expired: string[]; noExpiry: string[]; beyond: string[] } | undefined;
  /** The system's own controls not yet implemented that are past their planned date, or have none (PL-2, CA-5). */
  implPlan?: { late: string[]; noDate: string[] } | undefined;
  /** The system's own controls assessed Satisfied, and sentences for those without current evidence (CA-2). */
  evidence?: { satisfied: number; lines: string[] } | undefined;
  /** Inherited controls and those with a problem at the common control provider, as "AC-2 from CCP" with the problem. */
  inherit?: { inherited: number; problems: string[] } | undefined;
};

export type Status = "pass" | "fail" | "warn" | "na";
export type Check = { id: string; task: string; title: string; required: boolean; status: Status; detail: string; path: string };

const list = (xs: string[], n = 8) => `${xs.slice(0, n).join(", ")}${xs.length > n ? ` and ${xs.length - n} more` : ""}`;

export function checks(f: Facts): Check[] {
  const out: Check[] = [];
  const add = (id: string, task: string, title: string, required: boolean, ok: boolean | null, okText: string, badText: string, path: string) =>
    out.push({ id, task, title, required, status: ok === null ? "na" : ok ? "pass" : required ? "fail" : "warn", detail: ok === null ? okText : ok ? okText : badText, path });

  add("registered", "P-18", "System registered", true, f.registered, "Registered.", "Register the system on the Prepare step.", "prepare");
  add("categorized", "C-3", "Categorization approved", true, f.categorizationApproved, "Approved by the AO.", "Route the categorization for ISSM and AO approval.", "categorize");
  add("controls", "S-2", "Controls selected", true, f.controls > 0, `${f.controls} controls selected.`, "Select a control baseline.", "select");
  add("conmon", "S-5", "Continuous monitoring strategy", true, f.conmonStrategy, "Documented.", "Document the system's ConMon strategy on the Select step.", "select");
  add("statements", "S-4, I-1", "Implementation statements", true, f.controls > 0 && !f.statementsMissing.length, "Every control the system implements has a statement.",
    `${f.statementsMissing.length} control(s) have no implementation statement: ${list(f.statementsMissing)}.`, "controls");
  add("copied-statements", "S-4, I-1", "Copied statements reviewed", false, f.statementsCopied?.length ? false : null, "No statement is a copy waiting for review.",
    `${f.statementsCopied?.length ?? 0} statement(s) copied from another system or the organization's standard statements have not been reviewed for this system: ${list(f.statementsCopied ?? [])}. Read each against its control, then change it or mark it reviewed.`, "controls?copied=1");
  const sq = f.statementQuality;
  add("statement-quality", "S-4, I-1", "Statements an assessor can assess", false, sq && sq.checked ? !sq.flagged.length : null,
    sq && sq.checked ? `None of the ${sq.checked} statement(s) the system writes itself has a placeholder, repeated control text, an unfilled parameter or another common problem.` : "Not checked.",
    `${sq?.flagged.length ?? 0} statement(s) need another look: ${list(sq?.flagged ?? [], 6)}.`, "implement/quality");
  add("ssp", "S-6", "Security and privacy plan approved", true, f.sspApproved, "Approved.", "Route the SSP for ISSM and AO approval.", "select");
  add("implemented", "I-2", "Controls implemented", false, f.controls > 0 && f.notImplemented === 0, "No control is planned or not implemented.", `${f.notImplemented} control(s) are planned, partially or not implemented; each needs a POA&M item or a risk decision.`, "implement");
  add("sap", "A-2", "Assessment plan approved", true, f.sapApproved, "Approved.", "Route the security assessment plan for approval.", "assess");
  add("assessed", "A-3, A-4", "Assessment complete", true, f.assessmentsComplete > 0 && f.notAssessed === 0, "Every control has an assessment result.",
    f.assessmentsComplete ? `${f.notAssessed} control(s) have no assessment result.` : "No assessment is marked complete; complete it so the results roll up and the SAR is final.", "assess");
  add("impl-plan", "I-1, R-3", "Implementation plan dates", false, f.implPlan ? !f.implPlan.late.length && !f.implPlan.noDate.length : null,
    "Every control not yet implemented has a planned date that hasn't passed.", [f.implPlan?.late.length ? `Past the planned date: ${list(f.implPlan.late)}.` : "", f.implPlan?.noDate.length ? `No planned date: ${list(f.implPlan.noDate)}.` : ""].filter(Boolean).join(" "), "controls?plan=late");
  add("control-evidence", "A-3, A-4", "Evidence behind Satisfied controls", false, f.evidence?.satisfied ? !f.evidence.lines.length : null,
    f.evidence?.satisfied ? `Each of the ${f.evidence.satisfied} control(s) assessed Satisfied has a current artifact or evidence recorded with the result.` : "No control of this system's own is assessed Satisfied yet.",
    `${f.evidence?.lines.join("; ")}. Link the evidence on the control page, review the artifacts, or record what was examined with the result.`, "controls?evidence=gap");
  add("inherited-controls", "S-2, A-3", "Inherited controls sound at the provider", false, f.inherit?.inherited ? !f.inherit.problems.length : null,
    f.inherit?.inherited ? `Every one of the ${f.inherit.inherited} inherited control(s) is offered, implemented and assessed on schedule by its provider.` : "No control is inherited from an internal common control provider.",
    `${f.inherit?.problems.join("; ")}. Work it out with the provider, implement the control here, or record the risk.`, "controls?inherit=problem");
  add("poam-coverage", "A-6, R-3", "Findings on the POA&M", true, !f.otsWithoutPoam.length, "Every control of this system's own assessed Other Than Satisfied has an open or risk-accepted POA&M item.",
    `${f.otsWithoutPoam.length} control(s) assessed Other Than Satisfied have no open or risk-accepted POA&M item: ${list(f.otsWithoutPoam)}.`, "poam");
  add("poam-dates", "R-3", "POA&M completion dates", true, !f.poamNoDate, "Every open item has a scheduled completion date.", `${f.poamNoDate} open POA&M item(s) have no scheduled completion date.`, "poam");
  add("poam-milestones", "R-3", "POA&M milestones", false, !f.poamNoMilestones, "Every open item has milestones.", `${f.poamNoMilestones} open POA&M item(s) have no milestones.`, "poam");
  add("poam-acceptances", "R-3", "POA&M risk acceptances current", false, f.poamRisk ? !f.poamRisk.expired.length && !f.poamRisk.noExpiry.length : null,
    "Every risk-accepted POA&M item has an acceptance in force, with an expiry.", [f.poamRisk?.expired.length ? `Expired: ${list(f.poamRisk.expired)}.` : "", f.poamRisk?.noExpiry.length ? `No expiry: ${list(f.poamRisk.noExpiry)}.` : ""].filter(Boolean).join(" ") + " The AO renews each acceptance or the item returns to remediation.", "poam?show=all");
  add("poam-timeline", "R-3", "POA&M within the remediation timeline", false, f.poamRisk ? !f.poamRisk.beyond.length : null,
    "No open item is scheduled beyond the remediation timeline for its severity.", `${f.poamRisk?.beyond.length ?? 0} open item(s) are scheduled beyond the remediation timeline: ${list(f.poamRisk?.beyond ?? [])}. Record why in each remediation plan, or have the AO accept the risk.`, "poam");
  add("poam-late", "R-3", "POA&M items on schedule", false, !f.poamLate, "No open item is past its scheduled completion.", `${f.poamLate} open POA&M item(s) are past their scheduled completion.`, "poam");
  add("risk", "P-14, R-2", "Risk assessment", true, f.risks > 0, `${f.risks} risk(s) recorded.`, "Record the system's risks in the risk register.", "risks");
  const pv = f.privacy;
  add("pta", "P-10, RA-8", "Privacy threshold analysis", true, pv.started && pv.required !== null, pv.required ? "Completed; a PIA is required." : "Completed; no PIA is required.", "Complete the PTA on the Privacy tab.", "privacy");
  add("pia", "RA-8", "Privacy impact assessment approved", true, pv.required === true ? pv.piaApproved : null, pv.required === true ? "Approved by the privacy officer." : "Not required by the PTA.", "The PTA requires a PIA; get it approved by the privacy officer.", "privacy");
  add("agreements", "CA-3", "Interconnection agreements", false, f.interconnections.active ? !f.interconnections.withoutAgreement : null, f.interconnections.active ? "Every active connection has a current agreement." : "No active interconnections.", `${f.interconnections.withoutAgreement} active connection(s) lack a signed, current agreement.`, "interconnections");
  add("contingency", "CP-2, CP-4", "Contingency plan and test", false, !f.contingencyGaps, "No gaps in the contingency plan or its testing.", `${f.contingencyGaps} contingency planning gap(s) on the Contingency tab.`, "contingency");
  add("inventory", "CM-8", "Component inventory", false, f.components > 0 && !f.unsupported, `${f.components} component(s), none unsupported.`, f.components ? `${f.unsupported} component(s) are past vendor end of support.` : "No hardware or software inventory recorded.", "inventory");
  add("scans", "RA-5", "Current vulnerability scans", false, f.scanHosts > 0 && !f.staleHosts, `${f.scanHosts} host(s) scanned within 30 days.`, f.scanHosts ? `${f.staleHosts} host(s) not scanned in 30 days.` : "No vulnerability scans imported.", "scans");
  add("stigs", "CM-6", "STIG checklists", false, f.stigChecklists > 0, `${f.stigChecklists} checklist(s) imported.`, "No STIG checklists imported.", "stigs");
  add("registration", "P-18", "Registration profile consistent", false, !f.registrationConflicts, "No conflicts in the registration profile.", `${f.registrationConflicts} conflict(s) in the registration profile.`, "prepare#registration");
  add("cssp", "DoDI 8530.01", "CSSP alignment current", false, f.dod ? f.csspCurrent : null, f.dod ? "Aligned under a current agreement." : "Not a DoD system.", "Record a current CSSP agreement in the registration profile.", "prepare#registration");
  const ap = f.appointments;
  add("appointments", "P-1", "Role appointments in writing", false, ap && ap.required ? !ap.missing.length && !ap.ended.length : null,
    ap && ap.required ? `Every ${ap.required === 1 ? "holder" : `one of the ${ap.required} holders`} of a role your organization appoints in writing has a current appointment.` : "No role holder needs a written appointment.",
    [ap?.missing.length ? `No appointment recorded: ${list(ap.missing)}.` : "", ap?.ended.length ? `Appointment ended: ${list(ap.ended)}.` : ""].filter(Boolean).join(" "), "prepare#roles");
  const ni = f.assessorsNotIndependent;
  add("independence", "A-1", "Assessors independent of the system", false, ni ? !ni.length : null,
    "No one assessing the system also owns, manages or operates it.", ni?.length ? `Also the system owner, ISSM or ISSO: ${list(ni)} (CA-2(1)).` : "", "prepare#roles");
  const ih = f.inheritance;
  add("inheritance", "S-2", "Inherited controls rest on authorized providers", false, ih && ih.providers ? !ih.problems.length : null,
    ih && ih.providers ? `Every internal provider the system inherits from (${ih.providers}) holds a current authorization.` : "No controls are inherited from an internal provider.",
    ih?.problems.join(" ") ?? "", "select");
  const ps = f.personnel;
  add("personnel", "PS-3, PS-6", "Role holders cleared for the system", false, ps && ps.classified && ps.holders ? !ps.notCleared : null,
    ps && ps.classified ? (ps.holders ? `Every role holder (${ps.holders}) has eligibility at the system's level and a signed SF 312.` : "No one holds a role yet.") : "The system is not classified.",
    ps?.notCleared ? `${ps.notCleared} of ${ps.holders} role holder${ps.holders === 1 ? "" : "s"} lack eligibility at the system's level or a signed SF 312. Administrators keep the records under Personnel security.` : "", "prepare#personnel");
  const ce = f.certificates;
  add("certificates", "SC-17", "No expired certificates in use", false, ce && ce.inUse ? !ce.expired.length : null,
    ce && ce.inUse ? `None of the ${ce.inUse} certificate(s) in use has expired.` : "No PKI certificates recorded in use.",
    ce?.expired.length ? `Expired and still in use: ${list(ce.expired)}.` : "", "crypto/certificates");
  const fa = f.facilities;
  add("facilities", "PE-3", "Facilities approved for the classification", false, fa && fa.classified ? !fa.problems.length : null,
    fa && fa.classified ? "Every facility in use is approved at the system's level, with a current review." : "The system is not classified.",
    fa?.problems.join(" ") ?? "", "inventory/facilities");
  const bd = f.baselineDrift;
  add("baseline-current", "S-1", "Controls match the baseline", false, bd ? !bd.error && !bd.missing.length : null,
    bd ? `Every control the baseline selects at the current categorization is on the system${bd.extra ? `; ${bd.extra} added by a baseline are no longer selected and can be reviewed for tailoring` : ""}.` : "No baseline applied.",
    bd?.error ? bd.error : bd ? `Selected by the baseline now but not on the system: ${list(bd.missing)}. Re-apply the baseline on the Select step.` : "", "select");
  const af = f.agencyFrequency;
  add("agency-frequency", "CA-7", "Assessment frequencies meet the agency baseline", false, af ? !af.short.length : null,
    af ? `Every selected control is assessed at least as often as ${af.source} requires.` : "The baseline sets no assessment frequencies (CMS ARS or DHS 4300A).",
    af?.short.length ? `Assessed less often than ${af.source} requires: ${list(af.short)}. Set them on the Select step.` : "", "select");
  const fr = f.fedramp2026;
  add("fedramp-2026", "R-1", "FedRAMP 2026 MUST rules answered", false, fr ? !fr.mustUnrecorded.length && !fr.notAccepted.length : null,
    fr ? `Every MUST rule of the ${fr.rules} for providers has a response, and any not followed has an accepted reason.` : "No FedRAMP 2026 certification profile recorded.",
    fr ? [fr.mustUnrecorded.length ? `MUST rules with no response: ${list(fr.mustUnrecorded)}.` : "", fr.notAccepted.length ? `Recorded as not followed without an accepted reason: ${list(fr.notAccepted)}.` : ""].filter(Boolean).join(" ") : "", "fedramp");
  const op = f.fedrampOps;
  add("fedramp-ver", "M-3", "FedRAMP vulnerabilities within their timeframes", false, op ? !op.vulnsOverdue.length && !op.mustAccept.length : null,
    op ? `No vulnerability record is past its evaluation, reduction or KEV deadline${op.withoutRecord ? `; ${op.withoutRecord} current finding(s) have no record yet` : ""}.` : "No FedRAMP 2026 certification profile recorded.",
    op ? [op.vulnsOverdue.length ? `Overdue: ${list(op.vulnsOverdue)}.` : "", op.mustAccept.length ? `Not fully mitigated or remediated within 192 days of evaluation, so to be categorized as accepted (VER-TFR-MAV): ${list(op.mustAccept)}.` : ""].filter(Boolean).join(" ") : "", "fedramp/vulns");
  add("fedramp-scn", "M-1", "FedRAMP significant change notices on time", false, op ? !op.scnOverdue.length : null,
    op ? "No significant change notice is overdue." : "No FedRAMP 2026 certification profile recorded.", op ? `Overdue notices: ${list(op.scnOverdue)}.` : "", "fedramp");
  add("fedramp-ocr", "M-5", "FedRAMP Ongoing Certification Report current", false, op ? !op.ocrOverdue && !op.ocrNone : null,
    op ? `The next report is due by ${op.ocrDue} (CCM-OCR-AVL).` : "No FedRAMP 2026 certification profile recorded.",
    op ? (op.ocrNone ? "No Ongoing Certification Report has been sent; one is due every 3 months (CCM-OCR-AVL)." : `The next report was due by ${op.ocrDue}.`) : "", "reports/ocr");
  add("fedramp-cpo", "R-1", "FedRAMP Certification Package Overview complete", false, op ? !op.cpoGaps.length : null,
    op ? "The Certification Package Overview has everything FedRAMP's schema and CDS-CSO-PUB require." : "No FedRAMP 2026 certification profile recorded.", op ? `Missing: ${op.cpoGaps.join("; ")}.` : "", "reports/cpo");
  const it = f.infoTypes;
  add("info-types", "P-12, C-2", "Information types documented", false, it ? !!it.total && !it.retired.length && !it.unjustified.length : null,
    it?.total ? `${it.total} information type(s), each an SP 800-60 or organization-defined type, with a rationale for every adjusted level.` : "Not checked.",
    !it?.total ? "No information types recorded; the categorization has nothing to rest on (SP 800-60)."
      : [it.retired.length ? `From RAMP's earlier list, not in SP 800-60 as named: ${list(it.retired)}.` : "", it.unjustified.length ? `Levels adjusted without a rationale: ${list(it.unjustified)}.` : ""].filter(Boolean).join(" "), "categorize");
  const cr = f.crypto;
  add("crypto", "SC-13", "Cryptography validated", false, cr && cr.inUse ? !cr.failing.length : null,
    cr && cr.inUse ? `All ${cr.inUse} cryptographic use(s) in service are FIPS-validated or NSA-approved.` : "No cryptographic inventory recorded.",
    `Not FIPS-validated or NSA-approved, or with a revoked certificate: ${list(cr?.failing ?? [])}.`, "crypto");
  const ia = f.ia;
  add("niap", "SA-4(7)", "IA products NIAP-evaluated", false, ia && ia.total ? !ia.failing.length : null,
    ia && ia.total ? `All ${ia.total} IA or IA-enabled product(s) listed meet SA-4(7).` : `No IA or IA-enabled products listed${ia?.required ? "; NIAP evaluation is required for this system (CNSSP 11, DoDI 8500.01)" : ""}.`,
    `Not meeting SA-4(7): ${list(ia?.failing ?? [])}.`, "inventory/niap");
  const dv = f.directives;
  add("directives", "SI-5", "Security directives on schedule", false, dv && dv.open ? !dv.late.length : null,
    dv && dv.open ? `Every one of the ${dv.open} open directive(s) is acknowledged and on schedule, or done${dv.notMet.length ? `; reported not met, with a POA&M item: ${list(dv.notMet)}` : ""}.` : "No open security directive applies to this system.",
    `Overdue or not acknowledged: ${list(dv?.late ?? [])}. Carry them out, or report the degree of noncompliance to the issuer.`, "/directives");
  add("artifacts", "PL-2, CA-7", "Artifacts reviewed", false, !f.artifactsOverdue, "No plan, diagram or evidence file is past its review date.", `${f.artifactsOverdue} artifact(s) are past their review date.`, "artifacts");
  add("reviews", "CA-7", "Recurring reviews current", false, !f.reviewsOverdue, "No recurring test or review is overdue.", `${f.reviewsOverdue} recurring test(s) or review(s) overdue.`, "reviews");
  return out;
}

export function summary(cs: Check[]) {
  const req = cs.filter((c) => c.required && c.status !== "na");
  return { required: req.length, requiredPass: req.filter((c) => c.status === "pass").length, failing: cs.filter((c) => c.status === "fail"), warnings: cs.filter((c) => c.status === "warn"), ready: !cs.some((c) => c.status === "fail") };
}
