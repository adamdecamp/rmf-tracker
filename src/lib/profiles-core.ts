// Framework profiles beyond NIST SP 800-53 / 800-171 / CMMC: a versioned library of requirement sets loaded from
// customer-provided licensed content (or openly licensed publications), a shared library of internal controls, and
// reviewed many-to-many mappings between them. Pure.
//
// What this module does not do: decide compliance. Coverage here says how many requirements have a reviewed
// mapping to an internal control. It is not an assessment result, an audit opinion or a certification.

/** What kind of thing a profile is, so a law is never shown as if it were a control catalog. */
export const PROFILE_KINDS = [
  "Control framework", "Management system standard", "Attestation criteria", "Configuration benchmark",
  "Verification standard", "Industry security standard", "Agency policy", "Guidance", "Law or regulation", "Other",
] as const;
export type ProfileKind = (typeof PROFILE_KINDS)[number];

/** Where a profile's text came from. Licensed text the app cannot redistribute is always customer-provided. */
export const CONTENT_ORIGINS = ["Customer-provided", "Openly licensed", "Identifiers only"] as const;

export const REQ_KINDS = ["Domain", "Requirement", "Control", "Safeguard", "Objective"] as const;
export type ReqKind = (typeof REQ_KINDS)[number];

export const RELATIONS = ["Full", "Partial", "Supporting"] as const;
export type Relation = (typeof RELATIONS)[number];
export const CONFIDENCE = ["Low", "Medium", "High"] as const;
export const REVIEW = ["Awaiting review", "Accepted", "Rejected"] as const;
export type Review = (typeof REVIEW)[number];

/** Who issues a profile, as a short code to filter by (the publisher field keeps the full name). */
export const ISSUING_ORGS = ["Access Board", "AICPA", "Army", "California", "CIS", "CISA", "CMS", "CSA", "DAF", "DCSA", "DHS", "DISA", "DOC", "DoD", "DOE", "DOI", "DOJ", "DOL", "DON", "DOS", "DOT", "ED", "EPA", "EU", "FBI", "FCC", "FDIC", "FTC", "GSA", "HHS", "HITRUST", "HUD", "IRS", "ISA/IEC", "ISACA", "ISO", "ISO/IEC", "NARA", "NASA", "NERC", "NIST", "NNSA", "NRC", "NSA", "NSF", "OMB", "OPM", "OWASP", "PCI SSC", "PeopleCert", "SBA", "SEC", "SSA", "Treasury", "U.S. Congress", "USDA", "USMC", "USPS", "VA", "White House"] as const;
export type IssuingOrg = (typeof ISSUING_ORGS)[number];

/**
 * The profiles this app is meant to carry, with what governs their content. None is bundled: each needs the
 * customer's licensed copy or an openly licensed file imported. Notes name the publisher's terms in general; check
 * the publisher for the current terms before importing.
 */
export const KNOWN_FAMILIES: { family: string; title: string; publisher: string; issuer: IssuingOrg; kind: ProfileKind; priority: "Priority" | "Optional"; license: string; notes?: string; bundled?: string;
  /** The current revision where it is known (not read from the document); blank until an edition is imported. */ revision?: string;
  /** What to check by hand before relying on the entry: a name, a version or an expiry not confirmed from the source. */ verify?: string }[] = [
  { family: "iso-27001", title: "ISO/IEC 27001", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Management system standard", priority: "Priority", license: "Copyrighted by ISO; import your purchased copy." , notes: "Clauses 4 to 10 and Annex A are separate parts; keep the edition (2013 or 2022) and any amendment." },
  { family: "soc2-tsc", title: "SOC 2: Trust Services Criteria", publisher: "AICPA", issuer: "AICPA", kind: "Attestation criteria", priority: "Priority", license: "Copyrighted by the AICPA; import your licensed copy.", notes: "Criteria for a CPA's examination; Type 1 and Type 2 reports differ (a point in time or a period)." },
  { family: "cis-controls", title: "CIS Critical Security Controls", publisher: "Center for Internet Security", issuer: "CIS", kind: "Control framework", priority: "Priority", license: "Published by CIS under its own license terms; download from CIS and import.", notes: "Keep the version (for example v8.1) and the implementation groups." },
  { family: "cis-benchmarks", title: "CIS Benchmarks", publisher: "Center for Internet Security", issuer: "CIS", kind: "Configuration benchmark", priority: "Priority", license: "Per-product documents under CIS terms; import the benchmark for the exact product and version.", notes: "Record the product, benchmark version and profile (Level 1, Level 2, STIG) as the edition." },
  { family: "pci-dss", title: "PCI DSS", publisher: "PCI Security Standards Council", issuer: "PCI SSC", kind: "Industry security standard", priority: "Priority", license: "Under the PCI SSC license agreement; import your copy.", notes: "A contractual industry standard, not a law. Keep the version (for example 4.0.1)." },
  { family: "owasp-asvs", title: "OWASP Application Security Verification Standard", publisher: "OWASP Foundation", issuer: "OWASP", kind: "Verification standard", priority: "Priority", license: "Openly licensed by OWASP (Creative Commons); the official files can be imported as they are.", notes: "Keep the version (4.0.3 or 5.0) and the verification levels.", bundled: "5.0.0" },
  { family: "nist-csf", title: "NIST Cybersecurity Framework", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Priority", license: "A U.S. Government work; NIST publishes the Core in machine-readable form.", notes: "CSF 2.0 (February 2024) adds the Govern function; keep 1.1 and 2.0 apart.", bundled: "2.0" },
  { family: "dhs-4300a", title: "DHS 4300A: IT System Security Program, Sensitive Systems", publisher: "U.S. Department of Homeland Security", issuer: "DHS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work published by DHS.", notes: "DHS's policy directive for its sensitive (unclassified) systems, written around the NIST SP 800-53 Rev. 5 families. Keep the version (13.3 is the February 2023 issue); DHS's 800-53 baselines and parameter values (Attachment CC) are a separate spreadsheet.", bundled: "13.3" },
  { family: "nist-sp800-172", title: "NIST SP 800-172: Enhanced Security Requirements for Protecting CUI", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Optional", license: "A U.S. Government work; NIST publishes it in machine-readable form (CPRT).", notes: "The 35 enhanced requirements for CUI in critical programs and high value assets, beyond SP 800-171. CMMC Level 3 selects 24 of them with DoD's parameters (on the CMMC pages); this is the full NIST set.", bundled: "Feb 2021" },
  { family: "nist-sp800-172a", title: "NIST SP 800-172A: Assessing Enhanced Security Requirements for CUI", publisher: "NIST", issuer: "NIST", kind: "Verification standard", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "NIST's assessment procedure for each SP 800-172 enhanced requirement, under the same IDs: determination statements (including those for organization-defined parameters) and the Examine, Interview and Test methods and objects.", bundled: "Mar 2022" },
  { family: "nist-ssdf", title: "NIST SP 800-218: Secure Software Development Framework (SSDF)", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Optional", license: "A U.S. Government work; NIST publishes it in machine-readable form (CPRT).", notes: "Secure development practices and tasks for software producers; the basis of the CISA Secure Software Development Attestation Form under OMB M-22-18. Keep the version (1.1 is February 2022).", bundled: "1.1" },
  { family: "nist-sp800-137a", title: "NIST SP 800-137A: Assessing ISCM Programs", publisher: "NIST", issuer: "NIST", kind: "Verification standard", priority: "Optional", license: "A U.S. Government work; NIST publishes the elements as a workbook.", notes: "Assessment elements for an organization's information security continuous monitoring program (SP 800-137), by ISCM process step and organizational level, with NIST's assessment procedures.", bundled: "May 2020" },
  { family: "nist-sp800-190", title: "NIST SP 800-190: Application Container Security Guide", publisher: "NIST", issuer: "NIST", kind: "Guidance", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "NIST's 2017 guidance on container security: six headline recommendations and countermeasures for image, registry, orchestrator, container, host OS and hardware risks. Recommendations, not controls.", bundled: "Sep 2017" },
  { family: "nist-sp800-210", title: "NIST SP 800-210: General Access Control Guidance for Cloud Systems", publisher: "NIST", issuer: "NIST", kind: "Guidance", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "NIST's 2020 access control guidance for IaaS, PaaS and SaaS and for collaboration between clouds, mapped by NIST to SP 800-53 Rev. 4 AC controls.", bundled: "Jul 2020" },
  { family: "nist-sp800-161", title: "NIST SP 800-161 Rev. 1: Cybersecurity Supply Chain Risk Management Practices", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "NIST's C-SCRM guidance for each SP 800-53 Rev. 5 control and enhancement it covers, with the levels it applies at, the C-SCRM baseline and flow-down controls, and NIST's own C-SCRM controls (MA-8, SR-13). Keep the update (Update 1 is November 2024).", bundled: "Rev. 1 Upd. 1" },
  { family: "nist-sp800-146", title: "NIST SP 800-146: Cloud Computing Synopsis and Recommendations", publisher: "NIST", issuer: "NIST", kind: "Guidance", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "NIST's 2012 guidance for cloud consumers: its recommendations on service agreements, SaaS, PaaS and IaaS, and its general recommendations (management, data governance, security and reliability, virtual machines, software). Recommendations, not controls; FISMA and SP 800-53 still apply.", bundled: "May 2012" },
  { family: "dod-cmmc-l1-guide", title: "DoD CMMC Assessment Guide: Level 1", publisher: "DoD CIO", issuer: "DoD", kind: "Guidance", priority: "Optional", license: "A U.S. Government work published by the DoD CIO (approved for public release).", notes: "DoD's guidance for each of the 15 Level 1 requirements (FAR 52.204-21), under the CMMC IDs (AC.L1-b.1.i …): its Further Discussion, examples, Potential Assessment Considerations and Key References. Keep the version (2.13 is September 2024).", bundled: "2.13" },
  { family: "dod-cmmc-l2-guide", title: "DoD CMMC Assessment Guide: Level 2", publisher: "DoD CIO", issuer: "DoD", kind: "Guidance", priority: "Optional", license: "A U.S. Government work published by the DoD CIO (approved for public release).", notes: "DoD's guidance to CMMC Level 2 assessors for each of the 110 requirements, under the CMMC IDs (AC.L2-3.1.1 …): its Further Discussion, examples, Potential Assessment Considerations and Key References. Keep the version (2.13 is September 2024).", bundled: "2.13" },
  { family: "doe-c2m2", title: "C2M2: Cybersecurity Capability Maturity Model", publisher: "U.S. Department of Energy", issuer: "DOE", kind: "Control framework", priority: "Optional", license: "Released by DOE with unlimited U.S. Government rights, and others are authorized to use and reproduce it.", notes: "DOE's maturity model for energy sector (and other) organizations: 356 practices in 10 domains, each at a maturity indicator level (MIL1 to MIL3). Keep the version (2.1 is June 2022).", bundled: "2.1" },
  { family: "doe-o205-1", title: "DOE O 205.1D: Department of Energy Cybersecurity Program", publisher: "U.S. Department of Energy", issuer: "DOE", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work published in the DOE Directives library.", notes: "DOE's cybersecurity Order, organized by the NIST CSF functions, with its Contractor Requirements Document (Attachment 1) for M&O and other contractors and its VDP, NSS and portable device attachments. Keep the letter (D is April 2024); NNSA's supplemental directive is separate.", bundled: "205.1D" },
  { family: "nnsa-sd205-1", title: "NNSA SD 205.1: Baseline Cybersecurity Program", publisher: "National Nuclear Security Administration", issuer: "NNSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work published by NNSA.", notes: "NNSA's supplemental directive to DOE O 205.1B for NNSA elements and its M&O contractors (Attachment A is the CRD), with incident management and restricted data transmission attachments. The July 2017 issue predates DOE O 205.1D; keep the approval date.", bundled: "Jul 2017" },
  { family: "csa-ccm", title: "CSA Cloud Controls Matrix (with CAIQ)", publisher: "Cloud Security Alliance", issuer: "CSA", kind: "Control framework", priority: "Optional", license: "Under CSA terms; download from CSA and import.", notes: "STAR is CSA's assurance program built on the CCM and CAIQ." },
  { family: "hitrust-csf", title: "HITRUST CSF", publisher: "HITRUST Alliance", issuer: "HITRUST", kind: "Control framework", priority: "Optional", license: "Licensed by HITRUST; import your licensed copy.", notes: "HITRUST assessments (e1, i1, r2) are programs with their own scoring; keep the assessment type." },
  { family: "isa-62443", title: "ISA/IEC 62443", publisher: "ISA / IEC", issuer: "ISA/IEC", kind: "Industry security standard", priority: "Optional", license: "Copyrighted by ISA and IEC; import your purchased parts.", notes: "A series of parts (for example 3-3 system requirements); import each part you use." },
  { family: "iso-27701", title: "ISO/IEC 27701", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Management system standard", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy." },
  { family: "iso-27017", title: "ISO/IEC 27017", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Control framework", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy." },
  { family: "iso-27018", title: "ISO/IEC 27018", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Control framework", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy." },
  { family: "iso-22301", title: "ISO 22301", publisher: "ISO", issuer: "ISO", kind: "Management system standard", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy." },
  { family: "iso-42001", title: "ISO/IEC 42001", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Management system standard", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy." },
  { family: "dfars-252.204-7012", title: "DFARS 252.204-7012: Safeguarding Covered Defense Information and Cyber Incident Reporting", publisher: "DoD", issuer: "DoD", kind: "Law or regulation", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A DoD contract clause (48 CFR); it requires NIST SP 800-171 for covered defense information and cyber incident reporting. Separate from the CMMC clause (252.204-7021), which the CMMC pages cover.", bundled: "May 2024" },
  { family: "fisma", title: "FISMA: Federal Information Security Modernization Act", publisher: "U.S. Congress", issuer: "U.S. Congress", kind: "Law or regulation", priority: "Optional", license: "A U.S. statute, not subject to copyright.", notes: "The statute behind agency security programs and annual reporting. Its yearly metrics come from OMB and CISA, not the Act itself." },
  { family: "dcsa-daapm", title: "DCSA Assessment and Authorization Process Manual (DAAPM)", publisher: "Defense Counterintelligence and Security Agency", issuer: "DCSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; check its distribution statement before importing.", notes: "DCSA's process for authorizing classified systems at cleared contractors under the NISP." },
  { family: "nispom-32cfr117", title: "NISPOM: National Industrial Security Program Operating Manual (32 CFR Part 117)", publisher: "DoD", issuer: "DoD", kind: "Law or regulation", priority: "Optional", license: "A U.S. regulation (eCFR), not subject to copyright.", notes: "Requirements for cleared contractors protecting classified information. RAMP already cites 117.15 for closed areas on the Facilities pages.", bundled: "Aug 2021" },
  { family: "fbi-cjis", title: "FBI CJIS Security Policy", publisher: "FBI Criminal Justice Information Services Division", issuer: "FBI", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Requirements for systems that access criminal justice information (CJISSECPOL).", bundled: "6.1 (Jun 2026)" },
  { family: "omb-a-130", title: "OMB Circular A-130: Managing Information as a Strategic Resource", publisher: "Office of Management and Budget", issuer: "OMB", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Federal policy for information resources; its Appendix I covers security and privacy programs. RAMP's privacy checks already cite it.", bundled: "Jul 2016" },
  { family: "omb-m-22-09", title: "OMB M-22-09: Moving the U.S. Government Toward Zero Trust Cybersecurity Principles", publisher: "Office of Management and Budget", issuer: "OMB", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The federal zero trust strategy. The DoD Zero Trust overlays (Zero Trust pages) are a separate DoD product.", bundled: "Jan 2022" },
  { family: "omb-m-21-31", title: "OMB M-21-31: Improving the Federal Government's Investigative and Remediation Capabilities", publisher: "Office of Management and Budget", issuer: "OMB", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Event logging requirements, set as maturity tiers." },
  { family: "omb-m-22-18", title: "OMB M-22-18: Enhancing the Security of the Software Supply Chain through Secure Software Development Practices", publisher: "Office of Management and Budget", issuer: "OMB", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Secure software attestation, built on the SSDF (SP 800-218). OMB M-23-16 updated it; the Supply chain tab records the attestation itself." },
  { family: "eo-14028", title: "Executive Order 14028: Improving the Nation's Cybersecurity", publisher: "The White House", issuer: "White House", kind: "Law or regulation", priority: "Optional", license: "A U.S. Government work, not subject to copyright.", notes: "Record the amendments in force with the edition when importing.", bundled: "May 2021 (as issued)" },
  { family: "fips-201", title: "FIPS 201: Personal Identity Verification (PIV) of Federal Employees and Contractors (HSPD-12)", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "The PIV standard that implements HSPD-12." },
  { family: "cui-32cfr2002", title: "CUI Program (32 CFR Part 2002)", publisher: "National Archives and Records Administration (ISOO)", issuer: "NARA", kind: "Law or regulation", priority: "Optional", license: "A U.S. regulation (eCFR), not subject to copyright.", notes: "The executive branch CUI program. RAMP already checks its Moderate confidentiality floor (2002.14) at registration.", bundled: "Dec 2016" },
  { family: "cisa-tic-3", title: "CISA Trusted Internet Connections (TIC) 3.0", publisher: "Cybersecurity and Infrastructure Security Agency", issuer: "CISA", kind: "Guidance", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "TIC 3.0's security capabilities and use cases for agency network traffic.", bundled: "Security Capabilities Catalog 3.3 (Sep 2026)" },
  { family: "cisa-hva-overlay", title: "CISA High Value Asset (HVA) Control Overlay", publisher: "Cybersecurity and Infrastructure Security Agency", issuer: "CISA", kind: "Control framework", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "An overlay of SP 800-53 controls for high value assets. It can become a selectable overlay, like CMS's HVA overlay, only once its control list is built in from CISA's file." },
  { family: "section-508", title: "Section 508: ICT Accessibility Standards", publisher: "U.S. Access Board", issuer: "Access Board", kind: "Law or regulation", priority: "Optional", license: "A U.S. Government work, not subject to copyright.", notes: "Accessibility requirements for federal information and communication technology.", bundled: "Mar 2018" },
  { family: "dodi-8500.01", title: "DoDI 8500.01: Cybersecurity", publisher: "DoD", issuer: "DoD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DoD's cybersecurity policy. RAMP cites it for NIAP-evaluated products.", bundled: "Mar 2014 (Change 1, Oct 2019)" },
  { family: "dod-cc-srg", title: "DoD Cloud Computing Security Requirements Guide", publisher: "DISA", issuer: "DISA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DoD's requirements for cloud services by impact level (IL2, IL4, IL5, IL6). The registration profile already records a system's impact level.", bundled: "CSP SRG V1R7 (Jun 2026)" },
  { family: "dodi-5200.48", title: "DoDI 5200.48: Controlled Unclassified Information (CUI)", publisher: "DoD", issuer: "DoD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DoD's CUI program: marking, safeguarding and dissemination.", bundled: "Mar 2020" },
  { family: "dodm-5200.01", title: "DoDM 5200.01: DoD Information Security Program", publisher: "DoD", issuer: "DoD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Several volumes; keep the volume and change with the edition. RAMP already cites Volume 3 for open storage areas." },
  { family: "dodi-8582.01", title: "DoDI 8582.01: Security of Non-DoD Information Systems Processing Unclassified Nonpublic DoD Information", publisher: "DoD", issuer: "DoD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Safeguarding DoD information on non-DoD systems.", bundled: "Dec 2019" },
  { family: "dod-8140", title: "DoD 8140 series: Cyber Workforce Qualification", publisher: "DoD", issuer: "DoD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Keep which issuance (directive, instruction or manual) with the edition. RAMP's A.U.D.I.T. module already tracks 8140 qualification memos.", bundled: "DoDD 8140.01 (Oct 2020) + DoDM 8140.03 (Feb 2023)" },
  { family: "army-ar-25-2", title: "Army Regulation 25-2: Army Cybersecurity", publisher: "Department of the Army", issuer: "Army", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Army's cybersecurity regulation.", bundled: "Apr 2019 (rev. Feb 2023)" },
  { family: "secnav-5239", title: "SECNAVINST 5239.3 / SECNAV M-5239.3: Department of the Navy Cybersecurity", publisher: "Department of the Navy", issuer: "DON", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; check its distribution statement before importing.", notes: "The DON's cybersecurity policy (instruction) and manual.", bundled: "5239.3C (May 2016) + M-5239.3 (Apr 2022)" },
  { family: "mco-5239.2", title: "MCO 5239.2: Marine Corps Cybersecurity", publisher: "U.S. Marine Corps", issuer: "USMC", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Marine Corps' cybersecurity order.", bundled: "5239.2B (Nov 2015)" },
  { family: "dafi-17-101", title: "DAFI 17-101: Risk Management Framework for Department of the Air Force Information Technology", publisher: "Department of the Air Force", issuer: "DAF", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Air Force and Space Force implementation of the RMF." },
  { family: "nsa-csfc", title: "NSA Commercial Solutions for Classified (CSfC) Capability Packages", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Requirements for layered commercial solutions protecting classified data; one capability package per solution type. RAMP's inventory already records CSfC approval. Each capability package and annex RAMP bundles has its own entry (nsa-csfc-…)." },
  { family: "nsa-csfc-ma-cp", title: "NSA CSfC Mobile Access Capability Package", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC capability package for mobile access to classified networks from end user devices.", bundled: "MA CP 2.8.0 (Mar 2026)" },
  { family: "nsa-csfc-dar-cp", title: "NSA CSfC Data-at-Rest Capability Package", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC capability package for protecting classified data at rest on end user devices with layered encryption.", bundled: "DAR CP 5.1.0 (Mar 2026)" },
  { family: "nsa-csfc-km-annex", title: "NSA CSfC Key Management Requirements Annex", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC annex of PKI and certificate management requirements that the capability packages point to.", bundled: "KM Annex 3.0.0 (Mar 2026)" },
  { family: "nsa-csfc-skm-annex", title: "NSA CSfC Symmetric Key Management Requirements Annex", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC annex of requirements for pre-shared keys (PSKs) and the Key Generation Solutions that produce them.", bundled: "SKM Annex 3.0.0 (Mar 2026)" },
  { family: "nsa-csfc-cm-annex", title: "NSA CSfC Continuous Monitoring Annex", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC annex of monitoring point, logging and SIEM requirements for CSfC solutions.", bundled: "CM Annex 2.0.0 (Sep 2026)" },
  { family: "nsa-csfc-wids-annex", title: "NSA CSfC WIDS/WIPS Annex", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC annex of wireless intrusion detection and prevention requirements for solutions with a WLAN Access System.", bundled: "WIDS/WIPS Annex 2.0.0 (Mar 2024)" },
  { family: "nsa-csfc-msc-cp", title: "NSA CSfC Multi-Site Connectivity Capability Package", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC capability package for connecting classified sites over untrusted networks with layered IPsec or MACsec.", bundled: "MSC CP 1.3.0 (Mar 2026)" },
  { family: "nsa-csfc-eg-annex", title: "NSA CSfC Enterprise Gray Implementation Requirements Annex", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC annex for running the gray (between-layers) network of CSfC solutions as an enterprise service.", bundled: "EG Annex 1.2.0 (Mar 2026)" },
  { family: "nsa-csfc-wlan-cp", title: "NSA CSfC Campus WLAN Capability Package", publisher: "National Security Agency", issuer: "NSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The CSfC capability package for classified wireless LANs on a campus: two nested encryption layers (WPA3 and IPsec) between end user devices and the enterprise.", bundled: "Campus WLAN CP 3.2.0 (Mar 2026)" },
  { family: "va-6500", title: "VA Enterprise Directive 6500: VA Cybersecurity Program", publisher: "U.S. Department of Veterans Affairs", issuer: "VA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The VA's cybersecurity program directive. VA Handbook 6500 (the RMF for VA information systems) and the rest of the 6500 series are listed separately.", bundled: "Sep 2026" },
  { family: "va-handbook-6500", title: "VA Handbook 6500: Risk Management Framework for VA Information Systems", publisher: "U.S. Department of Veterans Affairs", issuer: "VA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The VA's RMF procedures and control requirements, implementing VA Directive 6500." },
  { family: "va-handbook-6500.6", title: "VA Handbook 6500.6: Contract Security", publisher: "U.S. Department of Veterans Affairs", issuer: "VA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Security requirements for VA contracts that involve VA information or systems; part of the 6500 series." },
  { family: "irs-pub-1075", title: "IRS Publication 1075: Tax Information Security Guidelines", publisher: "Internal Revenue Service", issuer: "IRS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Safeguards for federal tax information (FTI), written around SP 800-53. The CMS ARS workbook's FTI overlay is not bundled.", bundled: "Rev. 11-2021" },
  { family: "treasury-tdp-85-01", title: "Treasury TD P 85-01: Treasury Information Technology Security Program", publisher: "U.S. Department of the Treasury", issuer: "Treasury", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; check its distribution statement before importing.", notes: "Treasury's IT security program publication.", verify: "Confirm this is still Treasury's current publication." },
  { family: "cms-is2p2", title: "CMS Information Systems Security and Privacy Policy (IS2P2)", publisher: "Centers for Medicare & Medicaid Services", issuer: "CMS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "CMS's security and privacy policy; the ARS (already built in as baselines) holds its control requirements.", bundled: "Reviewed Jul 2026" },
  { family: "cms-mars-e", title: "CMS MARS-E: Minimum Acceptable Risk Standards for Exchanges", publisher: "Centers for Medicare & Medicaid Services", issuer: "CMS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Security and privacy standards for ACA exchanges and their partners.", verify: "CMS may have replaced MARS-E; check before importing." },
  { family: "dos-12-fam-600", title: "12 FAM 600: Information Security Technology (Department of State)", publisher: "U.S. Department of State", issuer: "DOS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The State Department's information security chapter of the Foreign Affairs Manual.", bundled: "CT:DS-449" },
  { family: "nasa-npr-2810", title: "NASA NPR 2810.1: Security of Information and Information Systems", publisher: "NASA", issuer: "NASA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "NASA's procedural requirements for information security, implementing NPD 2810.1.", revision: "Rev. F", verify: "Reported to expire in January 2027; check for its replacement.", bundled: "Rev. F (Change 1)" },
  { family: "dhs-4300a-handbook", title: "DHS 4300A Sensitive Systems Handbook", publisher: "U.S. Department of Homeland Security", issuer: "DHS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DHS's handbook for its sensitive systems, beside Policy Directive 4300A (bundled as dhs-4300a).", verify: "DHS may no longer issue the handbook separately from Policy Directive 4300A; confirm the current document." },
  { family: "dhs-4300b", title: "DHS 4300B: National Security Systems Policy", publisher: "U.S. Department of Homeland Security", issuer: "DHS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; check its distribution statement before importing.", notes: "DHS's policy for its national security systems." },
  { family: "hhs-is2p", title: "HHS IS2P: HHS information security and privacy policy", publisher: "U.S. Department of Health and Human Services", issuer: "HHS", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "HHS's department-wide security and privacy policy; CMS's IS2P2 and ARS build on it.", verify: "Confirm the document's full title and current version." },
  { family: "doj-order-0904", title: "DOJ Order 0904: Cybersecurity Program", publisher: "U.S. Department of Justice", issuer: "DOJ", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Justice Department's cybersecurity program order. It replaces DOJ Order 2640.2F.", bundled: "Nov 2023" },
  { family: "nasa-npd-2810", title: "NASA NPD 2810.1", publisher: "NASA", issuer: "NASA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "NASA's policy directive for information security, implemented by NPR 2810.1." },
  { family: "nasa-its-hbk-2810", title: "NASA ITS-HBK 2810 handbooks", publisher: "NASA", issuer: "NASA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "NASA's IT security handbooks under NPR 2810.1; keep which handbook with the edition." },
  { family: "usda-dm-3505-005", title: "USDA DM 3505-005: Cybersecurity Incident Management Procedures", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Manual from USDA's Office of the Chief Information Officer.", verify: "Expired November 30, 2023 by its own date; check usda.gov for a replacement.", bundled: "Nov 2018" },
  { family: "usda-dr-3500", title: "USDA DR 3500 series", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "USDA's departmental regulations for information security; keep which regulation with the edition." },
  { family: "usda-dr-3505-003", title: "USDA DR 3505-003: Access Control for Information and Information Systems", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Aug 2026" },
  { family: "usda-dr-3505-005", title: "USDA DR 3505-005: Cybersecurity Incident Management", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", verify: "Expired November 30, 2023 by its own date; check usda.gov for a replacement.", bundled: "Nov 2018" },
  { family: "usda-dr-3515-001", title: "USDA DR 3515-001: Use of Web Measurement and Customization Technologies", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Oct 2011" },
  { family: "usda-dr-3515-002", title: "USDA DR 3515-002: Privacy Policy and Compliance for Personally Identifiable Information (PII)", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", verify: "Expired October 30, 2025 by its own date; check usda.gov for a replacement.", bundled: "Oct 2020" },
  { family: "usda-dr-3515-003", title: "USDA DR 3515-003: Social Security Number Collection, Use, and Display Reduction", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jul 2026" },
  { family: "usda-dr-3520-002", title: "USDA DR 3520-002: Configuration Management", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", verify: "Expired July 17, 2024 by its own date; check usda.gov for a replacement.", bundled: "Jul 2019" },
  { family: "usda-dr-3530-004", title: "USDA DR 3530-004: Firewall Security", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jun 2026" },
  { family: "usda-dr-3530-006", title: "USDA DR 3530-006: Scanning and Remediation of Configuration and Patch Vulnerabilities", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jul 2026" },
  { family: "usda-dr-3530-007", title: "USDA DR 3530-007: Encryption Security and Public Key Infrastructure", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Aug 2024" },
  { family: "usda-dr-3530-008", title: "USDA DR 3530-008: Mainframe Security", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "May 2026" },
  { family: "usda-dr-3540-004", title: "USDA DR 3540-004: Information and Communication Technology (ICT) Supply Chain Risk Management (SCRM)", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "May 2023" },
  { family: "usda-dr-3540-005", title: "USDA DR 3540-005: Cybersecurity Risk Management Framework", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jun 2026" },
  { family: "usda-dr-3545-001", title: "USDA DR 3545-001: Information Security Awareness (ISA) Program", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Sep 2026" },
  { family: "usda-dr-3545-003", title: "USDA DR 3545-003: Suitability Requirements Permitting Personnel Access to Information Systems", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", verify: "Expired September 16, 2026 by its own date; check usda.gov for a replacement.", bundled: "Sep 2021" },
  { family: "usda-dr-3571-001", title: "USDA DR 3571-001: Information System Contingency and Disaster Recovery Planning", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Oct 2026" },
  { family: "usda-dr-3575-002", title: "USDA DR 3575-002: System and Information Integrity", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jun 2026" },
  { family: "usda-dr-3575-003", title: "USDA DR 3575-003: Information Systems Log Retention Requirements", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", bundled: "Jul 2022" },
  { family: "usda-dr-3575-004", title: "USDA DR 3575-004: Information Technology Security Baselines and Security Control Tailoring", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "USDA's IT security baselines and security and privacy control tailoring.", bundled: "Nov 2023" },
  { family: "usda-dr-3580-004", title: "USDA DR 3580-004: Securing Remote Access to USDA Information Systems and Client Devices", publisher: "U.S. Department of Agriculture", issuer: "USDA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "A Departmental Regulation from USDA's Office of the Chief Information Officer.", verify: "Expired November 30, 2023 by its own date; check usda.gov for a replacement.", bundled: "Nov 2018" },
  { family: "dot-order-1351.37", title: "DOT Order 1351.37", publisher: "U.S. Department of Transportation", issuer: "DOT", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DOT's departmental cybersecurity order; the Departmental Cybersecurity Compendium supplements it." },
  { family: "dot-cyber-compendium", title: "DOT Departmental Cybersecurity Compendium", publisher: "U.S. Department of Transportation", issuer: "DOT", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "DOT's supplement to Order 1351.37." },
  { family: "doc-ecp", title: "DOC Enterprise Cybersecurity Policy (ECP)", publisher: "U.S. Department of Commerce", issuer: "DOC", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Commerce's enterprise cybersecurity policy.", bundled: "Version 1.1 (Sep 2022)" },
  { family: "doc-itsbp", title: "DOC IT Security Baseline Policy (ITSBP)", publisher: "U.S. Department of Commerce", issuer: "DOC", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "Commerce's IT security baseline policy." },
  { family: "doi-375-dm-19", title: "DOI 375 DM 19: Information Security Program", publisher: "U.S. Department of the Interior", issuer: "DOI", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Interior Departmental Manual chapter on information security.", bundled: "Mar 2012 (#3941)" },
  { family: "dol-csh", title: "DOL Computer Security Handbook", publisher: "U.S. Department of Labor", issuer: "DOL", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Labor Department's computer security handbook." },
  { family: "dol-ebsa-cyber", title: "EBSA Cybersecurity Program Best Practices", publisher: "U.S. Department of Labor, Employee Benefits Security Administration", issuer: "DOL", kind: "Guidance", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "EBSA's twelve cybersecurity best practices for ERISA plan recordkeepers and other service providers, and for the plan fiduciaries who hire them.", bundled: "Sep 2024" },
  { family: "ed-acsd-ocio-004", title: "ACSD-OCIO-004: Cybersecurity Policy", publisher: "U.S. Department of Education", issuer: "ED", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Education Department's cybersecurity policy. It replaces OCIO-01.", bundled: "Apr 2019 (rev. Jan 2023)" },
  { family: "ed-it-standards", title: "ED IT control-family standards (ED-01 overlays)", publisher: "U.S. Department of Education", issuer: "ED", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The Education Department's IT standards by control family." },
  { family: "hud-2400.25", title: "HUD Handbook 2400.25", publisher: "U.S. Department of Housing and Urban Development", issuer: "HUD", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "HUD's IT security handbook.", revision: "Rev. 5", bundled: "Rev. 5.0" },
  { family: "gsa-cio-2100.1", title: "GSA Order CIO 2100.1", publisher: "General Services Administration", issuer: "GSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "GSA's IT security policy order; the CIO-IT Security procedural guides implement it.", bundled: "2100.1R (Jun 2026)" },
  { family: "gsa-it-security-guides", title: "GSA CIO-IT Security procedural guides", publisher: "General Services Administration", issuer: "GSA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "GSA's numbered IT security procedural guides (for example 06-30 and 14-68); keep which guide with the edition." },
  { family: "epa-cio-2150.6", title: "EPA CIO 2150.6", publisher: "Environmental Protection Agency", issuer: "EPA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "EPA's information security policy; the CIO 2150-P procedures implement it.", bundled: "Feb 2024" },
  { family: "epa-cio-2150-p", title: "EPA CIO 2150-P procedures", publisher: "Environmental Protection Agency", issuer: "EPA", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "EPA's information security procedures; keep which procedure with the edition." },
  { family: "nrc-md-12.5", title: "NRC Management Directive 12.5", publisher: "U.S. Nuclear Regulatory Commission", issuer: "NRC", kind: "Agency policy", priority: "Optional", license: "A U.S. Government work; import the issuer's official text.", notes: "The NRC's management directive for its cybersecurity program.", bundled: "Oct 2020 (DT-20-11)" },
  { family: "ssa-cyber-policy", title: "SSA cybersecurity policy (to be identified)", publisher: "Social Security Administration", issuer: "SSA", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Social Security Administration's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "opm-cyber-policy", title: "OPM cybersecurity policy (to be identified)", publisher: "Office of Personnel Management", issuer: "OPM", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Office of Personnel Management's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "sba-cyber-policy", title: "SBA cybersecurity policy (to be identified)", publisher: "Small Business Administration", issuer: "SBA", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Small Business Administration's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "nsf-cyber-policy", title: "NSF cybersecurity policy (to be identified)", publisher: "National Science Foundation", issuer: "NSF", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the National Science Foundation's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "usps-cyber-policy", title: "USPS cybersecurity policy (to be identified)", publisher: "U.S. Postal Service", issuer: "USPS", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the U.S. Postal Service's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "sec-cyber-policy", title: "SEC cybersecurity policy (to be identified)", publisher: "Securities and Exchange Commission", issuer: "SEC", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Securities and Exchange Commission's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "fdic-cyber-policy", title: "FDIC cybersecurity policy (to be identified)", publisher: "Federal Deposit Insurance Corporation", issuer: "FDIC", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Federal Deposit Insurance Corporation's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "ftc-cyber-policy", title: "FTC cybersecurity policy (to be identified)", publisher: "Federal Trade Commission", issuer: "FTC", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Federal Trade Commission's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "fcc-cyber-policy", title: "FCC cybersecurity policy (to be identified)", publisher: "Federal Communications Commission", issuer: "FCC", kind: "Agency policy", priority: "Optional", license: "Check the agency's terms before importing.", notes: "A placeholder for the Federal Communications Commission's own cybersecurity policy.", verify: "Placeholder: the governing document isn't identified yet. Find it, then correct the title and family key." },
  { family: "iso-27002", title: "ISO/IEC 27002", publisher: "ISO/IEC", issuer: "ISO/IEC", kind: "Control framework", priority: "Optional", license: "Copyrighted by ISO; import your purchased copy.", notes: "Guidance for the controls in ISO/IEC 27001 Annex A; keep the edition." },
  { family: "isaca-cobit", title: "COBIT", publisher: "ISACA", issuer: "ISACA", kind: "Control framework", priority: "Optional", license: "Copyrighted by ISACA; import your licensed copy.", notes: "Governance and management objectives for enterprise IT." },
  { family: "itil", title: "ITIL", publisher: "PeopleCert (AXELOS)", issuer: "PeopleCert", kind: "Other", priority: "Optional", license: "Copyrighted by its publisher; import your licensed copy.", notes: "IT service management practices, not a security control set." },
  { family: "hipaa-security-rule", title: "HIPAA Security Rule and HITECH (45 CFR Part 164)", publisher: "U.S. Department of Health and Human Services", issuer: "HHS", kind: "Law or regulation", priority: "Optional", license: "A U.S. regulation (eCFR), not subject to copyright.", notes: "Safeguards for electronic protected health information (45 CFR Part 164 Subpart C); HITECH added breach notification (Subpart D) and enforcement. The bundled edition is the Security Rule only.", bundled: "Nov 2020" },
  { family: "sox-itgc", title: "Sarbanes-Oxley (SOX) IT general controls", publisher: "U.S. Congress", issuer: "U.S. Congress", kind: "Law or regulation", priority: "Optional", license: "The Act is a U.S. statute; ITGC sets come from your auditor or framework (often COSO), so import your own.", notes: "SOX itself names no IT controls; organizations test IT general controls for internal control over financial reporting." },
  { family: "glba-safeguards", title: "GLBA Safeguards (Gramm-Leach-Bliley Act)", publisher: "U.S. Congress", issuer: "U.S. Congress", kind: "Law or regulation", priority: "Optional", license: "A U.S. statute and regulations, not subject to copyright.", notes: "Safeguards for customer financial information; the implementing rule depends on the regulator (for example the FTC Safeguards Rule).", bundled: "FTC May 2024" },
  { family: "nerc-cip", title: "NERC Critical Infrastructure Protection (CIP) Standards", publisher: "North American Electric Reliability Corporation", issuer: "NERC", kind: "Industry security standard", priority: "Optional", license: "Published by NERC under its own terms; download from NERC and import.", notes: "Mandatory standards for the bulk electric system; each standard is versioned separately." },
  { family: "eu-gdpr", title: "EU General Data Protection Regulation (GDPR)", publisher: "European Union", issuer: "EU", kind: "Law or regulation", priority: "Optional", license: "EU legislation; reuse of the official text is generally permitted. Check EUR-Lex terms.", notes: "Regulation (EU) 2016/679.", bundled: "2016/679" },
  { family: "ccpa-cpra", title: "California Consumer Privacy Act, as amended by the CPRA", publisher: "State of California", issuer: "California", kind: "Law or regulation", priority: "Optional", license: "A state statute and regulations; import the official text.", notes: "California's consumer privacy law and its regulations." },
  { family: "nist-ai-rmf", title: "NIST AI Risk Management Framework (AI RMF)", publisher: "NIST", issuer: "NIST", kind: "Control framework", priority: "Optional", license: "A U.S. Government work published by NIST.", notes: "Functions, categories and subcategories for managing AI risk (NIST AI 100-1). Keep the version (1.0 is January 2023).", bundled: "1.0" },
  { family: "eu-nis2", title: "EU NIS2 Directive", publisher: "European Union", issuer: "EU", kind: "Law or regulation", priority: "Optional", license: "EU legislation; reuse of the official text is generally permitted. Check EUR-Lex terms.", notes: "Directive (EU) 2022/2555. Member states transpose it, so national rules differ.", bundled: "2022/2555" },
  { family: "eu-dora", title: "EU Digital Operational Resilience Act (DORA)", publisher: "European Union", issuer: "EU", kind: "Law or regulation", priority: "Optional", license: "EU legislation; reuse of the official text is generally permitted. Check EUR-Lex terms.", notes: "Regulation (EU) 2022/2554 for the financial sector, with its technical standards.", bundled: "2022/2554" },
];

/** The known profiles an issuer publishes; all of them for an empty issuer. */
export const familiesByIssuer = (issuer: string) => (issuer ? KNOWN_FAMILIES.filter((k) => k.issuer === issuer) : KNOWN_FAMILIES);

export type ParsedReq = { ref: string; parent_ref: string; title: string; text: string; kind: ReqKind; sort: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const COLS: Record<string, RegExp> = {
  ref: /^(id|ref|reference|identifier|control id|requirement id|criteria|criterion|number|no)$/,
  parent: /^(parent|parent id|parent ref|group|domain id|category id)$/,
  title: /^(title|name|control|control name|requirement name|short name)$/,
  text: /^(text|description|requirement|statement|control text|criteria text|requirement text|guidance)$/,
  kind: /^(type|kind|level type)$/,
};

/** A profile spreadsheet (CSV or Excel): one row per requirement, with at least an ID column. All rows or none. */
export function parseProfileRows(rows: string[][]): { reqs: ParsedReq[]; errors: string[] } {
  const errors: string[] = [];
  const head = (rows[0] ?? []).map((c) => norm(c ?? ""));
  const at = (k: keyof typeof COLS) => head.findIndex((h) => COLS[k].test(h));
  const i = { ref: at("ref"), parent: at("parent"), title: at("title"), text: at("text"), kind: at("kind") };
  if (i.ref < 0) return { reqs: [], errors: ["No ID column: the first row needs a column named ID, Ref or Requirement ID."] };
  if (i.title < 0 && i.text < 0) return { reqs: [], errors: ["No Title or Text column: each requirement needs a title, its text, or both."] };
  const reqs: ParsedReq[] = [], seen = new Set<string>();
  rows.slice(1).forEach((r, n) => {
    const line = n + 2, cell = (j: number) => (j >= 0 ? String(r[j] ?? "").trim() : "");
    const ref = cell(i.ref);
    if (!ref && r.every((c) => !String(c ?? "").trim())) return;
    if (!ref) { errors.push(`Row ${line}: no ID.`); return; }
    if (ref.length > 60) { errors.push(`Row ${line}: ID "${ref.slice(0, 20)}…" is longer than 60 characters.`); return; }
    if (seen.has(ref)) { errors.push(`Row ${line}: ID ${ref} appears twice.`); return; }
    seen.add(ref);
    const rawKind = cell(i.kind);
    const kind = rawKind ? REQ_KINDS.find((k) => k.toLowerCase() === rawKind.toLowerCase()) : "Requirement";
    if (!kind) { errors.push(`Row ${line}: type "${rawKind}" is not one of ${REQ_KINDS.join(", ")}.`); return; }
    reqs.push({ ref, parent_ref: cell(i.parent), title: cell(i.title).slice(0, 500), text: cell(i.text).slice(0, 8000), kind, sort: reqs.length });
  });
  for (const q of reqs) if (q.parent_ref && !seen.has(q.parent_ref)) errors.push(`${q.ref}: parent ${q.parent_ref} is not in the file.`);
  if (!reqs.length && !errors.length) errors.push("The file has no requirement rows.");
  return { reqs, errors };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** An OSCAL catalog (JSON): groups become domains, controls and their sub-controls become controls. */
export function parseOscalCatalog(doc: any): { reqs: ParsedReq[]; errors: string[]; title: string; version: string } {
  const cat = doc?.catalog;
  if (!cat || typeof cat !== "object") return { reqs: [], errors: ["Not an OSCAL catalog: the file has no \"catalog\" object."], title: "", version: "" };
  const reqs: ParsedReq[] = [], seen = new Set<string>(), errors: string[] = [];
  const prose = (parts: any[] | undefined): string => (parts ?? []).filter((p) => ["statement", "item", "objective"].includes(p?.name)).map((p) => [p.prose ?? "", prose(p.parts)].filter(Boolean).join(" ")).join(" ").trim();
  const add = (id: string, parent: string, title: string, text: string, kind: ReqKind) => {
    const ref = String(id ?? "").trim();
    if (!ref) { errors.push(`An entry titled "${String(title).slice(0, 40)}" has no id.`); return; }
    if (seen.has(ref)) { errors.push(`ID ${ref} appears twice.`); return; }
    seen.add(ref); reqs.push({ ref, parent_ref: parent, title: String(title ?? "").slice(0, 500), text: text.slice(0, 8000), kind, sort: reqs.length });
  };
  const control = (c: any, parent: string) => { add(c.id, parent, c.title, prose(c.parts), "Control"); for (const s of c.controls ?? []) control(s, c.id); };
  const group = (g: any, parent: string) => { add(g.id, parent, g.title, prose(g.parts), "Domain"); for (const s of g.groups ?? []) group(s, g.id); for (const c of g.controls ?? []) control(c, g.id); };
  for (const g of cat.groups ?? []) group(g, "");
  for (const c of cat.controls ?? []) control(c, "");
  if (!reqs.length && !errors.length) errors.push("The catalog has no groups or controls.");
  return { reqs, errors, title: String(cat.metadata?.title ?? ""), version: String(cat.metadata?.version ?? "") };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type MappingLite = { req_ref: string; relation: Relation; review: Review };

/** Which requirements count: domains group requirements and are not assessed themselves. */
export const assessable = (r: { kind: string }) => r.kind !== "Domain";

/**
 * How much of a profile the control library reaches, with its denominator. Only accepted mappings count; a
 * requirement whose only mappings await review or were rejected is reported apart. This is mapping coverage, not
 * an assessment result.
 */
export function coverage(reqs: { ref: string; kind: string }[], maps: MappingLite[]) {
  const by = new Map<string, MappingLite[]>();
  for (const m of maps) by.set(m.req_ref, [...(by.get(m.req_ref) ?? []), m]);
  const out = { total: 0, full: 0, partial: 0, supporting: 0, awaiting: 0, unmapped: 0, excluded: 0 };
  const state = new Map<string, "Full" | "Partial" | "Supporting" | "Awaiting review" | "Not mapped">();
  for (const r of reqs) {
    if (!assessable(r)) { out.excluded++; continue; }
    out.total++;
    const ms = by.get(r.ref) ?? [], ok = ms.filter((m) => m.review === "Accepted");
    const s = ok.some((m) => m.relation === "Full") ? "Full" : ok.some((m) => m.relation === "Partial") ? "Partial" : ok.length ? "Supporting"
      : ms.some((m) => m.review === "Awaiting review") ? "Awaiting review" : "Not mapped";
    state.set(r.ref, s);
    if (s === "Full") out.full++; else if (s === "Partial") out.partial++; else if (s === "Supporting") out.supporting++; else if (s === "Awaiting review") out.awaiting++; else out.unmapped++;
  }
  const pct = (n: number) => (out.total ? Math.round((1000 * n) / out.total) / 10 : 0);
  const explain = out.total
    ? `${out.full} of ${out.total} requirements (${pct(out.full)}%) have an accepted full mapping to an internal control; ${out.partial} partial, ${out.supporting} supporting only, ${out.awaiting} awaiting review, ${out.unmapped} not mapped.${out.excluded ? ` ${out.excluded} domain heading(s) are not counted.` : ""} Mapping coverage says which internal controls address a requirement; it is not an assessment result.`
    : "No assessable requirements.";
  return { ...out, state, explain };
}

/** A mapping review must be by someone other than the person who proposed it (two-person review). */
export function reviewProblem(x: { review: string; createdBy: number | null; reviewer: number }): string | null {
  if (!(REVIEW as readonly string[]).includes(x.review)) return "Choose a review decision.";
  if (x.review === "Accepted" && x.createdBy === x.reviewer) return "Someone other than the person who proposed this mapping reviews it.";
  return null;
}

/* ---------- bulk sheets: library controls and mappings ---------- */

const col = (head: string[], re: RegExp) => head.findIndex((h) => re.test(norm(h)));

export type ControlSheetRow = { ref: string; title: string; statement: string; owner: string; line: number };
/** Library controls from a sheet: Control ID and Title required; Statement and Owner (username) optional. */
export function parseControlSheet(rows: string[][]): { rows: ControlSheetRow[]; errors: string[] } {
  const head = rows[0] ?? [], errors: string[] = [];
  const i = { ref: col(head, /^(control id|control|id|ref)$/), title: col(head, /^(title|name|control name)$/), st: col(head, /^(statement|description|control statement|text)$/), owner: col(head, /^(owner|owner username)$/) };
  if (i.ref < 0 || i.title < 0) return { rows: [], errors: ["The first row needs Control ID and Title columns."] };
  const out: ControlSheetRow[] = [], seen = new Set<string>();
  rows.slice(1).forEach((r, n) => {
    const line = n + 2, cell = (j: number) => (j >= 0 ? String(r[j] ?? "").trim() : "");
    if (r.every((c) => !String(c ?? "").trim())) return;
    const ref = cell(i.ref), title = cell(i.title);
    if (!ref || !title) { errors.push(`Row ${line}: needs a control ID and a title.`); return; }
    if (ref.length > 40) { errors.push(`Row ${line}: control ID longer than 40 characters.`); return; }
    if (seen.has(ref.toLowerCase())) { errors.push(`Row ${line}: control ${ref} appears twice.`); return; }
    seen.add(ref.toLowerCase());
    out.push({ ref, title: title.slice(0, 300), statement: cell(i.st).slice(0, 8000), owner: cell(i.owner), line });
  });
  if (!out.length && !errors.length) errors.push("The sheet has no control rows.");
  return { rows: out, errors };
}

export type MappingSheetRow = { control: string; family: string; edition: string; req: string; relation: Relation; rationale: string; limitations: string; confidence: string; line: number };
/**
 * Mappings from a sheet (a licensed crosswalk, or a round-tripped export): Control ID, Profile (family key),
 * Edition, Requirement and Relationship required. Every imported mapping starts awaiting review.
 */
export function parseMappingSheet(rows: string[][]): { rows: MappingSheetRow[]; errors: string[] } {
  const head = rows[0] ?? [], errors: string[] = [];
  const i = { control: col(head, /^(control id|control)$/), family: col(head, /^(profile|family|profile family)$/), edition: col(head, /^(edition|version)$/), req: col(head, /^(requirement|requirement id|req|ref)$/),
    rel: col(head, /^(relationship|relation|coverage)$/), why: col(head, /^(rationale|why)$/), lim: col(head, /^(limitations|limits|gaps)$/), conf: col(head, /^(confidence)$/) };
  const need = (["control", "family", "edition", "req", "rel"] as const).filter((k) => i[k] < 0);
  if (need.length) return { rows: [], errors: ["The first row needs Control ID, Profile, Edition, Requirement and Relationship columns."] };
  const out: MappingSheetRow[] = [], seen = new Set<string>();
  rows.slice(1).forEach((r, n) => {
    const line = n + 2, cell = (j: number) => (j >= 0 ? String(r[j] ?? "").trim() : "");
    if (r.every((c) => !String(c ?? "").trim())) return;
    const m = { control: cell(i.control), family: cell(i.family).toLowerCase(), edition: cell(i.edition), req: cell(i.req) };
    if (!m.control || !m.family || !m.edition || !m.req) { errors.push(`Row ${line}: needs a control, profile, edition and requirement.`); return; }
    const relation = RELATIONS.find((x) => x.toLowerCase() === cell(i.rel).toLowerCase());
    if (!relation) { errors.push(`Row ${line}: relationship "${cell(i.rel)}" is not Full, Partial or Supporting.`); return; }
    const confRaw = cell(i.conf), confidence = confRaw ? CONFIDENCE.find((x) => x.toLowerCase() === confRaw.toLowerCase()) : "Medium";
    if (!confidence) { errors.push(`Row ${line}: confidence "${confRaw}" is not Low, Medium or High.`); return; }
    const rationale = cell(i.why), limitations = cell(i.lim);
    if (!rationale) { errors.push(`Row ${line}: needs a rationale.`); return; }
    if (relation !== "Full" && !limitations) { errors.push(`Row ${line}: a ${relation.toLowerCase()} mapping needs its limitations.`); return; }
    const key = `${m.control.toLowerCase()}|${m.family}|${m.edition}|${m.req}`;
    if (seen.has(key)) { errors.push(`Row ${line}: the same mapping appears twice.`); return; }
    seen.add(key);
    out.push({ ...m, relation, rationale: rationale.slice(0, 4000), limitations: limitations.slice(0, 4000), confidence, line });
  });
  if (!out.length && !errors.length) errors.push("The sheet has no mapping rows.");
  return { rows: out, errors };
}

export const MAPPING_CSV_HEAD = ["Control ID", "Control Title", "Profile", "Edition", "Requirement", "Relationship", "Rationale", "Limitations", "Confidence", "Origin", "Review", "Reviewed By", "Reviewed At"];

/** What changed between two editions of a profile, by requirement identifier. Text is compared ignoring spacing and case. */
export function editionDiff(from: { ref: string; title: string; text: string; kind: string }[], to: { ref: string; title: string; text: string; kind: string }[]) {
  const n = (r: { title: string; text: string }) => `${r.title} ${r.text}`.toLowerCase().replace(/\s+/g, " ").trim();
  const a = new Map(from.map((r) => [r.ref, r])), b = new Map(to.map((r) => [r.ref, r]));
  const added = to.filter((r) => !a.has(r.ref)).map((r) => r.ref);
  const removed = from.filter((r) => !b.has(r.ref)).map((r) => r.ref);
  const changed = to.filter((r) => a.has(r.ref) && n(a.get(r.ref)!) !== n(r)).map((r) => r.ref);
  const same = to.length - added.length - changed.length;
  return { added, removed, changed, same };
}

/**
 * A configuration benchmark (such as a CIS Benchmark) is only meaningful for one product, one benchmark version and
 * one profile (Level 1, Level 2, STIG …), so all three are required and kept as their own fields.
 */
export function benchmarkProblem(kind: string, b: { product: string; version: string; profile: string }): string | null {
  if (kind !== "Configuration benchmark") return null;
  const miss = [!b.product.trim() && "the product (and its version)", !b.version.trim() && "the benchmark version", !b.profile.trim() && "the profile, such as Level 1"].filter(Boolean);
  return miss.length ? `A configuration benchmark needs ${miss.join(", ")}.` : null;
}
