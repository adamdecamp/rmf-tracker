# NIST SP 800-171 and CMMC

Every system in RAMP follows the RMF with its NIST SP 800-53 baseline. A system may also have to meet NIST SP 800-171 or a CMMC level, usually because a contract requires it. RAMP lets operators record those requirements, assess systems against them, and track the resulting status.

## What is bundled

The catalog ships in `data/frameworks/frameworks.json`, so it works air-gapped. It is built from these official sources, each recorded with its URL, retrieval date and SHA-256 (the **800-171 and CMMC** page lists them):

| Source | Provides |
| --- | --- |
| NIST SP 800-171 Rev 2, CPRT export `SP_800_171_2_0_0` | 110 requirements in 14 families, basic or derived, with discussion |
| NIST SP 800-171A (June 2018), CPRT export `SP_800_171A_1_0_0` | 320 assessment objectives (determination statements), plus examine, interview and test methods |
| NIST SP 800-171 Rev 3 OSCAL catalog (usnistgov/oscal-content) | 97 requirements in 17 families (33 withdrawn), organization-defined parameters, SP 800-171A Rev 3 objectives and methods, and the SP 800-53 Rev 5 source controls |
| 32 CFR Part 170 (eCFR) | CMMC levels, identifiers, the Level 3 table with DoD-assigned parameters, the scoring methodology, and the POA&M, closeout and affirmation rules |
| 48 CFR 52.204-21 (eCFR) | The 15 CMMC Level 1 requirements |
| DoD CMMC Assessment Guide – Level 3, Version 2.13 (DoD-CIO-00004), in `data/frameworks/cmmc-l3-guide.json` | For each of the 24 Level 3 requirements: its name, the SP 800-172A assessment objectives (89, including the organization-defined parameter objectives the guide numbers [ODP1] …) and examine, interview and test methods, NIST's SP 800-172 discussion, and DoD's further discussion, examples and potential assessment considerations |

CPRT titles the 800-171A export "Assessing Enhanced Security Requirements…". Its content and document link are SP 800-171A (June 2018), and the build checks this.

To rebuild after a source changes, put the five files in a folder under the names the script lists, then run:

```
node --experimental-strip-types scripts/build-frameworks.mjs <folder> <retrieved-date> <ecfr-date>
```

The build stops if any count the sources state does not match:
- 110 requirements and 320 objectives;
- the 32 CFR 170.24 point lists (23 + 19 at 5 points, 7 + 7 at 3);
- the two partially effective requirements and the SSP requirement;
- the 170.21 POA&M exclusions (6 at Level 2, 7 at Level 3);
- 15 Level 1 and 24 Level 3 requirements;
- Level 2 values totaling 313, so a score runs from 110 down to -203.

Not bundled:
- **SP 800-172A**, which holds the Level 3 assessment objectives. Level 3 is recorded per requirement.
- **DoD's organization-defined parameters for Rev 3.**

## Accreditation program workflows

Each system's **Accreditation** tab lists the accreditation programs RAMP has a workflow for, those that apply to the system first. The NIST RMF steps drive every system's authorization; these add the steps of other programs. They track the organization's progress through another body's process so that progress can be reported upward; the process itself runs in that body's own channels and platforms (FedRAMP, the GovRAMP PMO, DIR's SPECTRIM portal, the IC element's or SAP AO's systems), which RAMP does not replace. A workflow is stages of steps, and each step is one of: an automatic check against RAMP's records, a recorded fact (dates, text, choices, artifacts of the system), an attestation, or an internal sign-off routed like the other approvals. Every step cites the requirement it comes from, so the workflow follows the program's own published process. Steps are recorded by the system's editors and audited. The program's authority grants the accreditation; RAMP records the decision. Once that decision is recorded, it is what the program shows (granted in green; refused, returned or withdrawn in red), not just that every step is done. TX-RAMP stops applying when the agency's scope determination is that certification is not required.

Programs with a point where the package leaves the organization have an internal sign-off, routed on the Approvals tab like the RMF approvals and shown only where the program applies: FedRAMP's application (ISSM, then system owner), GovRAMP's package to the PMO (ISSM, then system owner), TX-RAMP's assessment to DIR (ISSM, then system owner), and JSIG's package to the AO through the SCA (ISSM, then SCA; JSIG Task 5-2, 1.5.7.h). They are RAMP's own records of who approved the submission; only JSIG's routing is the program's requirement.

Steps that renew carry a due date: a status or certification expiry, the next continuous monitoring or vulnerability report, the next inspection, or reauthorization. Steps due within 60 days or overdue show on the system's Accreditation tab, on **Accreditation** (all systems), on My work for the system's SO, ISSM and ISSO, and in the reminder digest (kind Accreditation). Each system's Reports tab exports every step of the programs that apply as `accreditation.csv`, which is also in the package. Reports → Accreditation Workflow prints one program's status: every step with its citations, status, what the check found, what was recorded and by whom, due dates, and the record of changes. Every save is kept in the audit log; a workflow page shows its last ten.

### FedRAMP Certification

From the bundled Consolidated Rules for 2026 (no other source): certification profile (FRC-CSO-FCP; one Program type, FRC-CSO-POP; for Class A, an alternative framework within 12 months, FRC-CLA-ASF), Marketplace listing before applying (FRC-APP-MLF: listing request, use case, quarterly progress, assessment scheduled within 2 years of listing; MKT-CSO-PML, MKT-IIP-*), the certification package (FRC-CSO-PKG: the Package Overview with nothing missing, every MUST rule answered in the Security Decision Record, every KSI on 20x, the class's FRC-CSF-BSL control list on the system and no blank parameters on Rev5, FRC-CSF-ACP, an Ongoing Certification Report; schema-valid JSON published properly, FRC-CSO-JSN, attested), the independent assessment (FRC-APP-FIA for classes B to D, with the assessor's six-digit FedRAMP ID), the agency ATO on the Rev5 Agency path (FRC-APS-ATO), the application (an ISSM and system-owner sign-off in RAMP, then the form, FRC-APP-AFC, with the package verified within the 7 days before applying, FRC-APP-FCP, and the assessment within the 3 months before, FRC-APP-FIA; applied by the provider, FRC-APP-NTP), and FedRAMP's decision.

### GovRAMP verification

From the GovRAMP Security Assessment Framework, version 4.2 (April 2026), with govramp.org's Core and Authorized pages for membership and Core evidence. Membership and the target status (Core, Ready or Authorized) and, above Core, the impact level from the FedRAMP Rev. 5 baselines (SAF 1.5, 1.5.4), with Fast Track for FedRAMP Ready, ATO or P-ATO packages (1.8). The assessment: Core evidence with 90 days of continuous monitoring data for the PMO (1.5.3); otherwise a GovRAMP 3PAO (accredited through the FedRAMP 3PAO program, 1.4.3) and its RAR for Ready (1.5.5) or SAR for Authorized (1.5.7), a penetration test, and a POA&M (1.5.8). The package to the PMO and the intake call (1.5.9, 1.5.10). For Authorized, a government sponsor or the Approvals Committee (1.2.6). The award, where Provisionally Authorized is only for an Authorized submission and needs its basis recorded (1.5.6). Then continuous monitoring, quarterly for Core and monthly above it, checked against RAMP's monthly reports (1.5.3, 1.7.1, 1.7.2), and the annual assessment that renews the 12-month status. When the registration has the offering's FedRAMP ID and Marketplace data is loaded, a Fast Track choice is checked against it: Ready needs FedRAMP Ready or Authorized, ATO and P-ATO need FedRAMP Authorized.

### TX-RAMP certification (Texas)

From the TX-RAMP Program Manual, version 3.0 (effective 1 December 2023). The contracting agency's scope determination (sections 6, 7, 9) and its impact categorization, which sets Level 1 (low) or Level 2 (moderate or high), and the path (10.1): DIR assessment, Fast Track, or a corresponding FedRAMP or GovRAMP (StateRAMP) status. On DIR's paths: the request, the Acknowledgment and Inventory, and Provisional Certification for 18 months or as extended (4.3, 11, 12, 13); the assessment questionnaire and Security Plan Workbook (15.2) with a POA&M for each deficient control (15.4); for Fast Track, a SOC 2 Type 2, HITRUST or PCI DSS report from the past 24 months (16). On the external paths, what each status yields under section 10.2 (for example, FedRAMP Ready gives only Provisional Certification, GovRAMP Ready gives Level 1, and LI-SaaS gives nothing). On the FedRAMP path, the recorded status and impact level are checked against the loaded Marketplace data for the registration's FedRAMP ID. DIR's decision, checked against the required level; then vulnerability reports (quarterly for Level 2, annual for Level 1; not on the external paths, 18.1, 18.2), breach and significant-change notices (18.3, 18.4), and the three-year certification with recertification from 12 months before it ends (21).

### ICD 503 authorization (Intelligence Community)

From ICD 503, Intelligence Community Information Environment Risk Management (signed 25 October 2024; it supersedes the 2015 edition). It applies when JWICS is among the registration's networks or once the scope step is recorded. Scope in the IC IE (C.2); an AO the element head designates in writing, checked from the system's roles and appointments (D.2.b, E.4.c); the AO and any DAO are government employees (D.2.b.(2), D.2.c.(1)); a Security Assessor appointed by the AO who is not the AO or DAO, checked from the roles (D.3.d). ISCM (D.1.b.(4)), Zero Trust (D.1.b.(3)), supply chain risk under ICD 731 (D.1.g), and privacy, from the privacy assessment (D.1.e, D.3.a). The security and privacy assessment (D.3.a-c), reciprocity (D.4.b, c), and Community Shared Resource audit records (D.3.e). An agreement in force for every active interconnection (D.5). The decision: authorized, authorized with conditions, or not authorized, with the rationale and conditions (D.2.b.(7)); a DAO may not decide for a high-impact system (D.2.c.(4)); the IC CIO notice for high or critical residual risk on a high-impact system (D.2.i); and sharing the documentation (D.4.a). The IC CIO's implementing standards are not public and are not reproduced.

### JSIG authorization (DoD Special Access Programs)

From the DoD Joint SAP Implementation Guide of 11 April 2016 (NIST SP 800-53 Rev 4 and CNSSI 1253 of March 2014), used with DoDM 5205.07 Volume 1. The document is not bundled with RAMP; the steps cite and paraphrase it, and the workflow asks for nothing that identifies a program. It applies once the scope step is recorded. The six steps as JSIG tailors them (chapter 2):

- **Categorize:** a national security system with confidentiality moderate or high (1.2, 2.3.1.1); the accessibility scenario and overlays, with confidentiality raised to high when a user lacks the required clearance or citizenship (Tables 2-1 and 2-2); the ISSE (2.3.1); the AO (1.5.5); registration with the SAP AO and the SCA appointed in writing, checked from roles and appointments (Task 1-3, 1.5.7).
- **Select:** a CNSSI 1253 baseline (Task 2-2); the non-tailorable AC-6(1), SA-22 and SC-28, checked on the system, or the SAP senior authorizing official's waiver, reported to the DoD SAPCO and DoD SAP CIO within 30 days (Summary of Changes, 1.5.1); the continuous monitoring strategy (Task 2-3); SSP approval (Task 2-4).
- **Implement:** an implementation statement for every selected control that is not inherited (Tasks 3-1, 3-2).
- **Assess:** the Security Assessment Plan approved by the SCA, IATT and ISA or ATC for testing connections, the SAR with a recommendation, and reassessment of remediated controls (Tasks 4-1 to 4-4).
- **Authorize:** the POA&M (Task 5-1, CA-5), the package through the SCA (Task 5-2), and the decision document: ATO, IATT or DATO, with terms, conditions and duration. A time-driven authorization runs at most three years unless continuous monitoring keeps it current; an ongoing one needs that monitoring (Task 5-4, CA-6).
- **Monitor (after an ATO):** annual assessment (CA-2.b), annual ISA review (CA-3.c), change analysis and status reporting (Tasks 6-1 to 6-5), and reauthorization (CA-6.c).

DoDM 5205.07 Volume 1 (18 June 2015, Change 2 of 30 September 2020; cleared for public release) adds: who authorizes the system, since DCSA authorizes classified contractor SAP systems unless the SAP is carved out (Enclosure 2, 2.c.(2)); the Government Program Manager as IS Owner, checked from the System Owner role (Enclosure 3, 1.g); the DoD 8570.01-M workforce standard (Enclosure 2, 5.b); coordinating the assessment with the PSO, and the PSO's approval of changes and check of configuration management (Enclosure 3, 2.e-g); the annual self-inspection, sent to the PSO within 30 days (Enclosure 9, 3); and the core compliance inspection, which covers cybersecurity, at least every 2 years, with marginal or unsatisfactory areas re-inspected within 90 days of the final report (Enclosure 9, 2 and 6). Enclosure 6 itself defers to the JSIG and aligns SAP RMF with ICD 503.

### Not included

ISO/IEC 27001 and SOC 2 are paid standards, and are not included.

## CNSSI 1253 baselines (national security systems)

The **Select** step offers CNSSI 1253 baselines for Rev. 5 systems. They ship in `data/cnssi/cnssi-1253-2022-baselines.json`, read from Appendix D (Tables D-1 to D-20) of CNSSI No. 1253 as released 2022-08-01 on cnss.gov; the file records the source's SHA-256.

- **By C/I/A:** CNSSI 1253 keeps confidentiality, integrity and availability separate and marks each control, per objective, at the levels whose baseline includes it. **CNSSI 1253 by C/I/A** takes the system's own three levels from the Categorize step and selects the union. For example, Moderate confidentiality with Low integrity and availability adds AC-2(1), which an all-Low system doesn't get. It's the suggested baseline for a categorized national security system.
- **Low, Moderate and High:** one level for all three objectives. These select the same controls as the DoD ZT dataset's NSS column that RAMP used before; the tests check this level by level.
- **Marks:** X is in the SP 800-53B baseline for NSS; + is added for NSS (CNSSI gives a justification such as Insider Threat). Controls marked "--" (in a NIST baseline but not the NSS one) aren't selected.
- **Read by inference:** for SC-18(2) and SC-18(3), the page's column header isn't in the extracted text. Their marks are recorded as integrity at all three levels, like SC-18, SC-18(1) and SC-18(4), and the DoD ZT dataset agrees on the level. The data file names both.
- **After recategorizing:** the Select step compares the system's controls with what its baseline selects now (any baseline, not only CNSSI). Controls now selected but missing can be added by re-applying; controls a baseline added that are no longer selected are listed for review and never removed automatically. Readiness (R-1) warns while controls are missing.
- **OSCAL SSP:** CNSSI publishes no OSCAL profile, so the SSP's import-profile still references NIST's baseline profile at the system's overall impact, and its remarks say the controls were selected with CNSSI 1253 instead. FedRAMP baselines get the same remarks, since FedRAMP's OSCAL profiles are no longer at a stable published location. The control-implementation lists the controls actually selected.
- **On each control:** for a national security system on Rev. 5, the control page shows its Appendix D marks for C, I and A at each level, outlines the system's own levels, and names the objectives that select it (and whether CNSSI adds it for NSS).
- **Not bundled:** CNSSI 1253's NSS parameter values and justifications, and the FOUO overlays.

## FedRAMP baselines (legacy)

The **Select** step offers four FedRAMP baselines for Rev. 5 systems: Low, Tailored LI-SaaS, Moderate and High. They ship in `data/fedramp/fedramp-rev5-legacy-baselines.json`, extracted from FedRAMP's `LEGACY FedRAMP_Security_Controls_Baseline.xlsx` (FedRAMP/docs-legacy, commit `2bc4bdb`, 2026-06-19). The file records the source path, commit and SHA-256.

- **Counts:** Low 156, Moderate 323, High 410 controls and enhancements. Each contains NIST's SP 800-53B baseline at the same level, and the tests check this.
- **Legacy:** the workbook's cover sheet says it is being replaced by the FedRAMP Consolidated Rules for 2026 and should be used with caution. The names carry "(legacy)". The 2026 rules are bundled separately (next section); they don't define baselines of their own.
- **Tailored LI-SaaS:** the worksheet tailors all 156 Low controls. Applying it adds every control except those tailored FED (the Federal Government's responsibility, 3) or NSO (no security objective for the SaaS, 11), so 142. Controls with a combined action such as "NSO, Attest" are added. The tailoring action of each control is kept in the data file.
- **Per control:** a system's control page shows FedRAMP's card for its level: the FedRAMP-defined assignment and selection values, the continuous monitoring periodicity, and the additional requirements and guidance, worded as in the workbook. LI-SaaS shows the Low values with the control's tailoring action and comment.
- **Not filled in automatically:** FedRAMP numbers its values by statement part ("AC-2 (h) (1)"), not by the catalog's parameter IDs, so the app shows them beside the parameters instead of guessing which field each one belongs to.
- **OSCAL:** an SSP for a FedRAMP baseline points at NIST's profile for the same level (Low for LI-SaaS); its selected controls are listed in full.

## DHS 4300A baselines (Attachment CC)

With the **DHS 4300A** module on, the **Select** step offers three DHS baselines for Rev. 5 systems: DHS 4300A Low, Moderate and High. They ship in `data/dhs/dhs-4300a-attachment-cc.json`, converted by `scripts/convert-dhs-baselines.ts` from DHS's spreadsheet *DHS 4300A Attachment CC: NIST 800-53r5 Control Baselines and ODPs* (dhs.gov, listed 2023-05-31). The file records the source URL, download date, size and SHA-256.

- **Counts:** Low 153, Moderate 316, High 405 controls and enhancements, all current Rev. 5 controls. NIST's SP 800-53B baseline is inside DHS's at Low and Moderate; DHS adds 4 controls at Low, 29 at Moderate and 37 at High. The tests check this.
- **Where DHS departs from NIST:** DHS's High leaves out AC-2(5) (its removal sheet gives the reason, shown on the control) and SC-7(18), though both are in DHS Moderate. Moving a system from DHS Moderate to High therefore lists them for review rather than removing them.
- **Not FedRAMP's:** DHS's baselines differ from FedRAMP's at every level (DHS Moderate has no CA-8, for example), so choose the one your authorizing official requires.
- **Per control:** a system's control page shows DHS's card for its level, with DHS's own column headings: the proposed DHS Tier 1 value, the DHS-defined values, and the DHS-defined assignment and selection text. DHS's 33 **core controls**, which DHS reviews and assesses every year, are marked with DHS's justification. Values are shown beside the parameters, not filled in, because DHS words them by control part.
- **Assessment frequencies:** DHS assesses its core controls every year. On a DHS baseline, the Select step lists core controls the system assesses less often and sets them to 365 days (never lengthening one assessed more often); the card notes a core control assessed less often.
- **Across the system:** the controls list has a DHS 4300A column marking core controls (with their yearly assessment, noted where the system assesses one less often) and controls outside DHS's baseline, and a filter for core controls, those assessed less often than DHS requires, and those outside the baseline. The SSP notes the same under each control, and **Show the DHS values** adds DHS's Tier 1 and DHS-defined values. The controls CSV has the system's assessment frequency, DHS's, and the marks.
- **Values in force:** Attachment CC is DHS's published spreadsheet; a Component may set its own values. Check your Component CISO office. To record them once for every system, open **SP 800-53 parameter values** (Rev. 5) and choose a DHS level: DHS's Tier 1 and DHS-defined values for that level show beside each control's fields, and the values you enter (with their source) are the organization's, which each system's controls can fill their blank parameters from. The DHS card on a control links there.
- **OSCAL:** an SSP for a DHS baseline points at NIST's profile for the same level, with remarks that DHS 4300A Attachment CC selected the controls.
- **To rebuild** after DHS publishes a new spreadsheet: `node --experimental-strip-types scripts/convert-dhs-baselines.ts <xlsx> data/dhs`.

## CMS ARS baselines

With the **CMS ARS** module on, the **Select** step offers CMS ARS 5.2 Low, Moderate and High for Rev. 5 systems, and the **CMS ARS 5.2 High Value Asset (HVA) Overlay**. They ship in `data/cms/cms-ars-5.2.json`, converted by `scripts/convert-cms-ars.ts` from CMS's workbook `acceptable-risk-safeguards-5-2.xlsx` (cms.gov, linked from the ARS page on security.cms.gov; last modified 2026-06-26). The file records the source URL, size and SHA-256.

- **Counts:** 605 controls and enhancements. Low 186, Moderate 443, High 528; the HVA overlay 132 (36 of them in no level's baseline); 41 Supplemental, which are in no baseline. All are current Rev. 5 controls, NIST's SP 800-53B baseline is inside CMS's at every level, and each level contains the one below. The tests check this.
- **Statements:** CMS writes its values into each control's statement, marked 🄻 Low, 🄼 Moderate, 🄷 High and 🅅 HVA (AC-2(3): inactive for 🄼 sixty days, 🄷 thirty days). The control page shows the statement as CMS wrote it, with the marks explained.
- **Parts:** the workbook also has a row per statement part (AC-02a, AC-02b, …). A part is kept only where it adds something: 148 of 1,076 carry text the control's statement doesn't (AC-02 h. and j. hold CMS's values), and CM-2(6) a. and PE-13 a. are marked Supplemental while their controls are in a baseline.
- **Per control:** a system's control page shows CMS's card for its level: whether the level selects it (and where the ARS does), CMS's review and assessment frequencies, whether it is in the HVA overlay or Supplemental, the statement and kept parts, and the HVA overlay's own wording where CMS gives one (27 controls). Values are shown, not filled in.
- **Assessment frequencies:** on a CMS baseline, the Select step compares each selected control's assessment frequency with CMS's (Annually 365 days, Three Years 1,095, Quarterly 90, Monthly 30; "Not Specified" sets none) and sets those assessed less often than CMS requires. Those assessed more often are lengthened only if you tick the box, since assessing more often than CMS requires is allowed. Each change is logged with the old and new frequency.
- **Across the system:** the controls list has a CMS ARS column with CMS's assessment frequency (noted where the system assesses less often) and whether the control is in the HVA overlay, Supplemental, or outside the level's baseline, and a filter for each. The SSP gives CMS's assessment and review frequencies and marks under each control, and **Show the CMS statements** adds CMS's statement and kept parts. The controls CSV has the system's assessment frequency, CMS's, and the marks.
- **HVA:** a system registered as a high value asset on a CMS baseline is flagged until CMS's HVA overlay is applied, and the overlay on a system not designated an HVA is flagged too (registration checks).
- **Not included:** the workbook's MAC ARS column (for Medicare Administrative Contractors), its FTI overlay (IRS Publication 1075 wording), discussion, priority, related controls and references.
- **Read with care:** CMS spelled a few IDs without the hyphen (MA04(04), SR04(04)) and "High" as "HIgh"; the converter reads both and stops on anything else it doesn't recognize.
- **OSCAL:** an SSP for a CMS baseline points at NIST's profile for the same level, with remarks that CMS's ARS selected the controls.
- **To rebuild** after CMS publishes a new version: `node --experimental-strip-types scripts/convert-cms-ars.ts <xlsx> data/cms` (then point `src/lib/cms-ars.ts` at the new file).

## FedRAMP Consolidated Rules for 2026

RAMP bundles the machine-readable rules from [FedRAMP/rules](https://github.com/FedRAMP/rules), release **2026.11.02.01** (published 2026-11-05), unchanged: `data/fedramp/fedramp-consolidated-rules-2026.11.02.01.json` and its JSON Schema. `data/fedramp/fedramp-consolidated-rules-source.json` records the release, tag commit, the asset's SHA-256 (matching GitHub's digest) and each file's SHA-256; the tests check the hashes and validate the rules against the schema. The repository has no license file, and RAMP doesn't assert a license status.

- **Certification profile:** the rules define a profile as type (Rev5 or 20x), path (Program or Agency) and class (A to D) (FRD-CPF). Each system records its own in the registration profile. The rules don't map classes to FIPS 199 levels, so RAMP doesn't infer a class from the impact or the baseline.
- **Process rules (FRR):** the system's **FedRAMP 2026** tab lists the rules whose subset applies to its type, path and class, from the shared bucket and its type's own (`rev5` or `20x`), grouped by process with the force (MUST, SHOULD, MAY and negatives), timeframe, who it affects, and the process's status and effective dates (obtain, maintain, grace). A rule that varies by class shows only its variant for the system's class; with none, it isn't shown.
- **Key Security Indicators:** listed with each indicator's statement for the class (or a note that the release gives none for that class) and how many of its mapped controls are selected on the system. They apply to 20x certifications (FRC-CSX-MAS, SDR-CSX-KSI) and are shown for reference otherwise. A mapping says where to look, not that the indicator is met.
- **Control guidance and parameters (CTL):** for the 79 controls the rules address, the control page shows FedRAMP's parameter values (by the catalog's parameter IDs) and guidance, with class-specific entries for the system's class, plus the KSIs and applicable rules that name the control. Each value is marked blank, the same or different on this system.
- **Filling parameters:** FedRAMP gives its values by the Rev. 5 catalog's parameter IDs (all 21 match the bundled catalog, on the same controls). The FedRAMP 2026 tab offers to fill a Rev. 5 system's blank parameters from them, using the class's own values when the class is recorded; values already set stay, and the fill is audited. Rev. 4 systems get none.
- **Responses:** for each applicable rule and each KSI, the system team records a stance (Followed or Not followed; Demonstrated or Not demonstrated), the explanation FedRAMP's default artifacts ask for (how it is followed, or the reason and the resulting risk to customers), for KSIs the cycle of persistent measures, and who verified it or, for one not followed, the senior official who accepted the reason. Each response records the rules release it was made against, is audited, and is searched by spill cleanup. The tab can show only what still needs a response, and readiness (R-1) warns while MUST rules have none or one not followed has no accepted reason. Independent verification and validation happen outside RAMP.
- **Export:** the tab's rules download as `fedramp-rules.csv` (also in the package ZIP), with each rule's JSON path and the recorded response.
- **Certification Package Overview:** Reports → Certification Package Overview builds the FRC-CSO-PKG document the provider publishes and the other FedRAMP documents point to by URI. The FedRAMP ID, certification type, path and class, and cloud service model come from the registration profile (Hybrid isn't one of the schema's service types, so it maps to none); the name, acronym and description from the system; the next Ongoing Certification Report date from the reports; third-party resources from the system's cloud providers (certified when they have a FedRAMP ID). The provider name, UEI, website, logo, deployment model, business categories, trust center and secure configuration guidance repositories, contacts (a Security and a Sales one, CDS-CSO-PUB), assessor, advisors and certified services are entered, with the schema's format checks applied on saving. Without a FedRAMP ID the package ID is the provider's name and the acronym, as the schema says. It prints and downloads as JSON following FedRAMP's draft schema `fedramp-certification-package-overview-schema-2026-06-24.json` (0.5.0). The tests validate it against that schema, kept unchanged with the others in `tests/fixtures/fedramp-schemas-2026-06-24`.
- **Security Decision Record:** Reports → Security Decision Record prints the SDR (SDR-CSO-FRR asks for human-readable and JSON) and downloads it as JSON following FedRAMP's draft schema `fedramp-security-decision-record-schema-2026-06-24.json` ($schemaVersion 1.1.1, [FedRAMP/schemas](https://github.com/FedRAMP/schemas)). It holds the metadata (SDR-CSO-MTD), the Certification Package Overview URI recorded in the registration profile, each answered rule (Followed as Implemented, Not followed as Not Implemented; the explanation as the implementation statement and the verification as validation), for 20x the answered KSIs (SDR-CSX-KSI; with the cycle, and the tests and evidence recorded with each response: RAMP artifacts, described by title, file and SHA-256 since RAMP's own address needs a sign-in, and evidence held elsewhere with its URL, each with one of the schema's evidence types), for Rev5 the selected controls with parameter values and statements (SDR-CSF-CTF), and the PPSM registry's ports and protocols. Independent assessment statements are left empty. **Where they differ:** SDR-CSF-CTF lists five control statuses but the schema's enum has three, so Planned, Alternative Implementation and Not Applicable are stated at the start of the description with the optional status left out. The tests validate the export, Rev5 and 20x, against the SDR schema and FedRAMP's common definitions, kept unchanged in `tests/fixtures/fedramp-schemas-2026-06-24` with their hashes (SOURCE.md). Unanswered rules and KSIs are left out and listed as gaps.
- **Significant changes:** on a system with a FedRAMP profile, each change request (Monitor step) gets the evaluation SCN-CSO-EVA asks for: not significant, routine recurring (exempt, SCN-RTR-NNR), adaptive, transformative, or a certification class change (needs a new assessment instead), with the explanation and the details SCN-CSO-INF lists. RAMP dates the notices each type needs from the planned start, implementation and verification: adaptive within 10 business days after finishing (SCN-ADP-NTF); transformative at least 30 and 10 business days before starting (SCN-TRF-NIP, -NFP), within 5 after finishing and after verification (-NAF, -NAV), and documentation within 30 (-UPD). Emergency changes may give the advance notices afterward (SCN-CSO-EMG). The rules don't define business days; RAMP counts Monday to Friday without the federal holidays of 5 U.S.C. 6103 (observed days). Notices are marked sent with their dates, and the FedRAMP 2026 tab lists those due or overdue. Reports → Significant Change Notification prints one (SCN-CSO-HRM asks for human-readable and JSON) and downloads its JSON following FedRAMP's draft schema `fedramp-significant-change-notifications-schema-2026-06-24.json` (0.1.3); that schema has no field for the offering's FedRAMP ID or the approver, which SCN-CSO-INF lists, so they are on the printed page only. The tests validate it against that schema, kept unchanged with the others in `tests/fixtures/fedramp-schemas-2026-06-24`.
- **Incidents:** on a system with a FedRAMP profile, each incident records whether it is a FedRAMP Reportable Incident (affects, or likely affects, the confidentiality or integrity of federal customer data; IEC-CSO-EFR) with the reasoning and time, its Potential Agency Impact N-rating (N1 to N5, IEC-CSO-EFI; N5 by default when not rated, IEC-CSO-DPR) with earlier ratings kept, and the fields of the Initial and Ongoing reports (IEC-CSO-IIR, -OIR) the incident record doesn't already hold. Rating changes and reports sent go on the incident timeline. Reports → Incident Report prints the Initial, Ongoing or Final report and downloads it as JSON following FedRAMP's draft schema `fedramp-incident-report-schema-2026-06-24.json` (0.2.1): the tracking ID is INC- and the incident number, the timeline milestones are its stage changes and reports, Ongoing and Final reports add the OIR fields, and a Final report needs the time it was resolved (the closing time by default). The tests validate all three against that schema, kept unchanged with the others in `tests/fixtures/fedramp-schemas-2026-06-24`.
- **Ongoing Certification Reports:** Reports → Ongoing Certification Report keeps the 3-monthly report (CCM-OCR-AVL). A new report follows the last period and carries over the agencies. RAMP draws in adaptive and transformative changes finished in the period, those planned to start within 3 months after it, transformative changes, and FedRAMP Reportable Incidents open during it with their lessons learned (an empty list attests none occurred); accepted vulnerabilities are summarized as a count by severity from POA&M items now marked Risk Accepted, to avoid detail that could harm the offering (CCM-OCR-LSI), unless the report gives its own summary. Other changes, recommendations, agencies and the feedback summary (CCM-OCR-AFS) are entered per report. Once one is marked sent, the FedRAMP 2026 tab shows the next due date, 3 months after its period ended (CCM-OCR-NRD asks for it to be published). The report prints and downloads as JSON following FedRAMP's draft schema `fedramp-ongoing-certification-report-schema-2026-06-24.json` (0.2.1), which has no field for the feedback summary; it is on the printed page. The tests validate it against that schema, kept unchanged with the others in `tests/fixtures/fedramp-schemas-2026-06-24`.
- **Vulnerabilities:** the FedRAMP 2026 tab's Vulnerabilities page keeps FedRAMP vulnerability records: one per scan plugin across its hosts (a grouping VER-EVA-GRV suggests), per open security-tool vulnerability, or entered by hand (penetration test, bug bounty, disclosure). Each records the evaluation (internet-reachable, VER-EVA-EIR; likely exploitable, VER-EVA-ELX, assuming automation unless shown otherwise, VER-EVA-AIA; Potential Agency Impact N0 to N5, VER-EVA-EPA), N-rating reductions with dates, a projected next reduction, acceptance with its rationale, and a final disposition. Deadlines are read from the bundled rules for the system's class: evaluation within VER-TFR-EVU's days of detection; a reduction within VDR-TFR-PVR's table by rating, reachability and exploitability (N0 and N1 have none), counted from the evaluation or, since the rules don't say how a reduction restarts the clock, from the last reduction; acceptance once 192 days pass without full mitigation or remediation (VER-TFR-MAV); and the CISA KEV due date (VDR-TFR-KEV). The vulnerability detail report (VER-RPT-VDT) and accepted vulnerability info (VER-RPT-AVI) for a period, and the historical snapshot (VER-TFR-MRH), download as JSON following FedRAMP's draft schemas (0.1.1 each); records with any activity in the period, or open through it, are included (VER-RPT-PER). Descriptions are what the team enters; scanner output isn't included (VER-RPT-NID). Each record shows the POA&M item it tracks with: one linked to it, else the scan item for its plugin, else the item its security-tool finding was raised to; a record with none can raise one (severity from the N-rating, N5 Very High down to N0 and N1 Very Low; due by its next deadline). Both pages name it when the record and the item disagree on acceptance or closure; nothing changes automatically, since accepting risk on a POA&M item is the AO's decision. The tests validate all three against those schemas, kept unchanged with the others in `tests/fixtures/fedramp-schemas-2026-06-24`.
- **Readiness:** with a FedRAMP profile, package readiness (R-1) also warns, without blocking, on vulnerability records past their deadlines or due to be accepted (M-3), overdue significant change notices (M-1), an overdue or never-sent Ongoing Certification Report (M-5), and gaps in the Certification Package Overview (R-1).
- **Reminders and next actions:** with a FedRAMP profile, the system overview's next actions and the ISSM's and ISSO's reminder digests include vulnerability evaluations and reductions overdue or due within 3 days, records due to be accepted, significant change notices overdue or due within 7 days (and emergency changes' notices owed afterward), and the Ongoing Certification Report when overdue, never sent, or due within 14 days. On the overview, more than three vulnerability items collapse into one line.
- **Cloud providers:** their FedRAMP Marketplace status is checked from the Marketplace data (README, Cloud provider inheritance).
- **Not done:** Responses are the system team's account, not a finding; RAMP doesn't fill parameter values unless asked, and doesn't read the narrative site (FedRAMP/2026). Later releases need a new bundle: Settings → FedRAMP Consolidated Rules shows the bundled release and, in connected mode with api.github.com allowed, checks GitHub's API for FedRAMP's latest one (sending only a generic user agent); a newer release is flagged there and on each FedRAMP 2026 tab. RAMP doesn't download rules into a running installation, so systems stay checked against the reviewed release until RAMP is updated.

## The catalog

**800-171 and CMMC** in the sidebar shows each set (CMMC Levels 1-3, SP 800-171 Rev 2 and Rev 3) by family. Each requirement opens to show its full text and its objectives, methods and discussion. Additional details appear where they apply:
- Level 2: its point value and POA&M rule.
- Level 3: its DoD-defined parameters.
- Level 1: the SP 800-171 R2 requirements it is assessed with.
- Rev 3: links to its SP 800-53 source controls.

## Frameworks a system must meet

On a system's **Frameworks** tab, an ISSM or system owner records each framework the system must meet and why, for example "Contract W91XXX-27-C-0042, DFARS 252.204-7021". For each required framework, the tab shows where the system stands:

- **CMMC levels**
  - **Met:** a current Final status.
  - **Conditional:** a Conditional status, with its closeout deadline.
  - **Expired:** the status lapsed.
  - **Not met:** the latest assessment earned no status, or its CMMC Status Date is missing.
  - **Not assessed:** no completed assessment.
- **Higher levels count:**
  - **For the same CMMC Assessment Scope**, a higher status satisfies a lower one (32 CFR 170.16(a), 170.17(a), 170.18(a)). Level 2 (C3PAO) satisfies Level 2 (Self) and Level 1.
  - **Level 3** is kept only with a current Final Level 2 (C3PAO) (170.18(a)(1)).
- **Affirmation due:** if an affirmation is due, the framework is flagged, because contract eligibility needs both the status and a current affirmation (170.15(b)-170.18(b)).
- **SP 800-171 Rev 2 and Rev 3:** the latest completed assessment's result. A CMMC Level 2 assessment also counts for Rev 2, since it assesses the same requirements (170.14(c)(3)).

Required frameworks also appear in these places:
- the system overview, both in the **Frameworks** card and as next actions;
- the dashboard's **Frameworks** column;
- the portfolio report's **Needs attention** list and its CSV;
- the reminder digests, under **CMMC**.

## Across systems

**Frameworks (all systems)** in the sidebar lists every framework each system must meet, for the systems the user can see. It can be filtered by organization unit, framework and standing, including **Needs attention**. Each row shows:
- the standing and its explanation;
- when the status runs out, or when its POA&M closeout is due;
- when the next affirmation is due;
- whether the system security plan is published and current;
- the CMMC scoping gaps.

The totals count:
- requirements met and conditional;
- requirements not met;
- affirmations due, and statuses expiring within 90 days;
- systems whose plan is missing or overdue;
- systems with scoping gaps.

The list downloads as CSV with the classification banner. An ISSM or system owner can also require one framework on several of their systems at once, with one reason, for example every system a new contract's CUI will touch. Systems that already require it keep their own reason.

## Contracts

**Frameworks (all systems) → Contracts** records each contract:
- number, title and customer;
- the CMMC status it requires;
- whether it involves FCI or CUI;
- its period of performance and CAGE codes.

Administrators keep the contracts. ISSMs and system owners link the systems that process a contract's FCI or CUI. Linking records the contract's level as a framework the system must meet, unless it already is. Unlinking a system, or deleting a contract, leaves the systems' required frameworks as they are.

Each contract shows whether it is **eligible**: before award, every linked system needs the status (Final or Conditional) and a submitted affirmation (32 CFR 170.15(b), 170.16(b), 170.17(b), 170.18(b)). Each contract lists:
- **Problems:** a system without a current status, or one whose affirmation is due.
- **Warnings:** a status that runs out before the contract ends, or a Conditional status whose closeout is due, so the reassessment can be planned within the period of performance.

Systems the user can't see are counted but not named. A system's Frameworks tab lists the contracts it is linked to.

### Subcontractors (32 CFR 170.23)

Primes flow CMMC requirements down to every subcontractor that will process, store or transmit FCI or CUI. Administrators record each subcontractor on its contract with:
- its CAGE code and point of contact;
- whether it handles FCI or CUI;
- its CMMC status (Final or Conditional), status date and assessment unique identifier;
- its last affirmation, and when the prime last checked SPRS.

**The status it needs** follows 32 CFR 170.23(a):
- FCI only: Level 1 (Self).
- CUI: at least Level 2 (Self).
- CUI under a prime contract that requires Level 2 (C3PAO) or Level 3 (DIBCAC): at least Level 2 (C3PAO).

Where DoD gives specific guidance for a subcontract (170.23(b)), set the status it needs on the record instead.

**Standing:** a higher status satisfies a lower one. A subcontractor is shown as not meeting the requirement when:
- it has no status, or a lower one;
- its status has expired: Level 1 lasts a year, Levels 2 and 3 three years, and a Conditional status 180 days;
- its last affirmation is more than a year old (170.22).

The Contracts page counts subcontractors on active contracts that meet the flow-down. Administrators' digests list those that don't. **Export contracts and subcontractors (CSV)** writes one row per subcontractor, with the contract's eligibility and each subcontractor's standing.

## CMMC scoping (32 CFR 170.19)

The CMMC Assessment Scope must be specified before an assessment. **Frameworks → Categorize assets and service providers** lists the system's inventory components.

- **Category:** each component is given one of these:
  - CUI Asset;
  - Security Protection Asset;
  - Contractor Risk Managed Asset;
  - Specialized Asset, which also names its kind: IoT, IIoT, OT, GFE, restricted information system or test equipment;
  - Out-of-Scope Asset;
  - FCI Asset, for Level 1.
- **Network diagram:** whether the component is shown in the network diagram of the scope.
- **Note:** its treatment in the SSP, or why it is out of scope.

The page applies the Level 1, 2 or 3 rules. It defaults to the highest CMMC level the system must meet, or Level 2 when none is recorded. For each category it shows whether the category is in scope, what the organization must document, and how the assessor treats it, quoting Tables 3 and 5. For example, a Contractor Risk Managed Asset is reviewed through the SSP at Level 2 but counts as a CUI Asset at Level 3.

**Gaps** are what would stall an assessment:
- components with no category;
- in-scope assets missing from the network diagram;
- out-of-scope assets with no justification;
- Contractor Risk Managed and Specialized Assets whose SSP treatment is not described;
- Specialized Assets whose kind is not named.

**DoD's scoping guide.** The page also carries DoD's **CMMC Scoping Guide** for the level shown, version 2.13 (September 2024), which explains 170.19 and has no force of law. Each category in the table links to the guide's section on it, and the guide's sections follow at the foot of the page, each opened from its link. Level 1 (DoD-CIO-00005) has the guide's in-scope, out-of-scope and Specialized Asset sections and its additional guidance on people, technology, facilities and external service providers, with its two footnotes as notes. Level 2 (DoD-CIO-00006) has a section for each of the five categories, then defining the scope, separation techniques, external service provider considerations (the page's service provider table links there) and four use cases (FCI and CUI in the same or different scopes, enclaves, Security Protection Data). Its Table 2 (examples of Security Protection Assets) becomes one bullet each for people, technology and facilities; Table 1 is left out, as it repeats the rule's Table 3, which the categories table already shows. No Level 3 guide is bundled.
- **Source:** DoD's PDF, uploaded to the project, converted by `scripts/convert-cmmc-scoping-guide.mjs` (which needs poppler's `pdftotext`) into `data/frameworks/cmmc-scoping-l1.json` and `cmmc-scoping-l2.json`, with the PDF's SHA-256. The converter stops if one of the guide's headings is missing or a running header is left in the text.
- **Left out:** the cover, notices and table of contents, and the running headers and footers.

**Services** (inventory components of kind Service) are checked against Tables 4 and 6:
- **What makes one an External Service Provider:** whether it is a cloud service provider, and whether it handles CUI or only security protection data.
- **How it counts:**
  - a CSP handling CUI must meet the FedRAMP requirements of DFARS 252.204-7012 (Moderate or higher, or equivalent);
  - a non-CSP handling CUI is assessed as part of your assessment;
  - a provider handling only security protection data is assessed as Security Protection Assets;
  - one handling neither is not an External Service Provider.
- **Flags:** a missing FedRAMP status, or a missing service description and customer responsibility matrix.

The scope summary also appears in these places:
- on the Frameworks tab;
- in each CMMC assessment's results CSV;
- as a digest reminder when a CMMC level is required and gaps remain.

## System security plan (SP 800-171)

Requirement 3.12.4 (CMMC CA.L2-3.12.4) calls for a system security plan. Without an up-to-date one, a Level 2 assessment cannot be completed. **Frameworks → Write and publish the plan** keeps one for Rev 2, the version CMMC assesses, and one for Rev 3.

- **Entries:** for each requirement, family by family, record:
  - its status: Implemented, Partially implemented, Planned or Not applicable;
  - how it is implemented, how it is planned, or why it is not applicable;
  - a planned completion date;
  - who is responsible;
  - whether it is provided by the organization, an external service provider, or shared, naming the provider (a Service component in the inventory).
- **Completeness:** an entry is complete when it meets all of these:
  - it has a status;
  - an implemented or planned item has a description;
  - a not-applicable item has a rationale;
  - a planned or partial item has a date;
  - a provider-supplied item names the provider;
  - for Rev 3, an implemented or partially implemented item has a value for each of its organization-defined parameters.

  Each family shows what is left to do.
- **Organization-defined parameters (Rev 3):** Rev 3 leaves 85 values in 50 requirements to the organization, such as how long an account may be inactive before it is disabled. SP 800-171A Rev 3 assesses that each one is defined, so each requirement lists its parameters (for example 03.01.01.ODP[01]) with a field for the value assigned. A planned item can wait for its values. Where a contract or agency assigns values, enter those; none are filled in for you.
- **Organization values for the parameters:** most values are set once, by policy or by DoD or a customer, not system by system.
  - **Recording them:** administrators record them under **800-171 and CMMC → Organization values for the Rev 3 parameters**, family by family, with the source of each. They can also import a CSV or Excel file with an ODP column and a Value column, and optionally a Source column. The export writes the same shape.
  - **Using them on a plan:** a system's Rev 3 plan shows the organization value as the placeholder of each blank parameter. **Fill blank parameters from the organization's values** copies them in; values already entered for the system stay.
- **Drafting Rev 3:** empty Rev 3 descriptions can be drafted two ways. Statuses are always left for a person to set, and drafts never overwrite text already written.
  - **From SP 800-53:** Rev 3 names its SP 800-53 source controls, so a description can be drafted from those controls' implementation statements on the system.
  - **From the Rev 2 plan, when moving to Rev 3:** Rev 3 keeps Rev 2's numbering, and the NIST catalog records where each withdrawn requirement went. A description is drafted from the Rev 2 entry with the same number, plus the Rev 2 entries Rev 3 folded into it (for example 3.12.4 into 03.15.02), each labeled with its source. The responsible party and provider carry over.
- **Publishing:** an ISSM or system owner publishes a version, with title, version number, date and approver, once every entry is complete.
  - **What the version holds:** a fixed snapshot of the plan with the system's identification, description and roles; its required frameworks; its CMMC scope and external service providers; its interconnections; the cryptography protecting CUI, from the cryptographic inventory, with each module's validation and CMVP certificate (3.13.11); and every requirement, with the parameter values for Rev 3.
  - **Integrity:** each version is kept with the SHA-256 of its content. Its print view warns if the stored content no longer matches.
  - **Citing it:** assessments cite a version by its title, date and version number, and new assessments are given that reference by default.
- **Printing:** the current draft can also be printed.
- **Comparing versions:** **Changes** on a published version lists what differs from the version before it, field by field with the before and after text. That covers system details, the CMMC scope summary, and each requirement's status, implementation, planned date, responsible party and provider, each Rev 3 parameter value, and the cryptography protecting CUI (a use added, removed, or with a changed module, validation or certificate).
- **Updates:** CMMC defines "periodically" as at least once a year (32 CFR 170.4). The tab and the digests show when an update is due or overdue, and when no plan is published although SP 800-171 or CMMC Level 2 or 3 is required.
- **In assessments:** each assessment requirement's page shows what the plan says about it. For Level 1, that is every SP 800-171 requirement it maps to.

## Readiness for a CMMC assessment

When a system must meet a CMMC level, its Frameworks tab opens with a readiness check for the highest level required. **Frameworks (all systems)** shows each system's count of items to fix or review, linking to its checklist. The check uses the latest assessment toward that level, or toward one that satisfies it. Each item is marked Ready, Review or Fix:
- **System security plan:** a published SP 800-171 plan, updated within the year (CA.L2-3.12.4, 32 CFR 170.4), with the working plan complete.
- **Scope:** every inventory component categorized, with no scoping gaps (32 CFR 170.19).
- **Results:**
  - every requirement assessed;
  - for Level 2 and 3, the score against the Conditional threshold, and NOT MET requirements that 32 CFR 170.21 doesn't allow on a POA&M;
  - for Level 1, every requirement MET.
- **Evidence:** artifacts linked to each assessed requirement.
- **Affirmation and SPRS:** the Affirming Official and the CAGE codes.
- **Cryptography (Level 2 and 3):** uses protecting CUI without FIPS-validated cryptography, from the cryptographic inventory (SC.L2-3.13.11).
- **Media sanitization:** records in the media sanitization log (MP.L1-b.1.vii, MP.L2-3.8.3).

## Assessments

Start an assessment on the **Frameworks** tab against any of these:
- CMMC Level 1 (Self), Level 2 (Self), Level 2 (C3PAO) or Level 3 (DIBCAC);
- NIST SP 800-171 Rev 2 or Rev 3.

Each assessment records the details that SPRS and the CMMC instance of eMASS ask for:
- the CMMC Assessment Scope and CAGE codes;
- the assessor and the assessment's unique identifier;
- the SSP's name, date and version.

- **Starting from an earlier assessment:** a reassessment can start from an earlier completed assessment of the same requirements, for example last year's Level 1, or a Level 2 self-assessment ahead of the C3PAO assessment.
  - **What is copied:** the results, objectives, notes and evidence links.
  - **Confirming:** each carried-forward result is marked until someone confirms it or changes it, and the assessment can't be completed while any remain.
  - **Where to confirm:** the list can save changes and confirm the rest of the results shown in one action. Saving a requirement's own page also confirms it.
- **Results:** each requirement is MET, NOT MET or N/A. The list takes requirement-level results quickly, which helps when transcribing a findings report.
- **Importing results and C3PAO findings:** results and notes can be imported from a .csv, .tsv or .xlsx file.
  - **Format:** it needs a Requirement column, using either the assessment's identifier or the SP 800-171 number, and a Result column (MET, NOT MET or N/A). Notes and Partially effective columns are optional.
  - **A C3PAO's findings workbook:** common column names read too: Security Requirement or Practice for the requirement; Finding, Determination or Status for the result (Satisfied and Other than satisfied are read as MET and NOT MET); Assessor Comments, Rationale or Finding Description for the notes.
  - **By objective:** with an Objective (or Assessment Objective) column, a row records that objective's result. The objective is named by its identifier (3.1.1[a]), by the requirement's with the letter (AC.L2-3.1.1[a]), or by the letter alone beside the requirement. The requirement then follows from its objectives. The objectives' notes become the requirement's note, one line per objective, unless the requirement's own row has a note. A requirement row whose result disagrees with its objectives is reported and left alone.
  - **Who imports:** system editors and SCAs, or the external assessor while one is assigned.
  - **Round trip:** the assessment's own Results and Objectives CSVs are in these forms, so they can be filled in offline and imported back.
  - **Check first:** the import is a check by default and reports what would change. Unknown or repeated requirements and unreadable results are listed.
  - **What it won't change:** blank results change nothing, and results decided by recorded objectives are left alone.
- **Objectives:** a requirement's own page takes a result for each objective. Once objectives are recorded, they decide the requirement (32 CFR 170.24(b)): it is NOT MET when any objective is NOT MET, and MET when every objective is MET or N/A. Level 1 uses the SP 800-171A objectives of its mapped requirements, reading FCI for CUI (170.15(c)(1)). Level 3 uses the SP 800-172A objectives from DoD's Level 3 assessment guide.
- **Notes and evidence:** a requirement can also take notes and evidence artifacts from the system's artifact store.
- **Rev 3 source controls:** a Rev 3 requirement's page lists its SP 800-53 Rev 5 source controls as they stand on the system, to draw on as evidence. They do not decide the result. The list shows:
  - whether each control is selected or tailored out;
  - its implementation and assessment status;
  - its implementation statement.

  On a Rev 4 system, controls are matched by number and marked approximate.
- **Score** (Level 2, and Rev 2 for reference): 110 less the value of each NOT MET requirement.
  - **Partial values:** IA.L2-3.5.3 counts 3 instead of 5 when MFA covers only remote and privileged users, and SC.L2-3.13.11 counts 3 when encryption is employed but not FIPS-validated.
  - **No SSP:** if CA.L2-3.12.4 is NOT MET, the assessment cannot be completed (170.24(c)(2)(i)(B)(5)).
  - **Level 3:** one point per requirement.
- **Status:**
  - **Final:** every requirement MET or N/A.
  - **Conditional:** the score is at least 80% of the maximum (88 of 110, or 20 of 24), and every NOT MET requirement may be on a POA&M (32 CFR 170.21(a)):
    - at Level 2, only 1-point requirements, plus SC.L2-3.13.11 at 3 points, and never the six requirements the rule names;
    - at Level 3, never the seven requirements the rule names.
  - **Level 1:** permits no POA&M.
  - **Explanations:** the page explains the result, lists every NOT MET requirement that blocks Conditional status, and shows the points deducted.
- **Completion:** completing an assessment records its date, outcome and score, and locks the results.
- **CMMC Status Date:** the date the results were submitted to SPRS or eMASS. It can be recorded at completion or later.
- **POA&M closeout:** a Conditional status must be closed out within 180 days of the status date (170.21(b)).
  - **What can change:** only the requirements that were NOT MET can change.
  - **Recording it:** the closeout is recorded once none is NOT MET.
  - **Result:** the status becomes Final, and its status date stays the Conditional one (170.4).
- **Validity:** Level 1 is reassessed annually; Levels 2 and 3 every three years.
- **Affirmations** (170.22): record each one the Affirming Official enters in SPRS, with the official's name, title and contact information. They are due at Conditional and Final status, after a closeout, and annually after that.
  - **Prefilled values:** an administrator can set the organization's Affirming Official and CAGE codes once, under **Frameworks (all systems) → Organization defaults for CMMC**. They prefill affirmations and new assessments.
  - **Later affirmations:** each prefills from the previous one recorded on the same assessment.
- **POA&M items:** one button raises an item for each NOT MET requirement that has none, linked both ways (170.24(c)(2)(i)(B)(6)).
  - **Severity:** follows the rule's categories. 5 points is High, 3 is Moderate and 1 is Low.
  - **Completion date:** set within the 180-day closeout window.
  - **Rev 3 items:** carry the requirement's first SP 800-53 source control when the system uses Rev 5.
- **Printable report:** each assessment has a report to print or save as PDF. It covers the assessment's details and scope, the result with its explanation and deductions, the affirmations, and every requirement with its objective results, notes and POA&M item.
- **Completing POA&M items:** once a requirement with a linked POA&M item is MET or N/A again, for example after the closeout, one button completes those items with the evidence noted. Items whose severity needs validation become closure requests for the ISSM or SCA, as separation of duties requires elsewhere.
- **Level 3 prerequisites:** the Level 3 check also requires every POA&M item raised from a Level 2 assessment to be closed before the Level 3 assessment starts (32 CFR 170.19(e)).
- **Exports:** each export carries the classification banner.
  - **Results CSV:** the summary and every requirement, with points, POA&M eligibility and evidence.
  - **Objectives CSV:** the result of each objective.
  - **Artifact hash list CSV:** the evidence artifacts with their SHA-256 hashes and the algorithm, as 170.17(a)(1)(i)(J) asks.
  - **C3PAO evidence package** (Level 2 (C3PAO) and Level 3): one ZIP to hand the assessing organization. It holds:
    - **ssp/:** the latest published system security plan, exactly as recorded (JSON) and as a page; or the working plan, marked unpublished, when none is published;
    - **scope/:** each asset's category and whether it is in scope, and the external service providers;
    - **results/:** the results, objectives and artifact hash list CSVs, and the assessment process milestones;
    - **evidence/:** every artifact linked as evidence;
    - **assess/offline-workbook.html:** an offline assessment workbook. The assessor opens it in a browser from the unzipped package, with no network and no RAMP (on site, or in a closed area): each requirement with its objectives, the examine, interview and test methods, the results and notes as they stood, and links to its evidence files in the package. Results, partial-effectiveness marks and notes entered there stay in that browser until cleared, and **Save results file** writes a CSV with only what changed, in the import's form (Requirement, Objective, Result, Notes, Partially effective). Importing it on the assessment shows what would change first, as any import does. The page makes no network request (its content security policy forbids it), and a note starting with a formula character is quoted so a spreadsheet won't run it;
    - **README.txt, manifest.json and SHA256SUMS.txt:** what the package holds, and every file's size and SHA-256, to check with `sha256sum -c`.

    Anyone who can see the system, and the assessment's external assessors, can download it. Each download is audited with the ZIP's SHA-256. An artifact whose file no longer matches its recorded hash is still included and named in the notes.
- **Reopening and deleting:** an ISSM or system owner can reopen a completed assessment to correct it, with a reason, unless it has been closed out. An assessment still in progress can be deleted. A completed one is kept as a record, because assessment artifacts are retained for six years.

## The CMMC Assessment Process

A Level 2 (C3PAO) or Level 3 (DIBCAC) assessment tracks the CMMC Assessment Process (CAP) the assessing organization follows, under **Assessment process** on the assessment. Each milestone has a planned date, the date it was done, an owner and a note:

1. **Plan and prepare the assessment:** assessment requested from the C3PAO; arrangements agreed (contract, team, dates); CMMC Assessment Scope and system security plan provided; pre-assessment form uploaded to CMMC eMASS; assessment plan agreed; readiness review and the decision to proceed.
2. **Conduct the assessment:** kickoff meeting; evidence examined, interviews and tests held; preliminary results validated with the organization.
3. **Report the assessment results:** final findings briefing; results submitted to CMMC eMASS. The submission takes its date from the assessment's CMMC Status Date.
4. **POA&M closeout assessment:** needed only after a Conditional status. It takes its date from the recorded closeout, and is planned for 180 days after the status date unless another date is set (32 CFR 170.21(b)).

- **Status:** each phase is Not started, In progress or Done from its milestones. The section names the phase the assessment is in.
- **Overdue milestones:** a planned milestone past its date and not done is marked Overdue. Until the assessment is completed, or its closeout recorded, it also appears in the digests and under **My work**, under **CMMC**.
- **Who keeps it:** system editors and SCAs, and the assessment's external assessors. Saving checks every row first, so one wrong date saves nothing.

## External C3PAO assessors

A Level 2 (C3PAO) or Level 3 (DIBCAC) assessment can have the assessing organization's own people work in RAMP, kept apart from the organization's staff.

- **Assigning:** an ISSM or system owner assigns an assessor under **External assessors** on the assessment. A new username creates the assessor's account with the organization's name (the C3PAO, or DCMA DIBCAC) and an initial password; an assessor who already has one is assigned by username. An optional last day of access ends it automatically. Assessors can be added while the assessment is in progress or during its POA&M closeout.
- **What the account reaches:** only the assessments it is assigned to, at **/c3pao**. Everything else in RAMP treats it as signed out: no system, page, export or API. It can't hold a role on a system or unit, by any path (the database refuses it), can't be made an administrator, and can't use API tokens.
- **What the assessor sees:** the assessment's details and CMMC Assessment Scope, the score and result so far, each requirement with its objectives, assessment methods and discussion, what the system security plan says about it, and the evidence linked to it. Evidence downloads are limited to the artifacts linked to that assessment, and each download is audited.
- **Who records the results:** while an assessor is assigned, the results, objective results and notes are the assessor's to record, including confirming carried-forward results and, during the closeout, recording remediated requirements as MET. Staff see them read-only. Staff still link evidence on each requirement's page, keep the assessment's details, and complete the assessment, record dates, affirmations and POA&M items as before. Every result keeps the name of whoever recorded it.
- **Ending access:** removing an assessor, or passing their last day, ends their access and returns the results to staff. A removed assessor's sessions end when they have no other assessment.
- **Signing in:** the usual sign-in page, with a password. Where CAC/PIV or single sign-on is required, an assessor uses the password form under the break-glass section, since the organization's cards and identity provider don't cover outside assessors. The session timeouts, the classification banner and the rules of behavior apply to them as to staff. They change their own password on their **Password** page.

## Evidence retention

Assessment artifacts are kept for six years from the CMMC Status Date (32 CFR 170.15(c)(2), 170.16(c)(4), 170.17(c)(4), 170.18(c)(4)). An artifact cited as evidence is held from deletion in these cases:
- **CMMC assessment:** until six years after the status date, or after the assessment date if no status date is recorded.
- **Assessment still in progress:** until the assessment is completed.

The artifacts list shows the hold, and the server refuses the delete, citing the rule. A new version can still be uploaded; the held one is kept in its history.

## Reminders

The digests have a **CMMC** section with these items:
- required frameworks that are not met or not assessed;
- POA&M closeouts due within 30 days or missed;
- reassessments due within 60 days or overdue;
- affirmations due;
- NOT MET requirements without a POA&M item;
- CMMC Assessment Process milestones past their planned date.

The same items appear under **My work** for each person whose role they are addressed to. Assessments in progress also appear there for the people who record their results, with how many results are left to assess or confirm. When a required level is already met through another assessment, for example Level 1 through a Final Level 2, the older assessment's own status reminders are dropped.

## Roles and records

- **Recording results:** system editors and SCAs record results and complete assessments.
- **External assessors:** assigned by ISSMs and system owners; while one is assigned, the results are theirs (see above).
- **POA&M items:** editors raise them.
- **ISSMs and system owners:** set the required frameworks, record affirmations, and reopen or delete assessments.
- **Audit log:** every change is written to it.
- **Spillage search and redaction:** covers assessment details, result notes, affirmations and the reasons frameworks are required.

RAMP does not submit anything to SPRS or eMASS. It records what was submitted and when.

# Framework profiles and the control library

Beyond the bundled NIST SP 800-53, SP 800-171 and CMMC content, RAMP holds other frameworks as **profiles**, one per edition, and a shared **control library** of the organization's own controls mapped to them. **Reference → Framework profiles** and **Reference → Control library**.

## What is and isn't included

Ninety-four profiles are bundled, because their licenses allow it: the **NIST CSF 2.0** Core (a U.S. Government work; 6 Functions, 22 Categories, 106 Subcategories), **OWASP ASVS 5.0.0** (CC BY-SA 4.0; 17 chapters, 345 requirements with their levels) **NIST SP 800-172** and **SP 800-172A**, the **NIST SSDF 1.1** (SP 800-218), **NIST SP 800-137A**, **NIST SP 800-190**, **NIST SP 800-210**, **NIST SP 800-161 Rev. 1** and **NIST SP 800-146** (U.S. Government works; see below), **DOE C2M2 2.1** (released by DOE with unlimited Government rights and authorization for others; see below), **DOE O 205.1D** and **NNSA SD 205.1** (U.S. Government works; see below), the **NIST AI RMF 1.0** (a U.S. Government work; see below), the **HIPAA Security Rule** (a U.S. regulation; see below), the **CUI Program rule** (32 CFR Part 2002; a U.S. regulation; see below), the **NISPOM** (32 CFR Part 117; a U.S. regulation; see below), **DFARS 252.204-7012** (a U.S. regulation; see below), the **FTC Safeguards Rule** (16 CFR Part 314, under GLBA; a U.S. regulation; see below), the **Revised Section 508 Standards** (a U.S. regulation; see below), **IRS Publication 1075** (a U.S. Government work; see below), the **EU GDPR** (EU legislation, reused with acknowledgement; see below), the **EU NIS2 Directive** (EU legislation; see below), the **EU Digital Operational Resilience Act** (EU legislation; see below), **12 FAM 600** (a U.S. Government work; see below), **Army Regulation 25-2** (a U.S. Government work; see below), **VA Enterprise Directive 6500** (a U.S. Government work; see below), **NASA NPR 2810.1F** (a U.S. Government work; see below), the **CMS IS2P2** (a U.S. Government work; see below), **Executive Order 14028** (a U.S. Government work; see below), **OMB M-22-09** (a U.S. Government work; see below), **OMB Circular A-130** (a U.S. Government work; see below), **HUD Handbook 2400.25 Rev. 5.0** (a U.S. Government work; see below), **GSA Order CIO 2100.1R** with the GSA Cybersecurity Handbook (U.S. Government works; see below), **EPA CIO 2150.6** (a U.S. Government work; see below), **DOI 375 DM 19** (a U.S. Government work; see below), **NRC MD 12.5** with Directive Handbook 12.5 (U.S. Government works; see below), **DOJ Order 0904** (a U.S. Government work; see below), the **NSA CSfC Mobile Access Capability Package 2.8.0** (a U.S. Government work; see below), the **NSA CSfC Data-at-Rest Capability Package 5.1.0** (a U.S. Government work; see below), the **NSA CSfC Key Management Requirements Annex 3.0.0** (a U.S. Government work; see below), the **NSA CSfC Symmetric Key Management Requirements Annex 3.0.0** (a U.S. Government work; see below), the **NSA CSfC Continuous Monitoring Annex 2.0.0** (a U.S. Government work; see below), the **NSA CSfC WIDS/WIPS Annex 2.0.0** (a U.S. Government work; see below), the **NSA CSfC Multi-Site Connectivity Capability Package 1.3.0** (a U.S. Government work; see below), the **NSA CSfC Enterprise Gray Implementation Requirements Annex 1.2.0** (a U.S. Government work; see below), the **NSA CSfC Campus WLAN Capability Package 3.2.0** (a U.S. Government work; see below), the **FBI CJIS Security Policy 6.1** (from the Requirements Companion Document; a U.S. Government work; see below), the **CISA TIC 3.0 Security Capabilities Catalog 3.3** (a U.S. Government work; see below), the **DoD Cloud Computing SRG** (CSP SRG V1R7; a U.S. Government work; see below), **DoDI 8582.01** (Dec 2019; a U.S. Government work; see below), **DoDI 5200.48** (Mar 2020; a U.S. Government work; see below), the **DoD 8140 series** (DoDD 8140.01 and DoDM 8140.03; U.S. Government works; see below), **DoDI 8500.01** (Change 1, 2019; a U.S. Government work; see below), **EBSA Cybersecurity Program Best Practices** (2024; a U.S. Government work; see below), **MCO 5239.2B** (2015; a U.S. Government work; see below), **SECNAVINST 5239.3C and SECNAV M-5239.3** (2016, 2022; U.S. Government works; see below), **DOC Enterprise Cybersecurity Policy (ECP)** (Version 1.1, 2022; a U.S. Government work; see below), **ED ACSD-OCIO-004 Cybersecurity Policy** (2019, rev. 2023; a U.S. Government work; see below), **USDA DR 3575-004** (2023; a U.S. Government work; see below), **USDA DR 3505-003** (2026; a U.S. Government work; see below), **USDA DR 3505-005** (2018; a U.S. Government work; see below), **USDA DM 3505-005** (2018; a U.S. Government work; see below), **USDA DR 3515-001** (2011; a U.S. Government work; see below), **USDA DR 3515-002** (2020; a U.S. Government work; see below), **USDA DR 3515-003** (2026; a U.S. Government work; see below), **USDA DR 3520-002** (2019; a U.S. Government work; see below), **USDA DR 3530-004** (2026; a U.S. Government work; see below), **USDA DR 3530-006** (2026; a U.S. Government work; see below), **USDA DR 3530-007** (2024; a U.S. Government work; see below), **USDA DR 3530-008** (2026; a U.S. Government work; see below), **USDA DR 3540-004** (2023; a U.S. Government work; see below), **USDA DR 3540-005** (2026; a U.S. Government work; see below), **USDA DR 3545-001** (2026; a U.S. Government work; see below), **USDA DR 3545-003** (2021; a U.S. Government work; see below), **USDA DR 3571-001** (2026; a U.S. Government work; see below), **USDA DR 3575-002** (2026; a U.S. Government work; see below), **USDA DR 3575-003** (2022; a U.S. Government work; see below), **USDA DR 3580-004** (2018; a U.S. Government work; see below), **USDA DR 3580-005** (2018; a U.S. Government work; see below), **DOT Order 1351.37** (2011; a U.S. Government work; see below), **DOC Software License Management Policy** (2018; a U.S. Government work; see below), **DOC Controlled Unclassified Information (CUI) Policy** (2019; a U.S. Government work; see below), **DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy** (2020; a U.S. Government work; see below), **DOC Internet Protocol Version 6 (IPv6) Policy** (2021; a U.S. Government work; see below), **DOC IT Policy Development Policy** (2021; a U.S. Government work; see below), **DOC Security and Privacy Assessment & Authorization (SPA&A) Handbook** (Version 1.1, 2025; a U.S. Government work; see below), **DHS Instruction 4300B.102, National Security Systems: Control Guidance** (Version 10.1, 2018; a U.S. Government work; see below), **CISA High Value Asset (HVA) Control Overlay** (Version 2.0, 2021; a U.S. Government work; see below), **DHS 4300A Sensitive Systems Handbook** (Version 12.0, 2015; a U.S. Government work; see below), **AFI 17-101** (2020; a U.S. Government work; see below), the **DoD CMMC Assessment Guides for Levels 1 and 2** (see below) and **DHS 4300A 13.3** (see below). They are converted from the publishers' official files (NIST's CPRT exports, the ASVS release CSV, NIST's SP 800-137A Element Catalog workbook, NIST's PDFs of SP 800-172A, SP 800-190, SP 800-210, SP 800-161 Rev. 1 and SP 800-146, DoD's PDF of the CMMC Level 1 Assessment Guide and a text extract of its Level 2 guide, DOE's PDFs of C2M2 and DOE O 205.1D, NNSA's PDF of SD 205.1, NIST's PDF of NIST AI 100-1, the eCFR's XML of 45 CFR Part 164 Subpart C, the eCFR's XML of 32 CFR Part 2002, the eCFR's XML of 32 CFR Part 117, the eCFR's XML of DFARS 252.204-7012, the eCFR's XML of 16 CFR Part 314, the eCFR's XML of 36 CFR Part 1194, the IRS's PDF of Publication 1075, the Publications Office's XHTML of the GDPR, the Publications Office's XHTML of NIS2, the Publications Office's XHTML of DORA, the Foreign Affairs Manual's pages of 12 FAM 600, the Army Publishing Directorate's PDF of AR 25-2, the VA Enterprise Policy Hub's page for Directive 6500, NASA's NODIS PDF of NPR 2810.1F, CMS's IS2P2 web page, the Federal Register's XML of Executive Order 14028, OMB's PDF of M-22-09, OMB's PDF of Circular A-130, HUD's PDF of Handbook 2400.25, GSA's PDF of Order CIO 2100.1R and its handbook, EPA's PDF of Directive CIO 2150.6, DOI's PDF of 375 DM 19, the NRC's PDF of MD 12.5 and its handbook, a corrected OCR copy of DOJ's scan of Order 0904, a text extract of NSA's PDF of the CSfC Mobile Access CP, NSA's PDF of the CSfC DAR CP, NSA's PDF of the CSfC KM Annex, NSA's PDF of the CSfC Symmetric KM Annex, NSA's PDF of the CSfC CM Annex, NSA's PDF of the CSfC WIDS/WIPS Annex, NSA's PDF of the CSfC MSC CP, NSA's PDF of the CSfC EG Annex, a text extract of NSA's PDF of the Campus WLAN CP, the FBI's PDF of the CJIS Requirements Companion Document, CISA's PDF of the TIC 3.0 Security Capabilities Catalog, DISA's PDF of the CSP SRG, the DoD Issuances Website's PDF of DoDI 8582.01, the DoD Issuances Website's PDF of DoDI 5200.48, the DoD Issuances Website's PDFs of DoDD 8140.01 and DoDM 8140.03, the DoD Issuances Website's PDF of DoDI 8500.01, DOL EBSA's PDF of the Cybersecurity Program Best Practices, the Marine Corps' PDF of MCO 5239.2B, the DON Issuances PDFs of SECNAVINST 5239.3C and SECNAV M-5239.3, the Department of Commerce's PDF of the ECP, Version 1.1, the Department of Education's PDF of ACSD-OCIO-004, USDA's PDF of DR 3575-004, USDA's PDF of DR 3505-003, USDA's PDF of DR 3505-005, USDA's PDF of DM 3505-005, USDA's PDF of DR 3515-001, USDA's PDF of DR 3515-002, USDA's PDF of DR 3515-003, USDA's PDF of DR 3520-002, USDA's PDF of DR 3530-004, USDA's PDF of DR 3530-006, USDA's PDF of DR 3530-007, USDA's PDF of DR 3530-008, USDA's PDF of DR 3540-004, USDA's PDF of DR 3540-005, USDA's PDF of DR 3545-001, USDA's PDF of DR 3545-003, USDA's PDF of DR 3571-001, USDA's PDF of DR 3575-002, USDA's PDF of DR 3575-003, USDA's PDF of DR 3580-004, USDA's PDF of DR 3580-005, DOT's PDF of Order 1351.37, the Department of Commerce's PDF of the Software License Management Policy, the Department of Commerce's PDF of the Controlled Unclassified Information (CUI) Policy, the Department of Commerce's PDF of the IT Product Maintenance Support and End of Product Life Cycle Management Policy, the Department of Commerce's PDF of the Internet Protocol Version 6 (IPv6) Policy, the Department of Commerce's PDF of the IT Policy Development Policy, the Department of Commerce's PDF of the SPA&A Handbook, Version 1.1, a PDF copy of DHS Instruction 4300B.102, CISA's PDF of the HVA Control Overlay, Version 2.0, a PDF copy of the DHS 4300A Sensitive Systems Handbook, the Air Force's PDF of AFI 17-101, and DHS's PDF of the directive) by `scripts/convert-profiles.mjs`, `scripts/convert-nist-cprt.mjs`, `scripts/convert-nist-sp800-137a.ts`, `scripts/convert-nist-sp800-172a.mjs`, `scripts/convert-nist-sp800-190.mjs`, `scripts/convert-nist-sp800-210.mjs`, `scripts/convert-nist-sp800-161r1.mjs`, `scripts/convert-nist-sp800-146.mjs`, `scripts/convert-cmmc-assessment-guide.mjs`, `scripts/convert-doe-c2m2.mjs`, `scripts/convert-doe-o205-1d.mjs`, `scripts/convert-nnsa-sd205-1.mjs`, `scripts/convert-nist-ai-rmf.mjs`, `scripts/convert-ecfr.mjs`, `scripts/convert-section-508.mjs`, `scripts/convert-irs-pub1075.mjs`, `scripts/convert-eurlex.mjs`, `scripts/convert-dos-12fam600.mjs`, `scripts/convert-army-ar25-2.mjs`, `scripts/convert-va-6500.mjs`, `scripts/convert-nasa-npr2810.mjs`, `scripts/convert-cms-is2p2.mjs`, `scripts/convert-eo14028.mjs`, `scripts/convert-omb-m22-09.mjs`, `scripts/convert-omb-a130.mjs`, `scripts/convert-hud-2400-25.mjs`, `scripts/convert-gsa-2100-1.mjs`, `scripts/convert-epa-2150-6.mjs`, `scripts/convert-doi-375-dm-19.mjs`, `scripts/convert-nrc-md-12-5.mjs`, `scripts/convert-doj-0904.mjs`, `scripts/convert-csfc-ma-cp.mjs`, `scripts/convert-csfc.mjs`, `scripts/convert-csfc-wlan-cp.mjs`, `scripts/convert-cjis.mjs`, `scripts/convert-tic-scc.mjs`, `scripts/convert-dod-cc-srg.mjs`, `scripts/convert-dod-issuance.mjs`, `scripts/convert-dodi-8500-01.mjs`, `scripts/convert-ebsa-cyber.mjs`, `scripts/convert-mco-5239-2b.mjs`, `scripts/convert-secnav-5239.mjs`, `scripts/convert-doc-ecp.mjs`, `scripts/convert-ed-acsd-ocio-004.mjs`, `scripts/convert-usda-dr.mjs`, `scripts/convert-dot-1351-37.mjs`, `scripts/convert-doc-policies.mjs`, `scripts/convert-doc-spaa-handbook.mjs`, `scripts/convert-dhs-4300b-102.mjs`, `scripts/convert-cisa-hva-overlay.mjs`, `scripts/convert-dhs-4300a-handbook.mjs`, `scripts/convert-afi-17-101.mjs` and `scripts/convert-dhs-4300a.mjs`, kept in `data/profiles` with a manifest of their sources and hashes, and attributed in NOTICE. Nothing is loaded by itself: an administrator chooses **Load bundled** on the Framework profiles page, which is an ordinary import (the file is checked against its recorded hash first), and works offline. ISO/IEC 27001, the AICPA Trust Services Criteria (SOC 2), CIS Controls and Benchmarks, PCI DSS, the HITRUST CSF, ISA/IEC 62443 and the other ISO standards are copyrighted by their publishers, so each needs your licensed copy imported. The Framework profiles page lists every profile the app is set up for, its kind, its license terms in outline, and **Awaiting content** until an edition is imported. Check the publisher's current terms before importing.

### NIST SP 800-172

**NIST Special Publication 800-172, Enhanced Security Requirements for Protecting Controlled Unclassified Information** (February 2021) supplements SP 800-171 for CUI in critical programs and high value assets. Kind: **Control framework**. Converted from NIST's CPRT export by `scripts/convert-nist-cprt.mjs`.
- **Contents:** the 35 enhanced security requirements (3.1.1e to 3.14.7e) under the 10 SP 800-171 families that have them. NIST lists Audit and Accountability, Maintenance, Media Protection and Physical Protection with no enhanced requirements, so they have no heading. The organization-defined parameters stay in brackets as NIST writes them.
- **SP 800-53 references:** NIST's mapping of each requirement to SP 800-53 Rev. 5.1.0 controls (103 references) is bundled beside it, and feeds mapping suggestions the same way CSF 2.0's references do: a library control that cites one of those controls is suggested, as Supporting, for review.
- **Not included:** NIST's discussions, the adversary effects and the cyber resiliency tables (Appendix C), and SP 800-172A's assessment procedures, which NIST doesn't publish in CPRT.
- **CMMC:** CMMC Level 3 selects 24 of these requirements, with DoD's parameter values, and stays on the CMMC pages. This profile is the full NIST set, for organizations that are asked for SP 800-172 itself.

### NIST SSDF (SP 800-218)

**NIST Special Publication 800-218, Secure Software Development Framework (SSDF) Version 1.1** (February 2022) sets out secure software development practices for software producers. It is what the CISA Secure Software Development Attestation Form (under OMB M-22-18) asks producers to attest to. Kind: **Control framework**; family key `nist-ssdf`, edition 1.1. Converted from NIST's CPRT export by `scripts/convert-nist-cprt.mjs`.
- **Contents:** the four practice groups (PO Prepare the Organization, PS Protect Software, PW Produce Well-Secured Software, RV Respond to Vulnerabilities) and the 19 practices are headings, each with NIST's statement. The 42 tasks are requirements (PO.1.1 … RV.3.4), with NIST's notes such as "[Formerly PW.3.1]". Numbers NIST retired in 1.1 (such as PW.3 and PW.4.3) are absent, as in NIST's table.
- **References:** every reference NIST lists for a task is bundled beside it (579 rows from 29 sources, such as EO 14028, BSIMM, OWASP SAMM, IEC 62443-4-1 and PCI Secure SLC). Only the identifiers are kept. The SP 800-53 Rev. 5.1.0 controls are one per row, so a library control that cites one is suggested for the task, as Supporting, for review.
- **Not included:** NIST's notional implementation examples.

### NIST SP 800-172A

**NIST Special Publication 800-172A, Assessing Enhanced Security Requirements for Controlled Unclassified Information** (March 2022) gives an assessment procedure for each SP 800-172 enhanced security requirement. Kind: **Verification standard**, as for SP 800-137A. It is converted from NIST's PDF by `scripts/convert-nist-sp800-172a.mjs`, with `scripts/pdf-tagged.mjs`.
- **Contents:** the 10 families with enhanced requirements are headings, and the 35 procedures are requirements under the same IDs as the bundled SP 800-172 profile (3.1.1e … 3.14.7e), so the two line up. The families with none (3.3, 3.7, 3.8, 3.10) are left out, as in SP 800-172.
- **Text:** the enhanced security requirement as SP 800-172A states it, then NIST's assessment objective ("Determine if:" and its 141 determination statements, 3.1.1e[a] …, including those for organization-defined parameters such as 3.1.3e_ODP[1], with NIST's <3.1.3e_ODP[1]: solutions> markers), then the potential assessment methods and objects (Examine, Interview, Test).
- **Checked against SP 800-172:** the converter stops if a family or requirement is missing from either, or a statement differs. Two statements differ only in punctuation in NIST's own text (3.2.2e "scenarios, and"; 3.5.1e "cryptographically-based and replay-resistant"), and 800-172A's wording is kept.
- **Not included:** chapters 1 and 2 (the purpose and fundamentals of assessment), the references, glossary and acronyms, and Appendix C's descriptions of the assessment methods.

### NIST SP 800-137A

**NIST Special Publication 800-137A, Assessing Information Security Continuous Monitoring (ISCM) Programs** (May 2020) gives assessment elements for judging an organization's ISCM program, the program SP 800-137 describes. Kind: **Verification standard**, because it assesses a program rather than setting controls for a system. It is converted from NIST's Element Catalog workbook, which NIST calls "the mechanism by which the SP 800-137A assessment elements are formally published", by `scripts/convert-nist-sp800-137a.ts`.
- **Contents:** the six ISCM process steps are headings (Define, Establish, Implement, Analyze/Report, Respond, Review/Update), and the 128 assessment elements under them are requirements, with NIST's IDs (1-001, 1-001a … 6-013).
- **Titles:** each element's title gives the organizational levels it applies to (Level 1 organization, Level 2 mission/business, Level 3 system). The 36 elements that NISTIR 8212's ISCMAx tool counts as critical say so.
- **Text:** NIST's element statement, then NIST's assessment procedure as written: the objective with its lettered determination statements, and the methods and objects (Examine, Interview by level).
- **Not included:** the workbook's discussion, rationale for level, sources, and the chains that link elements across steps.

### NIST SP 800-190

**NIST Special Publication 800-190, Application Container Security Guide** (September 2017) explains the security concerns of container technologies and recommends how to address them. It is guidance, so its kind is **Guidance**, and the profile holds its 30 recommendations. It is converted from NIST's tagged PDF by `scripts/convert-nist-sp800-190.mjs`, which reads paragraphs, list items and headings with `scripts/pdf-tagged.mjs` (Node only).
- **ES, Executive Summary recommendations:** NIST's six headline recommendations (ES.1 to ES.6), each titled with NIST's bold recommendation and with NIST's explanation as its text.
- **4, Countermeasures for Major Risks:** 4.1 Image, 4.2 Registry, 4.3 Orchestrator, 4.4 Container and 4.5 Host OS are headings. Each countermeasure is a requirement with NIST's ID and title (4.1.1 Image vulnerabilities … 4.5.5 Host file system tampering), so it lines up with the risk of the same number in Section 3. 4.6 Hardware Countermeasures, which has no subsections, is one requirement.
- **Text:** NIST's, one line per paragraph or list item. Bulleted items are marked "•" and numbered ones keep NIST's numbers. Bracketed citations ([18]) are kept. Footnotes, figure captions and footnote marks are left out.
- **Not included:** the introductory and risk chapters (2 and 3), the threat scenarios (5), the life cycle guidance (6), and Appendix A's table of SP 800-53 and CSF controls pertinent to containers.

### NIST SP 800-210

**NIST Special Publication 800-210, General Access Control Guidance for Cloud Systems** (July 2020) gives access control guidance for each cloud service model. Kind: **Guidance**. It is converted from NIST's PDF by `scripts/convert-nist-sp800-210.mjs`, with `scripts/pdf-tagged.mjs`.
- **Contents:** chapters 3 (IaaS), 4 (PaaS) and 5 (SaaS) are headings. Their 17 guidance and recommendations sections are requirements, with NIST's numbers and titles (3.1 Guidance for Network … 5.9 Recommendations for SaaS Access Control). Chapter 6, guidance for inter- and intra-operation between clouds, has no sections, so it is one requirement. That makes 18.
- **Text:** NIST's, a paragraph per line. The tables of potential policy rules (subject, operation, object, environment conditions), figure captions and footnotes are left out. One page of NIST's PDF (page 9 of the publication, with 3.3 and 3.4) is tagged as a single paragraph. The converter finds its headings in the lines and breaks paragraphs at a short line ending in a full stop.
- **SP 800-53 references:** NIST's Table 4 maps each guidance section to SP 800-53 **Revision 4** AC controls (79 references). It is bundled beside the profile and feeds mapping suggestions like the other references. The AC controls it names (AC-1 to AC-22) keep their numbers in Revision 5.

### NIST SP 800-161 Rev. 1

**NIST Special Publication 800-161 Revision 1, Cybersecurity Supply Chain Risk Management Practices for Systems and Organizations** (May 2022, Update 1 of November 2024) tells organizations how to apply SP 800-53 Rev. 5 to cybersecurity supply chain risk management (C-SCRM). Kind: **Control framework**. It is converted from NIST's PDF by `scripts/convert-nist-sp800-161r1.mjs`, which reads the pages line by line with `scripts/pdf-tagged.mjs` (this PDF tags each citation separately from the sentence it sits in).
- **Contents:** Appendix A.2, the C-SCRM security controls. The 20 SP 800-53 families NIST covers are headings, with NIST's introduction to each. The 307 controls and enhancements NIST gives guidance for are requirements, with their SP 800-53 IDs and names (AC-1 Policy and Procedures … SR-13 Supplier Inventory).
- **Text:** NIST's Supplemental C-SCRM Guidance (the SP 800-53 control text is not repeated, since NIST's guidance supplements it), then the levels NIST names (1 enterprise, 2 mission and business process, 3 operational), whether the control is in NIST's C-SCRM baseline, and whether NIST marks it a flow-down control for prime contractors (both from Appendix B, Table 6).
- **NIST's own controls:** MA-8 and SR-13, and the enhancements AT-3(6), CM-8(10) and IR-1(1), are NIST's C-SCRM additions. They keep NIST's IDs, and MA-8 and SR-13 include NIST's control statement.
- **Checked against SP 800-53:** every ID is checked against NIST's SP 800-53 Rev. 5.2.0 catalog (data/oscal) by the enhancement's name. Appendix A numbers six enhancements differently from SP 800-53 (for example, its CA-2(3) Specialized Assessments is SP 800-53's CA-2(2)). Those take SP 800-53's ID, and their text says how NIST numbered them. Appendix A and Table 6 also differ in a few places in the publication itself (Table 6 leaves out some controls Appendix A covers, such as AC-6 and IR-4, and marks other levels for CP-3(1) and PL-10). The converter lists those and stops on any other difference.
- **SP 800-53 references:** each requirement that is an SP 800-53 control or enhancement maps to that control (302 references), so a system's SP 800-53 controls are suggested for the C-SCRM guidance that supplements them.
- **Not included:** the body of the publication (the C-SCRM process, strategy and plan templates), Appendix C's risk analysis guidance and the other appendices.

### DOE C2M2 2.1

The **Cybersecurity Capability Maturity Model (C2M2), Version 2.1** (June 2022), from the U.S. Department of Energy, measures how mature an organization's cybersecurity practices are. It was written for the energy sector but applies to any organization. Kind: **Control framework**. It is converted from DOE's PDF by `scripts/convert-doe-c2m2.mjs`, with `scripts/pdf-tagged.mjs`.
- **Contents:** Section 6, the model. The 10 domains are headings, with C2M2's short names as IDs (ASSET, THREAT, RISK, ACCESS, SITUATION, RESPONSE, THIRD-PARTIES, WORKFORCE, ARCHITECTURE, PROGRAM) and each domain's purpose as text. The 43 objectives are headings under them (ASSET-1 Manage IT and OT Asset Inventory). The 356 practices are requirements with C2M2's IDs (ASSET-1a).
- **Maturity levels:** each practice is titled with its maturity indicator level (MIL1, MIL2 or MIL3: 56, 179 and 121 practices). A domain reaches a MIL only when every practice at that level and below is performed. The last objective of each domain holds its management activities, which start at MIL2.
- **Checks:** the converter stops unless there are 10 domains and 356 practices (the count C2M2 states), each objective's practices are lettered without a gap, and their MILs are in order.
- **Not included:** the domains' introductions and worked examples, Sections 1 to 5 (how to use the model), and the references, glossary and acronyms.
- **Terms:** C2M2 is © 2022 Carnegie Mellon University. DOE releases and maintains it, the U.S. Government has unlimited rights to it, and it authorizes others to use and reproduce it.

### DOE O 205.1D

**DOE O 205.1D, Department of Energy Cybersecurity Program** (approved April 30, 2024) is the Order that sets DOE's cybersecurity requirements for its Departmental Elements, including NNSA, and, through its Contractor Requirements Document, for the contractors whose contracts include it. Kind: **Agency policy**. It is converted from DOE's PDF by `scripts/convert-doe-o205-1d.mjs`, which reads the text with poppler's `pdftotext -layout` (through `scripts/directive-text.mjs`) because the PDF's tags split words.
- **Contents:** Section 4, Requirements, under the NIST CSF functions: the functions (4.a Govern to 4.f Recover) and their categories (4.b(1) Asset Management) are headings, and each lettered item under a category (4.b(1)(a) Endpoints) is a requirement (91). Then Attachment 1, the Contractor Requirements Document (CRD 1.a(1) …, 24), Attachment 2, the Vulnerability Disclosure Program policy and handling procedures (VDP …, 21), Attachment 3, National Security Systems (NSS …, 19), and Attachment 4, Portable Electronic Device Security (PED …, 3). IDs follow the Order's own numbering, and each requirement keeps its sub-items in its text, one per line, with the Order's markers.
- **Checks:** the converter stops unless every list is numbered or lettered in order, the six CSF functions appear in Section 4 and in the CRD, no running header is left in the text, and the counts above match.
- **Not included:** Sections 1 to 3 and 5 to 9 (purpose, applicability, responsibilities, references, definitions), Attachment 2's responsibilities, references and definitions, and Attachments 5 and 6 (references, definitions and acronyms).
- **Use:** federal DOE and NNSA organizations assess Section 4; contractors assess the CRD, which their contract makes binding. NNSA's own supplemental directive (SD 205.1) is separate.

### NNSA SD 205.1

**NNSA SD 205.1, Baseline Cybersecurity Program** (approved July 6, 2017) is the National Nuclear Security Administration's supplemental directive to DOE O 205.1B, for NNSA's federal elements and, through its Contractor Requirements Document, its management and operating contractors. Kind: **Agency policy**. It is converted from NNSA's PDF by `scripts/convert-nnsa-sd205-1.mjs`, through `scripts/directive-text.mjs` (the PDF has no tags).
- **Contents:** Section 5, Requirements (5.a(1) … for the Cybersecurity Program, 5.b to 5.f, and the documentation and governance items under 5.g and 5.h; 34), Attachment A, the Contractor Requirements Document (CRD 1 to CRD 8, with lettered items such as CRD 3.a; 35), Attachment D, Incident Management (reporting criteria and processes, ATD 3.a(1) …, and alerts; 17), and Attachment E, Transmission of Restricted Data over the NNSA Secret Network (ATE 3.a …; 8). Sub-items stay in each requirement's text, one per line; the one footnote (on 5.g(3)) ends that requirement's text as a note.
- **Checks:** the converter stops unless every list is numbered or lettered in order, no running header is left in the text, and the counts above match.
- **Not included:** Sections 1 to 4 and 6 to 9 (purpose, cancellation, applicability, background, responsibilities), Attachments B (the FedRAMP memorandum), C (the table of DOE information groups and CNSS 1253 impact levels) and F (INFOCON procedures), and the appendixes.
- **Age:** this issue supplements DOE O 205.1B, which DOE has replaced (205.1D, bundled above, is current). Check with NNSA for a later supplemental directive before relying on it.

### NIST AI RMF 1.0

**NIST AI 100-1, Artificial Intelligence Risk Management Framework (AI RMF 1.0)** (January 2023) is NIST's voluntary framework for managing the risks of AI systems. Kind: **Control framework**. It is converted from NIST's PDF by `scripts/convert-nist-ai-rmf.mjs`, which reads the Core's tables by position (the PDF is untagged).
- **Contents:** the Core: the four functions (GOVERN, MAP, MEASURE, MANAGE) and their 19 categories as headings, each category with its statement, and the 72 subcategories as requirements, under NIST's IDs (GOVERN 1.1 …).
- **Checks:** the converter stops unless each function has the categories and subcategories NIST lists (6 and 19, 5 and 18, 4 and 22, 4 and 13), numbered in order. A word split at a line end is joined, and a compound split at its hyphen ("context-specific") keeps it.
- **Not included:** Part 1 (framing risk and the trustworthiness characteristics), the AI RMF Profiles section and the appendixes. NIST's Playbook, with suggested actions for each subcategory, and the profiles built on the framework (such as the Generative AI Profile, NIST AI 600-1) are separate.

### HIPAA Security Rule

**45 CFR Part 164, Subpart C, Security Standards for the Protection of Electronic Protected Health Information** (the HIPAA Security Rule) is HHS's regulation for covered entities and business associates. Kind: **Law or regulation**. It is converted from the eCFR's XML by `scripts/convert-ecfr.mjs`, which reads the CFR's paragraph numbering through `scripts/ecfr-text.mjs`.
- **Contents:** sections 164.302 and 164.306 to 164.316. Each section and each paragraph with sub-paragraphs is a heading, and each paragraph without any is a requirement, under its CFR citation (164.308(a)(1)(ii)(A) …): 89 requirements. A standard's or implementation specification's italic heading is its title, so "Risk analysis (Required)" and "Automatic logoff (Addressable)" keep the Rule's own marking.
- **Checks:** the converter stops unless each paragraph continues the numbering of the one before it, every letter and digit of every paragraph lands in the profile, no section holds content it would drop (a table is kept as text, one line per row, and a footnote as a note), and the counts match.
- **Not included:** the definitions (164.304), the compliance dates (164.318), Appendix A, the Breach Notification Rule (Subpart D) and the Privacy Rule. The eCFR is not the official legal edition; check it for a later amendment, since HHS proposed changes to the Rule in January 2025.

### CUI Program (32 CFR Part 2002)

**32 CFR Part 2002, Controlled Unclassified Information** is ISOO's rule for the executive branch CUI Program. Kind: **Law or regulation**. It is converted from the eCFR's XML by `scripts/convert-ecfr.mjs`, as the HIPAA Security Rule is.
- **Contents:** Subparts A (General Information), B (Key Elements of the CUI Program) and C (CUI Program Management) as headings, then each section, under its CFR citation: 244 requirements. A table in a section is kept as text, one line per row.
- **Checks:** as for the HIPAA Security Rule, with the row and requirement counts set for this part.
- **Not included:** the definitions (2002.4) and the CUI Registry, which NARA keeps separately. RAMP already checks the rule's Moderate confidentiality floor (2002.14) at registration; this profile adds the rule's text, not a new check.

### NISPOM (32 CFR Part 117)

**32 CFR Part 117, National Industrial Security Program Operating Manual** is DoD's rule for cleared contractors protecting classified information. Kind: **Law or regulation**. It is converted from the eCFR's XML by `scripts/convert-ecfr.mjs`, as the HIPAA Security Rule is.
- **Contents:** each section from 117.1 to 117.24, under its CFR citation: 1,101 requirements, including 117.18 (Information system security) and the reporting requirements of 117.8. A table (for example Table 1 to paragraph 117.9(g)(4)) is kept as text, one line per row, under the paragraph it follows.
- **Checks:** as for the HIPAA Security Rule, with the row and requirement counts set for this part.
- **Not included:** the acronyms and definitions (117.3). The DAAPM and other CSA guidance are separate entries.

### DFARS 252.204-7012

**DFARS 252.204-7012, Safeguarding Covered Defense Information and Cyber Incident Reporting** (clause dated May 2024) is the DoD contract clause for covered defense information. Kind: **Law or regulation**. It is converted from the eCFR's XML by `scripts/convert-ecfr.mjs`, which reads the clause the section quotes in full.
- **Contents:** the clause's paragraphs (a) Definitions to (m) Subcontracts under their citations (252.204-7012(c)(1)(ii) …): 30 requirements. The definitions stay as the text of paragraph (a).
- **Checks:** as for the HIPAA Security Rule, with the row and requirement counts set for this clause.
- **Not included:** the related clauses (252.204-7019, -7020 and -7021, the CMMC clause). Paragraph (b)(2) requires NIST SP 800-171, which RAMP has built in. Which clause date applies is set by the contract.

### FTC Safeguards Rule (GLBA, 16 CFR Part 314)

**16 CFR Part 314, Standards for Safeguarding Customer Information** is the FTC's rule under the Gramm-Leach-Bliley Act. It is bundled under the GLBA Safeguards entry as edition "FTC May 2024", because each financial regulator has its own rule and the FTC's is the one in the eCFR as a standalone part. Kind: **Law or regulation**. It is converted from the eCFR's XML by `scripts/convert-ecfr.mjs`, as the HIPAA Security Rule is.
- **Contents:** sections 314.1 and 314.3 to 314.6 under their CFR citations: 52 requirements, including the elements of an information security program in 314.4 (a) to (j).
- **Checks:** as for the HIPAA Security Rule, with the row and requirement counts set for this part.
- **Not included:** the definitions (314.2), the Act itself, and other regulators' rules (such as the Interagency Guidelines for banks).

### Section 508 (36 CFR Part 1194)

The **Revised 508 Standards** (Appendices A and C to 36 CFR Part 1194) are the U.S. Access Board's accessibility requirements for federal information and communication technology. Kind: **Law or regulation**. They are converted from the eCFR's XML by `scripts/convert-section-508.mjs`, because the Standards number their provisions E205.4, 502.3.1 and so on rather than as CFR paragraphs.
- **Contents:** 508 Chapters 1 and 2 (application and scoping) and Chapters 3 to 7 (functional performance criteria, hardware, software, support documentation, referenced standards). Each chapter and section is a heading, each numbered provision is a requirement under the provision it extends: 143 requirements. A provision's exceptions stay in its text, and a table is kept as text.
- **Checks:** the converter stops unless every provision's parent exists and its number continues the one before it, every letter and digit used lands in the profile, and the counts match.
- **Not included:** the definitions (E103), the Section 255 guidelines (Appendix B), the original 2000 standards (Appendix D), and WCAG 2.0, which E205.4 and E207.2 incorporate by reference (W3C's text).

### IRS Publication 1075

**IRS Publication 1075 (Rev. 11-2021), Tax Information Security Guidelines for Federal, State and Local Agencies** sets the safeguards for agencies that receive federal tax information (FTI). Kind: **Agency policy**. Section 4.0 is converted from the IRS's PDF by `scripts/convert-irs-pub1075.mjs`.
- **Contents:** the 20 control families (4.1 Access Control … 4.20 Supply Chain Risk Management) as headings, 186 controls as requirements (AC-2 …) and 190 control enhancements under their controls with the publication's own designation (AC-2 CE-1 …): 376 requirements. A paragraph marked "(IRS-Defined)" stays in its control's text, as does Supplemental Guidance after the item it explains.
- **Checks:** the converter stops unless there are 20 families in order, each family's controls are in order, every control and enhancement has a title, every non-blank line of Section 4 is read, and the counts match.
- **Not included:** Sections 1 to 3 (the safeguarding program, record keeping, reporting and the like) and the exhibits. The identifiers follow SP 800-53's, but this profile adds no crosswalk of its own.

### EU GDPR (Regulation (EU) 2016/679)

The **General Data Protection Regulation** is converted from the Publications Office's XHTML of the Official Journal text by `scripts/convert-eurlex.mjs`. Kind: **Law or regulation**. EU legislation may be reused provided the source is acknowledged; NOTICE does so.
- **Contents:** the chapters and their sections as headings, then each article. An article with numbered paragraphs is a heading over them (Article 32 over Article 32(1) …); one without is a requirement itself: 388 requirements. A paragraph's points ((a), (i)) stay in its text, one per line.
- **Checks:** the converter stops unless articles run 1 to 99 without a gap, each paragraph's number matches the document's own paragraph id, every letter and digit of every article lands in the profile, and the counts match.
- **Not included:** the recitals, the definitions (Article 4), footnotes and the corrigenda published since 2016. Only the Official Journal text is authentic.

### EU NIS2 Directive (Directive (EU) 2022/2555)

The **NIS2 Directive** is converted from the Publications Office's XHTML by `scripts/convert-eurlex.mjs`, as the GDPR is. Kind: **Law or regulation**.
- **Contents:** Chapters I to IX and articles 1 to 46, with numbered paragraphs as requirements: 198 requirements, including the cybersecurity risk-management measures of Article 21 and the reporting obligations of Article 23.
- **Checks:** as for the GDPR, with the counts set for this act.
- **Not included:** the recitals, the definitions (Article 6), the annexes listing the sectors in scope, footnotes and the implementing acts. A directive is transposed into national law, which is what binds an entity.

### EU DORA (Regulation (EU) 2022/2554)

The **Digital Operational Resilience Act** for the financial sector is converted from the Publications Office's XHTML by `scripts/convert-eurlex.mjs`, as the GDPR is. Kind: **Law or regulation**.
- **Contents:** Chapters I to IX and their sections, and articles 1 to 64, with numbered paragraphs as requirements: 266 requirements, including the ICT risk management framework (Chapter II) and ICT-related incident reporting (Chapter III).
- **Checks:** as for the GDPR, with the counts set for this act. Articles that amend other Regulations quote those Regulations' numbered paragraphs; only the article's own paragraphs are counted.
- **Not included:** the recitals, the definitions (Article 3), footnotes, and the regulatory and implementing technical standards adopted under DORA.

### 12 FAM 600 (Department of State)

**12 FAM 600, Information Security Technology** is the State Department's information security chapter of the Foreign Affairs Manual. Kind: **Agency policy**. It is converted from the FAM's subchapter pages on fam.state.gov by `scripts/convert-dos-12fam600.mjs`, which reads the FAM's paragraph styles for each heading level.
- **Contents:** subchapters 610 (roles and responsibilities), 620 (unclassified systems), 630 (classified systems), 640 (connectivity), 650 (acquisition) and 670 (facial recognition technology) as headings, then each section under its FAM citation (12 FAM 632.1-4(B) …): 169 requirements, with each section's lettered and numbered paragraphs in its text.
- **Checks:** the converter stops unless every citation sits under the one before it, citations are unique, every letter and digit of every paragraph used lands in the profile, and the counts match.
- **Not included:** 12 FAM 660 ("Unavailable" on the public site), 12 FAM 680 (unassigned), the placeholders for unassigned numbers, the transmittal lines, and the related handbooks (12 FAH-10, 12 FAH-11).

### Army Regulation 25-2

**AR 25-2, Information Management: Army Cybersecurity** (4 April 2019, with the administrative revision of 16 February 2023) is the Army's cybersecurity regulation. Kind: **Agency policy**. It is converted from the Army Publishing Directorate's PDF by `scripts/convert-army-ar25-2.mjs`, which reads the PDF's tags so the two columns don't interleave.
- **Contents:** Chapters 1 to 6 as headings, then each numbered paragraph (2–1 …), which is a heading over its lettered subparagraphs (2–1a …) or a requirement with none: 345 requirements. A subparagraph's (1), (a) … stay in its text, one per line.
- **Checks:** the converter stops unless chapters and paragraphs run in order, each paragraph's lettered subparagraphs run a, b, c …, every paragraph of Chapters 1 to 6 lands in the profile, and the counts match. A word split at a line end is rejoined the way the regulation writes it elsewhere.
- **Not included:** the appendixes, the glossary, the figures and the DA pamphlets in the 25-2 series.

### VA Enterprise Directive 6500

**VA Enterprise Directive 6500, VA Cybersecurity Program** (effective 22 September 2026) is the VA's cybersecurity program directive, reorganized around the six CSF 2.0 Functions. Kind: **Agency policy**. The VA publishes it as a web page on its Enterprise Policy Hub, not as a PDF; `scripts/convert-va-6500.mjs` reads the page's numbered lists.
- **Contents:** Section B (Policy), with the Govern to Recover Functions (B.5 to B.10) as headings over their outcome categories (B.5.a Organizational Context …), and Section C (Responsibilities), one heading per role over its duties: 340 requirements, numbered as the page numbers them (B.5.a.i, C.4.aa). A fourth-level list (A., B. …) stays in its item's text, one per line.
- **Checks:** the converter stops unless every letter and digit of Sections B and C lands in the profile, IDs are unique and the counts match.
- **Not included:** Section A (Purpose), the references and definitions, and VA Handbook 6500 and the rest of the 6500 series. This edition replaces the February 2021 Directive 6500 and Directive 6517.

### NASA NPR 2810.1F

**NPR 2810.1F, Security of Information and Information Systems** (effective 3 January 2022, with Change 1 of 4 September 2024) is NASA's procedural requirements for information security, organized by the CSF Functions. Kind: **Agency policy**. It is converted from the NODIS Library PDF by `scripts/convert-nasa-npr2810.mjs`, which reads the text by line (the PDF has no tags).
- **Contents:** Chapters 1 to 6 as headings, then sections (2.1 Asset Management …) and subsections (2.1.2 …) as headings over the numbered paragraphs (2.1.2.1 …), which are the requirements: 178 in all. A paragraph's lettered lists stay in its text, one per line. Subsection 3.4.9, whose text isn't numbered, is a requirement of its own.
- **Checks:** the converter stops unless every number follows the one before it, every letter and digit of Chapters 1 to 6 lands in the profile, and the counts match.
- **Not included:** the preface, the appendixes and the ITS handbooks. The NPR expires on 3 January 2027.

### CMS IS2P2

**The CMS Information Systems Security and Privacy Policy (IS2P2)** is CMS's security and privacy policy, published as a web page (last reviewed 2 July 2026). Kind: **Agency policy**. `scripts/convert-cms-is2p2.mjs` reads the page.
- **Contents:** one heading per policy area: the CMS policies (CMS-EMP, CMS-RMF, CMS-SDLC, CMS-CLD, CMS-EMAIL), High Value Assets (CMS-HVA), Federal Taxpayer Information (CMS-FTI) and the 20 control families (AC … SR). Under each are the policy statements under CMS's own IDs (AC-1, AC-1.1 …): 264 requirements. A statement with statements under it is a heading over them. Text without an ID stays with a statement: a lead-in ending in a colon with the statement the following IDs sit under, other paragraphs and list items with the statement before them.
- **Checks:** the converter stops unless each ID follows the one before it, every letter and digit of the areas lands in the profile once and the counts match. The page numbers two PT statements twice (PT-1-1-5, PT-1-2); the second of each stays in the text of the first.
- **Not included:** the roles and responsibilities, the program summary and the areas with no statements. The control requirements themselves are the CMS ARS, built in as baselines. The page has no approval date, so the profile has no effective date.

### Executive Order 14028

**Executive Order 14028, Improving the Nation's Cybersecurity** (12 May 2021, 86 FR 26633) is bundled as issued. Kind: **Law or regulation**. It is converted from the Federal Register issue XML on govinfo by `scripts/convert-eo14028.mjs`.
- **Contents:** Sections 1 to 9 and 11 as headings, with their paragraphs as the order numbers them (Sec. 3(b)(i), Sec. 4(e)(i)(A)): 132 requirements. Section 1 (Policy) has no numbered paragraphs, so it is a requirement itself. The Federal Register marks each paragraph's level by indent, which is how the converter tells (i) the letter from (i) the numeral.
- **Checks:** the converter stops unless each level's designators run in order, every letter and digit of the order lands in the profile and the counts match.
- **Not included:** Section 10 (Definitions). Later orders (EO 14144, as amended by EO 14306) build on it, and several OMB memoranda that implemented it have been rescinded; the caveat says so.

### OMB M-22-09

**OMB Memorandum M-22-09, Moving the U.S. Government Toward Zero Trust Cybersecurity Principles** (26 January 2022) is the Federal zero trust strategy. Kind: **Agency policy**. It is converted from OMB's PDF by `scripts/convert-omb-m22-09.mjs`, which reads the PDF's tags so footnotes and footnote marks stay out of the text.
- **Contents:** Section III as a heading whose text is its introduction and the five strategic goals. Under it, one heading per pillar (III.A Identity … III.E Data), whose text is the pillar's Vision, over its numbered Actions (III.A Action 1 …) and its numbered discussion subsections (III.A.1 Enterprise-wide identity systems …), then III.F OMB Policy Alignment over its four subsections: 43 requirements.
- **Checks:** the converter stops unless the pillars run A to F, each list's numbers run in order, every letter of Section III's body lands in the profile in order, and the counts match.
- **Not included:** Sections I and II, the footnotes, and the appendixes (references, and the task matrix that restates the actions with deadlines). The FY 2024 deadlines have passed; the caveat says so.

### OMB Circular A-130

**OMB Circular No. A-130, Managing Information as a Strategic Resource** (28 July 2016) is the government-wide policy for federal information resources; Appendix I covers information security programs and Appendix II PII. Kind: **Agency policy**. It is converted from OMB's tagged PDF by `scripts/convert-omb-a130.mjs`, which leaves out footnotes and footnote marks and rejoins paragraphs the tags or a page break split.
- **Contents:** the circular's numbered text in its own numbering, dotted (5.a.1.a.i), with Appendix I and Appendix II items prefixed (Appendix I 4.e.1): 372 requirements. An item with items under it is a heading; one with none is a requirement. An item that opens with a short title (1) Strategic Planning) takes it as its title.
- **Checks:** the converter stops unless each level's numbers run in order, every letter and digit of the body lands in the profile, and the counts match. Where "i." could be the next letter or a first numeral, the one set at the indent of the items it would follow wins.
- **Not included:** Section 10 (Definitions), Appendix I's References and the footnotes.

### HUD Handbook 2400.25

**HUD Handbook 2400.25 Rev. 5.0, HUD IT Security Policy** (5 August 2020) is HUD's IT security policy. Kind: **Agency policy**. It is converted from HUD's PDF by `scripts/convert-hud-2400-25.mjs`, which reads the text by line.
- **Contents:** Section 6 (Policy): one heading per control family, under the handbook's own heading (Access Control Family …), whose text is the family's overview and lead-in, over its numbered policy statements (Access Control Family 1) …): 100 requirements in 20 families.
- **Checks:** the converter stops unless each family's statements run 1), 2) …, every letter and digit of Section 6 lands in the profile and the counts match. The handbook prints 4) twice under System and Services Acquisition; the second stays in the text of the first.
- **Not included:** Sections 1 to 5 and 7 to 10, and the HUD Security and Privacy Control Catalog with the detailed statements. Rev. 5.0 is written against SP 800-53 Rev. 4.

### GSA Order CIO 2100.1

**GSA Order CIO 2100.1R, GSA IT Security Policy** (16 June 2026) is GSA's IT security policy; the PDF in GSA's directives library also holds the **GSA Cybersecurity Handbook** for the Order. Kind: **Agency policy**. It is converted from that PDF by `scripts/convert-gsa-2100-1.mjs`, which reads the text by line.
- **Contents:** the Order's Sections 1 to 3 (general policy, roles, and the Govern policy) and the handbook's Sections 4 to 9 (detailed roles, then the Identify, Protect, Detect, Respond and Recover policies), with the handbook's numbers prefixed `Handbook`. Numbered items (1.5.a, Handbook 5.1.g.(4).(a)) sit under the item above them; an item with none under it is a requirement: 595 requirements.
- **Checks:** the converter stops unless each level's numbers run in order, every letter and digit of those sections lands in the profile and the counts match. Handbook 5.2.h and 5.2.i have the same text in the PDF; both are kept.
- **Not included:** the Order's 1.6 Definitions, the handbook's Sections 1 to 3, appendices, and the CIO-IT Security procedural guides.

### EPA CIO 2150.6

**EPA IT/IM Directive CIO 2150.6, Information Security Policy** (1 February 2024) is EPA's information security policy. Kind: **Agency policy**. It is converted from EPA's PDF by `scripts/convert-epa-2150-6.mjs`, which reads the text by line.
- **Contents:** one requirement per numbered section (1 PURPOSE to 11 CONTACTS), titled as printed, with its paragraphs and bullets; Section 5 (Policy) lists the elements of EPA's information security program: 10 requirements.
- **Checks:** the converter stops unless the sections run 1 to 11, every letter and digit of them (apart from Section 8) lands in the profile and the counts match.
- **Not included:** Section 8 (Definitions), Appendix A (acronyms), and the CIO 2150-P procedures that hold the detailed requirements.

### DOI 375 DM 19

**Departmental Manual 375 DM 19, Information Security Program** (21 March 2012, release #3941) is the Department of the Interior's information security policy chapter. Kind: **Agency policy**. It is converted from DOI's PDF by `scripts/convert-doi-375-dm-19.mjs`, which reads the text by line.
- **Contents:** paragraphs 19.1 to 19.8, numbered in the manual's style (19.5, 19.5 A, 19.5 A(2), 19.5 A(2)(a)); a run-in heading (19.1 Purpose., A. Chief Information Officer (CIO).) becomes the title. A paragraph with paragraphs under it is a heading over them; one with none is a requirement: 30 requirements.
- **Checks:** the converter stops unless each level's numbers run in order, every letter and digit of 19.1 to 19.8 lands in the profile and the counts match.
- **Not included:** Appendix A (authorities) and Appendix B (the SP 800-53 family table). The 2012 chapter cites FISMA 2002.

### NRC MD 12.5

**NRC Management Directive 12.5, NRC Cybersecurity Program** (1 October 2020, DT-20-11) is the Nuclear Regulatory Commission's cybersecurity policy, with **Directive Handbook 12.5** in the same PDF. Kind: **Agency policy**. It is converted from that PDF (ADAMS ML25034A245) by `scripts/convert-nrc-md-12-5.mjs`, which reads the text by line.
- **Contents:** the directive's Sections I to IX and the handbook's Sections I to XI, with the handbook's numbers prefixed `DH`, numbered I. → A. → 1. → (a) → (i) as in the PDF (III.A.1, DH I.A.1(c)(i)). A lettered or numbered heading (A. Executive Director for Operations (EDO), 1. Definitions) becomes the title. An item with items under it is a heading over them; one with none is a requirement: 658 requirements.
- **Checks:** the converter stops unless each level's markers run in order, every letter and digit of those sections lands in the profile and the counts match.
- **Not included:** the directive's References and the handbook's abbreviations. nrc.gov refuses downloads from the build environment, so the PDF was supplied by the user.

### DOJ Order 0904

**DOJ Order 0904, Cybersecurity Program** (17 November 2023) is the Justice Department's cybersecurity policy. Kind: **Agency policy**. justice.gov publishes it only as a scan whose OCR text has errors, so it is converted from a copy with corrected OCR text, supplied by the user, by `scripts/convert-doj-0904.mjs`, which reads the text by line.
- **Contents:** Sections I (Policy), II (Information System Security and Privacy Requirements, including the 20 control families) and III (Roles and Responsibilities), numbered I. → A. → 1. → i. as in the Order (II.A.1.i); lettered and numbered headings become titles. An item with items under it is a heading over them; one with none is a requirement: 205 requirements.
- **Checks:** the converter stops unless each level's markers run in order, every letter and digit of the three sections (less footnotes) lands in the profile and the counts match. It fixes only the word spacing of ten listed places where the OCR layer runs words together or splits them.
- **Not included:** definitions, acronyms, Appendix A and footnotes. Under II.A.1 the Order starts a second i. to iii. list (internal, remote and public access); it stays in II.A.1's text rather than taking IDs the Order doesn't print.

### NSA CSfC Mobile Access Capability Package

**NSA Commercial Solutions for Classified (CSfC) Mobile Access Capability Package 2.8.0** (27 March 2026) sets NSA's requirements for mobile access to classified networks through layered commercial products. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from a text extract of NSA's PDF, supplied by the user, by `scripts/convert-csfc-ma-cp.mjs`.
- **Contents:** the requirement tables of Sections 11 to 15 (Tables 11, 12 and 21 to 42): one heading per requirement digraph (PS, SR, CR …, as in Table 10), titled as its table, over its requirements, IDs as printed (MA-PS-1). Each requirement's text is its description, then its Capabilities, Threshold/Objective and Alternative cells, one per line under the column heading: 415 requirements, withdrawn and relocated ones included as printed.
- **Checks:** the converter stops unless each digraph's numbers run without a gap, every letter and digit of the requirement rows lands in the profile and the counts match.
- **Not included:** the other capability packages, the CSfC annexes the requirements point to, the algorithm tables (13 to 20), the prose and Appendix E (Tactical Implementation Overlay).

### NSA CSfC Data-at-Rest Capability Package

**NSA Commercial Solutions for Classified (CSfC) Data-at-Rest Capability Package 5.1.0** (25 March 2026) sets NSA's requirements for protecting classified data at rest with two layers of commercial encryption. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (shared by the CSfC PDFs; it reads the table columns from the words' positions with `scripts/pdf-words.mjs`).
- **Contents:** the requirement tables (Tables 6 to 22): one heading per requirement digraph (PS, SR, CR …), titled as in Table 5, over its requirements, IDs as printed (DAR-PS-1). Each requirement's text is its description, with one line per bullet, then its Solution Designs, Use Case, Threshold/Objective and Alternative cells, one per line under the column heading: 165 requirements.
- **Checks:** the converter stops unless the first page names this edition, each digraph's numbers run without a gap, the digraph titles are Table 5's and the counts match.
- **Not included:** the CSfC annexes and the DAR CP Testing Annex the requirements point to, the prose, the algorithm tables and the appendices.

### NSA CSfC Key Management Requirements Annex

**NSA CSfC Key Management Requirements Annex 3.0.0** (27 March 2026) sets the PKI and certificate management requirements (issuance, rekey, revocation, personnel) that the CSfC capability packages point to. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (km-annex).
- **Contents:** the requirement tables (Tables 2, 3 and 6 to 14): one heading per ID prefix (KM-PS, KM, KM-CI …), titled as its table, since the annex has no list of digraphs, over its requirements, IDs as printed (KM-PS-1; KM-1 in Table 3; the packages' own MA-KM, WLAN-KM, MSC-KM and EG-KM requirements in Tables 9 to 12). Each requirement's text is its description, with one line per bullet, then its Threshold/Objective, Alternative and CA Type cells, one per line under the column heading: 117 requirements, withdrawn and replaced ones included as printed.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose, the CA deployment options table (1), the CNSA algorithm tables (4 and 5), and the packages and annexes the requirements point to.

### NSA CSfC Symmetric Key Management Requirements Annex

**NSA CSfC Symmetric Key Management Requirements Annex 3.0.0** (27 March 2026) sets NSA's requirements for generating, distributing, using, rekeying and recovering pre-shared keys (PSKs) in CSfC solutions. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (skm-annex).
- **Contents:** the requirement tables (Tables 2 to 9): one heading per ID prefix (PSK-GD, PSK-U …), titled as its table, since the annex has no list of digraphs, over its requirements, IDs as printed (PSK-GD-1). Each requirement's text is its General Requirement, then its Additional Implementation Requirements and Threshold/Objective cells, one per line under the column heading: 51 requirements. The four footnote marks (three in PSK-GD-1, one in PSK-GD-5) are left out with their footnotes.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose, Table 1 (applicability of PSKs to the capability packages), the appendices (the KGS approval checklist and the sample Key Management Plan) and the footnotes.

### NSA CSfC Continuous Monitoring Annex

**NSA CSfC Continuous Monitoring Annex 2.0.0** (22 September 2026) sets NSA's requirements for monitoring CSfC solutions: monitoring points, logging, SIEM/SOAR and consolidated monitoring. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (cm-annex).
- **Contents:** the requirement tables (Tables 5 to 22): one heading per requirement digraph (MP, MP1 … CD), titled as in Table 3, over its requirements, IDs as printed (CM-MP1-1; IDs printed over three lines, CM- / MP- / 1, are joined). Each requirement's text is its description, then its Capability Package, Threshold/Objective and Alternative cells, one per line under the column heading: 253 requirements, withdrawn ones included as printed.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose, Table 4 (required monitoring point deployments), and Appendix A's Table 23 (the Tactical Implementation overlay, which restates requirements with other values).

### NSA CSfC WIDS/WIPS Annex

**NSA CSfC WIDS/WIPS Annex 2.0.0** (5 March 2024) sets NSA's requirements for wireless intrusion detection and prevention around CSfC solutions that use a WLAN Access System. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (wids-annex).
- **Contents:** the requirement tables (Tables 5 to 13): one heading per requirement digraph (GR, WL … TR), titled as in Table 4, over its requirements, IDs as printed (WIDS-GR-1). Table 4 lists the cellular requirements as GP, but Table 8 and its IDs use CL, so CL is titled as Table 8. Table 7 prints two withdrawn rows as WIDS-EU-7 and WIDS-EU-8, between WIDS-ED-6 and WIDS-ED-9; they keep their printed IDs, under ED. Each requirement's text is its description, then its Threshold/Objective and Alternative cells, one per line under the column heading: 111 requirements, withdrawn ones included as printed.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose, Tables 1 to 3 (802.11 and Bluetooth reference tables) and Appendix A (guidance for WIDS/WIPS outside CSfC solutions).

### NSA CSfC Multi-Site Connectivity Capability Package

**NSA CSfC Multi-Site Connectivity Capability Package 1.3.0** (27 March 2026) sets NSA's requirements for connecting classified sites across untrusted networks with two layers of IPsec or MACsec encryption. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (msc-cp).
- **Contents:** the requirement tables (Tables 4 to 21): one heading per requirement digraph (PS, SR, VG …), titled as in Table 3, over its requirements, IDs as printed (MSC-PS-1). Each requirement's text is its description, then its Threshold/Objective and Alternative cells, one per line under the column heading: 214 requirements, those relocated to the annexes included as printed. One footnote mark (MSC-SR-14) is left out with its footnote.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose, the algorithm tables, the appendices, and the annexes the relocated requirements point to.

### NSA CSfC Enterprise Gray Implementation Requirements Annex

**NSA CSfC Enterprise Gray Implementation Requirements Annex 1.2.0** (27 March 2026) sets NSA's requirements for running the gray network between a CSfC solution's two encryption layers as an enterprise service shared by several solutions. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from NSA's PDF, supplied by the user, by `scripts/convert-csfc.mjs` (eg-annex).
- **Contents:** the requirement tables (Tables 8 to 13): one heading per requirement digraph (FW, DR, AR, PS, TR), titled as in Table 3, over its requirements, IDs as printed (EG-FW-1). The digraphs' requirements are spread over several tables, so each heading lists them by number. The annex prints EG-AR-25 and EG-AR-26 twice, in Table 8 and in Table 11, with different requirements; by the user's choice each of those IDs holds both requirements, labeled (Table 8) and (Table 11), rather than new IDs being made up. Each requirement's text is its description, then its Threshold/Objective, Alternative and Capability Package cells, one per line under the column heading: 73 requirements from 75 printed rows, relocated ones included as printed.
- **Checks:** the converter stops unless the first page names this edition, each heading's numbers run without a gap, the headings' titles are the document's, the coded columns hold codes and the counts match.
- **Not included:** the prose and the algorithm tables (1 and 4 to 7).

### NSA CSfC Campus WLAN Capability Package

**NSA CSfC Campus WLAN Capability Package 3.2.0** (27 March 2026) sets NSA's requirements for CSfC campus wireless LAN solutions. Kind: **Agency policy**. nsa.gov refuses downloads from the build environment, so it is converted from a plain-text extract of NSA's PDF, supplied by the user, by `scripts/convert-csfc-wlan-cp.mjs`.
- **Contents:** the requirement tables of Sections 11 to 15 (Tables 7, 8, 10 to 14 and 19 to 35): one heading per requirement digraph (PS, SR … TR), titled as its table, over its requirements, IDs as printed (WLAN-PS-1). GD runs over two tables, as Table 6 lists: Table 32 (Use and Handling of Solutions, WLAN-GD-1 to 31) and Table 34 (Role-Based Personnel, WLAN-GD-32 on); its heading takes Table 32's title. Each requirement's text is its description, then its Threshold/Objective and Alternative cells, one per line under the column heading: 332 requirements, withdrawn and relocated ones included as printed.
- **Checks:** the converter stops unless the extract starts with this edition's title page, each table's IDs run without a gap, every letter and digit of the requirement rows lands in the profile and the counts match.
- **Not included:** the prose, the algorithm tables (9, 15 to 18) and Table 36 (Tactical Implementation Overlay, which restates requirements with other values).

### FBI CJIS Security Policy

**FBI CJIS Security Policy 6.1**, from the **Requirements Companion Document to the FBI CJIS Security Policy Version 6.1** (06/25/2026), the FBI CJIS ISO's table of every shall statement of CJISSECPOL 6.1 with its audit date, priority and cloud responsibility. Kind: **Agency policy**. le.fbi.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-cjis.mjs`, which reads the table's ruling lines (pdftocairo -svg) and words' positions (pdftotext -bbox), since the cells are centered in rows of different heights.
- **Contents:** one heading per section band of the table (Sections 1 - 4, Section 5-1, the control families AC to SR, Section 5-20), keyed by its family digraph or its printed numbers (1-4, 5-1, 5-20); one requirement per Ver 6.1 Location (3.2.2(1), AC-2, AC-17(1), 5.20.7.2.1), IDs as printed, titled by its Title cell. Its text is its shall statements, a row each, in order; the rows' Audit / Sanction Date, Priority, IaaS, PaaS and SaaS cells follow as labeled lines after each run of rows that share them. A Ver 6.0 Location that differs (SA-15(3), formerly SA-15(1)) is given as a line: 327 requirements.
- **Checks:** the converter stops unless the first page names version 6.1 of 06/25/2026, every page's column rules are where the table's columns are, every word of the table lands in a cell, no location comes twice, the pages where a location runs on without its ID printed are the known ones, and the counts match. On page 4 the document prints part of 3.2.2(3) item 3 over items a. and b.; those words are given back to item 3 by their baselines.
- **Not included:** the rest of the Security Policy (definitions, discussion, appendices), the Companion Document's introduction and summary of changes, and the 5.9.1 edition.

### CISA TIC 3.0 Security Capabilities Catalog

**CISA TIC 3.0 Security Capabilities Catalog 3.3** (September 2026, TLP:CLEAR), Volume 3 of the TIC 3.0 core guidance, lists the security capabilities agencies apply to network traffic under Trusted Internet Connections 3.0. Kind: **Guidance**. cisa.gov refuses downloads from the build environment, so it is converted from CISA's PDF, supplied by the user, by `scripts/convert-tic-scc.mjs`.
- **Contents:** the capability tables of Section 4 (Tables 3 to 15): one heading per table (Universal Security Capabilities, then the PEP tables: Files, Email, Web … Identity), keyed by its capabilities' shared ID prefix (3.UNI, 3.PEP.FI …), over its capabilities, IDs as printed (3.UNI.BRECO), titled by the Capability column. Each capability's text is its description, then its NIST CSF Mapping cell (CSF 2.0 categories, as CISA maps them) on a line under that heading: 116 capabilities. Five Universal capabilities are printed 3.UNL.* rather than 3.UNI.*; they keep the printed IDs (the user's decision), and two IDs printed with a stray space ("3 UNL.SCRMA", "3.PE P.EM.EDRPR") are given without it.
- **Checks:** the converter stops unless the first page names Version 3.3 of September 2026, every ID has its table's prefix and comes once, every NIST CSF Mapping cell is a list of CSF category codes, no word crosses a column edge, and the counts match.
- **Not included:** Table 2 (the five security objectives, which have no IDs), the prose, footnotes and Appendix A (glossary), and the other TIC 3.0 documents (Program Guidebook, Reference Architecture, Use Case and Overlay Handbooks, use cases).

### DoD Cloud Computing SRG

**DoD Cloud Computing SRG: Cloud Service Provider (CSP) SRG V1R7** (30 June 2026) sets DISA's security requirements for cloud service offerings used by DoD, by information impact level (IL2, IL4, IL5, IL6). Kind: **Agency policy**. dl.dod.cyber.mil refuses downloads from the build environment, so it is converted from the PDF in DISA's Cloud Computing SRG package, supplied by the user, by `scripts/convert-dod-cc-srg.mjs`.
- **Contents:** Sections 1 to 6 by their printed numbers (5.2.1, 5.2.1.1): a section with sections under it is a heading, one with none a requirement, each holding its own text, a line per paragraph and per bullet; a paragraph cut by a page break is joined again. The bodies of Tables 1-1, 3-1, 4-1, 4-2 and 5-1 to 5-4 are left out (pdftotext can't keep their multi-line cells apart), their captions kept as lines. Then Appendix D's Table D-1 (FedRAMP+ Additions/Adjustments to Parameter Values) under heading D-1: one requirement per control, IDs as printed (AC-7, SC-18 (2)), text its Parameter Values cell, then `Impact Level:` and its cell: 148 requirements in all.
- **Checks:** the converter stops unless the first page names V1R7 of 30 June 2026, section numbers run in order, every letter and digit of Sections 1 to 6 (but the table bodies) lands in the profile, each Table D-1 row keeps its letters and digits and has an Impact Level, the tables left out are the expected ones, and the counts match.
- **Not included:** the front matter, Appendices A to C (references, glossary, roles and responsibilities), the table bodies named above, and the package's Mission Owner NET and OS SRGs (XCCDF benchmarks, imported as STIG checklists instead).

### DoDI 8582.01

**DoDI 8582.01: Security of Non-DoD Information Systems Processing Unclassified Nonpublic DoD Information** (effective 9 December 2019) sets DoD policy for safeguarding nonpublic DoD information, including CUI, on contractor and other non-DoD systems: the basic safeguarding requirements, NIST SP 800-171 for CUI, and cyber incident reporting. Kind: **Agency policy**. esd.whs.mil refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-dod-issuance.mjs` (written for DoD issuances in the current SECTION format).
- **Contents:** Sections 1 to 3 as headings (1, 2, 3), each paragraph with items under it a heading titled as the table of contents titles it (2.1 DoD Chief Information Officer (CIO)), and its items requirements, with the IDs the issuance's own cross-references use (2.1.a, 3.3.a.(1)); an item whose first paragraph is only a title (3.3.a Cyber Incident Reporting Requirement) with items under it is a heading. A requirement's own sub-items stay in its text, one per line, with their markers. Table 1 (Basic Safeguarding Requirements) goes in the text of 3.2.c, the item it follows, after its caption, one row per line with each cell labeled by its column heading as printed: 33 requirements in all.
- **Checks:** the converter stops unless the cover names DoDI 8582.01 effective 9 December 2019, every page has the running header and footer (left out), each list runs in order, every paragraph in the table of contents is found in order with the same title, the table's words fall within its ruled cells, and the counts match.
- **Not included:** the cover page, table of contents, glossary and references.

### DoDI 5200.48

**DoDI 5200.48: Controlled Unclassified Information (CUI)** (effective 6 March 2020) is DoD's CUI program: responsibilities, marking, safeguarding, dissemination, decontrolling and destruction, and what applies to DoD contractors. Kind: **Agency policy**. esd.whs.mil refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-dod-issuance.mjs` (see DoDI 8582.01 above for how it reads an issuance).
- **Contents:** Sections 1 to 5 as headings, each paragraph with items under it a heading titled from the table of contents (2.1 USD(I&S)), its items requirements with the issuance's own IDs (2.1.a, 3.4.c), sub-items in their parent's text. Tables 1 (DoD CUI Registry Category Examples) and 2 (Dissemination Control and Distribution Statement Markings) and Figures 1 to 3 (the CUI warning box, the CUI designation indicator, the notice and consent banner) go in the text of the item each follows: 148 requirements in all.
- **Checks:** as for DoDI 8582.01, and the counts of tables and figures.
- **Not included:** the cover page, table of contents, glossary and references.

### DoD 8140 series

**DoDD 8140.01: Cyberspace Workforce Management** (effective 5 October 2020) and **DoDM 8140.03: Cyberspace Workforce Qualification and Management Program** (effective 15 February 2023) set DoD policy for the cyberspace workforce and the qualification requirements by DCWF work role and proficiency level that replace DoD 8570.01-M. Kind: **Agency policy**. esd.whs.mil refuses downloads from the build environment, so they are converted from the PDFs, supplied by the user, by `scripts/convert-dod-issuance.mjs` (see DoDI 8582.01 above for how it reads an issuance).
- **Contents:** one heading per issuance (8140.01, 8140.03), then its sections, paragraphs and items as for DoDI 8582.01, each ID prefixed with the issuance's number (8140.01 2.1.a, 8140.03 3.2.b.(1).(a).1); the manual's deeper items (1., then a.) follow the same rules: 68 requirements from the directive and 120 from the manual, 188 in all.
- **Checks:** as for DoDI 8582.01, for each issuance.
- **Not included:** cover pages, tables of contents, glossaries and references; DoDM 8140.03 Figure 1 (a picture) but its caption; DoDI 8140.02, which isn't bundled.

### DoDI 8500.01

**DoDI 8500.01: Cybersecurity** (14 March 2014, incorporating Change 1 of 7 October 2019) establishes the DoD cybersecurity program: policy, responsibilities, and procedures for risk management, operational resilience, cyberspace defense, identity assurance, IT, the cybersecurity workforce and mission partners. Kind: **Agency policy**. esd.whs.mil refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-dodi-8500-01.mjs` (it is in the older issuance format, paragraphs then enclosures).
- **Contents:** the instruction's paragraphs 1 to 8 (3.a.(1)), then Enclosure 2, Responsibilities (E2.1.a) and Enclosure 3, Procedures (E3.2.a.(1)), the enclosure's number before the printed paragraph number. A numbered paragraph with items under it is a heading titled as printed; its items are requirements, with their own sub-items in their text, one per line with their markers. An item that is only a title over items, or a titled item whose items are all titled (E3.9.a IT over (1) Information Systems …), is a heading too. Figures 1 and 2 (diagrams) are kept as their captions in the text of the item each follows: 302 requirements in all.
- **Checks:** the converter stops unless the cover names DoDI 8500.01 with Change 1 of 7 October 2019, every page has its running header and footer (left out), each list runs in order, the top-level rows are 1 to 8, E2 and E3, and the counts match.
- **Not included:** the cover's subject block, the signature, the table of contents, Enclosure 1 (References), the glossary, and the diagrams' own text.

### EBSA Cybersecurity Program Best Practices

**EBSA Cybersecurity Program Best Practices** (U.S. Department of Labor, Employee Benefits Security Administration; 2024 update) are twelve best practices for recordkeepers and other service providers responsible for ERISA plans' IT systems and data, and for the plan fiduciaries who hire them. Kind: **Guidance**. A new catalog entry, `dol-ebsa-cyber` (issuer DOL), separate from the DOL Computer Security Handbook. dol.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-ebsa-cyber.mjs`.
- **Contents:** one requirement per best practice, numbered as printed (1 to 12), titled with its heading in the body, its text a line per paragraph and per bullet with the document's own markers (•, », and the numbered list under practice 1): 12 requirements.
- **Checks:** the converter stops unless the practices run 1 to 12, the introduction's summary list numbers the same twelve, every letter and digit of the practices lands in the profile, and no footer text is left in.
- **Not included:** the introduction, its summary list, and the Additional Resources list.

### MCO 5239.2B

**MCO 5239.2B: Marine Corps Cybersecurity** (05 November 2015) is the Marine Corps' cybersecurity order: the commander's intent, responsibilities of HQMC C4, the Marine Corps SISO, commands, ISSMs, ISSOs, administrators and users, prohibited activities, and the CCRI preparation process. Kind: **Agency policy**. marines.mil refuses downloads from the build environment, so it is converted from the PDF (Distribution Statement A), supplied by the user, by `scripts/convert-mco-5239-2b.mjs`.
- **Contents:** the order's paragraphs 1 to 6 (Situation, Cancellation, Mission, Execution, Administration and Logistics, Command and Signal) and Enclosure (3), Appendix A (A.1 to A.10), numbered as printed with the markers joined by dots (4.a.(3).(a).1, A.10.(1).(a)). A paragraph with items under it is a heading; so is an item that is only a title over items, or a short one ending in a colon ("(e) Commander, MARFORCYBER shall:"), titled with its sentence. Other items are requirements holding their own sub-items, one per line with their markers: 216 requirements in all.
- **Checks:** the converter stops unless the order names MCO 5239.2B of 05 NOV 2015, every page has the running header and page number (left out), each list runs in order, the top-level rows are 1 to 6 and A, and the counts match.
- **Not included:** the letterhead, references, signature and distribution lines, Enclosure (1) Definitions and Enclosure (2) Acronyms.

### SECNAVINST 5239.3C and SECNAV M-5239.3

**SECNAVINST 5239.3C: Department of the Navy Cybersecurity Policy** (2 May 2016) and **SECNAV M-5239.3: Department of the Navy Cybersecurity Manual** (22 April 2022, which lists 5239.3C as the current instruction) set the DON's cybersecurity policy, responsibilities and program guidance for the Navy and Marine Corps. Kind: **Agency policy**. secnav.navy.mil refuses downloads from the build environment, so they are converted from the PDFs, supplied by the user, by `scripts/convert-secnav-5239.mjs`.
- **Contents:** one heading per issuance. The instruction's paragraphs 1 to 8 and Enclosure (2), Responsibilities (5239.3C 5.d.(1), 5239.3C E2.1.a); the manual's Chapters 1 to 14, each paragraph titled as its table of contents titles it (M-5239.3 2.3 Department of the Navy Chief Information Officer (DON CIO)). A paragraph with items under it is a heading; so is an item that is only a title over items, or a short one ending in a colon ("1. The DON CIO shall:"). Other items are requirements holding their own sub-items, one per line with their markers: 86 requirements from the instruction and 178 from the manual, 264 in all.
- **OCR:** 5239.3C is a scan; its first page's OCR splits words ("wi th", "off icial") and reads "Naval" as "N~val". `OCR_FIXES` in the converter lists each correction, checked against the scanned page, and the converter stops unless each applies exactly once.
- **Checks:** the converter stops unless each issuance is the expected one, every page has its running header and page number (left out), each list runs in order, the manual's chapters and paragraphs match its table of contents, and the counts match.
- **Not included:** the instruction's letterhead, signature, distribution and Enclosure (1) References; the manual's cover, table of issuances, foreword, table of contents and Appendices A to C.

### DOC Enterprise Cybersecurity Policy (ECP)

The **DOC Enterprise Cybersecurity Policy (ECP)** (U.S. Department of Commerce, Office of the CIO; Version 1.1, September 2022) sets Commerce's cybersecurity program, roles and responsibilities, and the general requirements for each security and privacy control family. Kind: **Agency policy**, on the existing `doc-ecp` entry. commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-ecp.mjs`.
- **Contents:** sections 1 to 4 as numbered (1.1 to 4.2), titled from the table of contents. A section with subsections or with its own lettered list ("Bureaus must:" then i., ii., ...) is a heading holding its paragraphs; the list's items are its requirements (IDs such as `4.1.1.i`), with sub-items (a., b.) on lines of their own. Other sections are requirements. Bullets are kept as • lines: 132 requirements.
- **Checks:** the converter stops unless the sections match the table of contents in order (titles too), each list runs i., ii., ... in order, the footnote marks left out run 1 to N and match the footnotes, and no footer text is left in. One spacing fix (a comma a footnote mark kept apart from its word) is listed in the converter.
- **Not included:** the table of contents, the footnotes, and Appendixes A (authorities and mandates), B (acronyms) and C (glossary).

### ED ACSD-OCIO-004: Cybersecurity Policy

**ACSD-OCIO-004, Cybersecurity Policy** (U.S. Department of Education; approved April 12, 2019, technical revisions through January 12, 2023) is the Education Department's cybersecurity policy directive, which superseded Handbook OCIO-01. Kind: **Agency policy**, on the existing `ed-acsd-ocio-004` entry. ed.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-ed-acsd-ocio-004.mjs`.
- **Contents:** sections I to IV (Purpose, Authorization, Applicability, Policy) as one requirement each, with their own lists on lines of their own. Section V (Responsibilities) is a heading: its groups (V.A to V.E) and roles (V.C.1 Chief Information Officer, ...) are headings titled as printed, and each role's lettered responsibilities a), b), ... are its requirements (V.C.1.a). A role with no list is a requirement. Sub-items (1), (a) stay in the responsibility's text: 154 requirements.
- **Checks:** the converter stops unless the sections match the table of contents, groups, roles and responsibilities run in order, the footnote marks left out are the three listed and match the footnotes, and no page header is left in.
- **Not included:** the footnotes, Figure 1 (an image; its caption is kept) and Appendix A (authorities).

### USDA DR 3575-004: Information Technology Security Baselines and Security Control Tailoring

**USDA Departmental Regulation DR 3575-004, Information Technology Security Baselines and Security Control Tailoring** (U.S. Department of Agriculture, Office of the CIO; November 21, 2023). It expires on November 21, 2028. Kind: **Agency policy**, catalog entry `usda-dr-3575-004` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 193 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3505-003: Access Control for Information and Information Systems

**USDA Departmental Regulation DR 3505-003, Access Control for Information and Information Systems** (U.S. Department of Agriculture, Office of the CIO; August 20, 2026). It expires on August 20, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3505-003` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 26 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 215 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3505-005: Cybersecurity Incident Management

**USDA Departmental Regulation DR 3505-005, Cybersecurity Incident Management** (U.S. Department of Agriculture, Office of the CIO; November 30, 2018). It expired on November 30, 2023 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3505-005` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 197 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DM 3505-005: Cybersecurity Incident Management Procedures

**USDA Departmental Manual DM 3505-005, Cybersecurity Incident Management Procedures** (U.S. Department of Agriculture, Office of the CIO; November 30, 2018). It expired on November 30, 2023 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dm-3505-005` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 12 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 251 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3515-001: Use of Web Measurement and Customization Technologies

**USDA Departmental Regulation DR 3515-001, Use of Web Measurement and Customization Technologies** (U.S. Department of Agriculture, Office of the CIO; October 21, 2011). It prints no expiration date. Kind: **Agency policy**, catalog entry `usda-dr-3515-001` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 8 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 47 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3515-002: Privacy Policy and Compliance for Personally Identifiable Information (PII)

**USDA Departmental Regulation DR 3515-002, Privacy Policy and Compliance for Personally Identifiable Information (PII)** (U.S. Department of Agriculture, Office of the CIO; October 30, 2020). It expired on October 30, 2025 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3515-002` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 91 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3515-003: Social Security Number Collection, Use, and Display Reduction

**USDA Departmental Regulation DR 3515-003, Social Security Number Collection, Use, and Display Reduction** (U.S. Department of Agriculture, Office of the CIO; July 8, 2026). It expires on July 8, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3515-003` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 64 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3520-002: Configuration Management

**USDA Departmental Regulation DR 3520-002, Configuration Management** (U.S. Department of Agriculture, Office of the CIO; July 17, 2019). It expired on July 17, 2024 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3520-002` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 206 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3530-004: Firewall Security

**USDA Departmental Regulation DR 3530-004, Firewall Security** (U.S. Department of Agriculture, Office of the CIO; June 9, 2026). It expires on June 9, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3530-004` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 48 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3530-006: Scanning and Remediation of Configuration and Patch Vulnerabilities

**USDA Departmental Regulation DR 3530-006, Scanning and Remediation of Configuration and Patch Vulnerabilities** (U.S. Department of Agriculture, Office of the CIO; July 6, 2026). It expires on July 6, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3530-006` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 152 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3530-007: Encryption Security and Public Key Infrastructure

**USDA Departmental Regulation DR 3530-007, Encryption Security and Public Key Infrastructure** (U.S. Department of Agriculture, Office of the CIO; August 5, 2024). It expires on August 5, 2029. Kind: **Agency policy**, catalog entry `usda-dr-3530-007` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 101 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3530-008: Mainframe Security

**USDA Departmental Regulation DR 3530-008, Mainframe Security** (U.S. Department of Agriculture, Office of the CIO; May 11, 2026). It expires on May 11, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3530-008` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 54 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3540-004: Information and Communication Technology (ICT) Supply Chain Risk Management (SCRM)

**USDA Departmental Regulation DR 3540-004, Information and Communication Technology (ICT) Supply Chain Risk Management (SCRM)** (U.S. Department of Agriculture, Office of the CIO; May 30, 2023). It expires on May 30, 2028. Kind: **Agency policy**, catalog entry `usda-dr-3540-004` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 71 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3540-005: Cybersecurity Risk Management Framework

**USDA Departmental Regulation DR 3540-005, Cybersecurity Risk Management Framework** (U.S. Department of Agriculture, Office of the CIO; June 23, 2026). It expires on June 23, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3540-005` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 163 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3545-001: Information Security Awareness (ISA) Program

**USDA Departmental Regulation DR 3545-001, Information Security Awareness (ISA) Program** (U.S. Department of Agriculture, Office of the CIO; September 18, 2026). It expires on September 18, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3545-001` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 65 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3545-003: Suitability Requirements Permitting Personnel Access to Information Systems

**USDA Departmental Regulation DR 3545-003, Suitability Requirements Permitting Personnel Access to Information Systems** (U.S. Department of Agriculture, Office of the CIO; September 16, 2021). It expired on September 16, 2026 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3545-003` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 124 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3571-001: Information System Contingency and Disaster Recovery Planning

**USDA Departmental Regulation DR 3571-001, Information System Contingency and Disaster Recovery Planning** (U.S. Department of Agriculture, Office of the CIO; October 28, 2026). It expires on October 28, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3571-001` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 10 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 145 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3575-002: System and Information Integrity

**USDA Departmental Regulation DR 3575-002, System and Information Integrity** (U.S. Department of Agriculture, Office of the CIO; June 9, 2026). It expires on June 9, 2031. Kind: **Agency policy**, catalog entry `usda-dr-3575-002` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 106 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3575-003: Information Systems Log Retention Requirements

**USDA Departmental Regulation DR 3575-003, Information Systems Log Retention Requirements** (U.S. Department of Agriculture, Office of the CIO; July 7, 2022). It expires on July 7, 2027. Kind: **Agency policy**, catalog entry `usda-dr-3575-003` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 74 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3580-004: Securing Remote Access to USDA Information Systems and Client Devices

**USDA Departmental Regulation DR 3580-004, Securing Remote Access to USDA Information Systems and Client Devices** (U.S. Department of Agriculture, Office of the CIO; November 30, 2018). It expired on November 30, 2023 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3580-004` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 13 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 196 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### USDA DR 3580-005: Securing Client Devices for International Travel

**USDA Departmental Regulation DR 3580-005, Securing Client Devices for International Travel** (U.S. Department of Agriculture, Office of the CIO; November 30, 2018). It expired on November 30, 2023 by its own date; check usda.gov for a replacement or extension. Kind: **Agency policy**, catalog entry `usda-dr-3580-005` (issuer USDA; `usda-dr-3500` stays the umbrella for the series). usda.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-usda-dr.mjs`.
- **Contents:** sections 1 to 9 as numbered, titled as in the table of contents. Lettered paragraphs are requirements (5.a). Where one has numbered items, those items are the requirements (6.a(1)) and the paragraph is their heading. Deeper sub-items stay in the text, one per line: 113 requirements.
- **Checks:** the converter stops unless the cover's number, subject and dates match, the sections match the table of contents, every list runs in order, and the requirement count matches.
- **Not included:** the cover, table of contents and appendixes.

### DOT Order 1351.37: Departmental Cybersecurity Policy

**DOT Order 1351.37, Departmental Cybersecurity Policy** (U.S. Department of Transportation, CIOP Chapter 37; 21 June 2011) sets DOT's cybersecurity program and the responsibilities of each role. Kind: **Agency policy**, on the existing `dot-order-1351.37` entry. transportation.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-dot-1351-37.mjs`.
- **Contents:** Sections 37.1 to 37.10 as numbered. A section or numbered paragraph with numbered paragraphs under it is a heading holding its own text; the others are requirements (37.4.6.1). 37.5's role-group labels stay in 37.5's text. Bullets (images in the PDF) are kept as • lines: 385 requirements.
- **Incomplete source:** the supplied copy skips page 42, so 37.10.2.4 stops mid-sentence and Section 37.11 (Approval) is missing; the converter checks for exactly that gap.
- **Checks:** sections match the table of contents (less 37.11), numbered paragraphs run in order, footnote numbers and marks both run 1 to 7, and no header or footer text is left in. The PDF's font encodes curly quotes as ― and ‖; they are decoded.
- **Not included:** footnotes and Appendixes A (authorities), B (glossary) and C (acronyms).

### DOC Software License Management Policy

The **DOC Software License Management Policy** (U.S. Department of Commerce, OCIO-SPBM-OPG-18-0001; Mar 2018). Kind: **Agency policy**, new catalog entry `doc-software-license-mgmt` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-policies.mjs`.
- **Contents:** Sections and numbered paragraphs keep their printed numbers (1.0, 2.1, 4.2.1). A section or paragraph with numbered paragraphs under it is a heading (titled from its printed heading, such as "5.1 DOC Chief Information Officer (CIO):"); the others are requirements. 4.2.2's lettered list (a. to g.) and 3.0's bullets are lines of their own in their item's text: 40 requirements.
- **Checks:** the converter stops unless the document's number and title match, each list runs in order, and the requirement count matches.
- **Not included:** the signature blockthe signature block.

### DOC Controlled Unclassified Information (CUI) Policy

The **DOC Controlled Unclassified Information (CUI) Policy** (U.S. Department of Commerce, OPBM-NP-18-0001; Aug 2019). Kind: **Agency policy**, new catalog entry `doc-cui-policy` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-policies.mjs`.
- **Contents:** Sections and lettered paragraphs keep their printed numbers (2.a, 3.a(1)). A section or paragraph with items under it is a heading; the others are requirements. A role's dashed list of duties (7.a to 7.c) is kept as "• " lines in its text. Section 13 (Signature) is kept as printed, less the underscores of the signature line: 40 requirements.
- **Checks:** the converter stops unless the document's number and title match, each list runs in order, and the requirement count matches.
- **Not included:** the signature blockfootnote 1.

### DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy

The **DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy** (U.S. Department of Commerce; Jul 2020). Kind: **Agency policy**, new catalog entry `doc-it-eol-policy` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-policies.mjs`.
- **Contents:** The policy numbers nothing, so each row's ID is its printed heading: Purpose, Authorities, Definitions, Scope, Policy, Responsibilities (a heading over System Owner and Office of the CIO (OCIO)), Guidance and Background. Bullets are "• " lines in the text: 9 requirements.
- **Checks:** the converter stops unless the document's number and title match, each list runs in order, and the requirement count matches.
- **Not included:** the signature blockthe signature block.

### DOC Internet Protocol Version 6 (IPv6) Policy

The **DOC Internet Protocol Version 6 (IPv6) Policy** (U.S. Department of Commerce, OCIO-OET-21-0004; Sep 2021). Kind: **Agency policy**, new catalog entry `doc-ipv6-policy` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-policies.mjs`.
- **Contents:** Sections 1 to 13 as numbered, each a requirement titled from its heading. Bullets are "• " lines and the second-level "o" items "◦ " lines. Section 13 is a two-column table of roles: its text gives each role on a line, then the role's responsibilities as "• " lines (the converter checks the role names and the groups of responsibilities pair up one to one): 13 requirements.
- **Checks:** the converter stops unless the document's number and title match, each list runs in order, the sections match the table of contents, and the requirement count matches.
- **Not included:** the signature blockthe signature block and Appendix A (acronyms).

### DOC IT Policy Development Policy

The **DOC IT Policy Development Policy** (U.S. Department of Commerce, OCIO-SPBM-OPG-21-0004; Nov 2021). Kind: **Agency policy**, new catalog entry `doc-it-policy-development` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-policies.mjs`.
- **Contents:** Sections and numbered paragraphs keep their printed numbers (1.0, 3.1, 7.1.4.1); the sections are checked against the table of contents. A section or paragraph with numbered paragraphs under it is a heading; the others are requirements. Appendixes A (Policy Format Requirements) and B (Policy Style Requirements), which section 6.2 makes binding, are headings over their numbered items (A.1 … A.16, B.1 … B.8), each titled with its run-in heading: 106 requirements.
- **Checks:** the converter stops unless the document's number and title match, each list runs in order, the sections match the table of contents, and the requirement count matches.
- **Not included:** the signature blockthe signature block and the table of contents.

### DOC Security and Privacy Assessment & Authorization (SPA&A) Handbook

The **DOC Security and Privacy Assessment & Authorization (SPA&A) Handbook** (U.S. Department of Commerce, Office of Cybersecurity and IT Risk Management; Version 1.1, January 2025) is Commerce's process for running the NIST RMF, Prepare to Monitor, and for cloud service provider assessments. Kind: **Agency policy**, new catalog entry `doc-spaa-handbook` (issuer DOC). commerce.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-doc-spaa-handbook.mjs`.
- **Contents:** sections 1 to 5 as numbered (1.1 … 4.8.7), titled as printed. A section with numbered subsections is a heading holding its opening paragraphs; the others are requirements: 60 requirements. Bullets are "• " lines and second-level bullets "◦ " lines. Tables 4-1 to 4-8 (each RMF step's tasks) are in their section's text after their caption, one row per line as "Task: …; Activity: …; Outcome: …".
- **Checks:** the converter stops unless the sections match the table of contents in order (titles too), the footnote marks left out run 1 to 13 and match the footnotes left out, every table row has its three cells, and no footer text or small type is left over. Where a left-out mark stood between a word and its punctuation, the punctuation is joined back (counted in the converter).
- **Not included:** the revision history and approval page, the footnotes, Figure 3.1 (an image; its caption is kept) and Appendixes A to G (acronyms, glossary, roles and responsibilities, system registration, control tailoring, control assessment and CSP assessment guides).

### DHS Instruction 4300B.102: National Security Systems Control Guidance

**DHS National Security Systems: Control Guidance** (DHS Instruction 4300B.102, Version 10.1, November 21, 2018) gives DHS's control baselines for its national security systems: the NIST SP 800-53 Rev. 4 controls CNSSI 1253 allocates, with CNSS and DHS parameter values, DHS's supplemental guidance, the NIST Cybersecurity Framework subcategories and the privacy controls. Kind: **Agency policy**, bundled on the existing catalog entry `dhs-4300b` (issuer DHS). DHS doesn't post it; it is converted by `scripts/convert-dhs-4300b-102.mjs` from a copy attached to a federal contract solicitation, which the user chose to use.
- **Contents:** sections 1.0 to 6.13 (6.0 a heading), then each family's title page as a heading (AC … PM, and "Privacy Controls" for the eight privacy families) and each row of the control table as a requirement, ID'd and titled as printed: 536 controls, 553 requirements in all. A row's text is its control text, its Cybersecurity Framework subcategories ("Protect Function: PR.AC-1, …"), its Supplemental Policy Guidance after a line saying so, and the impact columns marked X as "C: H, M, L; I: H, M; A: …".
- **How it's read:** words' positions from pdftotext -bbox, grouped into lines by their tops (bold italic values have a shorter box), and the table's ruling lines from pdftocairo -svg, which split the rows and columns. Pages 128 to 132 draw shaded cells as glyphs; page 129's shading glyphs are dropped (counted) and page 131's dashed row rule is taken as a rule.
- **Checks:** the converter stops unless the first page names 4300B.102 Version 10.1 of 11/21/2018, the sections are 1.0 to 6.13 as printed, the family pages are the 18 families and the privacy page in order, no word crosses a column rule or sits outside the table's rows, every row has an ID in its family, a title and control text, IDs are unique, and there are 536 controls.
- **Not included:** the cover, the contents, section 8.0 (abbreviations) and footnotes 1 and 2.

### CISA High Value Asset (HVA) Control Overlay

The **High Value Asset Control Overlay** (Cybersecurity and Infrastructure Security Agency; Version 2.0, January 2021) picks and adapts NIST SP 800-53 Rev. 5 controls for federal high value assets. Kind: **Control framework**, bundled on the existing catalog entry `cisa-hva-overlay` (issuer CISA). cisa.gov refuses downloads from the build environment, so it is converted from the PDF, supplied by the user, by `scripts/convert-cisa-hva-overlay.mjs`. Every page carries a "For Official Use Only" footer, but CISA posts the document publicly; the caveat says so.
- **Contents:** the High Value Asset Controls and Enterprise Controls sections as headings (holding their introductions), and each control under them as a requirement: 126 requirements. IDs are as printed, with the space before an enhancement number taken out; titles are Appendix 2's. A control's text is its table, one field per line: Control Selection Rationale, Control Direction (each "Item" on its own line), Discussion, Related Controls, References and CSF Function Mapping.
- **Checks:** the converter stops unless the controls are exactly Appendix 2's, under the same sections, each body heading matches Appendix 2's title (apart from four listed differences), every control has its six fields (SC-5(1) has no Control Direction in the PDF), and no footer or footnote text is left over. Headings repeated at the top of a continued page are dropped.
- **Not included:** the introduction, applicability, emerging technologies and summary sections, the footnotes, Appendix 1 (acronyms), Appendix 2 (used as the check list) and Appendix 3 (the CSF crosswalk, which repeats each control's CSF Function Mapping).

### DHS 4300A Sensitive Systems Handbook

**DHS 4300A Sensitive Systems Handbook** (Version 12.0, November 15, 2015) is DHS's guidance for carrying out Policy Directive 4300A on its sensitive (unclassified) systems: roles and responsibilities, and management, operational and technical controls, with the responsibilities of each role in tables. Kind: **Agency policy**, bundled on the existing catalog entry `dhs-4300a-handbook` (issuer DHS), converted by `scripts/convert-dhs-4300a-handbook.mjs` from a PDF the user uploaded. It is the 2015 edition, older than the bundled directive (`dhs-4300a`, Version 13.3 of 2023); the entry's note about whether DHS still issues the handbook stands.
- **Contents:** sections 1.0 to 7.0, numbered and titled as printed (258 sections; one with subsections is a heading, the others 208 requirements). Section 1.4 (Definitions) keeps its terms in its text, since the PDF numbers them twice (1.4.1 to 1.4.14, then 1.4.1 to 1.4.10). Responsibilities tables become the caption and "Role: responsibility" lines; the other tables one row per line, "Heading: cell; Heading: cell"; bullets are "• " lines.
- **How it's read:** text and bold from poppler's pdftohtml -xml, table rules from pdftocairo -svg (rows and columns, rows split over pages joined back). Small fixes are listed in the converter: a two-column list (page 18) read column by column, a role set without bold (page 141), raised ordinals ("18th"), and which responsibilities go on over a page.
- **Checks:** the converter stops unless the PDF is the 240-page v12.0, the section numbers run in order with no duplicates, footnotes 1 to 6 each have a mark, every table cell stays in its column and every row has its first cell.
- **Not included:** the cover, foreword and contents, the list of Attachments (published separately), footnotes, the text drawn inside Figure 1 and the other figures (images), and Appendixes A to D (acronyms, glossary, references, change history).

### AFI 17-101

**AFI 17-101: Risk Management Framework (RMF) for Air Force Information Technology (IT)** (6 February 2020) is the Air Force's RMF instruction: coordinating and RMF roles (SAF/CN, the CISO, AOs, the Enterprise AO, AODRs, SCAs, SCARs, ASCAs, ISOs, PMs, ISSMs, ISSOs, ISSEs), the AF RMF steps, Assess Only, the approval to connect process, overlays, transfers between AOs, and FIAR IT. Kind: **Agency policy**. It fills the catalog entry `dafi-17-101`; AFRL's 2025 supplement still cites the 6 February 2020 issue as current, and the supplement is not included. e-publishing.af.mil refuses downloads from the build environment, so it is converted from the PDF (no releasability restrictions), supplied by the user, by `scripts/convert-afi-17-101.mjs`.
- **Contents:** chapters 1 to 9 as headings, titled as printed, and their paragraphs by printed number (1.1, 3.3.12, 3.18.1.1), titled with the contents' headings or their own title-case lead. A paragraph with sub-paragraphs is a heading holding its own text; the others are requirements: 267 in all. Table 3.1 (AF RMF Appointment Matrix) is in 3.17's text, one row per line with each cell labeled by its column heading; Figures 1.1 and 4.1 are pictures, so only their captions are kept.
- **Checks:** the converter stops unless the PDF is AFI 17-101 of 6 February 2020, every page has the running header (left out), each list runs in order, every chapter and paragraph in the table of contents is found with its heading, and the counts match.
- **Not included:** the front matter, summary of changes, table of contents, signature block and Attachment 1 (glossary of references and supporting information).

### NIST SP 800-146

**NIST Special Publication 800-146, Cloud Computing Synopsis and Recommendations** (May 2012) explains cloud deployment and service models for consumers and recommends what to look for. It is guidance, not a control catalog, so its kind is **Guidance**, and the profile holds only what it recommends: 54 recommendations, the bulleted items of its recommendation sections.
- **Headings:** the chapters that carry recommendations (3 Typical Commercial Terms of Service, 5 SaaS, 6 PaaS, 7 IaaS, 9 General Recommendations), with their recommendation sections under them: 3.4 (service agreements), 5.6, 6.6 and 7.6 (each with NIST's introduction, which notes that FISMA and SP 800-53 still apply), and 9.1 Management, 9.2 Data Governance, 9.3 Security and Reliability, 9.4 Virtual Machines and 9.5 Software and Applications.
- **IDs and titles:** NIST bullets the recommendations without numbers, so each is ID'd in order within its section (3.4.1, 5.6.1, … 9.5.6) and titled with NIST's run-in heading (Terminology, Data Protection, Secure Data Deletion). Several recur across sections (Data Protection in 5.6, 6.6 and 7.6; Secure Data Deletion in 5.6, 6.6 and 7.6), as NIST wrote them.
- **Text:** as NIST wrote it, typos included (9.3.2 reads "FIP 140-2"). Footnote 15 (on FedRAMP, cited from 9.1.3 Compliance) is left out.
- **Not included:** the descriptive chapters (definitions, deployment scenarios, benefits, issues and concerns, chapter 8's open issues) and the appendices, including Appendix A's table of roles and responsibilities.
- **Edition:** NIST has not revised SP 800-146 since 2012; it predates FedRAMP's current baselines and SP 800-53 Rev. 5, and references FIPS 140-2. Map its recommendations to your controls as supporting guidance rather than treating them as requirements on their own.

### DoD CMMC Assessment Guide, Level 3

**DoD's CMMC Assessment Guide – Level 3** (Version 2.13, September 2024, DoD-CIO-00004) gives, for each Level 3 requirement, the SP 800-172A assessment objectives and methods the DIBCAC assesses against. 32 CFR 170 gives only the requirement text and DoD's parameters, so without the guide a Level 3 assessment could take requirement results only. It is converted by `scripts/convert-cmmc-l3-guide.mjs` from poppler's `pdftotext -layout` output of DoD's PDF, uploaded to the project; the PDF's SHA-256 is recorded in the file.
- **Where it shows:** each Level 3 requirement's page takes a result for each objective, as Level 2 does, and the objectives decide the requirement (32 CFR 170.24(b)). The page also shows the methods, NIST's discussion and **DoD further discussion, examples and assessment considerations**. The Objectives CSV, the imports (an objective can be named 3.1.3e[odp1], [a], or ODP1 beside the requirement), the printable report and the C3PAO package's offline workbook all use them.
- **Objective ids:** the requirement's SP 800-172 number with the guide's label, in lower case: 3.1.2e[a], 3.1.3e[odp1]. The guide numbers parameter objectives as SP 800-172A does, so one may be [ODP4] where it is the requirement's only one.
- **Checked:** the converter stops unless all 24 requirements are found once, each statement matches 32 CFR 170's (spacing, case and punctuation aside), and each has objectives, all three methods, a discussion and a further discussion.
- **Not included:** the guide's introduction and appendices, and its Key References (each is the SP 800-172 requirement).
- Results recorded before this file was bundled stay as they were: a requirement result without objectives still counts.

### DoD CMMC Assessment Guides, Levels 1 and 2

**DoD's CMMC Assessment Guide – Level 2** (Version 2.13, September 2024, DoD-CIO-00003) is the DoD CIO's guidance to assessors of the 110 Level 2 requirements. It does not have the force of law (32 CFR 170 does). Kind: **Guidance**. It is converted by `scripts/convert-cmmc-assessment-guide.mjs`, which reads either DoD's PDF (through `scripts/pdf-tagged.mjs`) or a plain-text extract of it; the bundled file was built from a text extract uploaded to the project (its SHA-256 is in the manifest).
- **Contents:** the 14 domains are headings (AC Access Control … SI System and Information Integrity), and the 110 requirements sit under them by CMMC ID (AC.L2-3.1.1 …), titled with the guide's short name (Authorized Access Control [CUI Data]), so the profile lines up with the CMMC Level 2 pages.
- **Text:** the requirement's statement, then DoD's **Further discussion**, its **Example** or examples (with the objective letters they illustrate, such as [a,d]), its **Potential assessment considerations** and its **Key references** (the SP 800-171 Rev. 2 requirement and, where there is one, the FAR 52.204-21 clause).
- **Checked against the bundled CMMC catalog:** the converter stops if a requirement is missing, appears twice, falls under the wrong domain, lacks one of the sections above, or has a statement that differs from SP 800-171 Rev. 2's (apart from case, punctuation and hyphenation; the guide writes "non-privileged" in IA.L2-3.5.4).
- **Not included:** the assessment objectives, methods and objects and NIST's discussion, which the CMMC pages already show from the bundled catalog; the guide's introduction and its appendices; footnotes and running headers.
- **Effective from** 16 December 2024, when the CMMC Program rule (32 CFR 170) took effect.
- **Level 1:** **DoD's CMMC Assessment Guide – Level 1** (Version 2.13, September 2024, DoD-CIO-00002) is converted the same way, from DoD's PDF uploaded to the project, into the 15 Level 1 requirements (FAR 52.204-21 b.1.i to b.1.xv) under their 6 domains and CMMC IDs (AC.L1-b.1.i …), with the same sections and the same checks against the bundled Level 1 statements. Its Key references name the FAR clause and the SP 800-171 Rev. 2 requirement.

### DHS 4300A

**DHS Policy Directive 4300A, Information Technology System Security Program, Sensitive Systems**, Version 13.3 (February 13, 2023), is DHS's policy for its sensitive (unclassified) systems. Since version 13.2 it is written around the NIST SP 800-53 Rev. 5 control families, so the profile has the 20 families it covers as headings (each with its introduction) and its 188 numbered policy statements as requirements. Kind: **Agency policy**.
- **IDs:** statements are numbered in order within each family (AC.1, AC.2, …), never with 800-53 control IDs, which they are not. DHS's own numbering sometimes restarts within a family (Assessment, Authorization, and Monitoring goes 1. to 4., then 2) to 17)); such a statement's title says how DHS numbered it ("Numbered 2) in the directive").
- **Text:** as DHS wrote it, sub-items one per line. Words the PDF hyphenates at a line end are joined again (`--report` on the converter lists each join).
- **Sections:** Awareness and Training is divided by DHS into five sections, kept as sub-headings. Supply Chain Risk Management is marked by DHS as a placeholder for policy in development; it is included as written.
- **Not included:** the directive's attachments (A to AA). Attachment CC, DHS's 800-53 Rev. 5 baselines and parameter values, is bundled separately as baselines (see [DHS 4300A baselines](#dhs-4300a-baselines-attachment-cc)).
- **Edition:** DHS's file name calls the PDF a working file, though the document reads Version 13.3 and is signed by the DHS Chief Information Security Officer. Check dhs.gov or your Component's CISO office for a later version before relying on it; a later edition imports as its own profile beside this one.

## Importing an edition (administrators)

A **configuration benchmark** (such as a CIS Benchmark) applies to one product, one benchmark version and one profile (Level 1, Level 2, STIG …), so its import requires all three, kept as their own fields beside the edition and shown on the profile and in assessment packages.

1. Prepare the file: a CSV or Excel sheet with one row per requirement and the columns **ID** (required), **Parent**, **Title**, **Text** and **Type** (Domain, Requirement, Control, Safeguard or Objective; blank means Requirement), or an OSCAL catalog in JSON (groups become domains, controls and sub-controls become controls).
2. On **Framework profiles → Import a profile edition**, give the family key (stable across editions, such as `iso-27001`), the title, the edition (such as `2022`, `4.0.1`, or for a CIS Benchmark the product, benchmark version and profile), the publisher, the issuer (a code from the list; left blank, a known profile takes its own issuer), the kind, where the content came from, the license terms, and the effective dates.
3. Any problem in the file stops the whole import and lists the rows. The file's SHA-256 and name are kept with the edition.

On an edition's page, an administrator can record when it was **last reviewed against its source** (that it is still the current revision); it shows on the profile lists and in the API, can't be a future date, and is audited. Each edition is separate: importing a new edition never changes an earlier one or its mappings. An edition with mappings can't be deleted; mark it **Superseded** or **Withdrawn** so its history stays.

**Kinds** keep different things apart: a control framework, a management system standard, attestation criteria (SOC 2), a configuration benchmark (CIS Benchmarks), a verification standard (OWASP ASVS), an industry security standard (PCI DSS, ISA/IEC 62443), guidance (NIST SP 800-146), and a law or regulation are never presented as the same thing.

## On the dashboard

When there is something to show, the dashboard has a **Framework profiles** card: open assessments the user can see (newest first), each with its readiness, requirements not assessed, shortfalls on a system that have no open POA&M item, and evidence gaps; requirements assigned to the user that are late or due within 14 days; mappings and library evidence waiting for the user's review; and applicability decisions needing attention (applicable with no assessment yet, or past their review date). Completed assessments leave it.

## Applicability

**Framework profiles → Applicability** records whether each profile applies to the organization, to each business unit (organization unit) and to each system, as people decide it: **Applies**, **Does not apply** or **Under review**, with the rationale (required for the first two), its source (a contract, regulation, customer or policy), who decided and when, and an optional review date. It is decided per family, so it carries across editions.

- **Inheritance:** a system follows its own decision; without one, the nearest business unit above it; without that, the organization's. With a profile chosen, the page shows what holds for each system and where it was decided. A unit's decision is a default for its systems, not a ruling over them: a system's own decision wins.
- **Who decides:** an administrator for the organization; for a business unit, an administrator or an ISSM or SO named on that unit or one above it; for a system, an administrator or the system's ISSM or SO. A new decision for the same profile and scope replaces the old one, and the audit log keeps both.
- **What it changes:** an assessment can't start where the profile does not apply (by the system's own decision or one it inherits; the message says where it was decided). Change the decision first if that has changed. A profile that applies with no assessment yet is shown as a gap, on this page and on the profile's page.
- **Reminders:** a decision past its review date goes in the reminder digest to the system's ISSM and SO (administrators for the organization).
- Nothing infers applicability: until a decision is recorded, the app says none has been.

## The control library and mappings

A library control is written once (ID, title, statement, owner) and mapped to the requirements of any number of profile editions. Each mapping records:

- the relationship: **Full** (the control meets the whole requirement in its own scope), **Partial** or **Supporting**;
- the rationale, and for partial or supporting mappings the **limitations** (what it doesn't cover: scope, timing or assessment criteria). Similar wording is not treated as equivalence;
- the confidence (low, medium, high), whether it was entered by hand or suggested, and the profile edition it belongs to;
- its review: **Awaiting review**, **Accepted** or **Rejected**, with the reviewer, date and note.

A mapping counts toward coverage only after **someone other than its author** accepts it; anyone may reject one, with a reason. Suggested mappings and generated text are never coverage until accepted. Mappings and library evidence waiting on an administrator other than their author are listed under **Approvals → Control library reviews** and counted in the Approvals badge.

## Coverage

Each edition's page shows how many requirements have an accepted full mapping, out of how many, with partial, supporting-only, awaiting-review and unmapped counts, and the domain headings left out of the denominator. This is **mapping coverage**: which internal controls address a requirement. It is not an assessment result, an audit opinion, a SOC 2 report or a certification.

## Assessments against a profile

On an edition's page, **Start an assessment** for the organization (administrators) or a system (its ISSM or SCA, or an administrator). Each assessment is tied to one edition, so changing editions never alters it.

- **Type and dates:** internal readiness, internal audit, SOC 2 Type 1 (as of one date), SOC 2 Type 2 (a period with a start and end), certification audit, surveillance audit, or another external assessment. Formal types can carry the report or certificate reference; the app records it and never issues or verifies it.
- **Five things kept apart for each requirement:** the result (satisfied, partially satisfied, not satisfied, not applicable, not assessed), implementation status, evidence status (not collected, collected, reviewed, stale) with a reference, an artifact of the system and the date collected, and remediation status. Not applicable needs a justification; a partial or not-satisfied result needs a note on what is missing. Evidence collected before the assessment period is flagged.
- **No automatic results:** a connected tool or a scan never sets a result; a person records each one.
- **Readiness estimate:** satisfied out of in-scope requirements, where requirements judged not applicable leave the denominator and those not yet assessed stay in it and count as not passing. Missing and stale evidence behind satisfied or partial results is counted. It is labelled as an estimate, not an audit opinion, attestation, certification or authorization.
- **Completing is two-person by default:** an assessor **submits** the assessment for review, which makes it read-only. Someone else who may assess it (an administrator, or the system's ISSM or SCA, but never the submitter) then **approves** it, which completes it, or **returns** it with what needs changing, which reopens it for edits and shows the note. Waiting reviews are listed under **Approvals** and counted in its badge. A completed assessment records who submitted and who approved it. An administrator can reopen a completed one with a reason, which is kept and audited.
- **Review rule, per system:** under **Framework profiles → Review rules**, an administrator or the system's ISSM chooses, for each system, **two-person** (above) or **single-person**, where completing the assessment finalizes it at once. A business unit can set a rule too (an administrator, or an ISSM named on the unit or a unit above it), which its systems inherit unless they choose their own; a system can clear its choice to follow the unit again. A system follows its own choice, else its nearest business unit's, else the organization's, which an administrator sets and which organization-wide assessments follow. Anything not chosen anywhere is two-person. The page shows where each rule comes from. Each change is audited, applies to assessments completed from then on, and each completed assessment records the rule it was completed under (shown beside its status). An assessment already submitted keeps the two-person rule it was submitted under: switching the system to single-person while it waits does not let its submitter approve it.
- **Every review step is kept:** each submission, return (with its note), approval, single-person completion and reopening is listed under **Review history** on the assessment and in the API, not only the latest note.
- **The review trail travels with the results:** the evidence package, the results CSV and the API state who submitted the assessment, who completed it and under which rule. An assessment still in review is labelled NOT FINAL. The API also lists the rule for each system the token owner can see (`GET /api/v1/profiles/review-rules`).
- **Waiting reviews are reminded:** an assessment that has waited 7 days for review appears in the reminder digest of the people who may approve it (administrators, and the system's ISSMs and SCAs, never the submitter). After 14 days it is shown as overdue.
- **Business-unit applicability:** a unit's decision shows whether any of the unit's own systems has an assessment of that profile, and a decision past its review date reminds the ISSMs and SOs of the unit or a unit above it, as well as administrators.
- **New period or new edition:** start from an earlier completed assessment of the same family and scope. Earlier results show only as a "previously" reference; every requirement starts not assessed until someone records it. Requirements new in the edition, and earlier ones no longer in it, are listed when it starts. This is the migration path between editions: completed assessments are never updated in place.
- **CSV** of the results, with the classification banner and the estimate's explanation.
- **Owners and due dates:** whoever may record results (an administrator, or the system's ISSM or SCA) can tick requirements and assign them to someone with a due date, or clear the owner. For a system's assessment the owner needs a role on that system. Owners see their requirements on **My work** (late, due within 14 days, open, or done once a result is recorded), the **Assigned to me** view filters the assessment, and late or nearly due ones that aren't assessed yet go in the owner's reminder digest. Completing the assessment takes them off My work. The results CSV and the evidence package carry the owner and due date.
- **POA&M items for shortfalls:** on an assessment of a system, an administrator or the system's ISSM, ISSO or SCA can raise one POA&M item for each not satisfied or partially satisfied requirement that has no open item. Each item is named by profile, edition and requirement, describes what is missing, takes the requirement's owner and due date (no completion date is invented), and starts at Moderate (not satisfied) or Low (partial) severity for the ISSM to adjust. Requirement and item are linked both ways: the assessment shows the item's live status, and the results CSV and evidence package name it. Nothing closes either side automatically. Raising again skips shortfalls whose item is still open, and gives a new item to one whose earlier item was completed while the assessment still records the shortfall. Organization assessments have no POA&M, since POA&M items belong to a system.
- **Three coverages, kept apart:** *assessment coverage* (requirements with a recorded result), *control coverage* (requirements with an accepted mapping to a library control) and *technical coverage* (mapped requirements whose controls have tool findings linked or accepted tool-produced evidence: tool output, configuration results, vulnerability scans). Technical coverage shows where connected tools report; it is never a result and never counts toward the readiness estimate.
- **Gap analysis:** the **Gaps** view lists, worst first, requirements that are not satisfied or partially satisfied; satisfied or partial results with no evidence collected or with stale evidence; requirements whose mapped controls have open tool findings (for a satisfied result, "check the result still holds"); and requirements not yet assessed that no library control is mapped to. Each shows every reason and its remediation status. It is exported as CSV and included in the evidence package as `gaps.csv`.
- **Evidence package (ZIP):** for anyone who can see the assessment. It holds `results.csv`, `mappings.csv` (the accepted mappings to in-scope requirements, with rationale, limitations and reviewer), `evidence.csv` (accepted evidence on those controls, with whether it fits the assessment period), `tool-findings.csv` (findings on those controls, as context), `requirements.csv` (identifiers and titles only: requirement text is left out because profile content may be licensed), the files attached to results and evidence (each checked against its recorded SHA-256; files on systems the exporter can't see are left out without being listed), `README.txt`, `manifest.json` and `SHA256SUMS.txt`. The README and manifest state the assessment's standing plainly: not final while open; an internal assessment is not an audit opinion, attestation, certification or authorization; for a formal type, the issuing body's document is the opinion, not the package. Every CSV carries the classification banner, and the export is audited with the ZIP's hash.
- **Started by mistake:** an assessment can be deleted while it is still Planned, that is before any result is recorded. Once a result is recorded it stays.

## Evidence on library controls

Each library control holds its evidence: policies, procedures, training records, access reviews, recovery exercises, supplier assessments, management approvals, tool outputs, configuration results and scans. Each piece records its kind, title, reference, the product it came from (for tool output), the system it is about (if one, with an optional artifact of that system), when it was collected and until when it is valid.

- **Who:** an administrator or the control's owner adds and removes evidence; an administrator other than the person who added it accepts it, and anyone rejecting it gives a reason.
- **State:** current (accepted and within its valid-until date), stale (past it), awaiting review, rejected, or without a collection date. Stale and unreviewed evidence is never shown as current.
- **Isolation:** evidence about a system is shown only to those who can see that system.
- **Reuse in assessments:** on an assessment, each requirement lists the accepted evidence of controls with an accepted mapping to it, with a warning where it falls outside the assessment's date or period. These are suggestions: the assessor still records the result and the evidence for that requirement.
- **Evidence library** (Reference → Evidence library) lists all of it with counts of current, stale, unreviewed and undated evidence, filterable by kind and state.
- **Expiry reminders:** accepted evidence that has expired, or expires within 30 days, goes in the reminder digest to the control's owner (or, without one, to the system's ISSM and ISSO, or administrators for organization-wide evidence). Evidence replaced by newer accepted evidence of the same kind on the same control isn't reminded.

## Tool findings on library controls

Findings from the integration layer (vulnerabilities, configuration failures, alerts) can be linked to the library controls they bear on, which completes the path from a connected tool to the assessment of a requirement:

- **Linking (administrators):** on a control's page, by finding number with a note on why, or from the control's **suggestions**: findings whose sources name an SP 800-53 control that the library control's title or statement cites, such as "AC-4" or "SC-7(5)". Sources name controls directly (Security Hub related requirements) or through CCIs (STIG checklists and SCAP results). An enhancement such as AC-4(21) matches a citation of AC-4; a base control doesn't match a citation of an enhancement. A finding's page also links it to a control.
- **Live status:** the link shows the finding's current status and severity, and flags an open finding no source has reported for over 30 days. Findings on systems a user can't see are neither shown nor counted, anywhere (a count would itself tell across an organization boundary).
- **In assessments:** each requirement shows the findings on its accepted mappings' controls (only the assessed system's, when the assessment has one), as context. The assessment's CSV export has the same summary in its own column. The finding never sets a result: an open finding is a reason to look, and having no findings linked is not evidence that a requirement is met.
- **On the library list:** each control's count of open linked findings.

## Bulk import and review

On **Control library → Import from a sheet** (administrators), with **Check only** on by default:

- **Controls:** columns Control ID and Title, with Statement and Owner (a username). New IDs are added, existing ones updated.
- **Mappings,** such as a crosswalk you hold a license for: Control ID, Profile (family key), Edition, Requirement, Relationship (Full, Partial or Supporting), Rationale, Limitations (required unless Full) and Confidence. The control, the loaded edition and the requirement must all exist. Mappings that already exist are left as they are, so the **mappings export** (Control library → Import from a sheet → mappings export) can be edited and imported again.

Any problem stops the whole file. Imported mappings have origin **Imported** and start **awaiting review**: none counts as coverage until someone other than the importer accepts it. The review queue accepts or rejects many at once; your own are shown but can't be selected.

## Mapping suggestions

**Control library → Mapping suggestions** lists possible mappings for one profile edition, worked out in the app (no model, no network, nothing from other installations):

- **From an earlier edition:** each accepted mapping to an earlier edition of the same family whose requirement identifier is also in this one. The relationship and limitations come with it. Where the requirement text is unchanged it keeps its confidence; where the text changed it is offered at Low confidence and says so.
- **From shared wording:** distinctive words the control's title and statement share with the requirement's title and text (TF-IDF similarity, ignoring common and boilerplate words), with extra weight when both cite the same identifier, such as AC-2 or 3.1.1. These are always offered as Supporting, at Low or Medium confidence, with the shared words and identifiers shown as the basis. At least two shared words or a shared identifier are needed.

Pairs already mapped (in any review state, rejected included) and dismissed pairs are never offered. An administrator can **Propose selected**, optionally setting one relationship for all and adding a note: each becomes a mapping with origin **Suggested**, the basis as its rationale, awaiting review, and it counts toward coverage only once someone other than the proposer accepts it. **Dismiss selected** stops a pair being offered again (with an optional reason); it can be offered again from the dismissed list. Suggestions are a starting point for a person, not a crosswalk: similar wording says nothing about whether the control is actually implemented as the requirement asks.

The review queue on the Control library page filters by origin and by profile edition.

## Changes between editions

A profile page shows how its edition differs from another edition of the same family: requirements added, removed and with changed text (compared by identifier, ignoring spacing and case). **See the changes** lists them side by side with the accepted mappings each had in the earlier edition: mappings to removed requirements are not carried; mappings to changed requirements are offered again at Low confidence.

## Cross-framework coverage matrix

**Control library → Coverage matrix** shows each active library control against each active profile edition: accepted mappings by strongest relationship, with those awaiting review counted apart, and each edition's coverage at the foot. It shows control coverage, not assessment results. **Download CSV** exports it, with awaiting-review mappings marked as not coverage and each edition's coverage in the last row.

**Exports.** The evidence library (with its kind and state filters; evidence on systems you can't see is left out) and the applicability decisions (with the profile filter) download as CSV too. Every export carries the classification banner and is audited.

## Crosswalks between profiles

Requirement-to-requirement mappings between two loaded profile editions come from you: one you wrote, or one you are licensed to use (for example ISO/IEC 27001 to SOC 2). RAMP doesn't make them up. An administrator imports one on **Framework profiles → Crosswalks**, from a CSV or Excel sheet:

- **The sheet:** the first two columns are the two profiles' identifiers, one pair per row, with an optional Relationship column: Related (the default), Equal, Subset of, Superset of or Intersects with. A header row is optional.
- **Checks:** every identifier must exist in its profile, and a source is required. Nothing is imported if a row has a problem, and "Check only" reports first. The file's SHA-256 is kept.
- **Mapping suggestions:** a control whose mapping to one side was accepted is suggested for the paired requirements on the other side. Equal pairs give Medium confidence and others Low. A person still proposes each suggestion and someone else accepts it.
- **Related results:** an assessment shows the results recorded for the same system (or the organization) under the paired requirements, from the latest assessment of the other profile.
- **On profile pages:** each requirement lists what it is crosswalked to.
- **Removing:** removing a crosswalk changes no mapping or result.

NIST's CSF 2.0 informative references (below) are bundled and work the same way for CSF 2.0.

## Catalog entries for federal, agency, industry and international frameworks

The Framework profiles page also lists frameworks that aren't loaded and aren't bundled, so an administrator can import the issuer's official text or a licensed copy under a stable family key. Each entry has the issuer's name, its kind and a license note, and nothing else: no requirement text, URL or SP 800-53 mapping. A revision is shown only where it is known (NASA NPR 2810.1 Rev. F, HUD Handbook 2400.25 Rev. 5). Entries whose name, version or currency hasn't been confirmed from the source are marked **Verify** with what to check. The edition and effective dates come with the import. **Issued by** filters the page by issuer (DoD, Army, DON, USMC, DAF, DHS, VA, IRS, CMS, OMB, CISA, NIST and the rest): both the loaded editions and this list. Each loaded edition keeps its own issuer, chosen on import or taken from its known profile; editions loaded before the issuer was recorded got their known profile's issuer when the app was upgraded, and others have none.

- **Federal and DoD:** DFARS 252.204-7012, FISMA, DCSA's DAAPM, NISPOM (32 CFR 117), the FBI CJIS Security Policy, DoDI 8500.01, the DoD Cloud Computing SRG, DoDI 5200.48, DoDM 5200.01, DoDI 8582.01 and the DoD 8140 series.
- **Federal-wide:** OMB Circular A-130, OMB M-22-09, M-21-31 and M-22-18, EO 14028, FIPS 201, the CUI Program (32 CFR 2002), CISA TIC 3.0, the CISA High Value Asset Control Overlay and Section 508.
- **Military departments and NSA:** AR 25-2, SECNAVINST 5239.3 / SECNAV M-5239.3, MCO 5239.2, DAFI 17-101 and NSA CSfC capability packages.
- **Civilian agencies:** DHS 4300A Sensitive Systems Handbook and 4300B; VA Enterprise Directive 6500, VA Handbook 6500 and Handbook 6500.6; HHS IS2P; IRS Publication 1075; Treasury TD P 85-01; CMS IS2P2 and MARS-E; DOJ Order 0904; State's 12 FAM 600; NASA NPD 2810.1, NPR 2810.1 and the ITS-HBK 2810 handbooks; USDA's DR 3500 series and DR 3575-004; DOT Order 1351.37 and its Cybersecurity Compendium; Commerce's ECP and ITSBP; Interior's 375 DM 19; Labor's Computer Security Handbook; Education's ACSD-OCIO-004 and IT control-family standards; HUD Handbook 2400.25; GSA Order CIO 2100.1 and the CIO-IT Security guides; EPA CIO 2150.6 and the 2150-P procedures; and NRC Management Directive 12.5.
- **Placeholders:** SSA, OPM, SBA, NSF, USPS, SEC, FDIC, FTC and FCC each have an entry named "(to be identified)" until the agency's governing document is found.
- **Industry, privacy, international and AI:** ISO/IEC 27002, COBIT, ITIL, the HIPAA Security Rule with HITECH, SOX IT general controls, GLBA safeguards, NERC CIP, the GDPR, the CCPA as amended by the CPRA, the NIST AI RMF, NIS2 and DORA.

These are profiles, not SP 800-53 baselines or overlays. An agency supplement written around 800-53 (IRS Publication 1075, VA 6500 and the like) can be selected on the **Select** step only once its control list is built in from the agency's own file, as DHS 4300A Attachment CC and CMS ARS are. Several of these documents carry distribution limits; the license note says to check before importing.

## Adding a profile the app doesn't list

Import it the same way with its own family key and kind. To add it to the list of known profiles (so the page shows it as awaiting content), add an entry to `KNOWN_FAMILIES` in `src/lib/profiles-core.ts` with its publisher, issuer (a code from `ISSUING_ORGS`; add one there if needed), kind and license note, and a line to the test in `tests/profiles.test.ts`.

## CSF 2.0 informative references

RAMP bundles NIST's informative references for CSF 2.0: for each of the 106 Subcategories, the identifiers NIST lists in other documents. That is 6,323 references from 25 sources, among them SP 800-53 Rev. 5.2.0 and 5.1.1, ISO/IEC 27001:2022, PCI DSS, CIS Controls v8.0 and v8.1, CSA CCM v4.0, SP 800-171 Rev. 3, CSF 1.1 and the NICE Framework. They are in `data/profiles/nist-csf-2.0-informative-references.csv` (identifiers only, no text from the referenced documents). The file comes from the "Download English (xlsx)" link on NIST's CSF 2.0 Informative References page, downloaded 2026-11-30, and `scripts/convert-csf-refs.mjs` rebuilds it. Its hash is recorded in the manifest and checked before use.

- **Shown beside requirements:** on a CSF 2.0 profile page each Subcategory lists its references by source. On a loaded profile that a source names (ISO/IEC 27001:2022, PCI DSS, CIS Controls v8.0 or v8.1, CSA CCM v4.0, CSF 1.1), each requirement shows the CSF 2.0 Subcategories that list it.
- **SP 800-53 suggestions:** on **Control library → Mapping suggestions** for CSF 2.0, a library control that cites an SP 800-53 control NIST lists for a Subcategory is suggested for that Subcategory. Citing the listed control, or its base control for a listed enhancement, gives Medium confidence. Matching only a family NIST lists as a whole (for example PT) gives Low.
- **Crosswalk suggestions:** an accepted mapping on one side suggests the same control on the other. A control accepted for ISO/IEC 27001:2022 A.5.15 is suggested for each CSF 2.0 Subcategory that lists Annex A 5.15. A control accepted for a CSF 2.0 Subcategory is suggested for the ISO, PCI DSS, CIS or CCM requirements that Subcategory lists. The edition must match: ISO 2022, CIS 8.0 or 8.1, CCM 4.0, CSF 1.1. NIST doesn't state the PCI DSS version, so PCI DSS matches any edition, at Low confidence. ISO Annex A numbers overlap clause numbers (5.1 is both), so clauses are matched only when the loaded ISO profile marks Annex A controls with "A.".
- **Not used for suggestions:** the other sources (NICE Framework, SCF, CRI Profile, SP 800-171 Rev. 3, SP 800-37 and the rest). RAMP has no profile family for them, or they don't describe controls. They are still shown beside each Subcategory.
- **Related results on assessments:** beside each requirement of an assessment, the results recorded for the same system (or for the organization) under related requirements in other frameworks: on a CSF 2.0 assessment, the ISO/IEC 27001:2022, PCI DSS, CIS, CCM or CSF 1.1 requirements its Subcategory lists, and on those assessments the CSF 2.0 Subcategories that list each requirement. The latest assessment of each related profile is used. They are context for the assessor; they never set a result.
- **From CSF 1.1 to 2.0:** a CSF 2.0 assessment started from a completed CSF 1.1 assessment of the same scope notes, on each Subcategory, the 1.1 results of the Subcategories NIST lists for it (for example "CSF 1.1 ID.BE-2: Satisfied"), as reference only. Nothing is copied as a result.
- **Library controls:** a library control that cites SP 800-53 controls lists the CSF 2.0 Subcategories whose references include them.
- **Export and API:** each profile page with references has a CSV download, and `GET /api/v1/profiles/{id}` includes them per requirement.
- **Nothing is mapped automatically.** A suggestion becomes a mapping only when someone proposes it, and it counts only after someone else accepts it. Informative references relate the documents; they don't say a control meets a requirement.
- **Caveats:** NIST's download describes itself as a user-generated export from the CSF 2.0 Reference Tool, not an official NIST publication. Many references were submitted to NIST's OLIR program by other organizations, and NIST says it does not test those for correctness.

## Working with assessments

- **Results edited offline:** download an assessment's results as an Excel workbook or a CSV, edit it, and import it on the assessment page (.xlsx or .csv). For Excel, use the workbook: its cells are text, so identifiers such as 1.10 and dates keep their form (Excel turns 1.10 in a CSV into 1.1). Requirement and Result columns are required; a column you remove keeps what is recorded. The same rules apply as recording one by one: Not applicable needs its justification, Not satisfied and Partially satisfied need a note, and dates can't be in the future. Every row is checked first, nothing is applied if any row has a problem, and "Check only" (on by default) reports what would change. An evidence reference shown with its artifact keeps the artifact. Requirements not in the assessment are skipped and named. The sheet's Owner and Due columns assign requirements too: an owner is named by display name or user name among people with a role on the system (anyone active, for an organization assessment). A name two people share must be given as the user name. A blank owner clears the assignment, and a due date in the past is refused.
- **Assignment emails:** whoever is assigned requirements (one by one or from the sheet) gets an email saying how many and by when, when mail is set up and they haven't opted out. Assigning yourself sends nothing.
- **Evidence requests from a requirement:** on an assessment of a system, an SCA or the ISSM can request evidence for a requirement from someone on the system team. The request goes to the system's Evidence requests page, where it is answered, then accepted or returned, as any evidence request. Each requirement shows its requests and their status, and the request links back to the requirement. Once a request is accepted, "Use as evidence" on the requirement records it: evidence Reviewed, the reference "Evidence request #N", collected on the day it was answered, and its first file as the artifact. The result is left as it is for the assessor to decide. `GET /api/v1/systems/{id}/evidence-requests` lists a system's requests with their files and the requirement each is for.
- **Inherited (common) results:** where an organization-wide assessment of the same profile edition exists, each requirement of a system's assessment shows the organization's result. An assessor can inherit it, for one requirement or for the ticked ones. That copies the result, implementation, evidence status and justification, with a note and evidence reference naming the organization assessment. Requirements the organization didn't assess are left as they are, and a result already recorded on the system's assessment is never replaced. Nothing is inherited automatically, and a different edition is never a source, since an identifier can mean something else there.
- **Several evidence requests at once:** tick requirements, choose the person and say what is needed, and "Request evidence" raises one request per requirement.
- **Several systems at once:** on a profile page, "Start it for several systems at once" starts one assessment per chosen system. The name pattern's {system} becomes each system's name, and each can optionally start from that system's latest completed assessment of the profile. Each is an ordinary start with the usual checks, so a system where the profile is recorded as not applying is refused and named while the others start.
- **One result for the ticked requirements:** "Record for ticked" sets one result with one note or justification for several requirements, for example a group that doesn't apply. Implementation, evidence and remediation stay as recorded. It is all or nothing, with the usual rules.
- **Open past its period:** an assessment still planned or in progress two weeks after its period end is in the reminder digest of the system's ISSM and SCA (administrators, for the organization).
- **Compare:** each assessment has a Compare page. It sets the assessment against an earlier one of the same profile family and scope (by default the one it started from, else the latest completed). Each requirement is marked improved, worsened (among satisfied, partially and not satisfied), changed, new or removed, with readiness before and after. Different editions are matched by requirement identifier, and the page says so.
- **Posture:** Framework profiles → Posture shows, for the organization and each system you can see, whether each profile applies (the decision in force) and the latest assessment with its readiness. It also shows the trend of the last five completed assessments and any reassessment due. A CSV download and `GET /api/v1/profiles/posture` give the same. The dashboard lists reassessments due on systems where you are the ISSM or SCA (the organization's, for administrators).
- **Discussion:** an assessment of a system has a discussion, like controls and POA&M items: threads, @mentions of people with a role on the system (with an email when mail is set up), and resolving. Organization-wide assessments have none, since comments belong to a system.
- **Reassessment interval:** an applicability decision that a profile applies can set "Reassess every N months". When no assessment of it was completed within that time for a system (or for the organization), the reminder digest tells the system's ISSM and SCA (administrators, for the organization). The reminder starts 30 days before the date and is overdue after it; a system never assessed is reminded too. The interval follows the decision in force, so a business unit's or the organization's decision sets it for the systems under it.

## OSCAL for profile assessments

Each framework profile assessment can be downloaded as OSCAL 1.1.2 JSON (links on the assessment page), and both files are in its evidence package under `oscal/`:

- **assessment-results.json:** one result for the assessment, with a finding and an observation for each requirement that has a recorded result (requirements not yet assessed have none). Satisfied is "satisfied"; every other recorded result is "not-satisfied", with the result as recorded (partially satisfied, not applicable and so on) kept in a property. RAMP records no assessment method for profile results, so observations say UNKNOWN. There is no OSCAL assessment plan, so import-ap points at a placeholder. Properties outside OSCAL's own use the namespace https://ramp.invalid/ns/oscal.
- **profile-catalog.json:** the profile edition as an OSCAL catalog. Headings become groups and requirements become controls, with an OSCAL-safe ID (identifiers starting with a digit get "req-") and the original identifier as the label. Findings point at each control's statement part. Requirement text is included only for openly licensed content (such as the bundled CSF 2.0 and ASVS); otherwise identifiers and titles only.
- **Checked against NIST:** the structure against NIST's OSCAL 1.1.2 reference, and the enumerated values against NIST's metaschema source (oscal_assessment-common, v1.1.2). Both files are also validated in the test suite against NIST's published OSCAL 1.1.2 JSON schemas (catalog and assessment results). That found and fixed two cases: empty observation and finding lists for an assessment with nothing recorded yet, and empty property values for a requirement recorded without an implementation note or evidence. The finding target type "statement-id" and the states "satisfied" and "not-satisfied" are the allowed values. "UNKNOWN" is an allowed observation method; NIST describes it as for converted content whose method can't be identified, which is the case here since RAMP records no method. Validating the files with NIST's oscal-cli before submitting them is still good practice.
- **Review history:** the evidence package also includes review-history.csv, with every submission, return, approval and reopening.
