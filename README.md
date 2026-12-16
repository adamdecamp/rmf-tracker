# RAMP

<img src="src/assets/ramp-defense-logo.png" alt="RAMP Defense: Mission focused. Assessment ready." width="460">

**Risk Assessment Management Platform.** Mission focused. Assessment ready.

RAMP is a local, multi-user compliance platform for organizations that follow the large compliance frameworks (the NIST Risk Management Framework, SP 800-37 Rev. 2, with SP 800-53 and CNSSI 1253; SP 800-171 and CMMC; FedRAMP and the other accreditation programs) and need to show their compliance posture to the larger organizations they answer to. It keeps the organization's own working picture of every system and rolls it up into the posture those organizations ask for.

RAMP does not replace eMASS, Xacta or other accreditation platforms. They remain the systems of record for authorizations; RAMP feeds them (the eMASS API and import workbooks, OSCAL) rather than standing in for them. It runs fully offline (air-gapped) or connected; administrators choose the mode at first-time setup.

> **Not an official system.** RAMP is an independent open-source project. It is not affiliated with, endorsed by or a replacement for eMASS, Xacta, DISA, NIST or the Department of Defense; those names are used only to describe compatibility. Results the app suggests (control results, determinations, end-of-support dates) are aids for assessors and authorizing officials, not authoritative decisions. Host it only on networks accredited for the data you put in it.

## What it covers

| RMF step | In the app |
| --- | --- |
| **Prepare** (P-1 to P-18) | Organization tasks, risk strategy and risk register, common control providers; per-system description, boundary, roles, assets/components, system risk assessment, registration |
| **Categorize** (C-1 to C-3) | The 165 SP 800-60 Vol. 2 Rev. 1 information types with provisional impacts, FIPS 199 high-water mark, adjustment rationale, ISSM → AO approval, and a printable security categorization with the approval record |
| **Select** (S-1 to S-6) | SP 800-53B Low/Moderate/High, Rev. 4 Low/Moderate/High, CNSSI 1253 (NSS) baselines, per C/I/A from the categorization or at one level; privacy, DoD Zero Trust (Target / Target+Advanced) and CNSSI 1253E classified overlays; tailoring with justification; control allocation and common-control inheritance; ConMon strategy; SSP approval |
| **Implement** (I-1, I-2) | Implementation statements (typed, or copied from another system or the organization's standard statements and reviewed), organization-defined parameters, status, responsible role, CSV SCTM import |
| **Assess** (A-1 to A-6) | Assessment plans with SAP approval, results per control or per SP 800-53A objective (examine/interview/test), findings, POA&M generation |
| **Authorize** (R-1 to R-5) | Authorization package routed ISSM → SCA → AO; ATO, ATO with conditions, IATT or DATO with termination date and conditions; each condition tracked to a due date and owner, closed with evidence or waived by the AO, with reminders; reciprocity (organizations that accept the authorization, what they were given, and when their acceptance ends); decision history |
| **Monitor** (M-1 to M-7) | Controls due for reassessment, change requests with security impact analysis, POA&M aging, ATO countdown, security directives (TASKORDs, CISA directives) with each system's response, decommissioning with a checklist of what the records say is left (live interconnections, systems still inheriting, media sanitization, open POA&M items and directives, and the DISA and CSSP notices for DoD systems) |

**Personnel, PKI and physical security:** each account's eligibility, investigation and SF 312, checked against the classification of the systems it holds roles on, with PS-4 cleanup when someone leaves; each system's PKI certificates with expiry, key strength and issuer checks; and the facilities a classified system runs in with their approvals. Each has an owner, reminders, cross-system views, exports and readiness checks; see the sections below.

Also: every SP 800-37 task tracked per system, POA&M with milestones and AO risk acceptance, artifact store with SHA-256, printable security categorization, SSP, SAP, SAR, RAR, contingency plan summary, security impact analysis, interconnection agreement summary and POA&M (printed pages carry the classification banner at the top and bottom of every page), OSCAL 1.1 export (SSP, POA&M, assessment results), CSV exports, a [calendar of due dates](#calendar-of-due-dates) for Outlook and other calendar programs, and a full audit log.

### SP 800-53 Rev. 4 or Rev. 5

Each system picks its revision when it is registered (it can change only while no controls are selected). Both catalogs, with SP 800-53A objectives, ship with the app. Rev. 4 systems get the Rev. 4 Low/Moderate/High baselines. The privacy baseline, CNSSI 1253, Zero Trust and classified overlays are published against Rev. 5, so they are offered only for Rev. 5 systems. The Zero Trust view still works for Rev. 4 systems, matched by control number and labeled approximate.

**Organization values for parameters:** most organization-defined parameter values are set once, by policy or by DoD, CNSSI 1253 or a customer.
- **Recording them:** administrators record them for each revision under **800-53 catalog → Organization values for the parameters**, family by family, with the source of each.

**Comparing baselines:** **800-53 catalog → Compare baselines** lists what one control baseline selects that another doesn't (NIST, Rev. 4, CNSSI 1253, FedRAMP, and DHS 4300A and CMS ARS with their modules on), for example before moving a system from NIST Moderate to an agency's Moderate.

**Agency assessment frequencies:** on a CMS ARS baseline, the Select step compares each control's assessment frequency with CMS's (annually, every three years, quarterly or monthly) and sets those assessed less often than CMS requires, and optionally lengthens those assessed more often. On a DHS 4300A baseline it does the same for DHS's core controls, which DHS assesses every year. Each change is logged, and the control's card notes when the system assesses it less often than the agency.
  - Values can also be imported from a CSV or Excel file with Parameter and Value columns. The parameter is the catalog id, such as ac-02_odp.01.
  - The export lists every parameter in that shape.
- **Using them on a system:** each control page shows the organization value as the placeholder of a blank parameter. On the Controls tab, **Fill blank parameters** copies the values into the system's selected controls. Values already set for the system stay.

### NIST SP 800-171 and CMMC

A system can also be held to NIST SP 800-171 (Rev 2 or Rev 3) or a CMMC level. ISSMs and system owners record each framework a system must meet, and why, on its **Frameworks** tab. **Frameworks (all systems)** rolls these up across the systems you can see, with a CSV. **Contracts** records the CMMC status each contract requires and shows whether its linked systems make it eligible, and whether its subcontractors meet the flow-down of 32 CFR 170.23. Its status then shows on that tab, on the system overview, on the dashboard, in the portfolio report and in the reminder digests.
- **Assessments:** record results per requirement or per SP 800-171A objective, with notes and evidence.
- **Readiness:** a system that must meet a CMMC level shows what still stands between it and an assessment: plan, scope, results, POA&M eligibility, evidence, the Affirming Official and CAGE codes, FIPS-validated cryptography for CUI, media sanitization records, maintenance records (at Level 2, a remote maintenance session without multifactor authentication or an unescorted maintainer fails the check), and personnel (at Level 2, a role held by a disabled account fails 3.9.2, and a role holder with no screening recorded under Personnel security is flagged for 3.9.1; counts only).
- **Scoring:** results are scored with the 32 CFR 170.24 methodology.
- **CMMC scoping (32 CFR 170.19):** each inventory component gets an asset category (CUI, security protection, contractor risk managed, specialized, out of scope). Gaps are flagged, and external services are checked against the provider rules (FedRAMP, customer responsibility matrix). DoD's CMMC Scoping Guides for Levels 1 and 2 are bundled and linked from each category.
- **CMMC status:** shown as Final, Conditional or no status, with POA&M eligibility, the 180-day closeout, three-year validity and annual affirmations.
- **Exports:** results, objective results, and the SHA-256 artifact hash list that SPRS and the CMMC instance of eMASS ask for.
- **System security plan:** write the SP 800-171 plan requirement by requirement, including the values for Rev 3's organization-defined parameters (set once for the organization and filled into each plan), then publish fixed versions with a SHA-256. Assessments cite the published version, and it shows when the yearly update is due.
- **Evidence retention:** artifacts cited by a CMMC assessment are held from deletion for six years from its CMMC Status Date.

The requirements, objectives and CMMC rules come from the official NIST and eCFR sources, bundled for offline use. See [docs/FRAMEWORKS.md](docs/FRAMEWORKS.md).

### Integrations

**A.U.D.I.T.** (Automated User Data Integration and Tracking, a separate personnel access and training tracker; checked out next to this repository as `../audit` for its cross-check tests). Import A.U.D.I.T. *Organization Status* snapshots (`.audit-status.json`, plain or AES-256-GCM encrypted) on a system's **A.U.D.I.T.** tab. The app checks each file exactly as A.U.D.I.T. does (SHA-256 for plain files; PBKDF2 + AES-GCM with the passphrase for encrypted ones) and judges every user with A.U.D.I.T.'s own rule files, copied unchanged into `src/lib/audit-rules`: the evidence each user needs under the snapshot's information system's own evidence requirements (custom types, renewal periods, the Due Soon window, display names) or the built-in rules, in that system's time zone. As in A.U.D.I.T., a user is compliant when every required item is current; an approved exception is shown beside the item but does not count. The built-in evidence maps to controls:

| Control | A.U.D.I.T. evidence |
| --- | --- |
| AC-2, AC-2(7) | SAAR (privileged SAARs for AC-2(7)) |
| PS-6, PL-4 | User Agreement |
| AT-2 | DoD Cyber Awareness certificate |
| AT-3 | Privileged-user training, DTA training, 8140 memo |
| PM-13 | DoDM 8140.03 qualification memo |
| AT-4 | All of the above (training and access records) |

From there you can record the snapshot as a continuous monitoring assessment (with a pass threshold) and generate POA&M items. Security metrics (and so posture reports to the organization above) add an *Account evidence (A.U.D.I.T.)* group once any system has a snapshot: systems with one, systems whose snapshots are all within 30 days, active users holding every required item (all, and privileged), and required items overdue or missing for active users, from the newest snapshot of each A.U.D.I.T. organization; it goes when the module is turned off. No changes to A.U.D.I.T. are needed. `tests/audit.test.ts` checks that the copied rule files still match A.U.D.I.T.'s and builds snapshots with A.U.D.I.T.'s own export code to prove compatibility.

A.U.D.I.T. replaced an earlier personnel-snapshot integration; upgrading deletes that integration's stored snapshots and records the deletion in the audit log.

**DISA STIG checklists.** On a system's **STIGs** tab, import STIG Viewer 2 `.ckl`, STIG Viewer 3 `.cklb`, or `.zip` archives of them (Evaluate-STIG and SCC output included). Each rule maps to SP 800-53 controls through the DISA CCI list (bundled; admins can install newer `U_CCI_List.xml` releases), using the system's own revision. The tab shows CAT I/II/III open counts, STIG compliance and per-host checklists. A newer checklist for the same host and STIG replaces the previous one in the roll-up, with history kept. From there you can:
- create POA&M items, one per STIG rule with every affected host listed and due dates from the organization's remediation timelines (by default 30/90/180 days for CAT I/II/III); re-running refreshes host lists instead of duplicating items;
- record the results as a continuous monitoring assessment, where a control is Other Than Satisfied if any mapped rule is open;
- add each host to the component inventory;
- export the findings as CSV.

Rules whose CCIs DISA maps only to the other revision are counted and flagged rather than guessed.

Reminder digests tell the ISSO and ISSM about open CAT I findings and rules not yet reviewed on the current checklists.

**ACAS / Nessus vulnerability scans.** On a system's **Scans** tab, import `.nessus` files exported from ACAS (Tenable.sc) or Nessus, or a `.zip` of them. Hosts are matched across scans by FQDN, NetBIOS name, then IP; each host's newest scan is current and older ones are kept as history. Findings keep their first-detection date while they stay open, so remediation clocks do not reset on every rescan. Critical and High plugins are CAT I, Medium CAT II and Low CAT III, unless the plugin carries a DISA STIG severity. The tab shows open CAT counts, vulnerabilities past their remediation date, uncredentialed and stale hosts (not scanned in 30 days), IAVM and CVE references, and exploit availability. From there you can:
- create POA&M items, one per plugin with affected hosts listed, mapped to SI-2 and due 30/90/180 days after first detection for CAT I/II/III;
- mark scan POA&M items Completed once the plugin is gone from the current scan of every listed host (items whose hosts were not rescanned stay open);
- record a continuous monitoring assessment of RA-5 (all hosts scanned within 30 days, with credentials), RA-5(5) (credentialed scanning) and SI-2 (nothing past its remediation date);
- add each host to the component inventory and export the findings as CSV.

Reminder digests tell the ISSO and ISSM about vulnerabilities past their remediation date on the current scans, and hosts not scanned in 30 days.

**eMASS import workbooks.** The **Reports & export** tab produces Excel workbooks for eMASS bulk import:
- **POA&M:** every item, one row per milestone, in the eMASS POA&M template column order with Navy, Army or Marine Corps layouts. Statuses map to Ongoing, Completed or Risk Accepted. Severity, likelihood and impact use the eMASS Very Low to Very High scale, and residual risk is derived from likelihood and impact. A **Checks** sheet lists rows eMASS would reject, such as Ongoing items without milestones, an empty Resources Required field, or Risk Accepted items with dates.
- **Control test results:** the latest assessment of each control, or one chosen assessment, written to every CCI mapped to the control, as Compliant, Non-Compliant or Not Applicable, with date tested and tester.

Column titles and value rules follow the eMASS REST API specification and published eMASS template mappings. Templates differ by DoD Component and eMASS release, so compare with your instance's template before the first import. Assessment procedure (AP) numbers are instance-specific and left blank.

Informational plugins are not stored, and policy compliance (audit file) results are counted but not imported; use STIG checklists for configuration compliance.

**Hardware and software inventory.** A system's **Inventory** tab holds the hardware and software baselines (CM-8): manufacturer or vendor, model, serial number, OS or version, IP, location, approval status and date, license, public-facing, virtual and critical flags, and vendor end-of-support and extended-support dates (SA-22). Components come from manual entry, a CSV of an existing hardware or software list, or STIG and ACAS imports.
- Each component is Supported, Ending soon (within a year), Unsupported, or Exception (past end of support but covered by extended support or a recorded waiver, risk acceptance or contract).
- A built-in reference table gives end-of-support dates for common Windows, SQL Server, Exchange, Office, RHEL and CentOS releases. It fills blank dates only; record the vendor's or your contract's date where they differ. The table lists vendor support only, not paid extensions such as ESU or ELS.
- Hosts seen in current ACAS/Nessus scans or by any security tool connected under Integrations, but missing from the inventory, are listed with the tools that saw them (CM-8(3)). They can be added as hardware with their OS. Nessus unsupported-software (SEoL) plugins are shown against the host.
- **Tool coverage of hardware** works the other way: for each hardware component, when a vulnerability scan (RA-5), a configuration check such as STIG or SCAP results (CM-6), and an endpoint agent (SI-4) last saw it. Each is Current, Stale (older than a threshold you set; default 30 days) or Missing, and uncredentialed ACAS scans are flagged. The counts go into the CM-8 assessment evidence. A link sets a 14-day window, the vulnerability enumeration cycle CISA BOD 23-01 sets for federal civilian agencies.
- One SA-22 POA&M item per unsupported product. CM-8 (every host seen by scans and tools inventoried) and SA-22 (nothing unsupported without an exception, no SEoL plugins) can be recorded as an assessment.
- Hardware and software baseline CSV exports use column names that follow the eMASS API hardware and software baseline fields (API v3.22), and re-import unchanged.

**Recurring reviews.** A system's **Reviews** tab tracks the activities that must be repeated on a cycle.
- Built-in templates cover the annual control assessment (CA-2) and reviews of the security and privacy plan (PL-2), risk assessment (RA-3), contingency plan (CP-2), incident response plan (IR-8), baseline configuration (CM-2), accounts (AC-2) and ConMon strategy (CA-7).
- They also cover the contingency plan test (CP-4), backup restoration test (CP-9(1)), incident response test (IR-3), penetration test (CA-8), and awareness and role-based training checks (AT-2, AT-3).
- And the reviews of audit records (AU-6, monthly by default), user privileges (AC-6(7)), the physical access list (PE-2), visitor records (PE-8, quarterly by default), the component inventory (CM-8), the rules of behavior (PL-4) and the supply chain risk management plan (SR-2).
- Templates are offered for the controls the system has selected. Custom activities can be added too.
- Frequency (12 months by default unless noted; SP 800-53 leaves it to the organization), owner role and first due date are editable. An activity can be paused.
- Recording an activity takes the date, outcome (completed, completed with findings, not completed), summary and an evidence artifact. It can open a POA&M item for findings.
- Completed outcomes move the next due date. "Not completed" stays in the history and leaves the activity due.
- Overdue and due-within-30-days activities appear on the overview, on the related control's page and in the SSP. They also go into the reminder emails for the owner role and the ISSM.
- **Across systems:** **Recurring reviews** in the sidebar lists the active activities on every system you can see, soonest due first, with each one's frequency, owner role, due date and last recorded outcome. Filter by need attention (overdue, due soon, or last not completed), overdue, due soon, last not completed or all, by activity and by organization unit, and download it as CSV. A table by activity shows how many systems track each one and how many are overdue or due soon.

**Privacy (PTA/PIA).** A system's **Privacy** tab holds its privacy threshold analysis and, when the system handles PII, its privacy impact assessment (E-Government Act §208, DoDI 5400.16, OMB M-03-22).
- The PTA asks whose PII (public, civilians, military, contractors and others), which of 32 PII categories, how many individuals, and whether records are retrieved by a personal identifier (a Privacy Act system of records). It also asks about collection from ten or more members of the public (Paperwork Reduction Act), PHI, the Privacy Act Statement, and the records retention schedule. It suggests a PII confidentiality impact level from SP 800-122 factors.
- From those answers it decides whether a PIA is required and lists each obligation with its legal basis: SORN, Privacy Act Statement, SSN justification (DoDI 1000.30), OMB control number and expiry, FAR Privacy Act clauses when contractors get the data, retention schedule, privacy baseline, and a public posting when the public is affected.
- The PIA covers authority, purpose, uses, sources, collection methods, sharing, consent, minimization, safeguards, and risks with their mitigations.
- Workflow: Draft → Submitted → Approved by a Privacy Officer on the system, who can also return it with comments. The next review defaults to three years. Editing an approved PIA returns it to Draft.
- Saving the PTA sets the system's "processes PII" flag. RA-8 and PT-2, PT-3, PT-5, PT-6 and PT-7 are suggested from the record and can be recorded as an assessment for the controls the system has selected (Rev. 5 only; Rev. 4 Appendix J is not in the OSCAL catalog).
- Once the PTA is answered, other records that disagree with it are flagged on the tab and in the system's next actions: a "processes PII" flag changed on the Prepare step since, interconnections marked as sharing PII, incidents that involved PII, or a PII information type on the Categorize step, when the PTA finds none; or, when it finds PII, no flag or no information type for it (SP 800-60 documents Privacy Act information under C.2.8.9 Personal Identity and Authentication Information; RAMP's organization-defined PII type counts too).
- A printable PTA/PIA is under **Reports & export**, and the SSP carries a privacy summary. It covers the DD Form 2930 topics but is not the official form.

**Interconnections and agreements** (NIST SP 800-47 Rev. 1, CA-3). A system's **Interconnections** tab records each connection to something outside its boundary.
- Each entry holds the partner system and organization, points of contact, the partner's authorization and its expiry, and the partner's impact level. It also holds the direction and method (VPN, TLS, dedicated circuit, API, cross-domain solution and others), the data exchanged, classification, PII and cross-domain flags, and ports.
- A connection that crosses security domains names its cross-domain solution (product and version) and whether it is on the NCDSMO Baseline List. If neither is recorded, or the solution is not on the list without an approved exception, it is flagged (DoDI 8540.01). The CDS also shows in the SSP and the CSV, and active connections with a gap appear in the system's next actions.
- It records the agreement: ISA, MOU/MOA, both, SLA or others, with reference number, signed copy (from Artifacts), signed, expiry and last review dates, and both signatories.
- Each agreement is Current, Review due (more than a year since signing or the last review), Expiring (within 90 days), Expired, Unsigned or No agreement. Partner authorizations that are missing, expired or unknown are flagged, and one ending within 90 days is noted. A **Reviewed** button records the annual review.
- When the system keeps a PPSM registry, the ports a connection names ("TCP/636 LDAPS", "443/tcp", "UDP 500-501") are checked against it, and any that no entry in use covers are flagged (DoDI 8551.01). Version numbers such as "TLS 1.2" or "SNMPv3" are not read as ports. The PPSM tab lists the same ports with the connection each comes from. A connection carrying data above the classification in the system's registration profile is flagged too, and so is one sharing PII when the privacy threshold analysis finds the system handles none.
- When the partner is another system in RAMP, its name, authorization and impact come from that system's record. The partner's tab lists the connection under "Recorded by partner systems" so both sides can keep the same agreement on file. When the partner records the same connection back, any difference in the agreement (its type, reference, signing date or expiry) is flagged on both sides, since one record is stale.
- CA-3 is suggested from active connections and can be recorded as an assessment. One POA&M item is created per active connection needing action, with severity High when PII or classified data moves without a valid agreement. The register appears in the SSP and exports as CSV.
- Each connection's **Print** button gives an **Interconnection Agreement Summary**: both systems side by side (organization, authorization, impact, points of contact), the connection, the information exchanged, the controls on the exchange, the agreement's terms and where it stands, open issues, and signature lines for both signatories. With no agreement on file it serves as the draft ISA or MOU; otherwise the signed agreement stays the authority. The authorization package ZIP includes one for each connection not disconnected.

**PPSM registry** (DoDI 8551.01). A system's **PPSM** tab records each port, protocol and service: port or range, protocol, service, direction, the boundary it crosses, the remote end, the hosts it applies to, purpose, data type, classification, the PPSM Category Assurance List (CAL) color at that boundary, and a registration number. Entries can be added by hand or imported from a CSV of an existing PPSM spreadsheet, where a cell like "80, 443" or "TCP/UDP" becomes one entry each. Cleartext services such as Telnet, FTP and HTTP are flagged.
- The registry is compared with the ports every plugin reported on in each host's current ACAS/Nessus scan, and lists those listening but not registered. These can be added as **Pending review** entries for the ISSO to justify, or the service can be disabled.
- CM-7 is suggested Satisfied when every listening port is registered, nothing in use is CAL Red, and nothing is pending. It can be recorded as an assessment.
- Entries are checked against the registration profile: a boundary on NIPRNet, SIPRNet or the Internet that the profile does not list among the system's networks, or data above the classification the system is registered to process, is flagged on the entry and in the system's next actions.
- The registry appears in the SSP and exports as CSV, which re-imports unchanged.
- Reminder digests tell the ISSO and ISSM about CAL Red entries in use, listening ports not registered, and entries pending review.

The app does not ship the PPSM CAL (it is distributed through DoD channels), so the CAL color is entered from the current list. Scans imported before PPSM support carry no port data; import those `.nessus` files again to include them.

**Zero Trust** (ZT Control Compliance Mapper). The mapper's dataset (DoD ZT Overlays v1.1, 152 activities in 7 pillars, NSA ZIG phases, predecessors, CNSSI 1253 and CSfC cross-references) is bundled in `data/zt/`. Each system's **Zero Trust** tab rolls the system's own control status up to activity, capability, pillar and Target/Advanced readiness, using the mapper's standard, strict or threshold rules. Assessment results override implementation status, and inherited controls use the provider's status. It also lists Advanced activities blocked by unfinished Target predecessors and can open POA&M items for gaps. Administrators can install a newer mapper `.html` or `.json` under **Settings & data**.

## Running it

Requires Node.js 22.13 or later (uses the built-in `node:sqlite`) and pnpm.

```powershell
pnpm install
pnpm dev          # http://localhost:3100, first visit opens first-time setup
pnpm test         # unit tests (A.U.D.I.T. cross-checks run when ../audit is present)
pnpm test:integration  # database-backed tests against a throwaway database (see tests/harness)
pnpm check:two-installs  # after pnpm build: two RAMPs over TLS pulling from each other (scripts/two-installs)
pnpm check:scale         # after pnpm build: the same crawl with 500 more systems, timed; fails a page slower than two seconds
pnpm check:pages         # after pnpm build: every page crawled as six kinds of account; fails on server errors, broken links and accessibility slips (one h1, unique ids, alt text, named buttons and links), and checks set pages show the text they should, such as the DHS card (scripts/page-check)

Timing of the heavy framework computations at a realistic size (345 ASVS requirements, 300 library controls, 60 systems): `pnpm perf`. Not part of CI.
pnpm typecheck
```

**First launch** is setup mode: while the database has no accounts, every page leads to a four-step setup (organization and handling banner, network mode, sign-in notice, and the first administrator, with the choice of letting people request accounts). It ends on the dashboard with a getting-started list for administrators: review settings, add people, register the first system, load reference data. The list stays until there is a system and a second account. To start over locally, point `RMF_DATA_DIR` at an empty folder, or move `data/runtime` aside.

**Registering a system** is a five-step workflow (Dashboard → Register a system): the system (name, type, life cycle phase, description, mission, the agency it supports or N/A, common control provider), where it runs (classification, networks, NSS, cloud model and level, operator, and for administrators the organization unit), people (your role, and the system owner, ISSM, ISSO and authorizing official if you know them), controls and FedRAMP (the SP 800-53 revision, and a FedRAMP certification profile for cloud offerings), and a review of everything before it is saved. Next only moves on when the current step's required fields are filled. Assigning others' roles takes the system owner or ISSM role, as on the Prepare step, or an administrator; otherwise they are skipped and you are told so. Everything is saved at once and audited, and the system opens on its overview with the next step (categorization, C-2). The answers become the start of the registration profile (P-18), which is finished and later edited on the Prepare step. The agency question is required; systems registered before it was asked show it as not answered on the Prepare step until someone saves an answer. Once an agency is chosen, the Prepare step lists the known framework profiles that agency or its department issues (an Army system also sees DoD's), each with a link to record whether it applies; nothing is decided automatically.

**Requesting an account:** when an administrator allows it (the setup default, changeable under Administration → Users), the sign-in page links to a four-step request: who you are (name, work email, organization, supervisor), your username and password (the same 15-character policy; stored only as a hash), what you need (a reason, and optionally the system and role), and the rules of behavior. The requester gets a reference code and checks on it with the code and their username (the code is kept in a short-lived cookie, never in the address). An administrator approves or denies each request under Administration → Users, with a reason to deny. Approval creates the account, not an administrator, with the requester's password and rules of behavior acknowledgment; roles on systems are then asked for under Request access, so the supervisor and the system's approver still decide them (AC-2). At most 200 requests wait at once. Every request, status check and decision is audited.

**Trying it out with a sample organization:** `pnpm sample` makes a made-up organization in its own data directory, `data/sample` (or `--dir <folder>`), then prints how to start the app on it (`RMF_DATA_DIR=data/sample pnpm dev`) and a sign-in for each role: administrator, system owner, ISSO, ISSM, control assessor, authorizing official and an external C3PAO assessor. Each password is random and shown only then. The sample has four systems at different RMF steps (a common control provider whose controls another system inherits, an authorized application with an annual assessment, two findings, POA&M items with milestones and an authorization with conditions, a mobile app still in implementation, and a CUI enclave in a CMMC Level 2 assessment with the C3PAO assessor assigned), inventory and interconnections, with dates counted from the day it runs. Every page carries the banner "SAMPLE ORGANIZATION // MADE-UP DATA", which also marks prints and exports. Names use `example.test` and addresses `10.0.0.0/8`. The script only writes to an empty folder or an earlier sample: it refuses the app's own data directory and any database that isn't a sample, and `pnpm sample --fresh` replaces an earlier sample with new passwords. Delete the folder when you are done.

**Help inside the app:** **Help** in the sidebar shows this manual and the documents in `docs/`, read from the app's own folder, so it works air-gapped and matches the installed version. It can be searched, and links between topics stay inside the app (addresses outside are shown, not followed). Pages with a topic of their own show **Help for this page** under it. The **first-week guide** lists what to do first in each role (ISSO, ISSM, system owner, assessor, AO, administrator, read-only reviewer), with a link to the person's own system for each step; ticks are kept in that browser only. People in their first two weeks see a pointer to it on the dashboard. The offline bundle (`pnpm package`) includes `README.md` and `docs/` for this.

Development test accounts: after setup, `pnpm seed:dev` adds the accounts in `tests/fixtures/dev-accounts.json` (git-ignored) and three demo systems. Never run it against a real deployment.

### Deploying (air-gapped or connected)

```powershell
pnpm build
pnpm package      # writes dist/rmf-tracker with SHA256SUMS.txt (the folder keeps the project's original name)
```

Copy `dist/rmf-tracker` to the server and run `start.cmd` (Windows) or `start.sh`. The server needs only Node.js; there are no package installs and no network calls. Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` / `HOSTNAME` | `3100` / `0.0.0.0` | Listen address |
| `RMF_DATA_DIR` | `./data/runtime` | Database and uploaded artifacts; back this up |
| `RMF_SECURE_COOKIES` | unset | Set to `1` when served over HTTPS by a proxy (automatic with the built-in TLS front) |
| `RMF_TLS_CERT` / `RMF_TLS_KEY` or `RMF_TLS_PFX` | unset | Enables the built-in HTTPS front with CAC/PIV |
| `RMF_CLIENT_CERT_HEADER` | unset | Header carrying the client certificate from a trusted reverse proxy |
| `RMF_CRL_DIR` | `data/runtime/pki/crls` | CRL drop folder |
| `RMF_IMPORT_ROOT` | unset | Folder that integration watched folders must be under (for scheduled exports); unset turns watched folders off |
| `RMF_SYSLOG_IN_UDP_PORT` / `RMF_SYSLOG_IN_TCP_PORT` | unset | Turns on the syslog receiver for CEF and LEEF events (see docs/INTEGRATIONS.md) |
| `RMF_AI_API_KEY` | unset | Key for the model server used to draft statements, if it needs one (see Drafting statements with AI) |
| `RMF_LDAP_BIND_PASSWORD` | unset | Password of the service account used for directory (LDAP) sign-in (see Directory sign-in) |

Put it behind an HTTPS reverse proxy (IIS, nginx) for any multi-user deployment, and set `RMF_SECURE_COOKIES=1`.

**Network modes.** *Air-gapped* (the default): the server opens no outbound connection except to the mail relay, the single sign-on IdP, the LDAP directory, the eMASS API and the model server for drafting statements, if those are set up. Catalog or ZT updates are imported as files under **Settings & data**. *Connected*: administrators may also pull NIST catalog updates from allow-listed hosts (default `raw.githubusercontent.com`). Next.js telemetry is disabled in both modes.

**Outbound allow list:** in connected mode every outbound request goes only to hosts on the allow list (Settings & data). Under it, **Hosts this configuration needs** lists each host the current setup uses and whether it's allowed. The list draws on: the daily KEV download; CRL and OCSP addresses in the trusted CAs' and kept certificates; addresses in enabled connectors' settings, the Microsoft and Mimecast hosts they call for the chosen cloud or region, and ServiceNow pulls; and hosts refused recently by connectors or scheduled downloads. Missing hosts are listed first. Users' own certificates may name other OCSP responders.

## Bulk account provisioning (roster import)

Administrators can create or update many accounts at once under **Users → Import accounts**, from a CSV or Excel roster.
- **Columns:** Username, Name, Email, DoD ID (EDIPI), UPN, System roles and Unit roles.
- **Roles** are written as `DMA:ISSO; ECS:VIEW`, using a system's acronym or name, or an organization unit's name.
- **Starting point:** **Download the current roster** exports every account and its directly assigned roles in the same columns, so it can be edited and imported back. The classification banner sits above the header row, and the import skips it.
- **New accounts** have no usable password. With a DoD ID or UPN they sign in with CAC/PIV straight away; otherwise they use single sign-on, or an administrator sets a password.
- **Existing accounts** are matched by username. A blank Name or Email leaves the current value. A DoD ID or UPN is added only when the account has none; changing one is done on the Users page.
- **Only adds:** the import never removes a role, disables an account or grants administrator rights.
- **Check only** (ticked by default) reports what would change, with warnings for conflicting roles such as an SCA who also secures the system.
- **All or nothing:** if any row has a problem, nothing is imported and the problems are listed. Problems include an invalid username, e-mail, DoD ID or UPN, a duplicate row, a DoD ID or UPN that belongs to someone else, or an unknown system, unit or role.
- **Audit:** each created account, updated account and granted role is audited, along with a summary of the import.

## Access requests and rules of behavior (AC-2, PL-4)

Any signed-in user can ask for a role on a system from **Request access**. It's linked from the account page, and from the dashboard for users who hold no role yet. It works like a DD Form 2875 (SAAR):
1. **Request:** the user picks the system and role, writes a justification, names their supervisor, and acknowledges the rules of behavior.
2. **Supervisor:** the named supervisor approves or denies it in the **Inbox**. A denial needs a reason.
3. **System approver:** roles that decide or attest (AO, AODR, system owner, ISSM, SCA) are approved by the system's AO. The others (ISSO, CCP, PO, read-only) are approved by its ISSM or system owner.
   - The approver must be a different person from both the requester and the supervisor (AC-5).
   - Administrators can stand in at either step. They see a request in Approvals only when nobody on the system can approve it.
4. **Grant:** approval grants the role, recorded as granted by request. Single sign-on group sync leaves these roles alone.

**Other behavior:**
- Approvers are warned when the new role conflicts with one the requester already holds on the system: an SCA who is also the SO, ISSM, ISSO or CCP (assessor independence, CA-2(1)), or an AO who is also an owner or security manager (AC-5).
- Requesters can withdraw a pending request.
- Pending requests show on the system's Prepare page and in the sidebar count.
- Every step is audited.

**E-mail notices:** when SMTP is set up, each step e-mails the next person, framed by the classification banner:
- the supervisor when a request arrives;
- the system's approvers once the supervisor approves (administrators if the system has none);
- the requester when the request is approved or denied, with the reason.

People who cleared "Email me reminders" on their account get no notices. Sending failures are audited.

**Rules of behavior:** administrators edit them under **Settings & data**; the app ships with a short default. Every edit makes a new version, and the settings card shows how many active users have acknowledged the current one. Users acknowledge with each request or from the Request access page. The account page shows whether their acknowledgement is current.

The administrator can also **require acknowledgement before use**. Each page is then replaced with the rules until the user acknowledges the version in force, at sign-in and again after every change. Every action except the acknowledgement itself is refused until then; signing out still works.

## RMF schedule (ATO timeline)

A system's **Schedule** tab plans the current authorization cycle.
- **Planning:** pick a target decision date. The standard milestones are set back from it:
  - categorization approved (C-3), 270 days before;
  - security and privacy plan approved (S-6), 210 days;
  - controls implemented (I-2), 150 days;
  - assessment plan approved (A-2), 120 days;
  - assessment complete (A-4), 60 days;
  - package submitted to the AO (R-1), 30 days;
  - authorization decision (R-4).

  Every date can be edited, and custom milestones can be added.
- **Actual dates:** these fill in by themselves from records already in the app, as long as they are on or after the cycle start:
  - approved categorization, SSP and SAP reviews;
  - completed assessments;
  - package submissions;
  - authorization decisions.

  A date typed under Actual overrides them. The suggested cycle start is the day after the last authorization decision.
- **Baseline and slip:** the first planned date of each milestone becomes its baseline, and later changes show as slip. The ISSM, system owner or AO can re-baseline with a reason, for example after the AO approves a revised schedule.
- **Status:** each milestone is Done, Late, Due soon (within 14 days), Planned or Unplanned.
- **Forecast:** the forecast decision date is the planned decision pushed back by the worst lateness among open milestones.
- **Timeline:** a chart shows baseline, planned and done dates against today and the current authorization's expiry.

**Where it appears:**
- the system overview's next actions;
- the portfolio, with the next decision date, flags and two CSV columns;
- the ConMon report, which flags late milestones as "watch";
- reminder emails to the ISSM and system owner for late milestones and those due within 14 days.

The portfolio and overview raise "act now" when the forecast decision falls after the current authorization expires, and "watch" when it slips more than 30 days from the baseline.

Editors (SO, ISSM, ISSO) change the plan. Every change is audited with the old and new dates.

## Written role appointments (P-1)

Many DoD Components require some roles to be appointed in writing, for example the AO, ISSM, ISSO and SCA.
- **Which roles:** an administrator picks them under **Organization → Appointments in writing**. Until then, the AO, ISSM, ISSO and SCA are assumed.
- **Recording one:** on a system's Prepare step, each role holder shows their appointment. That covers holders through an organization unit. The system owner or ISSM records:
  - when it was signed;
  - who signed it;
  - the memo or order number;
  - the signed letter, chosen from the Artifacts tab;
  - an end date, for fixed-term appointments.
- **Gaps:** holders of those roles without an appointment are marked on the Prepare step and listed by package readiness, as a recommended check.
- **Ending:**
  - Removing a role ends its appointment, unless the person still holds the role through an organization unit.
  - The digests warn the ISSM and system owner 60 days before a fixed-term appointment ends, and again once it has ended.
- **SSP:** the system security plan's roles table shows each appointment.
- **Account:** each person's Account page shows their appointments next to their roles, and roles that need one but have none recorded.
- **Independence:** the Prepare step and the system's next actions flag one person holding the security control assessor role together with system owner, ISSM or ISSO on the same system, since those assessments are not independent (CA-2(1)). An AO or AODR who also holds one of those roles is flagged for confirmation (AC-5). An assessment whose assessor holds one of those roles says so on its page, and the printed SAP and SAR describe it as not independent, even when it is marked independent.

## Inherited controls at the provider (PM-10, CA-7)

A control inherited from an internal common control provider is only as sound as the provider's own record of it. RAMP checks each inherited control against the provider's control and flags it when the provider:
- no longer offers it as a common control, or has tailored it out;
- hasn't implemented it yet (planned, partially implemented or not implemented);
- had it assessed Other Than Satisfied; or
- is overdue to reassess it, by the provider's own assessment frequency.

Where this shows:
- **Controls list:** a chip on each affected control, and an "Inherited, with a problem at the provider" filter.
- **On each inheriting system:** next actions name the controls and their provider. The continuous monitoring posture counts them as an amber concern, and package readiness has a recommended check. This sits next to the existing check that the provider itself is authorized.
- **Reminders:** the digest tells each inheriting system's ISSM and ISSO, once per system.
- **On the provider:** its overview shows how many systems inherit how many of its controls, and lists its controls with a problem and how many systems each one affects. The Organization page shows how many systems inherit from each provider.

Controls inherited from external (cloud) providers follow their customer responsibility matrix and aren't checked this way.

## Assessment findings on the POA&M (CA-5, CA-7)

Every control of a system's own (not inherited) that is assessed Other Than Satisfied needs a POA&M item that is open, ongoing or risk accepted for as long as the control stays that way. A completed item doesn't count: either the weakness came back, or the item was closed before the control passed. An inherited control that fails is the provider's finding and shows under inherited controls instead. A control whose latest assessment result is Other Than Satisfied after an earlier assessment found it Satisfied is a **regression**.
- **Controls list:** such controls are marked "No POA&M item" or "POA&M item closed", linking to a new POA&M item for the control, and regressions are marked "Regressed" with both dates. A **Findings** filter shows either set.
- **On each system:** the overview's next actions name them. The continuous monitoring posture counts findings off the POA&M as a red concern and regressions as amber. Package readiness's required "Findings on the POA&M" check counts only open, ongoing or risk-accepted items, and leaves inherited controls to the provider.
- **Reminders:** the digest tells each system's ISSM and ISSO, once per system, about findings off the POA&M, naming them.
- **Security metrics:** counts findings off the POA&M and regressions, out of the controls Other Than Satisfied.

## Evidence behind Satisfied controls (CA-2, CA-7)

A control of a system's own assessed Satisfied should rest on evidence: a current artifact linked to the control, or what the assessor examined, recorded with the latest result. RAMP marks a Satisfied control with neither as "No evidence", and one whose linked artifacts are all past their review date as "Evidence review overdue". Superseded versions don't count. Inherited controls are left to the provider.
- **Controls list:** marks these controls, linking to the control page to attach evidence, and has a **Satisfied without current evidence** filter. The controls CSV adds an "Evidence" column ("Current", "No evidence" or "Evidence review overdue" for Satisfied controls).
- **On each system:** the overview's next actions name them, the continuous monitoring posture counts them as an amber concern, and package readiness has a recommended check.
- **Security metrics:** counts Satisfied controls without current evidence, out of all Satisfied controls.

## Implementation plans (PL-2, CA-5)

A control that is planned, partially implemented or not implemented can have a planned completion date, set on the control page or brought in from eMASS. Controls inherited from a common control provider follow the provider's plan and are left out.
- **Controls list:** each such control shows its planned date, marked when the date has passed, falls within 30 days, or is missing. An **Implementation plan** filter shows those past their date, those planned within 30 days, or those with no date. The controls CSV adds "Planned Implementation" and "Implementation Plan" columns, and the printed SSP gives the planned date next to the status.
- **On each system:** the overview's next actions list controls past their planned date and those with none. The continuous monitoring posture counts both as amber concerns, and package readiness has a recommended check for them.
- **Reminders:** the digest tells each system's ISSO, ISSM and system owner, once per system, about controls past their planned date or planned within 30 days, naming them.
- **My work:** a control someone owns that is past its planned date is listed first, as "Past planned date".
- **Security metrics:** counts controls past their planned date and those not yet implemented with no date.

## Changing several controls at once (S-3, I-1)

On a system's **Controls** tab, **Change several controls at once** sets the same values on every control ticked in the list. It is for the system owner, ISSM, ISSO, common control provider and privacy officer roles; other roles see the list without checkboxes.
- **Choosing controls:** tick them one by one, or tick the box in the list's heading to take every control shown. Filter the list first (a family, a status, "Owned by me") to change just that group. The heading says how many are ticked.
- **What can change:** implementation status, responsible role, planned completion, assessment frequency in days, and inheritance. Anything left blank stays as it is on each control. Statements and parameters are not touched. When copied statements are waiting for review, a checkbox marks the ticked ones as reviewed ([Reusing implementation statements](#reusing-implementation-statements-s-4-i-1)).
- **Inheritance:** make the controls system-specific, or Common or Hybrid from a common control provider. Only providers that offer at least one of this system's controls are listed, with how many they offer. The change applies to the controls that provider offers as common; the others are skipped whole.
- **Inherited status:** a Common control takes its status from its provider, so a status chosen in bulk leaves it alone.
- **Afterwards:** the message says how many controls changed and names the ones skipped, with the reason. The audit log gets one entry listing the change and the controls.

## Reusing implementation statements (S-4, I-1)

Systems in one organization often implement a control the same way. **Copy or import statements** on a system's **Controls** tab (also on the Implement step) brings implementation statements in from another system, or from the organization's standard statements, so they are not typed again. It is for the receiving system's owner, ISSM, ISSO, common control provider and privacy officer roles. The source can be any system the person can open, decommissioned ones included.
- **Preview first:** choose where to copy from (and one family, for a long baseline). Before anything changes, the page lists each control that would be filled with the statement it would get, and says how many already read the same or have no statement in the source. Controls are matched by their SP 800-53 identifier, so a Rev. 4 system and a Rev. 5 system can share statements; the page warns when the revisions differ.
- **A system's own statements stay:** controls that already have a different statement are in a second list, and one is replaced only when ticked there. Nothing in that list starts ticked.
- **Statements that need a closer look start unticked,** each with the reason: the control is inherited here but not in the source (or the other way round, or from another provider), a standard statement was written for the other revision's control, or the source's statement is itself a copy that nobody has reviewed.
- **What comes across:** the statement and, if wanted, the responsible role where this system names none and the parameter values this system has not set (same revision only). Implementation status, control type, inheritance, tailoring, evidence and assessment results are never copied; they are facts about one system. A document many systems rely on belongs in the policy and procedure library.
- **Not down in classification (AC-4):** nothing is copied from a system registered at a higher classification than the receiving one. A system with no classification recorded counts as the lowest. Such sources are named under the list with the reason, and their statements are left out of the suggestions on control pages.
- **Changed meanwhile:** what was ticked is what gets copied. A control whose statement changed in either system after the preview was shown is skipped and named in the message.
- **Copied means not yet reviewed:** each copy records where it came from and when. The Controls list marks it **Copied: review** and can filter to those, the control page names the source with a link to compare, and package readiness has a recommended check, *Copied statements reviewed*. The mark ends when the statement is changed, or when someone ticks **Reviewed** on the control page or for several controls at once on the Controls tab.
- **Starting one control:** for the same roles, a selected control with no statement shows *Statements to start from* on its page: the organization's standard statement, and the wording other systems in service use, grouped where systems say the same thing. Unreviewed copies are not offered.
- **The organization's standard statements:** an administrator writes one for a control on its page in the catalog, with a note on where it comes from or when it applies (the policy, the enclave). **Standard implementation statements** on the catalog lists them by revision. Every signed-in user can read them and a system at any classification can copy them, so they should hold nothing particular to one system. Changing or removing one changes no system.
- **Audit:** a copy writes one entry naming the source and the controls filled and replaced, and each change to a standard statement writes one. Neither holds the wording.

### Importing statements from a Word SSP

A team moving into RAMP usually has its plan in Word. **Bring statements in from a Word SSP** on the same page reads a `.docx` and offers its statements through the same preview, so nothing changes until controls are ticked, and a system's own statements are replaced only where ticked for replacement.
- **Layouts it reads:** a heading or short line that starts with a control (`AC-2 Account Management`, `AC-02 (01)`, `AC-2.1`) followed by its text, up to the next control or the next top-level heading; and tables with a control column (Control, Control ID) and a statement column (Implementation Statement, Narrative, How is it implemented). In the FedRAMP SSP template, only the *What is the solution and how is it implemented?* table is read, part by part (`a.`, `b.`); the *Control Summary Information* table and the control's own requirement text are left out. A paragraph that only repeats the control's requirement is left out of any section. Content controls are read; tracked deletions are not. Older `.doc` files must be saved as `.docx` first.
- **What it reports:** how many controls had a statement, how many are selected in this system, those not in this system's baseline (with a link to select them) or tailored out, and any control found twice (the longer text is offered).
- **Kept:** only the statements found, the file name and its SHA-256, for this system (the last 10 files); the file itself is not stored. Remove one with **Remove what was read from this file**. Copied statements are marked *Copied: review* with the file named, like any other copy, and statement quality checks apply as usual.
- The upload passes the handling and spillage screen like every upload, and reading, copying and removing are audited (counts and the file's name and fingerprint, never the wording).

## System templates (S-1, S-2, S-3)

Systems of the same kind (one more SaaS application on the enterprise cloud, one more field kit) usually end up with the same selection. A **system template** saves one system's selection so the next starts from it instead of from a bare baseline.
- **Saving:** an administrator or the system's ISSM opens **System templates** on the system's **Select** step and saves the selection with a name and description: the baseline and privacy setting, every control with its origin (baseline, overlay, added), tailoring decisions and justifications, allocation (system-specific, hybrid, common), the common control provider it is inherited from, and the assessment frequency. Tick to include the implementation statements with their responsible roles, and separately the parameter values; both start unticked, since every system's editors can apply the template and so read what it holds. The template is a copy: later changes to the system don't change it.
- **Applying:** on a system with **no controls selected yet**, the system's SO, ISSM, ISSO, CCP or PO picks a template of the same SP 800-53 revision, sees a preview, and applies it. A template never touches a system that already has controls, so nothing recorded is overwritten (use *Copy statements* for that). Implementation status, assessment results, evidence and external providers always start fresh.
- **What may not come across:** controls no longer in the catalog are skipped; inheritance from a common control provider that no longer offers the control, or from the source system's own external (cloud) provider, is dropped and those controls are named so a provider can be chosen again. A template that holds statements or parameter values is not applied to a system registered at a lower classification than the system it was saved from (AC-4), as with copying statements.
- **Copies to review:** each copied statement is marked as copied from the template, so the Controls list shows **Copied: review**, the control page names the template, and package readiness asks for them to be reviewed, exactly as for statements copied from another system.
- **Managing:** **Organization → System templates** lists every template with what it holds. An administrator, or whoever saved it, can rename or delete it; deleting one changes no system that started from it. Saving, applying, renaming and deleting are audited, without any statement wording.

## Statement quality checks (S-4, I-1)

**Implement → Statement quality** reads every implementation statement the system writes itself (fully inherited controls are the provider's) and lists those an assessor would likely send back. Fixed rules, no AI:
- **Placeholder text:** TBD, TODO, "not yet documented", "see SSP", "N/A" on its own, or a fill-in such as "[Insert …]".
- **Too short to assess:** under 60 characters.
- **Repeats the control's own text:** most of the statement's word pairs come straight from the control requirement.
- **Future tense on an implemented control:** planning words ("will be implemented", "plans to", "not yet deployed") on a control marked Implemented or Alternative Implementation. Behavior ("the system will lock the account") is not flagged.
- **Unfilled parameter:** an [Assignment: …] or [Selection: …] placeholder left in the text.
- **No responsible role:** the responsible role is blank and the statement names no role or team.
- **Same text on many controls:** the same statement on four or more controls.
- **Not applicable without a reason:** a control marked Not Applicable with no justification.

Each finding is a prompt for the writer, not a verdict on the control. The page filters by check and links each control. The Implement step shows the counts, a control's page shows its own findings under the statement, and package readiness carries a recommended (never required) check, so nothing is blocked by it. A missing statement stays with the required "Implementation statements" readiness check.

## Drafting statements with AI (S-4, I-1)

Off by default, and nothing is sent anywhere while it is off. An administrator turns it on under **Settings & reference data → Drafting statements with AI**, giving the address of a model server the organization has approved (one it runs itself, for example) and the model's name. The server must offer the OpenAI-compatible chat completions API (`POST <address>/chat/completions`), as vLLM, llama.cpp's server, Ollama and LM Studio do. The address must use https, except for a server on the same machine; a key, if the server needs one, comes from `RMF_AI_API_KEY`, never the database. **Test the model server** sends a one-line request.

When it is on, people who can edit a control (SO, ISSM, ISSO, CCP, PO) see **Draft with AI** under its implementation statement. RAMP sends the control's statement with this system's parameter values, any text already in the box, the implementation status, responsible role and inheritance, and the system's name, type, description, boundary and environment. Nothing else is sent: no findings, POA&M items, inventory, people, evidence or other systems. The answer replaces the text in the box and is not saved: the person reads it, fills in anything the model marked `[TO CONFIRM: …]` (it is told to mark facts it wasn't given rather than invent them), and saves as usual. Each request is in the audit log with the control, model and draft length, but not the text. Each person can ask for 20 drafts in 10 minutes. Assessors and external assessors never see the button.

## Remediation timelines (RA-5 d, SI-2)

Administrators set, under **Settings & data**, how many days a weakness of each severity has to be remediated. The defaults are the ones RAMP used before: 30 days for Very High and High, 90 for Moderate, 180 for Low and Very Low; for security tool findings 30 for critical and high, 90 for medium, 180 for low and 365 for informational.
- **POA&M severities** set the scheduled completion of the POA&M items RAMP generates: from an assessment's findings, STIG checklists, ACAS/Nessus scans, and the interconnection and cryptography checks. Scan and STIG categories count as CAT I High, CAT II Moderate and CAT III Low, and the same days are the scans' remediation windows for SI-2. An earlier IAVM compliance date or CISA KEV due date still wins.
- **Finding severities** set the due date of new vulnerability and configuration findings from security tools, or the KEV due date when sooner.
- **Existing dates stay:** a change applies to items and findings created after it; dates already set don't move.
- **New POA&M items:** an item added by hand with no scheduled completion gets the timeline's date for its severity, counted from the day it's added.
- **Scheduled beyond the timeline:** an open item whose scheduled completion is later than its creation date plus its severity's days is marked on the system's POA&M list and the item page, which asks for the reason in the remediation plan or the AO's risk acceptance. The POA&M across systems page counts them, filters to them, and adds a "Days Beyond Remediation Timeline" CSV column. Security metrics counts them as well.
- **For reference**, the card shows the remediation lines of the bundled agency baselines as they word them: DHS 4300A Attachment CC (with the DHS module on) and FedRAMP's legacy Rev. 5 baseline (with the FedRAMP module on). CMS's ARS sets no remediation days. Each change is in the audit log with the old and new days.

## Planning assessments by frequency (CA-2, CA-7)

Each selected control is next due for assessment on its last assessment date plus its assessment frequency. The frequency is set on the control, or from a CMS ARS or DHS 4300A baseline on the Select step.
- **Coming due:** the Assess step counts the selected controls never assessed, overdue, due in each of the next 12 months, and due later. The Portfolio shows the same counts across the systems shown (by organization unit or baseline), each row's CSV has the controls due within 30 days, and Security metrics counts them too.
- **Reminders:** the reminder digest tells each system's SCA and ISSM, once per system, about controls overdue for assessment or due within 30 days, naming them. Controls never assessed are left to the initial assessment.
- **Scope of a new assessment:** all selected controls, those not yet assessed, those due within 30 days, those due by the assessment's end date, other-than-satisfied controls, or a list. On a DHS 4300A baseline there is also a choice for the DHS core controls, and on a CMS ARS baseline one for the controls CMS has assessed more often than yearly (monthly and quarterly).
- **SAP:** each control in scope shows its frequency, the agency's where there is one, when it was last assessed and when it is next due. Selected controls that come due by the end date but aren't in scope are named.

## Assessment progress (CA-2)

Each assessment is checked against its own plan. One still open after its end date is "Past end date", with the number of controls in its scope not yet assessed. One still marked Planned after its start date is "Not started". One marked complete while controls in its scope have no whole-control result is "Completed with gaps". Results for individual objectives, or for controls outside the scope, don't fill the scope.
- **Assessments list:** shows each assessment's progress against its scope as a share, and marks those behind plan or completed with gaps. The assessment's page explains what is late.
- **On each system:** the overview's next actions name them, and the continuous monitoring posture counts them as an amber concern.
- **Reminders:** the digest tells the system's SCA and ISSM, once per system.
- **Portfolio:** flags them (amber) and counts them in an "Assessments Behind Plan" CSV column.

## Training and qualifications (AT-2, AT-3, AT-4)

Administrators keep the organization's required training under **Admin → Training** (the *Training and qualifications* module).
- **Courses:** each has a name, a kind (awareness, insider threat, social engineering, role-based, privacy, a DoD 8140 qualification such as Security+, or other, each tied to its AT control), how many months a completion stays current (12 by default; 0 for one that never expires), and who must take it: everyone, administrators, or the holders of a system role (AO, SO, ISSM, ISSO, SCA, CCP, PO and so on) on any system, directly or through an organization unit. External assessors are not included. A course with completions can't be deleted, because they are AT-4 evidence; clear *Required now* to retire it.
- **Completions:** recorded one at a time (person, course, date, optional expiry and certificate number) or imported from a training system's spreadsheet with the columns Username or Email, Course, Completed, and optionally Expires and Reference. **Check only** reports what would be recorded, and each refused row says why. A completion already recorded is skipped. Every completion is kept: the latest decides.
- **Status:** each person's required courses are *Current*, *Due soon* (expiring within 30 days), *Expired* or *Missing*. The page counts them, lists who needs attention, and shows each person's history. **Export status** gives everyone's status on every required course as CSV for the evidence file.
- **Where people see it:** the Account page shows each person's own required training. A system's Prepare page shows its AO, SO, ISSM and ISSO how many role holders are current and names those who aren't (no dates). Email reminders tell each person about their own expired, missing or soon-due courses, and give administrators the counts.
- Adding, changing and deleting courses and completions, imports and exports are audited.

## Personnel security (PS-3, PS-6)

Administrators keep one record per account under **Administration > Personnel security**. A record holds:

- eligibility (None, Confidential, Secret or Top Secret), and whether it is an interim determination;
- the investigation tier and when it closed;
- enrollment in continuous vetting;
- when the SF 312 (Classified Information Nondisclosure Agreement) was signed;
- when and where the record was last verified, for example in DISS.

The app doesn't connect to DISS or any other system of record; copy the values in. Records can also be imported from a CSV or Excel sheet, such as a security office roster, matched by username, DoD ID (EDIPI) or email. TS/SCI reads as Top Secret eligibility, "Interim Secret" as Secret marked interim (or use an Interim column), and T3 or T5R as the tier. The legacy investigation names map to the tiers that replaced them under the 2012 Federal Investigative Standards: NACLC and ANACI to Tier 3, SSBI to Tier 5. Continuous Evaluation (CE) counts as continuous vetting. Only the columns present are changed, a blank cell clears that value (a row left blank for an account with no record is skipped), and any problem stops the whole import; "Check only" shows what would change, naming the first few people and the values that change, and how many rows already match. The export writes every account in the same columns, plus whether the account is active, its DoD ID and the roles it holds, with the classification banner above the header. These records are PII. Only administrators see the details, and the audit log notes that a record changed without its dates or notes.

Each account is checked against the classification in the registration profile of every system it holds a role on, directly or through its organization unit:

- On a Confidential, Secret or Top Secret system, a person needs eligibility at that level or higher and a signed SF 312. Missing either marks the person "Not cleared".
- A Tier 3 investigation more than 10 years old, or a Tier 5 more than 5 years old, is flagged when the person isn't enrolled in continuous vetting.
- Interim eligibility counts toward the system's level and is flagged, to record the final determination when it comes.
- Top Secret eligibility on a lower tier than Tier 5, or Confidential or Secret eligibility on Tier 1 or 2, is flagged as a record to check.
- On a classified system, a person debriefed with no SF 312 signed since is "Not cleared": the debriefing ended their access (PS-4). A record last verified more than a year ago is flagged to check again.
- Dates in the future (investigation, SF 312, debriefing, verified on) are flagged.

On a classified system's Prepare tab, the system's AO, SO, ISSM and ISSO (and administrators) see each role holder's status and any problems, without dates. Unclassified and CUI systems show the card only when a record has a problem. The PS-3, PS-4, PS-5 and PS-6 control pages and SP 800-171 requirements 3.9.1 and 3.9.2 show what the records say: role holders not cleared or with no investigation recorded, roles held by disabled accounts, and missing SF 312s, as counts.

Administrators' reminder digest gives the number of accounts not cleared for the classified systems they hold roles on, investigations past their reinvestigation date without continuous vetting, records for people on classified systems last verified over a year ago, and disabled accounts with something left to do. It gives counts only, so no clearance details travel by email; the page names the people.

When an account is disabled (PS-4), its roles stay on each system until someone removes them. The Prepare tab marks those roles "Account disabled", including roles that come through an organization unit. The system overview lists them in next actions, naming the unit where there is one. The Personnel security page lists disabled accounts that still hold system or unit roles (with a "Remove all roles" button that removes them all at once, each removal audited and any appointments for them ended, and clears their certificate and facility ownership). The list also shows open POA&M items, controls, open conditions of authorization, certificates, facilities and open integration findings a disabled account still owns, evidence requests still waiting on it, and planned or in-progress assessments it leads, with a Reassign button that moves them to another person system by system, wherever that person can own work (an active role other than read-only); anything else stays and is reported or signed an SF 312 without a recorded security debriefing.

The system overview's next actions and the package readiness check (recommended, not required) give only the number of role holders not cleared, so they name no one.

## Registration profile (P-18)

The **Prepare** step has a registration profile with the inventory attributes that eMASS and agency FISMA inventories record:
- highest classification processed;
- networks the system connects to (NIPRNet, SIPRNet, JWICS, Internet, agency intranet, commercial cloud, closed restricted network, standalone);
- national security system, FISMA reportable, and high value asset flags, with the HVA identifier;
- mission criticality, DoD Component or agency, whether the agency or a contractor operates it (as FISMA inventories count them), DITPR ID and agency inventory ID;
- cloud service model, DoD Cloud Computing SRG impact level or FedRAMP baseline, and the cloud service offering;
- the FedRAMP certification profile under the Consolidated Rules for 2026 (type, path and class), which selects the rules on the system's FedRAMP 2026 tab (see docs/FRAMEWORKS.md);
- the cybersecurity service provider (CSSP) the system is aligned to, and the agreement's signed and expiry dates (DoDI 8530.01);
- the DISN connection approval from DISA for a system on NIPRNet or SIPRNet: an authorization to connect (ATC), an interim one (IATC), pending or not required, with the SNAP or SGS number and the expiry date.

The SO, ISSM or ISSO edits it, and each save is audited with only the fields that changed.

The profile is checked against itself and against the categorization and baseline. **Conflicts** (red) include:
- a classified system on NIPRNet, the Internet or another unclassified network;
- an unclassified or CUI system on SIPRNet, or anything below Top Secret on JWICS;
- a classified system not marked as a national security system;
- CUI at IL2, classified data at IL2 to IL5, Top Secret at IL6;
- a cloud service authorized below the system's FIPS 199 impact (for example FedRAMP Moderate for a High system);
- a NIST, Rev. 4, FedRAMP, DHS 4300A or CMS ARS baseline below the system's impact (CNSSI 1253 keeps C, I and A separate and isn't compared);
- an expired CSSP agreement;
- an expired ATC or IATC;
- confidentiality categorized Low on a system marked CUI or required to meet SP 800-171 or CMMC Level 2 or 3; CUI is protected at no less than Moderate (32 CFR 2002.14(c)(2)).

**Checks** (amber) include:
- an NSS without the CNSSI 1253 baseline, or the reverse;
- a FedRAMP baseline with no cloud service model recorded, or Tailored LI-SaaS on a model other than SaaS;
- a classified system (Rev. 5) with controls of the CNSSI 1253 Classified System Overlay not selected;
- a designated high value asset on a CMS ARS baseline with controls of CMS's HVA overlay not selected, or that overlay applied to a system not designated an HVA;
- High confidentiality at IL2 or IL4;
- a cloud model with no impact level, or no cloud provider's customer responsibility matrix recorded on the Implement step;
- a CSSP agreement expiring within 90 days or without dates;
- a system on NIPRNet or SIPRNet with no connection approval recorded, one pending, or one marked not required;
- an ATC or IATC expiring within 90 days, without an expiry date, recorded for a system on neither NIPRNet nor SIPRNet, or running past the system's authorization;
- an HVA without an identifier;
- a Mission Critical system with Low availability;
- inventory components marked public-facing when the Internet is not among the system's networks, or on a system marked standalone;
- Unclassified recorded as the highest classification while the system must meet SP 800-171 or CMMC Level 2 or 3, or has cryptographic uses marked as protecting CUI;
- a registered system with an incomplete profile.

CSSP checks apply only to DoD systems: those on a DoD network or at a DoD impact level, or with a DoD Component, DITPR ID or CSSP recorded.

**Where it appears:**
- the system overview's next actions;
- the portfolio report, as classification, NSS and HVA in the table, flags under "needs attention", and CSV columns for each attribute, including the CSSP and the DISN connection approval;
- the SSP's system identification table;
- the ConMon report, which flags an expired CSSP agreement or connection approval as "act now" and one expiring within 90 days as "watch";
- reminder emails to the system's ISSM and system owner while the CSSP agreement, or the ATC or IATC, is expired or expiring within 90 days.

## Search

The search box at the top of the sidebar searches across every system the user can see. The results page can also be narrowed to one kind of record. It covers:
- systems, by name, acronym, description, mission or eMASS system ID, and control implementation statements;
- registration identifiers: DITPR ID, agency inventory ID, HVA identifier, SNAP or SGS number, CSSP, DoD Component and cloud service offering;
- POA&M items, risks, artifacts (by title, file name or SHA-256), evidence requests and incidents;
- change requests, interconnections and inventory, such as host names and IP addresses;
- the cryptographic inventory: where each use is, its algorithms, module and CMVP certificate;
- media sanitization records, by serial or property number;
- maintenance records, by what was done, who did it, the vendor, the tools or the parts removed;
- authorized maintenance personnel, by name, organization or access;
- PKI certificates, by where they are used, subject, issuer, alternative name, serial or fingerprint;
- facilities, by name, location, approval reference or approving authority;
- software packages listed in imported SBOMs, by name, version, package URL, CPE or supplier;
- security directives, by number, title, issuer, required actions or related controls, and the notes of each system's response;
- current scan findings (plugin, CVE, IAVM, host or IP) and current STIG findings (Vuln ID, rule or host);
- SP 800-171 and CMMC assessments, result notes, system security plan entries and Rev 3 parameter values;
- comments and organization policies;
- the bundled SP 800-171 and CMMC requirements, by identifier (such as 3.5.3) or text.

Every word must appear in the result, and a "quoted phrase" is matched as written. Matches are highlighted, and each result links to where the record lives. Results are grouped by kind, 25 per group, with a link to show more.

Users without a role on a system see nothing from it. Administrators see everything, as they do elsewhere.

## Policy and procedure library (the -1 controls)

**Organization → Policy and procedure library** holds the organization documents behind each control family's first control (AC-1, AT-1, … SR-1). Each document records:
- its family and type (policy, procedures, or both combined);
- status (Draft, Approved or Retired), owner, version, and who approved it and when;
- how often it is reviewed (12 months by default; SP 800-53 leaves the frequency to the organization) and where the official copy lives;
- an optional attached file, stored with its SHA-256 hash and downloaded as an attachment.

Administrators manage the library. Everyone signed in can read it and download the documents.

**Reviews:** recording a review of an approved document sets its last review date. A review that updates the document records the new version. The next review falls due the chosen number of months after the later of approval and the last review. Documents due within 60 days are flagged, and so are overdue ones.

**Coverage:** a family is **Covered** when it has an approved, in-date policy and procedures (one combined document counts for both). Otherwise it shows Missing policy, Missing procedures, Missing both, Drafts only, or Review overdue.

**Lifecycle:** drafts can be deleted. Approved documents are retired instead, so the record stays.

**Where it appears:**
- the Organization page shows how many families are covered;
- each system's -1 control page shows the family's documents and the result the library suggests: Satisfied when covered, Other Than Satisfied with the reason otherwise;
- reminder emails to administrators (who have an e-mail address and haven't opted out) for documents whose review is overdue or due within 60 days, under an "Organization" section of the digest.

Every save, review, deletion and download is audited.

## A system's pages

A system's page shows the RMF steps, then its other pages in seven groups: **Overview** (overview, schedule, approvals, history), **Controls** (controls, frameworks, accreditation, FedRAMP, Zero Trust), **Evidence** (artifacts, evidence requests, reviews, penetration tests), **Risk** (POA&M, risks, privacy, supply chain), **Operations** (ConMon, scans, STIGs, incidents, contingency), **Assets** (inventory, cryptography, interconnections, PPSM, A.U.D.I.T.) and **Reports** (reports and export, eMASS). Choosing a group shows its pages in a second row.

The sidebar keeps **Dashboard**, **Inbox** and **Systems** at the top. Below them, Oversight starts open and the other groups (Security operations, Assets, Physical and personnel, Reference, Administration) start folded. A group opens by itself while one of its pages is shown, and one you open or fold stays that way in that browser. **Systems** lists every system you can see, with its RMF step, authorization and progress.
- **Pages that don't apply are left out:** those of a module that is turned off, Accreditation when no program is on, and PPSM and eMASS for a system whose registration profile and supported agency say it is not a DoD system, unless it already has PPSM entries or an eMASS system ID. A group with no pages left goes. PPSM and eMASS hidden this way still open from a link, and come back once the system has an entry or an eMASS ID.

## Modules

Each organization turns on only the parts of RAMP it uses, at first-time setup or later under **Settings → Modules**. A module that is off disappears from the sidebar and the system tabs, its pages answer "not found", its forms are refused even if sent directly, external assessors lose their assignments while SP 800-171 and CMMC is off, its accreditation programs and sign-offs leave the Accreditation and Approvals tabs, it sends no reminders, its API routes answer 404 saying the module is turned off, and its reports and CSV exports leave the Reports tab and the package, and the dashboard, My work, search, security metrics, the portfolio report and the continuous monitoring page leave out its sections, figures and results. Its data is kept: turning it back on brings everything back. Changes are audited. Everything ships in one build, since RAMP must run air-gapped, so a module is enabled rather than downloaded.

The core is always on: systems and the seven RMF steps, controls, POA&M, risks, reviews, approvals, evidence requests, artifacts, reports and exports, interconnections, continuous monitoring, the portfolio report, security metrics, users and the audit log. The optional modules are:

| Group | Modules |
| --- | --- |
| Accreditation programs | FedRAMP 2026, GovRAMP, TX-RAMP, ICD 503, JSIG |
| Frameworks | SP 800-171 and CMMC; framework profiles with the control and evidence libraries; Zero Trust |
| Integrations | A.U.D.I.T., eMASS, security tool integrations |
| Security operations | STIG checklists, vulnerability scans, PPSM, incident handling, contingency planning, security directives |
| Assets | cryptographic inventory, PKI certificates, inventory and maintenance, software packages, supply chain |
| Physical and personnel | facilities, personnel security, training and qualifications, privacy (PTA and PIA) |

## Organization hierarchy

For enterprise use, **Organization → Organization units** arranges systems in a tree, for example Component › Command › Program Office.
- **Managing units:** administrators add units, rename them and move them (a unit can't go under itself or its own sub-units). A unit can only be deleted once it has no sub-units, systems or roles.
- **Placing systems:** each system's Prepare step shows its unit, and administrators can move it. Its header shows the full path.
- **Unit roles:** any system role (AO, ISSM, SCA and so on) can be granted on a unit. It applies to every system in that unit and the units below it, on top of roles granted on each system.
  - For example, an AO for a command needs one grant rather than one per system.
  - Inherited roles appear on each system's Prepare page as "inherited from <unit>" and on the Users page.
  - All authorization checks, including separation of duties, the approval queues and reminder emails, use these combined roles.
  - SSO group mapping still grants roles on systems.
- **Filters:** Portfolio (and its CSV), Continuous monitoring and Approvals can be filtered to one unit and everything below it.
- **Auditing:** every unit change, role grant and removal, and system move is audited.

## Security metrics

**Security metrics** in the sidebar rolls every live system the user can see into counts and percentages, in the style of the agency figures a CIO reports under FISMA:
- **Inventory:** systems by FIPS 199 impact, uncategorized, high value assets, national security systems, cloud-hosted, FISMA-reportable, and operated by the agency or by a contractor.
- **DoD** (when there are DoD systems): DoD systems, those aligned to a CSSP under a current agreement (DoDI 8530.01), and those on NIPRNet or SIPRNet with a current ATC or IATC.
- **Maintenance** (when any system keeps a maintenance log): systems keeping one, records needing attention, and nonlocal sessions in the last 90 days without multifactor authentication.
- **Authorization:** current authorizations overall, for high-impact systems and for HVAs; authorizations expiring within 90 days, expired, and never authorized; those expiring within 180 days, systems authorized with conditions or on an IATT, and the AO's conditions of authorization still open and past their due date.
- **Assessment and continuous monitoring:** systems assessed in the last 12 months, with a ConMon strategy, with recurring reviews current, and with every host scanned in 30 days or no scans at all; systems whose continuous monitoring report for last month went to the AO, and those the AO acknowledged; and evidence requests past their due date.
- **Security controls** (shown once any system has selected controls): systems with selected controls, controls selected, controls implemented (or not applicable), assessed Satisfied (or not applicable), Other Than Satisfied, never assessed, and overdue for reassessment, and systems with every control implemented. Tailored-out controls don't count; an inherited control counts with its provider's status.
- **Control baselines:** systems with a control baseline, systems missing controls their baseline selects and how many, systems on each family of baseline in use (NIST SP 800-53B, Rev. 4, CNSSI 1253, FedRAMP, DHS 4300A, CMS ARS), and, where systems are on DHS 4300A or CMS ARS, those with controls assessed less often than required and how many. These travel in the posture report like every other group, and the package readiness check has a recommended item (CA-7) for the agency frequencies.
- **Privacy, contingency and interconnections:** PIAs approved where required, contingency plans tested in the last 12 months, and active interconnections with a current agreement; approved privacy documentation past its review date, contingency plans approved or reviewed in the last 12 months, backup restoration tested in the last 12 months, the latest contingency test meeting its recovery objectives, and interconnection agreements expiring within 90 days.
- **Vulnerabilities and POA&M:** open CAT I instances, KEVs past the CISA due date, systems with overdue vulnerabilities, and open and late POA&M items; the open items rated High or Very High and those of them late, open items more than a year old, items risk accepted, and the items finished by their scheduled completion over the last 12 months.
- **Incidents:** incidents in the last 12 months, open incidents and overdue reports; and, over the last 12 months, the incidents (CAT 1, 2, 4 or 7) as against reportable events, those that may involve PII, the required external reports made on time out of those made or overdue, and the incidents closed within 30 days of detection; and the open incidents of CAT 1, 2, 4 or 7 and those open more than 30 days. Posture reports carry them, so headquarters can compare reporting timeliness across organizations.
- **Required frameworks** (shown once any system has one): systems with required frameworks, requirements met, systems meeting all of theirs, Conditional CMMC statuses, affirmations due, SP 800-171 plans current, systems with CMMC scoping gaps, and (once any has been assessed) the requirements MET or N/A in the latest assessment of each. Where the latest SP 800-171 Rev 2 or CMMC Level 2 assessment is scored (out of 110, the DoD Assessment Methodology score SPRS takes), it also shows the lowest score and how many score 110 or fall below 88, the minimum for Conditional CMMC status. These go in posture reports, so the organization above can set a target such as a lowest score of at least 88.
- **Cryptography** (shown once any system has a cryptographic inventory). These count uses in service:
  - systems with an inventory;
  - uses with FIPS-validated or NSA-approved cryptography;
  - uses protecting CUI without FIPS-validated cryptography;
  - validated modules that are historical, revoked or past sunset;
  - uses relying on quantum-vulnerable algorithms, and how many of those have a migration plan.
- **IA products (SA-4(7))** (shown once any system lists one): systems with an IA product list, products meeting SA-4(7), products NIAP-evaluated, and products not meeting SA-4(7) where NIAP evaluation is required.
- **Security directives (SI-5)** (shown once any system has a directive): systems with an open directive; responses to open directives done, overdue or not acknowledged, and reported not met; and, over every directive, responses done by their due date.
- **Security tool findings and coverage** (shown once any system has tool data or inventoried hardware):
  - systems receiving data from security tool connectors;
  - open vulnerability and configuration findings, open CAT I findings, findings past their due date, and known exploited vulnerabilities past due (BOD 22-01);
  - mean days to remediate, overall and for CAT I. This runs from first detection to a person's verification, for findings verified in the last 12 months;
  - inventoried hardware with a vulnerability scan or an endpoint agent seen in the last 30 days, and systems with every inventoried host scanned;
  - hosts seen by tools but missing from the inventory, and failing connectors.

The figures can be limited to an organization unit or to FISMA-reportable systems (from the registration profile), and they download as CSV with the classification banner.

**Snapshots:** an administrator saves a snapshot at the end of each reporting period, with an optional label such as "FY27 Q1". The page then shows each figure's change since a chosen snapshot, in percentage points for shares. Improvements show in green and regressions in red. Snapshots are kept per unit and system selection.

The metric names describe what the app measures; they are not the official FISMA CIO metric numbering, so map them to your agency's reporting template.

## Posture reports to the organization above

An organization gives its compliance posture to the larger organization it answers to as a **posture report** file, so the larger organization doesn't need access to its RAMP or its records.

- **Producing one:** on **Security metrics**, *Download posture report* writes the figures shown (for the unit and FISMA selection chosen) to a JSON file. It holds the organization's name and unit, the date, who produced it, the classification banner, the modules in use, the needs-attention counts and every metrics group. A summary per system (name, impact, baseline, authorization, POA&M open and late, attention counts, the share of controls implemented and assessed, required frameworks with where each stands and its latest score, and accreditation standings) is included only when chosen; the receiving page shows the controls and frameworks columns when a report carries them. Only modules in use are included. The export is audited.
- **Checksum:** the file carries a SHA-256 checksum of its contents. It shows the file was not changed or damaged after it was produced; it is not a signature and says nothing about who produced it, so send files through a channel you trust.
- **Receiving them:** at the larger organization, an administrator imports the files under **Reported posture** (several at once). A file whose checksum doesn't match, that isn't a posture report, or that was already imported is refused. Each import and removal is audited. Besides administrators, the people an administrator names under *Who can see reported posture* (such as the CISO or an authorizing official) see the page, each report and the CSV; importing, removing reports and reporting sources stay with administrators, and naming or removing a viewer is audited.
- **Reported posture** shows each organization's (and unit's) latest report: its date, marked old after 45 days and stale after 90, its systems, current authorizations, expired authorizations, late POA&M items, open CAT I and KEV past due, each with its change since that organization's previous report, and its needs-attention counts. Below that, every figure is added across organizations; a figure an organization doesn't report, because its module is off there, counts only the reports that have it. Each report opens to its full figures with their changes, its systems if included, and the organization's earlier reports with their key figures (current authorization, expired, late POA&M, CAT I, KEV past due, red items), each marked better or worse than the report before, so the trend shows. The latest reports download as CSV (one row per organization, a column for every figure any of them reports, with the classification banner) for the larger organization's own reporting.
- **Several levels:** an organization that both receives reports and reports upward (a brigade between its battalions and a division, say) can pass on, inside its own report, the latest report it received directly from each organization below, each exactly as received with its own checksum, nested up to 4 levels and 500 reports. The receiver checks every level and keeps each passed-on report as a report of its own, marked with the organization it came through. Each report's figures cover only its own organization's systems, so combined totals count every system once. When the receiver passes reports on in turn, only those it received directly go, carrying their own nested reports, so nothing is duplicated. Choose it with *Pass on the latest report received* when downloading, `include=1` on the API, or *With the reports they received* on a reporting source.
- **Expected reports:** under *Expected reports*, an administrator lists the organizations (and, where they report separately, units) that should send a report, and how often. Each one shows its latest report, when the next is due (that many days after the newest received from it, directly or passed on) and whether it is on time, due within 7 days, overdue or never sent. An entry without a unit takes the organization's newest report under any unit; names match ignoring case and spacing. Organizations that report without being listed are named below the list. Late and never-sent reports appear on the dashboard of administrators and posture viewers and in their reminder emails (a Posture section, at the organization level). Adding and removing entries is audited.
- **Targets:** under *Targets*, an administrator sets what the organization expects of those it oversees, for any figure the latest reports carry: a minimum where higher is better, a maximum where lower is better, as a percentage for shares and a count otherwise (say, at least 95% with a current authorization, at most 0 KEV past due). Each organization's latest report shows how many apply and which it misses, each report's figures show met or missed beside their target, and the CSV has a *Targets missed* column. A share with nothing to count isn't judged. Posture viewers see the targets; changes are audited with old and new values.
- **Targets passed down:** *Download targets file* (under Targets) writes the targets to a JSON file with a SHA-256 checksum, the organization's name and the date, for the organizations it oversees. Their administrator imports it on **Security metrics** under *Targets from the organization above*; the page then says how many of its figures meet those targets and which miss, and each figure shows its target, for the unit and FISMA selection shown, before they report. A changed file, another format, or targets older than the ones in use from the same organization are refused; importing and removing are audited. The targets file is downloaded by administrators and posture viewers (and the download is audited). On connected networks, the organization below can instead pull the targets daily from `GET /api/v1/posture-targets` on the RAMP above (*Pull them daily from their RAMP*, with the token in an `RMF_INTEG_` environment variable and their host on the allow list, as for reporting sources); a pulled file is checked like an imported one, an unchanged one is noted, and a failed pull leaves the targets in use, shows on the card and is audited. The same pull also fetches the security directives the organization above passed on (`GET /api/v1/directives/passed-on`) when the Security directives module is on below: new ones are recorded, open ones are brought up to date, closed ones are left alone, and each change is audited, so a TASKORD reaches the organizations below the day it is passed on, with nobody moving a file. At the organization above, *Pulled from here by the organizations below* (Reported posture, administrators) lists each account whose token pulls the targets or directives, when it last read each, and flags one with no pull in 48 hours, from the audit log. An active account that stops pulling shows on administrators' dashboard and in their reminders until it pulls again or is disabled. A directives failure is shown in the pull's result without failing the targets, and the directives still come when the targets part fails or the organization above sets no targets (which is noted, not counted as a failure). The directives answer carries a SHA-256 checksum, and is signed with the posture signing key when one is set, like the targets: a changed answer is refused, and where signed files are required below, unsigned directives or ones signed by a key not trusted for the organization above are refused and nothing is applied (older RAMPs above send them unsealed, which is accepted only while signed files aren't required). Each pulled directive says which organization it came from (on the list and its page), and administrators and ISSMs get an e-mail (when SMTP is set up) naming the directives the pull added or changed and what changed. When the organization above closes or rescinds a directive it passed on, the pull flags it below as *Closed above* (with their date and note) and says so in the same e-mail; closing it there stays a person's decision, since its systems' own work may still be open. Reopened above, the flag clears. Until it is closed, the dashboard lists it for administrators and ISSMs, a reminder goes to them (overdue `CLOSED_ABOVE_DAYS`, 14 days, after the date above), and the close form starts with their note. The directives CSV export includes *Received From* and *Closed Above*.
- **Signed reports:** the checksum shows a report wasn't changed, not who produced it. To sign reports, set `RMF_POSTURE_SIGNING_KEY` on the server to the path of a private key file in PEM form: ECDSA (P-384 recommended, signed with SHA-384, as CNSA calls for), RSA of 3072 bits or more, or Ed25519. The key is read from the file each time and never stored. Every report and targets file produced, downloaded or pulled, then carries a signature over its checksum with the public key and its SHA-256 fingerprint (each kind of file is signed with its own prefix, so one can't stand in for the other). Security metrics shows the fingerprint and offers the public key; if the file can't be read, reports aren't produced rather than going out unsigned. At the organization above, a signature that doesn't verify is refused. Each report shows whether it is signed by a key trusted for its organization, by a key not yet trusted, by another organization's key, or not at all. An administrator trusts a key from a received report's page, or from the public key file before the first report, after confirming the fingerprint with the sender by phone or in person, under *Signing keys*. They can also require reports and targets (imported or pulled) to be signed by a key trusted for their organization. Below, targets from the organization above show their signature on **Security metrics** the same way, and its key is trusted there with one click. Changes are audited. Installations from before signing refuse a signed report, so leave the key unset until the organization above has upgraded.
- **Reporting schedule:** when the organization above expects the posture report on a schedule, an administrator sets it under *Reporting schedule* on **Security metrics**: to whom, every how many days, and a note. Downloading the posture report, or the organization above pulling it through the API, counts as producing it; the card shows when it was last produced, how and by whom, and when the next is due. Within 7 days of the due date, when it is overdue, or when none has been produced, the dashboard says so to administrators and they get a reminder. Changes to the schedule are audited.
- **Remarks:** under *Remarks sent with the posture report* on **Security metrics**, an administrator writes a statement on the report as a whole and a remark on any figure, such as why a target from above is missed and the plan to meet it. The card lists missed targets that have no remark, and each figure shows its remark. They go in the posture report under its checksum; a remark on a figure the report doesn't carry (a module off, or a selection without it) is kept but not sent. At the organization above, the statement heads the received report, each remark shows beside its figure, the briefing quotes the remark beside each missed target and lists the statements, and the CSV has *Statement* and *Remarks* columns. Changes are audited with old and new text.
- **Since your last report:** the figures of the last posture report produced (downloaded, or pulled through the API) are kept. Security metrics, for the same unit and FISMA selection, then lists the figures that have since moved the wrong way and the right way, largest change first, so they can be explained in remarks before the next report goes up.
- **Reported systems:** *Reported systems* on Reported posture lists every system in the latest report of each organization that included a summary per system, with its organization, impact and baseline (from reports that carry it), authorization, POA&M, controls and frameworks, most in need of attention first. A system is flagged for an authorization expired or expiring within 90 days or not in place, red items, late POA&M items, a required framework not met, or controls overdue for reassessment. It filters by those and searches by system, acronym or organization, names the organizations whose latest report has no summary, and downloads as CSV with the classification banner (spreadsheet formulas in the reported text are neutralized). Reported values of the wrong type are shown as missing rather than trusted.
- **Reported directives:** with the security directives module on, *Include where your systems stand on each security directive* (on the download, or on a reporting source) adds each directive (TASKORD, FRAGORD, CTO, CISA directive) that applies to a reported system: its number, title, issuer and compliance date, and over the reported systems how many responses are done, reported not met, open, overdue and not acknowledged, and when the compliance report went to the issuer. Open directives are included, and closed ones for a year. *Reported directives* on Reported posture groups them by number across organizations, organizations behind first (not met, overdue, not acknowledged). An open directive headquarters passed on (Security directives, Pass on) also lists each reporting organization whose directives don't include it as *Not recorded*; directives for headquarters' own systems only, never passed on, aren't expected from below. It filters, searches and downloads as CSV; the report's own page shows its directives, the dashboard names the directives with an organization behind, and the reminder digest of administrators and posture viewers lists each, overdue when an organization has it not met, overdue or unacknowledged.
- **Worse since the previous report:** Reported posture lists, for each organization with an earlier report, the figures that moved the wrong way in its latest one (by each figure's direction), the largest change first, with how many got better; each figure links to Compare a figure.
- **Compare a figure:** *Compare a figure* on Reported posture (or a figure's name in the combined table) shows that one figure from each organization's latest report side by side, worst first by its direction, with the share and what it counts, the change since that organization's previous report, met or missed against its target, and the organization's remark on it. Each organization's trend over its last six reports that carry the figure shows as a small line, with its first and latest values and whether it is improving or worsening by the figure's direction; the line's values are read out to screen readers. Organizations whose report doesn't carry it (its module off there) are listed last.
- **Briefing:** *Briefing (print)* on Reported posture opens a printable page for leadership, with the classification marks: a summary (organizations reporting and how fresh, systems covered, red items, organizations missing targets, combined figures missing targets, expected reports late or never sent, organizations with figures worse than in their previous report, security directives with an organization behind), the figures each organization reported worse, the directives behind and who is behind on each, the expected reports, each organization's latest key figures with the targets it misses, and every combined figure against its target. It is open to administrators and posture viewers.
- **Air-gapped or connected:** files move by whatever means the networks allow. Connected installations can also fetch the same report from `GET /api/v1/posture-report`.
- **Connecting two installations:** [docs/CONNECTED-REPORTING.md](docs/CONNECTED-REPORTING.md) walks through the whole connected setup, both directions, with the tokens, settings and common pull failures.
- **Reporting sources (connected networks):** under **Reported posture**, an administrator registers each overseen organization's RAMP address, the selection (whole organization or a unit, FISMA-reportable only, with or without systems) and the name of an environment variable on this server, starting with `RMF_INTEG_`, that holds a read token their administrator issued; the token itself is never stored. RAMP then pulls each source's posture report daily (retrying no more than hourly after a failure), or at once with *Pull now*, through the same outbound rules as everything else: connected mode only, https, hosts on the allow list (Settings lists each source's host among the hosts this configuration needs), no redirects. A pulled report is checked and kept exactly like an imported file; an unchanged report is noted rather than kept twice, and failures are shown on the source and written to the audit log. Sources can be paused, resumed and removed.

## Owners and My work

POA&M items and controls can each have a **named owner**, set in the Owner card on the item's or control's page.
- **Who can own:** an active person with a role other than read-only on the system. Anyone else is refused, even if their ID is sent directly.
- **Who can assign:** editors and SCAs can assign POA&M items; editors can assign control owners.
- **Notices:** the new owner is e-mailed, naming the system, when SMTP is set up.
- **POA&M list:** shows the owner alongside the free-text POC.
- **Controls list:** has an **Owned by me** filter. On a CMS ARS or DHS 4300A baseline it also has a column and a filter for what the agency requires of each control (see [FRAMEWORKS.md](docs/FRAMEWORKS.md)).

**Inbox** in the sidebar is where each person starts. Its first part, **Waiting on your review** (formerly Approvals), lists the workflow reviews, POA&M closures, change decisions, evidence requests, access requests, mentions and library reviews waiting on a role they hold, and can be narrowed to an organization unit; when none is waiting it says so in one line. Its second part, **My work**, follows. The old My work and Approvals addresses redirect to the Inbox, and its sidebar count adds the two together.

**My work** on the Inbox shows what a person owns that needs attention, on the systems they can still see:
- open POA&M items they own: late, due within 14 days, no date, or open;
- open security tool findings they own (from Integrations): late, due within 14 days, waiting for verification, or under an exception that expires within 14 days or has expired, highest risk first;
- controls they own that are not yet implemented, never assessed, or overdue for reassessment;
- evidence requests waiting for their response;
- for an AO or AODR, POA&M risk acceptances on their systems that have expired, expire within 30 days, or have no expiry.

**Work needing a new owner:** an owner must keep an active account and a role other than read-only on the system, directly or through an organization unit. When a role is removed but the account stays active, the person's open POA&M items and controls on that system drop off their My work, so RAMP flags them as "Owner has no role" (or "Owner disabled" for a disabled account). An open High or Very High POA&M item with no owner at all is flagged "No owner".
- The system's POA&M list marks these items and has a **Needs an owner** view. The controls list marks controls whose owner can no longer own them and has a filter for them.
- **On each system:** the overview's next actions name them, and the continuous monitoring posture counts them as an amber concern.
- **Reminders:** the digest tells each system's ISSM and ISSO, once per system, naming the items and the former owners.
- Security metrics counts open High or Very High items with no owner, and work owned by someone who can no longer own it.

The sidebar count shows late or due-soon items, expiring exceptions and overdue assessments. Owners also get their late and due-soon POA&M items in the reminder e-mails, addressed to them by name rather than to everyone in a role.

## POA&M across systems

**POA&M (all systems)** in the sidebar lists every POA&M item on the live systems the user can see, for the CISO, AO or ISSM looking after many systems.
- **Headline numbers:** open items, high or very high items, risk-accepted items, items past their scheduled completion and due within 30 days, the median and oldest age of open items, and open items with no milestones or with an overdue milestone.
- **Aging:** open items grouped by how long they have been open, from 0–30 days to over a year.
- **By system:** open, late and high items per system, worst first. Selecting a system filters the list to it.
- **Filters:** organization unit, system, status (open and ongoing, risk accepted, completed or closed, or all), minimum severity, source (assessment, ACAS / Nessus, STIG and so on), due within 30, 60 or 90 days, past due only, beyond the remediation timeline, risk acceptance expired, expiring or without an expiry, and text in the weakness, control or POC. Sorting is by scheduled completion, severity, age or system.
- **CSV export:** the filtered list downloads as CSV with the classification banner. It includes days open, milestone progress, days beyond the remediation timeline, and each risk acceptance's expiry and state.

**Risk acceptance expiry (RA-3, PM-9):** an AO or AODR accepting the risk on a POA&M item sets when the acceptance expires, at most 365 days out, as for the risk register. RAMP records who accepted it and when; changing the expiry renews it, and moving the item off Risk Accepted clears it.
- The system's POA&M list, the item page and the POA&M across systems page mark acceptances that have expired, expire within 30 days, or have no expiry. Items accepted before this, or imported from eMASS, OSCAL or a GRC tool, have no expiry until the AO sets one.
- The reminder digest tells the system's AO, AODR and ISSM about acceptances that have expired or expire within 30 days, and My work lists them for each AO and AODR, with those that have no expiry.
- **On each system:** the overview's next actions list acceptances that have expired, expire within 30 days or have no expiry, and items scheduled beyond the remediation timeline. The continuous monitoring posture counts them, with an expired acceptance as a red concern and the others amber. Package readiness has recommended checks for both.
- **In exports and reports:** the eMASS import workbook fills "POA&M Requested Risk Accepted Expiration Date", and its Checks sheet warns about Risk Accepted items with no expiry. The eMASS API sends the expiry in the comments. The OSCAL POA&M puts it in the item's remarks, and the POA&M CSV adds a "Risk Acceptance Expires" column. The printed POA&M shows "Risk accepted until". The authorization decision document lists the POA&M items whose acceptance was in force on the decision date.
- Security metrics counts the acceptances that have expired or have no expiry date, out of all risk-accepted items.

**Overdue milestones (CA-5):** a milestone not yet complete, past its due date, on an open or ongoing item is overdue. A milestone due after the item's own scheduled completion is flagged too, since the item can't finish on its date.
- The system's POA&M list shows how many of each item's milestones are overdue, and the item page marks milestones due after the item's scheduled completion. The POA&M across systems page counts open items with an overdue milestone, has a **Milestone overdue** filter, and adds a "Milestones Overdue" CSV column.
- **On each system:** the overview's next actions name the items with overdue milestones, and those with milestones after their scheduled completion. The continuous monitoring posture counts open items with an overdue milestone as an amber concern.
- **Reminders and My work:** the digest tells each system's ISSO and ISSM, once per system, about overdue milestones, and My work marks an owned item "Milestone overdue" unless it is already late.
- Security metrics counts open items with an overdue milestone.

**POA&M items for controls no longer selected:** an open item whose control was tailored out of the system's selection is marked "Not selected" on the POA&M tab and counted in the system's next actions, so it is closed or tied to a selected control.

## Portfolio report

**Portfolio report** (in the sidebar and on the dashboard) rolls up every system the signed-in user can see. It is meant for AOs, ISSMs and CISOs, and can be printed or downloaded as CSV.
- **Totals:** authorization (expired, expiring within 90 and 180 days), POA&M items (open, late, High or Very High), vulnerabilities past their remediation date, and open CAT I scan and STIG findings.
- **Needs attention:** each system's items, red first:
  - expired or near-expiry ATOs;
  - late POA&M items and past-due vulnerabilities;
  - CAT I STIG findings;
  - interconnections without a valid agreement;
  - overdue recurring reviews;
  - privacy work (no PTA, PIA not approved or review overdue);
  - unsupported components, stale scans and reassessments due;
  - cryptography: uses protecting CUI without FIPS-validated cryptography and revoked CMVP certificates (red), historical modules and missed post-quantum migration dates (amber).
  - required frameworks (SP 800-171, CMMC) that are not met or not assessed.
  - PKI certificates expired (red) or expiring within 60 days (amber);
  - facility problems on a classified system (red);
  - role holders not cleared for a classified system (red), and roles held by disabled accounts (amber). These are counts only; personnel records stay with administrators.
  - no control baseline selected, controls the baseline selects that aren't on the system, and, on a CMS ARS or DHS 4300A baseline, controls assessed less often than the agency requires (amber).
  - controls Other Than Satisfied with no open POA&M item and POA&M risk acceptances expired (red); controls that regressed, inherited controls with a problem at the provider, POA&M items with an overdue milestone or scheduled beyond the remediation timeline, risk acceptances with no expiry, controls past or without a planned implementation date, work needing a new owner, and Satisfied controls without current evidence (amber). The CSV has a column for each, and posture reports to the organization above count them among each system's attention items.
- **Baselines in use:** how many systems are on each family of baseline (NIST SP 800-53B, NIST Rev. 4, CNSSI 1253, FedRAMP, DHS 4300A, CMS ARS, none); choosing one shows only those systems.
- **Table:** one row per system with the same measures, the baseline's name under the impact. The CSV has a Baseline column.
- **Cryptographic inventory CSV:** every visible system's cryptographic uses, or only the quantum-vulnerable ones (see the Cryptographic inventory section).

**Record cross-checks:** "Needs attention" also lists, as watch items marked "Records", the places a system's records disagree with each other: an assessor who also owns, manages or operates the system, inherited controls on a provider that is no longer authorized, privacy records that contradict the PTA, PPSM entries that disagree with the registration profile, and open POA&M items for controls no longer selected.

## Reports and saved views

**Reports** (in the sidebar under Oversight) builds a table across the systems the signed-in person can open, without a spreadsheet.
- **What to list:** systems, POA&M items, control implementations or inventory components.
- **Columns:** pick up to 14 from the list's columns (for POA&M items: system, organization unit, weakness, control, severity, status, source, point of contact, scheduled completion, risk acceptance expiry and more).
- **Filters:** up to four, all of which must match: *contains*, *is*, *is not*, *is empty*, *is not empty* for text; *is before*, *is on or after*, *is within the next N days*, *has passed* for dates; and =, > or < for counts. A condition that doesn't fit its column is left out, and the heading above the results says which filters were used.
- **Results:** the first 200 rows on the page; **Download CSV** gives up to 50,000, with the classification banner. Decommissioned systems are left out except in the systems list. Downloads are audited.
- **Saved views:** save the report under a name to open it again from the top of the page. A view is private unless **Share with everyone** is ticked; a shared view shows each person only the systems they can open. Only its owner or an administrator can change or delete a view. Saving, changing and deleting views are audited.

## Change control (CM-3, CM-4)

Changes are requested and worked on the **Monitor** step. Each moves through set stages.
1. **Proposed:** anyone with an editor role (SO, ISSM, ISSO, CCP, PO) requests the change.
2. **Analyzed:** a security impact analysis (CM-4) records the impact (None, Low, Moderate or High), the analysis, the affected controls, and whether it is a significant change needing reauthorization.
3. **Approved or Rejected:** the change board decides (the ISSM or system owner). High-impact changes and changes needing reauthorization go to the AO or AODR. A rejection needs a reason.
   - With separation of duties on (the default), the person deciding can't be the requester or the person who wrote the analysis.
4. **Implemented:** the controls named in the analysis are queued for reassessment. They head the "assessments due" list on the Monitor step, marked with the change, until a new assessment result is recorded for them.
5. **Verified:** the ISSM, ISSO or SCA confirms the change was made as approved (CM-4(2)).

An **emergency change** may be implemented before approval, but must be approved after the fact within 5 days. If it is rejected afterwards, the app says to back it out.

**Visibility:**
- Pending decisions appear in the **Inbox** and in the sidebar count for whoever can decide them.
- The ConMon report flags approved changes that need reauthorization, and emergency changes past their approval deadline, as "act now". Controls awaiting reassessment after a change are flagged "watch".

Every step is audited. The old free-form change form, which let any editor set a change to "Approved", is gone.

**Printing the analysis:** each change links to a printable **Security Impact Analysis** (also under **Reports & export**, for the latest or a chosen change). It gives the proposed change, the impact and analysis, the controls affected with their titles, any controls queued for reassessment, the reauthorization finding and who decides, the decision, implementation and verification, the record of actions from the audit log, and a signature block for the analyst and the change board chair or AO.

## Artifacts: versions and reviews

A system's **Artifacts** tab keeps plans, diagrams and evidence current, not just stored.
- **Review dates:** each artifact can have a review-by date. Without one, policies, procedures, the SSP and privacy plan, contingency, incident response and configuration management plans, and network and data flow diagrams get a date a year out. Other evidence has none unless one is set.
- **Status:** each artifact shows Current, Review due soon (within 30 days), Review overdue, or no review date. The tab can be filtered to each of these, or to all versions with history.
- **Manage:** opens an artifact's panel.
  - **Details:** edit the title, category, related control and review date without uploading again.
  - **Record a review:** confirms the artifact is still accurate and moves the date on, by the category's cycle or a chosen number of months.
  - **Upload a new version:** replaces the file but keeps the old one as history, with its hash and uploader. The new version inherits the old one's links to a control, POA&M item or assessment. The version list shows every file. Records that link a document as evidence (a facility approval, a maintenance work order, a sanitization certificate, an appointment letter, a contingency plan, an interconnection agreement, a supplier attestation or a directive response) keep pointing at the version they chose. Pickers list current versions; a form shows the version its record links, marked as an older version, so saving keeps the link, and a facility whose approval document has a newer version is flagged.
- **Deleting:** deleting the current version makes the previous one current again, and deleting an older version keeps the chain intact.
- **Where else it shows:** control and POA&M pages list current versions only.
- **Overdue artifacts are flagged:**
  - in the overview's next actions;
  - on the ConMon report, as "watch";
  - in reminder emails to the ISSO and ISSM, which also cover reviews due within 30 days;
  - in the package readiness check, as a recommended item.

Editing, reviewing and uploading versions are open to editors and SCAs, and every action is audited.

## Offline assessment workbook

Assessors often test where the app can't go: an enclave without network access, or a site visit. Each assessment's page offers a **workbook (.xlsx)** for that.
- **The workbook:** the Results sheet has a row for every control in scope and every SP 800-53A objective. The determination statements are filled in with the system's parameter values. Each row has columns for Result, Methods, Evidence, Finding and Severity, plus the result the app had when the file was downloaded. The About sheet records the assessment and the export time, and explains the allowed values.
- **Importing:** the SCA imports the filled-in file on the same page.
  - Results can be written as Satisfied, Other Than Satisfied (or OTS) or Not Applicable (or N/A), or Clear to remove one. A blank result leaves the app's result alone.
  - Methods are Examine, Interview and Test.
  - The import is all or nothing. An unknown value, a missing finding on an Other Than Satisfied result, an edited key or a duplicated row rejects the whole file, with the rows to fix listed.
- **Conflicts:** a result someone changed or cleared in the app after the workbook was downloaded is kept and reported, not overwritten, unless the assessor ticks "overwrite".
- **Rules:** the same rules as entering results on the page apply. Only an SCA can import, and only while the assessment isn't complete. Downloads and imports are audited with counts of results added, updated, cleared, unchanged and in conflict.

## Evidence requests (CA-2)

Assessors ask the system team for specific evidence on the **Evidence requests** tab of a system. This is the assessment "data call".
1. **Open:** an SCA or the ISSM sends a request. It names what is needed and can tie it to a control and an assessment. It sets a due date and an assignee, who must hold an editor role (SO, ISSM, ISSO, CCP or PO) on the system.
2. **Submitted:** the assignee or another editor writes a response, attaches files, or both. The files are stored as artifacts linked to the request, the control and the assessment. Each file's SHA-256 hash is recorded.
3. **Accepted or Returned:** an SCA reviews the submission. Returning it needs a note saying what is missing, and the request reopens for the team. The person who submitted the evidence can never review it.

An SCA or the ISSM can cancel a request that is still open.

**Visibility:**
- Requests appear in the **Inbox** and in the sidebar count for the assignee while open, and for SCAs once submitted.
- The control page lists its requests, and the assessment page shows a summary.
- The ConMon report flags overdue requests as "watch".

Every step is audited.

## Comments and @mentions

Controls, POA&M items and evidence requests each have a **Discussion** card for threaded comments. Anyone who can see the system can comment, including read-only reviewers.
- **Mentions:** type `@username` to notify someone. The card lists who can be mentioned. A mention must name an active user who can see the system; otherwise the comment is refused, so nobody is pointed at a record they can't open. E-mail addresses are not treated as mentions.
- **Where mentions show up:** unread mentions appear under **Mentions** in the **Inbox** and in the sidebar count. **Open** marks one read and goes to the thread; **Mark all read** clears them all. When SMTP is set up and the person has an e-mail address, they also get an e-mail with an excerpt, marked with the classification banner.
- **Clearing mentions:** replying in a thread clears your own mentions in it. Resolving a thread clears all of its mentions.
- **Resolving:** the person who started a thread, or anyone with a role other than read-only on the system, can resolve it or reopen it. A reply to a resolved thread reopens it.
- **Deleting:** authors can delete their own comments, and administrators can remove any comment. The text stays in the database for the record but is no longer shown.

Every comment, reply, deletion and resolution is audited with the comment's SHA-256 hash and who was mentioned.

## Continuous monitoring reports (CA-7, PM-31)

Each system has a **ConMon** tab with a printable monthly report for the authorizing official.
- **Concerns:** plain-language items, flagged "act now" or "watch". They cover expiring authorization, overdue or CAT I vulnerabilities, late or aging POA&M items, missing, stale or uncredentialed scans, overdue reassessments and overdue recurring reviews.
- **Security posture:** the same measures for the last six months, with an arrow against the previous month (green better, red worse).
  - Each month's posture is recorded hourly during the month, so the last snapshot of a month is its month-end figure.
  - Months before this feature was installed have no figures.
- **Activity in the month**, from dated records:
  - scans imported and hosts scanned;
  - POA&M items opened (and how many High) and closed;
  - milestones met or missed;
  - control results recorded (and how many Other Than Satisfied);
  - recurring reviews done;
  - changes recorded (and how many flagged for reauthorization).
- **Security tools,** for systems with connected tools or inventoried hardware (other systems show nothing extra):
  - measures: open CAT I findings, findings past due, KEV findings past due, high or critical alerts untriaged for over a day, failing connectors, hosts seen by tools but not in the inventory, and inventoried hosts with no vulnerability scan, or no endpoint agent, in 30 days. The agent measure only appears where agents report at all;
  - concerns: the KEV, CAT I, past-due and failing-connector items are "act now", and the rest are "watch";
  - activity: new findings, findings verified closed, alerts escalated to incidents, and failed connector syncs or imports.
- **Cryptographic inventory:** uses protecting CUI without FIPS-validated cryptography and revoked CMVP certificates are "act now". Modules on the CMVP Historical list and missed post-quantum migration dates are "watch". All four are posture measures.
- **Certificates, facilities and personnel:** expired PKI certificates, facility problems on a classified system, and role holders not cleared for it are "act now". Certificates expiring within 60 days, facility approval reviews due within 90 days, and roles held by disabled accounts are "watch". All six are posture measures, and they are counts only. The organization ConMon page adds columns for certificates expired and facility problems.
- **Submitting (CA-7 g):** the ISSM or ISSO adds a summary and submits the report, which freezes its figures. It can be updated until acknowledged.
- **Acknowledging:** the AO or AODR acknowledges it, with an optional note. The submitter can never acknowledge their own report. Both steps are audited.

**Toward continuous authorization (cATO):** **ConMon → Toward continuous ATO (cATO)** groups 19 indicators under the three competencies the DoD CIO memorandum on continuous authorization to operate (February 2022) names. Each links to where it is fixed.
- **Continuous monitoring and risk management:** a current ATO to build on (ATO with conditions is a check), a written monitoring strategy, monthly reports submitted and acknowledged, control assessments and recurring reviews on schedule, scans current and credentialed, POA&M items on time, and risk acceptances and reviews current.
- **Active cyber defense:** CSSP alignment (DoD systems only), incident reports on time, KEV findings fixed by CISA's due dates, scan findings within their windows, remote maintenance with multifactor authentication (from the maintenance log), endpoint agents on every host, and every host the tools see in the inventory. The tool measures show "N/A" where no security tool data exists.
- **Secure software supply chain:** SBOMs on file and less than 180 days old, severe component vulnerabilities tracked, no prohibited sources, and changes analyzed and approved.

The indicators show where this system's records stand. They are not the AO's determination or DoD's evaluation of a cATO request, and the DevSecOps pipeline itself is outside what the tool records. For the current month, the system's ConMon report shows the count of indicators in place, and the organization's **Continuous monitoring** page shows each system's count and gaps, linked to the system's page.

## Contingency planning (CP-2, CP-4, CP-6 through CP-9)

Each system has a **Contingency** tab.
- **Plan record:** the plan document (from Artifacts), its version and approval date, alternate storage and processing sites, telecommunications, and backup frequency and location.
- **Business impact analysis:** mission or business functions in priority order, with maximum tolerable downtime (MTD), recovery time objective (RTO) and recovery point objective (RPO) in hours, dependencies and recovery procedure. An RTO longer than the MTD is refused (NIST SP 800-34).
- **Gaps:** a missing or unapproved plan, no functions, or incomplete objectives (CP-2). Alternate storage, alternate processing and backups are checked only when CP-6, CP-7 or CP-9 is selected for the system, and a missing test or one over a year old is flagged (CP-4).
- **Tests and exercises (CP-4):** each records the date, kind (tabletop, functional, full-scale, backup restoration or actual activation), scenario, participants and after-action report.
  - Each function's measured recovery time and data loss are compared with its RTO and RPO, giving **Met**, **Partially met** or **Not met**. Findings are required when an objective was missed.
  - Each missed objective can open a POA&M item (source "Contingency Plan Test", control CP-4).
  - The test also counts toward the system's CP-4 recurring review (a backup restoration test counts toward CP-9(1)), so the yearly cadence stays on the Reviews tab.
- **Reminders:** the ISSM and system owner get a digest item when the CP-4 test is overdue or due within 60 days, or when a linked plan has never been tested. A system with an active CP-4 recurring review gets that review's reminder instead, not both.
- **Reports:** the printable SSP includes the plan record, objectives and recent tests. The ConMon report flags open gaps.
- **Contingency plan summary (CP-2):** **Reports & export → Contingency Plan Summary** prints the tab in the order of an SP 800-34 Rev. 1 plan. It has the plan information, the system with its mission criticality and high value asset status, the business impact analysis, the recovery strategy (alternate storage and processing sites, telecommunications and backups), each function's recovery procedure, the system roles, each test with how many functions recovered within their objectives, the open gaps and a signature block. It summarizes the record; the approved plan document stays the authority. It is part of the authorization package ZIP.

## Risk register (RA-3, PM-9, PM-28)

Each system has a **Risks** tab, and **Organization → Open the full register** holds organization-wide risks (task P-3). The organization register is kept by administrators acting for the risk executive.
- **Each risk records:**
  - the threat source type (adversarial, accidental, structural or environmental, per SP 800-30 Table D-2), the threat event and the vulnerability;
  - likelihood and impact, and the level of risk from NIST SP 800-30 Rev. 1 Table I-2;
  - the response (accept, avoid, mitigate, share or transfer) and the plan;
  - a residual rating once the response is in place;
  - the owner, status and related controls.
- **Heat maps:** inherent and residual 5×5 maps of open risks.
- **Acceptance (PM-9):** a risk with response Accept is accepted by the system's AO or AODR, or by an administrator for organization risks. Acceptance needs a rationale and lasts at most a year. Acceptances flag as expiring 30 days ahead and as expired after.
  - Changing an accepted risk's rating, response or residual voids the acceptance.
- **Review (RA-3 d):** a risk is due for review yearly, and every 90 days when High or Very High; recording a review confirms the rating still holds.
- **POA&M link:** mitigation can be tracked as a POA&M item (source "Risk Assessment"), linked to the risk.
- **Reports:** the SSP lists open risks. The ConMon report flags expired acceptances as "act now", and open High or Very High risks and overdue reviews as "watch".
- **Risk assessment report (RA-3, R-2):** **Reports & export → Risk Assessment Report** prints the register in the structure of an SP 800-30 Rev. 1 report. It has an executive summary, purpose and scope (description, mission, boundary and categorization), and the risk model and approach, with the organization's risk strategy and tolerance (PM-9) when set. The results give both heat maps and each open risk with its threat, vulnerability, ratings, response, residual risk, acceptance and review date. It closes with the conditions in the system's current posture to weigh against the register, and a review block. It is part of the authorization package ZIP.
- **One scoring table:** the eMASS export's residual risk level now uses the same table. It previously had two wrong cells: Low × Very High gave Low instead of Moderate, and Moderate × Very High gave Moderate instead of High.

## Threat modeling with MITRE ATT&CK (RA-3, PM-16)

A risk assessment asks what an adversary could do to the system. **Threat modeling** (sidebar, under Security operations; an optional module) answers part of that from the controls already recorded, using **MITRE ATT&CK® Enterprise v16.1** and the **Center for Threat-Informed Defense's mappings** of SP 800-53 Rev. 5 controls to ATT&CK techniques. Both are bundled in `data/attack/` and work offline.
- **Each system's Threats tab** (Risk group) works out, for each technique: **Mitigated** when a control the mappings name is selected and implemented (inherited controls count with their provider's status), **Planned** when such a control is selected but not implemented yet, and **Gap** when none of them is selected. Techniques the mappings say no SP 800-53 control mitigates, and those they don't cover, are counted apart. A table per tactic links to the list, which can be filtered by status and tactic.
- **Threat intelligence:** techniques named in imported STIX bundles and feeds (Integrations, Threat intelligence) are marked and listed first, so the gaps an adversary is known to use stand out.
- **Browsing:** the Threat modeling page lists the 14 tactics and every system's gaps; **Browse the techniques** searches techniques by name or ID, by tactic, or by the control that mitigates them. A technique's page lists its controls and how each of your systems stands against it. A control's page on a system says how many techniques it helps mitigate.
- **What it is not:** the mappings are a starting point maintained by MITRE, not a requirement. A gap is a prompt for the risk assessment, not a finding: a technique may not apply to the system, and a mitigated technique is not proof of defense. Rev. 4 systems are matched by control number. Groups, software, campaigns and detection content are not bundled; a technique's page gives its address on attack.mitre.org.
- **Source and licenses:** `scripts/convert-attack.mjs` builds the file from MITRE's STIX release and the Mappings Explorer CSV, recording both files' SHA-256. ATT&CK is used under MITRE's terms of use, reproduced in NOTICE; the mappings are Apache-2.0.

## Defensive and attack catalogs: D3FEND, ATLAS, CAPEC, CWE (RA-3, SA-8, SA-11)

The Threat modeling page also opens four more MITRE catalogs, bundled in `data/threats/` and searchable offline:
- **D3FEND 1.6.0** (countermeasures): 271 defensive techniques under seven tactics (Model, Harden, Detect, Isolate, Deceive, Evict, Restore), shown as a tree. Each lists the ATT&CK Enterprise techniques D3FEND infers it counters. An ATT&CK technique's page lists its countermeasures by tactic, which helps when choosing how to implement a control or what to add for a gap. The links are D3FEND's inferences through the digital artifacts both act on, not test results.
- **ATLAS 2026.11** (attacks on AI systems): 16 tactics, 235 techniques with their maturity (Feasible, Demonstrated, Realized) and ATT&CK counterpart, and 44 mitigations. For systems that build or use AI models, alongside the NIST AI RMF profile. Case studies are not bundled.
- **CAPEC 3.9** (attack patterns): 558 patterns with abstraction, likelihood, typical severity, the CWE weaknesses each exploits and the ATT&CK techniques it maps to. Filter by abstraction or severity.
- **CWE 5.0** (weaknesses): 956 weaknesses with their parents and the CAPEC patterns that exploit them, the vocabulary scanners and code reviews report in.
- Deprecated entries are left out. Each page shows the address of the full entry on MITRE's site as text, since the app makes no outbound requests.
- **Source and licenses:** `scripts/convert-threat-catalogs.py` (Python 3 with PyYAML, a build-time tool only) builds the four files from MITRE's releases and records each file's SHA-256. D3FEND, CAPEC and CWE are used under MITRE's terms of use, reproduced in NOTICE; ATLAS data is Apache-2.0.

## Adversary engagement and CVSS (SC-26, SC-30, RA-5)

- **MITRE Engage 1.0** (Threat modeling, MITRE Engage): the matrix of goals (Prepare, Expose, Affect, Elicit, Understand), approaches and activities for planning denial, deception and adversary engagement. An activity's page lists the ATT&CK techniques where an adversary is open to it, each with the weakness in their behavior it uses; an ATT&CK technique's page lists the Engage activities that apply. Bundled in `data/threats/engage.json` (Apache-2.0). Deception operations need their own authorization and rules of engagement; Engage only helps plan them.
- **CVSS calculator** (Threat modeling, CVSS calculator): paste a CVSS 3.1 or 4.0 vector, or choose the metrics, to get the score, FIRST's rating (None, Low, Medium, High, Critical) and the nearest SP 800-30 level. Version 3.1 covers base and temporal metrics with the specification's formulas; 4.0 covers base, threat and environmental metrics, scored with the tables and method of FIRST's reference calculator (BSD-2-Clause; checked against it on 200,000 random vectors while building). CVSS rates a vulnerability's severity, not the risk to a system, so treat it as one input to a risk's likelihood and impact.

## Threat model worksheets (RA-3, SA-8, SA-11(2))

**Threat models** (on a system's Threats tab) record a threat modeling exercise in one of eight methods or five attack models, each described in the app in our own words (none of their publications is bundled):
- **STRIDE** (spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege) and **LINDDUN** (its privacy counterpart: linking, identifying, non-repudiation, detecting, data disclosure, unawareness, non-compliance): ask each question of each element. Elements can be picked from the system's components and interconnections.
- **PASTA** (seven stages) and **OCTAVE Allegro** (eight steps, asset-centric): notes per stage or step, and the threats or areas of concern as entries.
- **Attack trees:** entries nest under a goal with AND or OR gates. A node's likelihood follows from its children (the highest under OR, the lowest under AND), shown beside its own rating.
- **VAST** (application and operational models) and **Trike** (actor, asset and action; elevation of privilege and denial of service).
- **NIST SP 800-154** (data-centric; an Initial Public Draft from 2016 that was never finalized): its four steps as stages, and attack vectors on the data where it is stored, transmitted, processed, or enters and leaves.
- **Attack models, phase by phase:** the **Lockheed Martin Cyber Kill Chain®** (seven phases; plan for each how to detect, deny, disrupt, degrade, deceive or destroy, the course of action matrix from the 2011 paper), the **Unified Kill Chain** (eighteen phases grouped In, Through and Out, as in white paper version 1.3 of February 2023), the **ODNI Cyber Threat Framework** (Preparation, Engagement, Presence and Effect/Consequence, with their nineteen objectives) and the **Diamond Model** (adversary, capability, infrastructure and victim of each event, with notes for meta-features, the activity thread and pivots). Only phase names are used, with descriptions in our own words. The **NSA/CSS Technical Cyber Threat Framework v2** (November 2018) is there too: its five stages and twenty-one objectives, three of them ongoing (analysis and feedback, command and control, evasion), checked against NSA's published report. Its catalog of actions and key phrases is not bundled.
- **Each entry** names the element, category, an optional ATT&CK technique (checked against the bundled list and linked), likelihood and impact on SP 800-30's five levels, the mitigation, controls and a status (Open, Mitigated, Accepted, Not applicable).
- **DREAD**, in any method: five scores from 0 to 10. A likelihood or impact left unrated is filled from them (likelihood from reproducibility, exploitability and discoverability; impact from damage and affected users), as a suggestion to confirm.
- **To the risk register:** once an entry has a likelihood and impact (typed, or filled from its DREAD score), one click records it as a risk on the system's Risks tab (adversarial, response Mitigate, with the threat, technique, mitigation and controls), linked both ways. The rating, response and any AO acceptance are then handled there.
- A model can be marked **reviewed**. Editors of the system and its assessor (SCA) keep threat models, as they keep risks. Every change is audited without the text, and spillage cleanup covers models and entries. Deleting a model leaves the risks already sent.

## Supply chain risk management (SR-3, SR-4, SR-5, SR-6, SR-11)

Each system has a **Supply chain** tab.
- **SBOMs (SR-4, CM-8):** import CycloneDX as JSON or XML, or SPDX 2.x as JSON or tag-value, and optionally tie each one to a software component.
  - Nested CycloneDX components are flattened, and each package records its version, supplier, purl, CPE or hash, and license.
  - Each SBOM is checked against the NTIA minimum elements: supplier, version and a unique identifier for every package, plus the SBOM's author and timestamp.
  - Importing a newer version of the same document (same serial number or namespace) replaces the old one. The exact same file is refused.
  - CycloneDX XML is read the same way as JSON, with its namespace prefixes ignored. XML with a DTD or entity declarations is refused. SPDX RDF/XML isn't supported; export it as SPDX JSON or tag-value.
  - The tab lists software components with no SBOM.
  - SBOMs more than 180 days old are flagged, with a prompt to ask the supplier for a current one. Continuous monitoring counts them as a "watch" concern.
- **Vulnerabilities:** only what the SBOM itself carries: CycloneDX vulnerabilities and VEX analysis. RAMP does not look them up online. Anything the VEX data does not mark resolved, not affected or a false positive stays open, and can become a POA&M item (source "Supply Chain / SBOM", control SI-2, severity from the rating).
- **Prohibited sources (SR-3, SR-5):** inventory vendors, SBOM package suppliers and the supplier register are matched by whole words against a covered list.
  - The defaults cover the companies named in FY2019 NDAA §889 (FAR 52.204-25: Huawei, ZTE, Hytera, Hikvision, Dahua) and Kaspersky (FY2018 NDAA §1634, FAR 52.204-23).
  - Add subsidiaries, affiliates, FCC Covered List or agency entries under **Settings & data → Prohibited sources**.
  - Matches are by name, so confirm each one.
- **Supplier register (SR-6):** each supplier's criticality, products, country, last assessment and result, and their secure software development attestation (the CISA common form, OMB M-22-18 and M-23-16) linked as an artifact.
  - Reassessment is due every 12, 24 or 36 months for High, Moderate or Low criticality.
  - **Reminders:** the ISSM and system owner hear about High and Moderate suppliers never assessed, past their reassessment date or due within 30 days. A system with an active SR-6 recurring review gets that review's reminder instead.
  - Inventory vendors not yet in the register are listed.
- **ConMon:** prohibited-source items are flagged "act now". Critical or high SBOM vulnerabilities with no POA&M item are flagged "watch".

**Software packages (all systems)** answers "which of our systems include this, and are they running an affected version?", the question a vulnerability advisory, a tasking order or a data call asks.
- **What to look for:** a package name (`log4j-core`), a package URL (`pkg:maven/org.apache.logging.log4j/log4j-core`) or a CPE (`cpe:2.3:a:apache:log4j`).
  - A name matches SBOM packages with that exact name, that name after a Maven group, or that name in their package URL. A box widens it to names that contain it.
  - A package URL matches on its type, namespace and name, so SBOM packages without one are matched only by a name search.
  - Software inventory items are matched by vendor and name (for a CPE, its vendor and product).
- **Affected versions** are written as the advisory gives them: `<2.17.1`, `>=2.0-beta9 <2.15.0`, `2.0 to 2.14.1`, `before 2.17.1` or `2.14.x`, with alternatives separated by `||` or a comma. A package URL or CPE that names a version checks that version when no range is given.
  - Versions are ordered the way releases are: 2.10 after 2.9, 2.0-beta9 and 2.0-rc1 before 2.0, OpenSSL's 1.1.1k after 1.1.1, Debian revisions and service packs after their release, and epochs first.
  - A blank version, or one with no digits, shows as **Version unknown** to check by hand. It is never counted as safe.
- **How current it is:** each SBOM result shows the date of its SBOM, since an old SBOM may not reflect what is installed now. Results from SBOMs more than 180 days old are counted on the page and in the API.
- **What it can't see:** software components with no SBOM are searched by their inventory name only. The page lists them by system, so an empty result isn't read as proof of absence.
- When an open security directive is about the same package, the page names it, so the response goes there. Administrators and ISSMs can also start a new directive from a search, with the package and affected versions filled in.
- Results cover the active systems you have a role on (all of them for administrators) and export as CSV. The same search is `GET /api/v1/packages`. The global search also finds SBOM packages and links to this check.

## Cryptographic inventory (SC-13, SP 800-171 3.13.11, post-quantum migration)

Each system has a **Cryptography** tab that lists every place the system uses cryptography.
- **Each use records:**
  - where it is used and what for (data in transit or at rest, remote access, signatures, authentication, key management, hashing);
  - the inventory component it runs on;
  - the algorithms, key sizes and protocol versions;
  - the cryptographic module and vendor;
  - its validation (FIPS 140-3, FIPS 140-2, NSA-approved, not validated or unknown);
  - the CMVP certificate number, the status the CMVP lists (active, historical or revoked) and the sunset date;
  - whether it protects the confidentiality of CUI.
- **Checks:**
  - **CUI:** a use that protects CUI without FIPS-validated cryptography is an issue (SP 800-171 Rev 2 3.13.11).
  - **Certificates:**
    - a revoked certificate is an issue;
    - a historical one, or one past its sunset date, is a warning: not for new procurements, so record the risk decision to keep it or plan a replacement;
    - a sunset within 180 days is flagged.
  - **Legacy algorithms:** these are named with a warning to confirm they are still allowed (SP 800-131A, SP 800-52): MD5, SHA-1, DES and TDEA, RC4, RSA or DH keys under 2048 bits, SSL, and TLS 1.0 or 1.1.
  - **National security systems:** on a system marked NSS in its registration profile, algorithm names below the CNSA suite that CNSSP 15 calls for get a warning. CNSA means AES-256, SHA-384 or SHA-512, P-384, and RSA or DH of 3072 bits or more, with ML-KEM-1024 and ML-DSA-87 under CNSA 2.0. Following NSA's CNSA 2.0 FAQ (Ver. 2.2, October 2026), LMS and XMSS pass for firmware and software signing (LMS SHA-256/192 included), and these are flagged: the multi-tree HSS and XMSS^MT, SLH-DSA, FN-DSA, SHA-3 or SHAKE (allowed only inside hardware), and Kyber or Dilithium named instead of FIPS 203 ML-KEM or FIPS 204 ML-DSA.
- **Quantum exposure:** each use is classed as quantum-vulnerable, hybrid, post-quantum or no public-key, read from the algorithm names; a recorded value overrides it.
  - RSA, Diffie-Hellman and elliptic-curve algorithms are vulnerable.
  - ML-KEM, ML-DSA, SLH-DSA, LMS and XMSS are post-quantum.
  - TLS, SSH, IPsec and PKI count as classical unless a post-quantum algorithm is named.
  - A vulnerable use without a migration plan is flagged. A missed migration date is an issue.
- **SC-13:** the tab and the SC-13 control page show what the inventory suggests.
  - Satisfied when every use in service is FIPS-validated or NSA-approved, the two kinds the control's discussion names, and no certificate is revoked. Check the value your organization assigns.
  - **Record as an SC-13 assessment** turns that suggestion into an assessment result.
  - **Create POA&M items** opens one item per use that needs it, against SC-13, with severity:
    - High for CUI without FIPS-validated cryptography;
    - Moderate for a revoked certificate or cryptography that is not validated;
    - Low for an unknown validation or a missed migration date.
  - The SC-8, SC-12 and SC-28 control pages list the matching uses.
- **System security plan:** the SSP document lists every use not retired under Components, as "Cryptographic protection (SC-13)".
- **Roll-ups:** the Portfolio report and the ConMon report flag uses protecting CUI without FIPS-validated cryptography, revoked certificates, historical modules and missed migration dates.
- **CMMC and SP 800-171 assessments:** requirement 3.13.11 (SC.L2-3.13.11, 03.13.11) shows each use that protects CUI, with its module, validation and checks.
- **Evidence to check against:** the tab lists two kinds of finding, so the inventory can be checked against what the tools see. The SC-13 control page links to them when scans report any.
  - Current scan findings about cryptography: SSL/TLS and SSH versions, ciphers, certificates, and cryptographic libraries such as OpenSSL.
  - Open STIG findings mapped to SC-13.
- **Import:** a CSV or Excel workbook with the same columns as the export can be imported.
  - Only Name is required.
  - Components are matched by name to the Inventory tab.
  - Names already listed are skipped, so importing again is safe.
- **Exports:** the tab exports the system's inventory as CSV.
  - The **Portfolio report** exports every visible system's inventory, or only the quantum-vulnerable uses, which is what agencies inventory each year under NSM-10 and OMB M-23-02.
  - The CSV columns are the inventory's own, not a reporting template.
- **Reminders:** the digests carry these items:
  - uses protecting CUI without FIPS-validated cryptography;
  - revoked certificates;
  - missed migration dates;
  - validations that sunset within 90 days.

## Facilities (PE-2, PE-3, PE-18)

The **Facilities** page, linked from the Inventory tab, records where a system runs. Facilities can be entered one at a time or imported from a CSV or Excel sheet, such as the security office's list of approved areas or the page's own CSV; an Owner column is matched by username or name and an Approval Document column by artifact title; names already listed are skipped. Each entry holds the kind of area and the highest classification it's approved for, with the approval's reference, authority, date and review date.

A system classified Confidential, Secret or Top Secret in its registration profile needs every facility in use approved at its level or higher: a SCIF (ICD 705), an open storage area (DoDM 5200.01, Volume 3) or a contractor closed area (32 CFR 117.15). The page flags:

- a classified system with no facility in use;
- a facility not approved at the system's level, or whose approval isn't recorded;
- an approval review that is past due, or due within 90 days (these also go into the reminder digest for the ISSM, ISSO and system owner);
- a facility of another kind (such as a data center) recorded as approved, so the kind can be checked. A cloud provider is pointed instead at a DoD provisional authorization at Impact Level 6 under the DoD Cloud Computing SRG, which covers up to Secret;
- a missing approval date or review date;
- a missing approval reference, or no approval letter or accreditation record linked (upload it on the Artifacts tab and choose it on the facility).

**Facilities** in the sidebar lists the facilities in use on every system you can see, soonest review first, and can be narrowed to an organization unit, to those you own, or to those with no owner (or a disabled one). The PKI certificates page has the same No owner filter. A system can copy a facility another system lists, with its approval, when they share a building or SCIF. Each system keeps its own copy, so a later change such as a new review date is made on each. You can show those needing attention, those with an approval review due within 90 days, or all, and download that list as CSV. Classified systems with no facility recorded are listed above it. The printed SSP lists the facilities in use or planned, with their approvals. The OSCAL SSP export carries the same facilities as metadata locations: the location text as the address, and the kind and approval in the remarks. The tests validate it against NIST's OSCAL 1.1.2 SSP schema. Importing an OSCAL SSP with "fill empty system fields" adds its locations that the system doesn't already list as facilities, with the address as the location and the remarks in the notes. Approvals for classified processing are not read from the remarks; record them on the Facilities page. Reviews due within 90 days also appear in the system overview's next actions. The dashboard lists certificates expired or expiring within 30 days and facilities needing attention across your systems, and for administrators the personnel counts. The PE-2, PE-3 and PE-18 control pages and SP 800-171 requirements 3.10.1 and 3.10.2 show how many facilities are in use and how many lack an approval at the system's level. Problems appear in the system overview's next actions, the portfolio report, and as a recommended package readiness check. Planned and retired facilities aren't judged. A facility can have an owner, such as the area's security manager, who is emailed when made owner and gets its review reminders instead of the ISSM, ISSO and system owner and sees it under **Facilities I own** on My work while it needs attention. The list exports as CSV from the Reports tab and in the package ZIP, and the API returns it. Personnel security records are not in the API or the package, since they are PII.

## PKI certificates (SC-12, SC-17)

The **PKI certificates** page, reached from the cryptographic inventory, lists the certificates a system presents or relies on. Upload PEM files (one certificate or a chain each) or DER certificates, up to 20 at once, enter one by hand, or import a list from a CSV or Excel sheet (a CMDB export, or this page's own CSV; Where Used and Expires are required; an Owner column is matched by username or name and a Component column by name; certificates already listed are skipped). For an upload, the app reads these with Node's built-in X.509 parser, so nothing leaves the server:

- the subject, issuer and serial number;
- the validity dates;
- the key type and size or curve;
- the subject alternative names;
- the SHA-256 fingerprint.

The certificate and the CA certificates uploaded with it are kept (certificates are public; a file holding a private key is refused), so the chain can be checked again. The upload form can set a component and an owner for every certificate in the upload; the owner is notified once. In a chain, the CA certificates above the end certificate are skipped (a file holding only CA or self-signed certificates is added whole), a certificate already listed is recognized by its fingerprint, and a file that holds a private key is refused.

The issuer is read from its name for the DoD PKI, DoD ECA and other U.S. Government CAs, and as self-signed when subject and issuer match. Otherwise you pick it. Each certificate in use is checked:

- **Expiry:** expired, or expiring within 30 days, is a problem; within 60 days is a warning. Expired certificates and those within 30 days go into the reminder digest for the ISSM, ISSO and system owner.
- **Key strength:** RSA keys under 2048 bits and DSA keys are problems (SP 800-131A). Elliptic curves other than P-256, P-384 and P-521 are flagged. On a national security system (registration profile), keys below CNSA, which CNSSP 15 calls for, are flagged too: RSA under 3072 bits, curves other than P-384, and Ed25519 or Ed448.
- **Issuer:** a self-signed certificate is flagged. On a DoD system (from its registration profile), a commercial or internal issuer is flagged unless an approved exception is noted (DoDI 8520.02).
- **Chain (uploads only):** at upload, each certificate's chain is followed through the CA certificates in the same upload and the app's CAC/PIV trust store, checking each signature, and a loaded CRL from its issuer is consulted. The result is kept with the certificate: Trusted (to a root in the trust store), Chained (complete, root not in the trust store), Incomplete, Signature invalid, Self-signed or Revoked. Revoked and an invalid signature are problems, an incomplete chain a warning. It is checked again whenever the trust store or the loaded CRLs change (imported, refreshed or dropped into the CRL folder), and on demand with **Recheck chains now**; a certificate newly found revoked is written to the audit log. Certificates uploaded before this release keep the result from their upload until the same certificate is uploaded again, which keeps it from then on.
- **OCSP (connected mode):** at upload and on **Recheck chains now**, a certificate whose issuer was found and that names an OCSP responder is checked with it, as at CAC/PIV sign-in (responder host on the allow list). Revoked is a problem and is written to the audit log. The answer is kept with its date and shown on the certificate and in the CSV. Pages never ask the network: the automatic rechecks use CRLs only.
- **TLS server certificates:** an uploaded one without subject alternative names is flagged, since clients match the host name only against them. A commercial one valid for more than 398 days is flagged, since public CAs issue none longer and browsers reject them.

Retired certificates aren't checked, and are hidden behind a Show link on the list. A certificate can have an owner who renews it: anyone who can own work on the system (an active role other than read-only), as for POA&M items. The owner is emailed when made owner, and gets its expiry reminders instead of the ISSM, ISSO and system owner (who get them again if the owner's account is disabled, which is also flagged on the certificate), and sees it under **PKI certificates I own** on My work while it needs attention. Certificates expired or expiring within 30 days appear in the system overview's next actions, and a recommended package readiness check fails while an expired certificate is still in use. **PKI certificates** in the sidebar lists the certificates in use on every system you can see, soonest expiry first, and can be narrowed to an organization unit or to those you own. Uploading a certificate with the same subject as one in use suggests retiring the older one. You can show those needing attention, expired, expiring within 60 days or all, and download that list as CSV. The SC-12 and SC-17 control pages and SP 800-171 requirement 3.13.10 show how many certificates are in use, expired, expiring and needing attention. The list exports as CSV from the Reports tab and in the package ZIP, and the API returns it.

## Media sanitization log (MP-6, SP 800-171 3.8.3)

**Inventory → Media sanitization log** records each drive, device or other media sanitized or destroyed. Each record holds what an SP 800-88 certificate of sanitization asks for:
- the media type, make and model, serial or property number, and highest classification;
- the inventory component it came from;
- the method (Clear, Purge or Destroy), technique, and tool or service;
- who did it and when;
- who verified it, when and how;
- where the media went afterward;
- the certificate, chosen from the Artifacts tab.

**Importing a list:** a destruction vendor's certificate listing, or the log's own CSV export, loads in one step (CSV or Excel).
- Each row needs a **Date** and a **Method**. The method may be written as Clear, Purge or Destroy, or as the technique a vendor names: "Shredded" or "Crushed" is Destroy, "Degaussed" is Purge, "Wiped" is Clear. Other words aren't guessed; that row is skipped with its row number.
- The technique is taken from the same words. Media types are read from common names ("SSD", "Thumb drive", "LTO-8", "DVD-R"), from the type column or the description.
- A **Vendor** column fills the tool or service, and a **Witness** column fills "verified by".
- Components are matched by name. An unknown name is noted and the record left unlinked.
- Re-importing the same file adds nothing. A serial already logged on the same date is skipped. Records without a serial are matched one for one, so two identical unlabeled drives in a new file both count.

**Checks** (each a warning):
- no verification, or a verification by the person who did the work;
- Clear on media leaving the organization's control, which needs Purge or Destroy;
- degaussing flash media (SSDs, USB drives, memory cards, mobile devices), which it does not sanitize;
- destroyed media marked for reuse;
- classified media only cleared (NSA/CSS Policy Manual 9-12).

**Where it shows:**
- The MP-6 control page and assessment requirement 3.8.3 (MP.L1-b.1.vii, MP.L2-3.8.3, 03.08.03) show the log as evidence.
- System disposal (M-7) points to it.
- The log exports as CSV, and search finds records by serial number.
- The digests remind the ISSO and ISSM about records still not verified a week after the work (MP-6(1)).

## Maintenance log (MA-2, MA-3(2), MA-4, MA-5; SP 800-171 3.7)

**Inventory → Maintenance log** records each maintenance action on the system. Each record holds:
- the date, the kind of work (preventive, corrective, diagnostic, upgrade or patch, inspection), the inventory component, what was done, and the parts removed or replaced with their serial numbers;
- where it was done: on site, nonlocal (over a network connection) or off site (the equipment left the facility);
- who did it and for which organization, who approved it, and whether the maintainer is on the authorized maintenance list with the required access, or who escorted them;
- the maintenance tools used, and whether media with diagnostic or test programs were checked for malicious code;
- for nonlocal work, whether multifactor authentication was used and the sessions and connections were ended afterward;
- for off-site work, how the storage media were handled before the equipment left, with a link to the media sanitization record;
- who checked afterward that the affected security controls still work, when, and the work order or service report from the Artifacts tab.

**Checks** (each a warning):
- no approver (MA-2b), or for off-site work no approval to remove the equipment (MA-2c);
- a maintainer not on the authorized list with no escort or session monitor recorded (MA-5c; 3.7.6);
- nonlocal maintenance without multifactor authentication, or with sessions not recorded as ended (MA-4c, MA-4e; 3.7.5);
- equipment that left for off-site work with no media handling recorded (MA-2d; 3.7.3);
- diagnostic media not checked for malicious code (MA-3(2); 3.7.4);
- no check of the controls afterward (MA-2e).

Answers that apply only to remote sessions or off-site work are cleared when the record is for another kind of work.

**Importing a list:** a ticketing system's export of maintenance tickets, a vendor's service report, or the log's own CSV loads in one step (CSV or Excel). Each row needs a **Date** (or **Opened**) and a **Description** (or **Short description**); **Assigned to**, **Company**, **Configuration item** and the log's own columns are read when present. The kind of work and where it was done are read from the words used ("patch", "replace", "remote session", "depot", "RMA"). A record already logged with the same date, description and maintainer is skipped. Exports rarely carry approvals, escorts or the check afterward, so imported records show what still needs recording.

**Authorized maintenance personnel (MA-5):** below the log, the list of organizations and people allowed to maintain the system (MA-5a), with the access each holds, whether they may work without an escort (MA-5b), and an end date. A whole organization can be listed by leaving the name blank. Once the list has entries it decides, for the date of each record, whether the maintainer could work alone: a named person matches first, then their organization. A record marked "on the authorized list" that no current entry matches is flagged (MA-5a), and so is work by someone listed only with an escort when no escort is recorded. The form suggests listed names and organizations, the list exports as CSV (also in the package ZIP), and the API returns it with the log.

**Where it shows:**
- The MA-2, MA-3, MA-3(2), MA-4 and MA-5 control pages show what the log says about each control.
- Assessment requirements 3.7.1 to 3.7.6 (MA.L2-3.7.x, 03.07.04 to 03.07.06) show the log as evidence.
- The log exports as CSV, is in the authorization package ZIP, and search and spillage cleanup cover it.
- The digests remind the ISSO and ISSM about records still needing attention a week after the work, and about entries on the authorized list ending within 30 days.
- The ConMon report counts records needing attention ("watch") and nonlocal sessions in the last 90 days without multifactor authentication ("act now").
- The system overview lists records needing attention among its next actions.

## IA products and NIAP evaluation (SA-4(7))

**Inventory → IA products and NIAP evaluation** lists the commercial IA products on a system and the IA-enabled products whose security functions it relies on. IA products include firewalls, VPN gateways and intrusion prevention. Each one records its NIAP evaluation.
- **Each product records:** the inventory component, whether it is an IA or an IA-enabled product, its technology type, and its NIAP status. The status is Evaluated, In evaluation, Not evaluated, or No protection profile. It also records the Product Compliant List entry (validation ID), the protection profile, the assurance maintenance date, any waiver or risk acceptance, and notes.
- **Checks (SA-4(7)):**
  - an evaluated product needs its PCL entry, and one past its assurance maintenance date is flagged so someone checks whether NIAP archived the listing;
  - a product in evaluation is flagged until it is listed;
  - a product not evaluated, though a protection profile exists for its technology, needs replacing or a recorded waiver. A waiver can carry an end date; once it passes, the product is flagged again, and the digests warn 60 days ahead;
  - where no protection profile exists, the product must rely on FIPS-validated or NSA-approved cryptography (SA-4(7)(b)). This is checked against what the cryptographic inventory records for the same component.
- **Finding them:** inventory items whose type, name, vendor or model suggests an IA product (firewall, VPN, IDS/IPS, router, switch, gateway, HSM, PKI, cross-domain, MDM, endpoint security) but which aren't listed are named on the page, each opening the form with that component chosen. This is a hint, not a finding.
- **Importing a list:** CSV or Excel, such as the list's own export, with an inventory component on each row. Products already listed are updated, keeping anything the file has no column for, and a component not in the inventory is reported.
- **Required or recommended:** NIAP evaluation is required on national security systems (CNSSP 11) and on DoD systems (DoDI 8500.01), going by the registration profile, and recommended elsewhere.
- **Where it shows:** the SA-4 and SA-4(7) control pages suggest a result from the list, authorization package readiness recommends that every listed product meets SA-4(7), and for systems where it is required, products needing attention appear in the system's next actions. Continuous monitoring and the portfolio report raise products not meeting SA-4(7) as "act now" (red) where evaluation is required and "watch" (amber) elsewhere. The reminder digests tell the ISSO and ISSM when an evaluated product's listing comes within 60 days of, or passes, its assurance maintenance date. Search finds products by name, technology, PCL entry or waiver. The list appears in the printed SSP and exports as CSV, also in the authorization package.

## Security directives (SI-5)

**Security directives** tracks the orders and directives systems must carry out: JFHQ-DODIN TASKORDs and FRAGORDs, CISA emergency and binding operational directives, and agency memos. SI-5 asks that each be carried out within its time frame, or that the issuing organization be told the degree of noncompliance.
- **Recording one:** administrators and ISSMs record each directive with:
  - its number, kind, issuer and title;
  - the issued, acknowledge-by, comply-by and report-by dates;
  - a summary of the required actions, where the order itself is kept, and the related controls.

  Record only what the instance may hold. For an order above its handling level, keep the number, dates and an unclassified summary.

  An existing tracker can be imported from CSV or Excel (Number and Title required; kind, issuer, dates, required actions, reference and controls when present). The kind can come from the number, such as FRAGORD 26-0107 or ED 24-01. Numbers already recorded are skipped, and rows that would be refused are listed.
- **Passing it on to the organizations below:** administrators and ISSMs download the open directives (or one, from its page), which marks each as passed on (shown on its page). The file is the RAMP passed-on file (JSON, the same as the connected pull serves): it names this organization, carries the classification banner, is sealed with a SHA-256 checksum and signed with the posture signing key when one is set, and, for the whole list, includes the directives passed on and closed here in the last year. *Pass on (CSV)* gives the same directives as a spreadsheet in exactly the columns the import reads, for other tools. Each organization below imports the file as it is on its own Security directives page: a passed-on file is checked like a pull (a changed file is refused, and where signed files are required, so is one not signed by a key trusted there for the organization above, with nothing applied), each directive records where it came from, open ones are brought up to date, and those closed above are flagged *Closed above* for a person to close; the other administrators and ISSMs are e-mailed, as after a pull. It then records its systems' responses, and its posture report, with directives included, carries where it stands back up to *Reported directives*. When the order is amended (a new suspense, changed actions) and passed on again, the passed-on file brings the change in on import; a spreadsheet imported with *Update open directives already recorded* takes the file's dates and text where they differ; a blank cell keeps what is recorded, closed directives are never changed, and each change is audited with its old and new values.
- **The systems it applies to:** system owners and ISSMs add their systems (administrators, any system), ticked one by one or all at once for a directive that applies to every system.
  - A directive about a vulnerable package can carry the package and its affected versions. The systems that **Software packages** finds in the affected range, or with a version to check, are then ticked for adding. Systems that match later are counted on the directives list until they are added. Importing an SBOM also names any open directive whose package search now finds that system. On the directive's page, each system shows the versions the search found there, marked in range or unknown.
- **Each system's response:** Not started, Acknowledged, In progress, Extension requested, Compliant, Mitigated, Not applicable, or Non-compliant.
  - Not applicable, Mitigated, Non-compliant and Extension requested each need notes: the reason, what covers it, the degree of noncompliance reported to the issuer, or the extension asked for.
  - Recording progress dates the acknowledgment, and completion dates itself.
  - An extension the issuer grants moves that system's due date.
  - Evidence comes from the system's artifacts. A **POA&M item** can be opened for what isn't met (source "Security directive", the first related control or SI-5), and is linked to the response.
  - **Several systems at once:** someone who answers for several systems can record the same response for each one ticked. A blank field keeps each system's own value, and each keeps its own evidence. If one system's response would be refused (Not applicable with no reason, say), none is saved and the error names that system.
- **The report to the issuer (SI-5 d):** when a directive asks for a compliance report by a date, its page shows the report as due, due soon (within three days) or overdue. Administrators and ISSMs record when it was sent and its reference, and the compliance status export (one row per system) is what to send. Overdue reports are counted on the directives list, administrators get a reminder in the digests when a report is due within three days or overdue, and the dashboard names overdue reports to those who record directives.
- **Many systems:** the systems table shows 100 a page and can show only those still to do; the CSV export has them all.
- **Where it stands:** Done, Not met, Overdue, Not acknowledged (nothing recorded past the acknowledge-by date), Due soon (within a week) or Open. Closing a directive (finished, rescinded or superseded, with the reason) stops open responses counting as overdue.
- **Where it shows:**
  - The list shows each directive's progress and what needs attention. The directive's page shows every system you can see, and exports as CSV: the compliance report the issuer asks for.
  - Responses waiting on you appear on **My work** and count toward its badge. Overdue, unacknowledged and due-soon responses appear in the system's next actions and in the reminder digests for its owner, ISSM and ISSO. New ones appear in the digests as well.
  - The SI-5 control page lists the system's directives as evidence. The same data is `GET /api/v1/directives`.
  - The dashboard lists directives needing attention. In continuous monitoring, overdue or unacknowledged responses are an "act now" concern and those reported not met are "watch"; both are tracked month to month. Authorization package readiness recommends that no open directive be overdue or unacknowledged.
  - The portfolio report flags systems with overdue or unacknowledged responses (red) and directives reported not met (amber). Security metrics add a group: systems with an open directive, responses done, overdue or not acknowledged, reported not met, and responses done by their due date.

## Incident handling and reporting (IR-4, IR-5, IR-6, IR-8)

Each system has an **Incidents** tab.
- **Recording:** each incident records a DoD category (CAT 0–9, CJCSM 6510.01B), its impact, whether PII may be involved, when it was detected (UTC), what happened, what was affected and the related controls.
- **Reporting deadlines (IR-6):** each one runs from the detection time, and its status shows as **Due** (with time left), **Overdue**, **Reported on time** or **Reported late**.
  - Recording the report captures when it was made, to whom (CSSP, CISA, component SOC) and the reference number.
  - Default deadlines are 1 hour for incident categories (CAT 1, 2, 4, 7), in line with the federal 1-hour report to CISA, and 24 hours for reportable events (CAT 3, 5, 6, 8). No report is required for CAT 0 or 9.
  - The defaults are not a mandate. Set them under **Settings & data → Incident reporting deadlines** to your CSSP's or component's requirements.
  - A possible PII breach is always due within one hour (OMB M-17-12).
  - Reminder digests tell the ISSM and ISSO about open incidents whose report is overdue or still due. Digests go out at most daily, so they are a backstop for the tab's own deadline, not an alert.
- **Handling stages (IR-4):** Detected → Analyzing → Contained → Eradicated → Recovered → Closed, with notes.
  - Only the ISSM can close an incident, and only once the root cause and lessons learned are recorded and any required report is in.
  - A closed incident is read-only until reopened.
- **POA&M link:** the lessons learned can become a POA&M item (source "Incident Response"), linked both ways.
- **From security tool alerts:** alerts from connected tools (Defender, Suricata, analyst entries and others) can open an incident or join an open one, prefilled and linked both ways. The person escalating chooses the category, impact and PII flag. See [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).
- **Timeline and audit (IR-5):** every detection, update, stage change, report and note is kept on the incident's timeline and in the audit log.
- **Tests and exercises (IR-3):** the tab also records each incident response test or exercise: the date, the kind (tabletop, walk-through or checklist, simulation, functional or full-scale), the scenario, participants, whether it was coordinated with the related plans (IR-3(2)), the result (Effective, Effective with gaps, Not effective) and the after-action report.
  - Anything short of effective needs the gaps written down, and they can become a POA&M item against IR-3 (Not effective as High), due by the remediation timeline.
  - Each exercise counts on the system's IR-3 recurring review, so the next one falls due from the latest.
  - The ConMon month's activity counts the exercises held.
- **Across systems:** **Incidents** in the sidebar lists the incidents on every system you can see: all open ones and those closed in the last 90 days, with the external report status. Open incidents with an overdue report come first, then those with a report still due, soonest deadline first. Filter by need attention (a report overdue or due, High impact or PII), open, report overdue, PII involved, recently closed or all, and by organization unit; download it as CSV.
- **ConMon:** the monthly report counts incidents still being handled, incident reports overdue (flagged "act now"), and incidents detected and closed in the month.

**Continuous monitoring** in the sidebar shows every system for a chosen month:
- report status: not submitted, submitted or acknowledged;
- top concerns;
- key measures with month-over-month arrows;
- totals across systems.

## Penetration testing and red team exercises (CA-8)

Each system has a **Penetration tests** tab (the **Penetration testing** module).
- **Engagements:** a penetration test or red team exercise (CA-8(2)) with its testing team, whether the team is independent (CA-8(1)), the scope, who approved the rules of engagement and when, the testing dates and the date the report was received.
- **Status:** Planned → In progress → Reported → Closed.
  - Testing can start only once the scope, the approved rules of engagement and the start date are recorded; Reported needs the report date. These can't be cleared afterwards.
  - Only the ISSM closes an engagement, and only when every open finding is on the POA&M; a closed engagement is read-only until reopened.
- **Findings:** each with a severity (Low to Critical), what was affected, related controls, the description and the recommendation.
  - An open finding becomes a POA&M item against CA-8 (source "Penetration Test" or "Red Team Exercise"), rated by its severity (Critical as Very High) and due by the remediation timeline, linked both ways.
  - Marking a finding remediated, risk accepted or a false positive needs a note on how.
- **When the next test is due:** a year after the latest completed engagement of either kind (from its report date, else the end of testing); due soon within 60 days.
- **Across systems:** **Penetration tests** in the sidebar lists every system you can see with when its next test is due, its last completed test and its open findings (High or Critical, and those not on the POA&M), most urgent first. Filter by need attention, overdue or never tested, due soon, open findings or all, and by organization unit; download it as CSV.
- **Reviews:** a reported engagement counts on the system's CA-8 recurring review (a "Penetration test" template, suggested when CA-8 is selected), with its finding count.
- **Reminders:** the next test overdue or due soon, and open findings not on the POA&M, go to the ISSM and system owner (findings: ISSM and ISSO) in the reminder digests and My work.
- **ConMon:** with the module on, a test overdue or never done, and open findings not on the POA&M, are concerns on the monthly report, and the month's activity counts the penetration test reports received.

## Authorization decision document

Once the AO records a decision, **Reports → Authorization decision document** (also linked from each decision on the Authorize step) prints a memorandum for the decision (RMF task R-4; DoDI 8510.01).
- **Decision:**
  - the decision wording and the decision date;
  - the termination date and the residual risk level;
  - the conditions, as a numbered list.
- **System:** its identity (with the eMASS ID when known), FIPS 199 categorization, control baseline, and the internal and cloud providers its controls are inherited from.
- **Risk at the time of the decision:**
  - POA&M items open on the decision date by severity, counted from each item's opening and completion dates;
  - risk acceptances in force then;
  - the AO's rationale and the standing continuous monitoring expectation.
- **Package review:** who submitted the package and approved each stage, and when.
- **Signature and integrity:** the AO's signature block, the classification banner at the top and bottom of the printed page, and a SHA-256 fingerprint of the decision record. Any change to the decision, dates, conditions or rationale changes the fingerprint, so a printed copy can be checked against the record.
- **Earlier decisions** for the same system can be opened from the same page.

## Changes since authorization (CA-7, CM-3, CM-4)

When the AO records a decision, RAMP keeps a copy of what was authorized, the decision's **baseline**: the system description, boundary and environment, the categorization and information types, the registration profile (classification, networks, cloud), every selected control with its status, statement, responsible role, parameter values, inheritance and latest result, the hardware and software inventory, interconnections, ports, protocols and services, external providers, and the POA&M items open that day. Its SHA-256 is recorded in the audit log with the decision.

**Authorize → Changes since authorization** compares that baseline with today's records, area by area: each record added, removed or changed, with the fields that changed (long text such as a statement or the boundary opens to show then and now). Changes of the kinds that commonly need a security impact analysis are marked, with the reason (SP 800-37 Task M-2 and Appendix F; SP 800-128):
- a higher categorization, a new information type, a changed boundary or operating environment, or the system now processing PII;
- a higher classification, a change in the networks the system connects to, its hosting or cloud service, or becoming a high value asset;
- a control tailored out, no longer selected, no longer implemented, or provided by someone else;
- a new public-facing component, new software or service, a new operating system or major version, or a component moved;
- a new or newly active connection, or one now carrying higher-classified data, sharing PII, crossing domains, or connecting differently;
- a new port or service at an external boundary, or one now CAL Red;
- a new external provider or a changed provider authorization;
- a new high-severity POA&M item, or one rated more severe.

The marks are prompts for the change board, not decisions: whether a change is significant stays with the ISSM and AO, through change requests on the Monitor step. The page also counts the change requests opened since the decision, can show only the marked changes, and downloads the list as CSV. Earlier decisions' baselines can be compared too. A denial (DATO) is not what changes are measured from.

**Decisions made before this version, or imported from eMASS,** have no baseline. The AO, AODR or ISSM can **record the baseline now**: it holds the records as they are that day and is marked as recorded late, so changes between the decision and then are not listed.

A spillage cleanup can redact a baseline; it then can no longer be compared, and the page says so.

## Authorization package readiness

The **Authorize** step opens with a readiness check of everything the package to the AO should contain, each with its RMF task and a link to where it's fixed.

**Required:**
- the system is registered;
- the categorization, SSP and assessment plan are approved;
- controls are selected, and a ConMon strategy is documented;
- every control the system implements has an implementation statement (inherited and not-applicable controls are exempt);
- an assessment is complete and every control has a result;
- every Other Than Satisfied control has a POA&M item, and every open item has a scheduled completion date;
- the risk register has entries, and the PTA is done, with the PIA approved when the PTA requires one.

**Recommended:**
- the categorization rests on information types: at least one is recorded, none is a retired entry from RAMP's earlier list, and every level changed from its provisional value has a rationale (P-12, C-2);
- no control is still planned, partially implemented or not implemented;
- no implementation statement is a copy from another system or the organization's standard statements that nobody has reviewed for this system (S-4, I-1);
- POA&M items have milestones and are on schedule, none is scheduled beyond the remediation timeline, and every risk acceptance is in force with an expiry;
- active interconnections have current agreements, and the contingency plan has no gaps;
- the inventory is recorded with nothing unsupported, scans are current, and STIG checklists are imported;
- the registration profile has no conflicts, the CSSP agreement is current (DoD systems), and no recurring review is overdue;
- everyone holding a role the organization appoints in writing has a current appointment;
- no one assessing the system also holds its system owner, ISSM or ISSO role (CA-2(1));
- every internal common control provider the system inherits from holds a current authorization;
- every cryptographic use in service is FIPS-validated or NSA-approved, with no revoked certificate (SC-13).

An administrator can turn on **Don't allow a package to be submitted while a required check fails** under Settings & data. Submission is then refused with the list of missing items.

## Boundary and data flow diagram (PL-2, CA-3, CM-8)

**Reports & export → Boundary and data flow diagram** (`/systems/<id>/diagram`) draws the authorization boundary from the system's records, so it changes when they do:
- **Inside the boundary:** hardware as boxes (name, address and operating system; public-facing ones in amber), with software and services listed.
- **On the left:** the ports and services registered in the PPSM registry, grouped by the other end, with arrows for the direction, and the networks in the registration profile.
- **On the right:** interconnections that aren't disconnected, with the partner system and organization, classification, cross-domain and PII marks, and the method and ports on each line. Planned ones are dashed.
- **Below:** external (cloud) providers the system inherits controls from.
- **Banner:** the classification banner sits at the top and bottom.

Large systems are capped per group, with a count of the rest. The diagram prints, downloads as an SVG file for a drawing tool or the package, and appears in section 5 of the printable SSP. A text description goes with it for screen readers and the Word copy, which leaves drawings out. It shows what the records say, not how the network is wired: keep the engineering diagram under Artifacts as well.

## Word copies of the reports

Every printable report of a system (the SSP, SAR, POA&M, security assessment plan, categorization, PTA/PIA, contingency plan, authorization decision and the others under **Reports & export**, and the SP 800-171 plan) has **Download as Word** beside **Print / save as PDF**. It gives a .docx to edit in Word or LibreOffice, for an organization's own template or for reviewers who mark up documents.
- **What it holds:** the report as it is shown, which is what printing gives: its headings (as Word headings, so the navigation pane and a table of contents work), paragraphs, lists and tables, with bold, italic and fixed-width text. Filters and choices on the page (an assessment, the agency values) carry over. Pictures and charts are left out.
- **Marking:** the classification banner from Settings is at the top and bottom of every page, with the page number. The POA&M is laid out landscape.
- **Audit:** each download is recorded with the report's name. The document is built on the server for the signed-in user, from the report they are viewing, and the request must come from the app's own pages.
- It needs JavaScript; without it, print to PDF. No add-in or other software is involved, and nothing leaves the server.

## Authorization package

**Reports & export → Authorization package** downloads one ZIP for an AO, an assessor or a receiving enclave.
- **Documents:** the security categorization, the SSP, an interconnection agreement summary for each connection still in place, the security impact analysis of each significant change (flagged for reauthorization or High impact, and not rejected), the SAP and SAR (latest assessment or a chosen one), the risk assessment report, the contingency plan summary, POA&M and PTA/PIA, as standalone HTML pages. They open in any browser without the app and print to PDF, with the classification banner kept.
- **Data:** every CSV export, the OSCAL SSP, POA&M and assessment results, and the eMASS POA&M and test result workbooks.
- **Evidence:** the artifacts, optionally. Each artifact is checked against the SHA-256 recorded at upload, and a mismatch or missing file is flagged in the package.
- **Verification:** an index page lists every file with its size and SHA-256. `manifest.json` and `SHA256SUMS.txt` let the receiver check the files with `sha256sum -c` after carrying the package across an air gap. The SHA-256 of the ZIP itself is shown in the package history and recorded in the audit log, so it can be confirmed with the sender through a separate channel.
- **Size:** packages are limited to 500 MB. Artifacts beyond that are listed but left out.

## Security tool integrations

**Integrations** in the sidebar brings findings from security tools into one view: ACAS / Nessus, Tenable.sc, STIG Viewer checklists, SCC and other XCCDF results, SARIF from AppSec tools, Nmap, Suricata, Defender for Endpoint, analyst entries, and any other tool's CSV or JSON export through column mappings set on the connector.
- Each source report is kept as received and normalized into assets, vulnerabilities, configuration findings, alerts and incidents.
- Reports are correlated across tools. Related ACAS sources count once.
- Findings carry status, ownership, exceptions and a risk score with its reasons, and can be decided one at a time or in bulk from a system's list.
- Absent findings wait for a person to verify them; nothing closes on its own.
- Configuration checks from every tool roll up to controls through their CCIs, and can be recorded as a continuous monitoring assessment.
- An optional handling boundary refuses data whose marking the instance isn't authorized to hold, and screens every upload, sync and entry for spillage indicators ("dirty words"). Blocked items store nothing, are audited without content, turn off the connector and notify administrators and the ISSM and ISSO. Administrators can also search stored data for the indicators, or for one-off terms, and redact what's found (IR-9).

API connectors are read-only, run only in connected mode against allow-listed hosts, and take secrets from `RMF_INTEG_*` environment variables. Setup, supported formats, vendor caveats and the per-product status matrix are in [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).

**Collaboration tools.** Administrators can connect Atlassian Jira (Cloud and Data Center), ServiceNow ITSM and Change, Microsoft Teams (commercial, GCC, GCC High) and SharePoint or OneDrive (commercial, GCC High, DoD) under Administration → Collaboration tools. Editors open a Jira issue or ServiceNow incident or change request from a POA&M item or change request and read its status and approval back; Teams channels get notices when a review, closure or change needs someone; evidence is imported from, and copied to, a SharePoint folder. Every connection is off until turned on, runs only in connected mode to allow-listed hosts, sends a summary unless set otherwise, and is audited. Built from vendor API documentation, not yet run against live services: see [docs/COLLABORATION.md](docs/COLLABORATION.md).

## API for scripts and integrations

A small REST API lets scripts read from the app and feed scans into it, for example an ACAS server pushing each week's results. It is **off by default**; an administrator turns it on under **Settings & data → API access** and sets the longest token lifetime (90 days by default, at most 365).

**Tokens:** users create personal access tokens on their **Account** page.
- Each token has a name, a scope and a lifetime. The scope is **read**, **read and import**, or **calendar feed only**. A calendar token reads its owner's [calendar of due dates](#calendar-of-due-dates) and nothing else, and is the only kind that may be sent in an address instead of a header.
- A token is shown once. Only its SHA-256 fingerprint is stored.
- It acts as its owner, with the same systems and roles. A disabled account's tokens stop working, and so do tokens of users who haven't acknowledged the current rules of behavior when that is required.
- Owners see each token's last use and address, and can revoke it. Administrators see and can revoke every active token.
- A user can hold up to 10 active tokens.

**Endpoints** (send `Authorization: Bearer rmft_…`):

| Method and path | Scope | Returns or does |
| --- | --- | --- |
| `GET /api/v1/systems` | read | Systems the owner can see, with each one's control baseline (`baseline`, `baseline_name`) |
| `GET /api/v1/systems/{id}/poam[?status=open]` | read | POA&M items with milestones |
| `GET /api/v1/systems/{id}/controls` | read | Selected controls with implementation and assessment status |
| `GET /api/v1/frameworks[?unit=]` | read | Every framework each system must meet (SP 800-171, CMMC), with its standing, dates, affirmation, plan and scoping state |
| `GET /api/v1/contracts` | read | Contracts with the CMMC status each requires, eligibility from the linked systems, and each subcontractor's standing against the flow-down of 32 CFR 170.23 |
| `GET /api/v1/systems/{id}/frameworks` | read | A system's required frameworks, 800-171 / CMMC assessments, published system security plans and CMMC scope |
| `GET /api/v1/systems/{id}/frameworks/{aid}` | read | One assessment with every requirement's result, objectives, notes and POA&M item |
| `GET /api/v1/systems/{id}/crypto` | read | The cryptographic inventory: each use with its algorithms, module, validation, quantum exposure and checks, plus the SC-13 suggestion |
| `POST /api/v1/systems/{id}/crypto` | import | Import cryptographic uses from a CSV or Excel file (the columns the export writes), as multipart/form-data or the raw body with `?filename=`; names already listed are skipped. Needs an editor role on the system |
| `GET /api/v1/systems/{id}/registration` | read | The registration profile with CSSP alignment, DISN connection approval and the consistency checks |
| `GET /api/v1/systems/{id}/sanitization` | read | The media sanitization log with each record's checks and the summary |
| `GET /api/v1/systems/{id}/maintenance` | read | The maintenance log with each record's checks and the summary |
| `GET /api/v1/systems/{id}/evidence-requests` | read | Evidence requests: what was asked of whom, the response and review, the files with their SHA-256, and the control or framework requirement each is for. Filter: `status`. |
| `GET /api/v1/systems/{id}/certificates` | read | PKI certificates with their subject, issuer, validity, key and fingerprint, where each stands on expiry, key strength and issuer, and the summary |
| `GET /api/v1/certificates?show=…&unit=…` | read | Certificates in use on every system you can see, filtered like the PKI certificates page (`show` is `attention`, `expired`, `expiring`, `unowned` or `all`) |
| `GET /api/v1/facilities?show=…&unit=…` | read | Facilities in use on every system you can see, filtered like the Facilities page (`show` is `attention`, `review`, `unowned` or `all`) |
| `GET /api/v1/pentest?show=…&unit=…` | read | Every system you can see as the Penetration tests page lists it: each system's last test, when the next is due and its open findings. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/contingency?show=…&unit=…` | read | Every system you can see as the Contingency plans page lists it: each system's plan, its last test (CP-4) and when the next is due. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/scans?show=…&unit=…` | read | Every system you can see as the Vulnerability scans page lists it: each system's current scan picture: hosts, CAT I to III, past remediation date, known exploited. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/stigs?show=…&unit=…` | read | Every system you can see as the STIG checklists page lists it: each system's current checklists: open CAT I to III and not reviewed. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/ppsm?show=…&unit=…` | read | Every system you can see as the Ports and protocols page lists it: each system's PPSM registry compared with its scans: ports not registered, CAL Red in use, pending review. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/inventory?show=…&unit=…` | read | Every system you can see as the Inventory page lists it: each system's components: past end of support, ending within a year, hosts not in the inventory, unsupported software. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/supply-chain?show=…&unit=…` | read | Every system you can see as the Supply chain page lists it: each system's prohibited sources, severe SBOM vulnerabilities and supplier reviews. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/crypto?show=…&unit=…` | read | Every system you can see as the Cryptography page lists it: each system's cryptographic inventory summary and quantum exposure. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/privacy?show=…&unit=…` | read | Every system you can see as the Privacy page lists it: each system's PTA and PIA, and where its review stands. `show` takes the page's filters (`attention` by default; the response lists them) |
| `GET /api/v1/systems/{id}/facilities` | read | The facilities the system runs in with each one's approval for classified processing and where it stands, and the system-level problems |
| `GET /api/v1/systems/{id}/cato` | read | Indicators toward continuous authorization (cATO), by competency, with a summary |
| `GET /api/v1/systems/{id}/accreditation` | read | Each accreditation program (FedRAMP, GovRAMP, TX-RAMP, ICD 503, JSIG): whether it applies, the current stage, steps done and steps due within 60 days or overdue |
| `GET /api/v1/systems/{id}/accreditation/{program}` | read | One program's workflow: every step with its citations, kind, status, the check's finding, recorded values (artifacts by ID and title), attestation, who recorded it and when, and due date |
| `GET /api/v1/posture-report?unit=…&fisma=1&systems=1` | read | This organization's posture report over the token owner's systems, the same file Security metrics downloads, for the organization it answers to |
| `GET /api/v1/directives/passed-on` | read | The open directives this organization passed on to those below, as column names and rows in the pass-on file's columns, with those closed here in the last year, sealed with a SHA-256 checksum and signed when a posture signing key is set; the token's owner must be an administrator, posture viewer or ISSM (404 when the Security directives module is off) |
| `GET /api/v1/posture-targets` | read | The targets this organization sets for those it oversees, the same file Reported posture downloads; the token's owner must be an administrator or posture viewer (409 when no targets are set) |
| `GET /api/v1/accreditation?program=…&unit=…` | read | The programs that apply to every system you can see, as the Accreditation page shows them |
| `GET /api/v1/systems/{id}/ia-products` | read | IA and IA-enabled products with their NIAP status, PCL entry, protection profile and waiver, where each stands against SA-4(7), whether NIAP evaluation is required, and the SA-4(7) suggestion |
| `GET /api/v1/directives?status=…` | read | Security directives (SI-5), open by default (`status` can also be `closed` or `all`), with each visible system's response, where it stands, its due date and any POA&M item; systems you can't see are counted, not named |
| `GET /api/v1/packages?q=…&versions=…` | read | Which systems include a package (from SBOMs and software inventories) and whether each version is in the affected range; `contains=1` widens a name match. Also lists software without an SBOM, which the search can't see inside |
| `POST /api/v1/systems/{id}/scans` | import | Import `.nessus`, `.zip` or `.csv` scans (editor or SCA role) |
| `POST /api/v1/systems/{id}/stigs` | import | Import `.ckl`, `.cklb` or `.zip` checklists (editor or SCA role) |
| `GET /api/v1/integrations/connectors` | read | Security tool connectors with health and last error (settings are not returned) |
| `GET /api/v1/integrations/findings` | read | Correlated findings, with the same filters as the Findings page and its CSV: `type`, `severity`, `status` (default open or pending verification; `all`), `system`, `unit`, `env`, `asset`, `owner`, `source`, `profile`, `control`, `identity`, `since`, `until`, `q`. Paging: `limit` (up to 1000) and `offset`. |
| `GET /api/v1/integrations/findings/{id}[?raw=1]` | read | One finding with every source observation, and each source's original record with `raw=1` |
| `GET /api/v1/integrations/identities` | read | The identity inventory: accounts sources named, with findings counted from systems the token owner can see. Filters: `q`, `env`. |
| `GET /api/v1/profiles` | read | Framework profile editions with their mapping coverage (accepted mappings only; not assessment results), each with its `issuer` code and `last_reviewed` date. Filters: `family`, `issuer`. |
| `GET /api/v1/profiles/{id}` | read | One edition's requirements (with NIST's CSF 2.0 informative references where bundled), and its mappings to library controls with their review state |
| `GET /api/v1/profiles/assessments` | read | Profile assessments the token owner can see, with readiness, their standing (internal, formal, not final) and review trail (the rule in force, the rule it was completed under, who submitted and who completed it). Filter: `profile`. |
| `GET /api/v1/profiles/posture` | read | Framework posture: for the organization and each system the token owner can see, per profile family, the applicability decision in force, the latest assessment with readiness, the readiness trend of completed assessments and any reassessment due. Filter: `family`. |
| `GET /api/v1/profiles/review-rules` | read | The assessment completion rule (two-person or single-person) for the organization, each business unit and each system the token owner can see, with where each rule is set |
| `GET /api/v1/profiles/assessments/{id}` | read | One assessment: each requirement's result and statuses, owner, due date and POA&M item, the three coverages and the gaps. Audited. |
| `GET /api/v1/control-library` | read | Library controls with their mappings, evidence (visible systems only) and linked tool findings counted from visible systems. `status=all` includes retired controls. |
| `GET /api/v1/integrations/assets` | read | Correlated assets with their sources. Filters: `system`, `q`, `review=1`. Paging as above. |
| `GET /api/v1/calendar.ics[?kinds=poam,review]` | calendar | The owner's calendar of due dates as an iCalendar feed (see [Calendar of due dates](#calendar-of-due-dates)). A read or import token works too, in the header. A calendar token may instead be sent as `?token=rmft_…`, for calendar programs that can't send a header. Audited: a calendar token's first use each day, every use of another token. |
| `POST /api/v1/integrations/connectors/{id}/import` | import | Push files into a file connector, such as SARIF or Trivy output from a build pipeline. Add `preview=1` to parse without storing, `force=1` to re-import a file already seen. Needs an editor or SCA role on the connector's system. |

Uploads take `multipart/form-data` with one or more `file` fields, or the raw file as the body with `?filename=`. Add `link_components=1` to add hosts to the inventory. Imports follow the same rules as the Scans and STIGs tabs, including duplicate detection.

```sh
# The header comes from standard input (printf is a shell builtin), so the token never appears in the process list.
printf 'Authorization: Bearer %s' "$RMF_TOKEN" | curl -H @- --data-binary @weekly.nessus \
  "https://rmf.example.mil/api/v1/systems/3/scans?filename=weekly.nessus"
```

Every request is audited with the token's prefix, and so are refused ones. Keep tokens in a secrets store or an environment variable, never on a command line or in a script file.

## eMASS REST API push

Each system's **eMASS** tab sends POA&M items, milestones and control test results straight into eMASS through its REST API (contract: eMASS API v3.22, from the OpenAPI specification in MITRE's `emass_client` project), as an alternative to the import workbooks.
- **Setup.** An administrator sets the eMASS API address under **Settings & data**. The server reads the API key from `RMF_EMASS_API_KEY`, and the client certificate registered with eMASS from `RMF_EMASS_PFX` (with `RMF_EMASS_PFX_PASSPHRASE`), or from `RMF_EMASS_CERT` and `RMF_EMASS_KEY`. None of these is stored in the database.
- **Accountability.** Changes are recorded in eMASS under the signed-in user's DoD ID when their account has a CAC/PIV linked; otherwise under a service user-uid.
- **Linking.** An ISSO, ISSM or system owner links the system to its eMASS system ID, picked from the systems the API key can see.
- **POA&M sync.**
  - **Compare with eMASS** shows, before anything is sent, which items would be created, updated, left unchanged, or blocked by errors eMASS would reject.
  - Items are matched by eMASS POA&M ID, or by External UID, so items uploaded earlier with the import workbook are updated instead of duplicated.
  - New items go in with their milestones.
  - On existing items, changed fields are updated and new or changed milestones are added. The scheduled completion date is not changed, because eMASS locks it once the item exists; use an extension request in eMASS.
  - Risk Accepted items go without dates or milestones, with the AO's rationale and the acceptance's expiry as comments.
  - Nothing is deleted in eMASS. Unchanged items are not resent.
- **Import from eMASS.** Brings an existing eMASS record in after a preview. Nothing changes until each part is confirmed, and nothing is changed in eMASS.
  - **Profile:** acronym and description when they are empty here; C/I/A only when the system is not categorized here yet; the eMASS authorization, recorded as an imported decision in the authorization history.
  - **Controls:** implementation status, narrative, responsible entities, designation and estimated completion date. Choose between filling only empty fields (the default) and replacing local values.
  - **POA&M items:** imported with their milestones and linked to eMASS, so the next push shows them unchanged. Items carrying this system's External UID are linked to the existing local item instead of duplicated.
- **Import eMASS export files (no API needed).** Upload an eMASS export workbook (`.xlsx`). The kind is detected from its column headings, even under title rows.
  - **POA&M export:** one row per milestone. Items are previewed, then imported with their milestones and eMASS POA&M ID. Items already here, matched by POA&M ID or External UID, are not duplicated, and a later API push matches them by that ID.
  - **Control / implementation plan export:** rows at AP level collapse to the control. Same fill-or-replace preview as the API import.
  - **Test result export:** fills the CCI-to-assessment procedure map.
  - Uploads are kept for one day for the preview. The file name and SHA-256 are recorded in the audit log.
- **Implementation plan.** For each selected control, the push sends the implementation status, narrative, responsible entities, designation and estimated completion date.
  - Implemented and Alternative Implementation become Implemented; Planned, Partially and Not Implemented become Planned; Not Applicable is sent with its justification.
  - The continuous monitoring (SLCM) details that eMASS requires for Planned and Implemented controls come from defaults set on the tab: criticality, frequency, method, reporting, tracking and comments.
  - Controls inherited from a common control provider are skipped, because eMASS takes them from the provider record.
  - Controls that are not ready are listed with the reason. Unchanged controls are not resent.
- **Hardware and software baseline.** Inventory components are matched to eMASS baseline assets by eMASS ID, else by asset name (hardware) or by vendor, name and version (software).
  - New assets are created and changed ones updated. Assets that exist only in eMASS can be added to the inventory, linked.
  - Hardware sends the asset name, type, IP address (or FQDN when public-facing), manufacturer, model, serial, OS/firmware, location, approval and the public-facing, virtual and critical flags.
  - Software sends vendor, name, version, type, approval (no approval date while Unapproved or In Progress), end-of-support and extended end-of-support dates, license, location and purpose.
  - Nothing is deleted in eMASS. Services, interconnections and data stores are not part of the eMASS baseline.
- **Test results.**
  - eMASS records results against assessment procedures (APs), whose numbering is specific to each instance. The app maps CCIs to APs either by learning them from the system's existing eMASS test results, or from a CSV of the instance's control/AP export.
  - Each control's latest result, or one chosen assessment's results, is sent for every mapped CCI. Results already sent unchanged are skipped.
- **History.** Each push is logged on the tab and in the audit history, with counts, failures and the user-uid used.
- **Limits.**
  - Artifacts are not pushed; include them in the authorization package instead. SLCM details are per system, not per control.
  - This was tested against a mock of the v3.22 API, not a live eMASS instance. Instances differ in which optional POA&M fields they require; their responses are shown per item.

## Single sign-on (OpenID Connect)

Under **Settings & data → Single sign-on**, an administrator connects any OpenID Connect identity provider: Entra ID, ADFS, Okta, Ping, Keycloak, or an enterprise IdP that itself requires CAC/PIV.
- **What to configure.**
  - Issuer URL, client ID and client authentication (secret by HTTP Basic, secret by form post, or a public client with PKCE only).
  - Scopes, the app's own address (which gives the redirect URI to register at the IdP), and the button text.
  - The client secret is read only from `RMF_OIDC_CLIENT_SECRET` and is never stored in the database.
- **Flow.** Authorization code with PKCE (S256). State, nonce and verifier are kept server-side for ten minutes and used once. The state is also set in a cookie on the browser that started the sign-in, and the callback refuses a state that browser was not given, so a callback link from someone else's sign-in can't sign you in as them (login CSRF).
- **ID token checks.**
  - The signature is checked against the IdP's published keys (RS256/384/512, PS256/384/512, ES256/384/512).
  - `alg: none` and HMAC algorithms are refused.
  - Keys are refetched when the IdP rotates them.
  - Issuer, audience and authorized party, expiry, issued-at and nonce are all checked, with 2 minutes of clock skew allowed.
- **Accounts.**
  - The first sign-in matches a claim (default `preferred_username`; `upn` and `email` are common) against the account's username, email, DoD ID or UPN.
  - That sign-in binds the account to the IdP's issuer and subject. Later sign-ins use the binding, so a reassigned username or email cannot take over an account.
  - Administrators can unlink an account on the **Users** page.
  - Optionally, accounts are created on first sign-in. New accounts have no system roles until someone assigns them.
- **Roles from groups.** Rules map identity-provider groups (names, distinguished names or Entra ID object IDs, from a configurable claim) to access. One rule per line:
  - `RMF-Admins = admin`;
  - `RMF-DMA-ISSO = ISSO @ DMA` (a system, by acronym, name or #id);
  - `RMF-NAVWAR-ISSM = ISSM @ unit NAVWAR` (an organization unit, by name; use its path, such as `Navy / NAVWAR / PMO`, when names repeat; an ambiguous name is reported, never guessed). A unit role covers every system in the unit and below, including systems added later;
  - `RMF-Users = signin`.
  - At each sign-in, roles and the administrator flag are granted for the groups the person is in. Ones that groups granted earlier are removed when the group is gone.
  - Roles assigned by hand, on systems or units, are never removed, and assigning a group-granted role by hand keeps it regardless of groups. The last active administrator is never removed.
  - Optionally, SSO sign-in can require membership in a mapped group.
  - If the IdP sends a group "overage" reference instead of the list (Entra ID with many groups), roles are left unchanged, and sign-in is refused when a mapped group is required.
  - Every change is audited. Group-granted roles are marked "from SSO group" on the Prepare page and "(SSO)" on the Users page.
- **Required SSO.** "Require single sign-on" blocks password sign-in for non-administrators. Administrators keep an audited password break-glass, as with required CAC/PIV.
- **Audit and limits.**
  - Successful and failed sign-ins are audited with the issuer, subject and any `acr` or `amr` values.
  - Signing out ends the session in this app only; it does not sign out of the IdP.
  - SAML is not supported. Most IdPs that offer SAML also offer OpenID Connect for the same application.
- **Network.** The IdP must use https; plain http is accepted only on loopback, for testing. In air-gapped mode, the server talks only to the configured IdP. To trust a DoD or internal CA for the IdP's certificate, point `NODE_EXTRA_CA_CERTS` at a PEM bundle.

## Email reminders

Under **Settings & data → Email reminders**, an administrator sets the SMTP relay (host, port, STARTTLS, TLS or none, From address, optional username) and turns on daily or weekly (Monday) digests after a chosen hour of server time.
- Each user gets one email covering the systems where they hold a role:
  - ATO expiring within 180 days, or expired (SO, ISSM, AO, AODR);
  - POA&M items due within 14 days, or late (ISSO, ISSM, SO);
  - approvals waiting at the user's stage;
  - PTA/PIA waiting for the privacy officer, or a PIA review due;
  - interconnection agreements that are missing, unsigned, expiring, expired or past their annual review (ISSM, SO).
  - security tools (ISSO and ISSM unless noted):
    - connectors that are failing, or whose scheduled syncs are more than three intervals late. Connectors not tied to a system go to administrators;
    - known exploited vulnerabilities past their BOD 22-01 due date or due within 7 days (also SO, and the finding's owner);
    - CAT I findings first recorded since the previous digest;
    - high or critical alerts open for more than a day without being escalated to an incident or closed;
    - hosts seen by scans or tools that are not in the inventory (CM-8(3));
    - finding exceptions that expire within 14 days or have expired. Expired exceptions lapse at the daily maintenance run, which re-opens the findings and emails their owners and the ISSM and ISSO.
- Administrators, while CAC/PIV sign-in is on: a trusted CA certificate expired or expiring within 60 days, and (with revocation checking required) a loaded CRL past its next update or within 24 hours of it, since sign-in with that CA's certificates then fails unless OCSP answers.
- Both lead times are configurable. The classification banner, if set, is added to the subject and body.
- The SMTP client is built in, with no extra dependency. It refuses to send a password over an unencrypted connection except to localhost.
- The SMTP password is read only from the `RMF_SMTP_PASSWORD` environment variable and is never stored in the database. To trust DoD or internal CAs for the relay's certificate, point `NODE_EXTRA_CA_CERTS` at a PEM bundle.
- Users set their own address and can opt out on the **Account** page.
- The settings card previews who would get a digest. It can send a test email or run the reminders now, and keeps a log of sends.
- The scheduler runs inside the server process and starts with the first page load after a restart. A run is claimed in the database, so only one server sends. Set `RMF_DISABLE_SCHEDULER=1` to turn it off on extra instances.

## Calendar of due dates

**Inbox → My work → Calendar of due dates** puts the dates on the systems a person can see into Outlook or another calendar program, as all-day events that don't block time.

**What is in it** (untick the kinds you don't want):
- authorization expiry of each authorized system, and open ATO conditions with a due date;
- open and ongoing POA&M items on their scheduled completion, their milestones not yet complete, and the day an AO's risk acceptance expires;
- active recurring reviews on their next due date;
- RMF schedule milestones planned and not yet done;
- agreements on active interconnections, on the day they expire;
- with the SP 800-171 and CMMC module on: a Conditional status's POA&M closeout, the day a Final status ends, the next affirmation, and the yearly update of the published system security plan;
- with the PKI certificates module on: certificates in use, on the day they expire;
- with the security directives module on: an open directive's compliance date (or the extension the issuer granted) for each system still to respond.

**What an event says:** the system and the record, such as "DMA: ATO expires" or "DMA: POA&M #57 due", with a link back to the record. A weakness, a condition's wording or a directive's title is never put in a calendar, because calendars are shared, delegated and copied to phones. Each event's description carries the classification banner at its top and bottom.

**Who sees what:** the same systems as in the app (a person's roles, direct or through an organization unit; every system for an administrator). Decommissioned systems are left out. An external assessor's account has no calendar.

**Download (.ics):** a copy as of now, to import once. It is always available to a signed-in user.

**Subscription link:** keeps the calendar up to date. It needs **API access** turned on (Settings & data), since the calendar program fetches the address on its own every few hours.
- **Create a subscription link** makes a calendar token that lasts as long as the administrator allows (90 days by default) and opens the **Account** page, which shows the address once. Paste it into the calendar program as a calendar "from the internet" (in Outlook: Add calendar, then Subscribe from web or From Internet).
- A web calendar fetches the address from its own servers, so those must be able to reach the site; a desktop program fetches it from the person's computer.
- Anyone holding the address can read that person's due dates until the token expires or is revoked, on the Account page or by an administrator. The token can do nothing else: it is refused by every other endpoint.
- The token is part of the address, so a reverse proxy in front of RAMP that logs request addresses records it. Leave the query string of `/api/v1/calendar.ics` out of that log, or protect the log as you would the tokens. RAMP's own audit log holds only the first characters of a token.
- The calendar shows two notices of its own: a week before the link expires, and on the day.
- The kinds ticked go into the address as `kinds=`, for example `kinds=authorization,cmmc` for a calendar of authorizations and CMMC dates only.

**Links** in the events use the site address set under Settings & data (email reminders or single sign-on), or else the address the request came to.

**Audit log:** each download is recorded. A subscription is recorded on its token's first use each day rather than every few hours, and a refused one (expired, revoked, API turned off, or a read or import token sent in the address) once a day.

## Backup and restore

Under **Settings & data → Backups**, an administrator can download a backup, back up to a server folder now, or schedule daily or weekly backups (after a chosen hour, keeping the newest N).
- **Contents:** a consistent database snapshot (SQLite `VACUUM INTO`, safe while the app runs), every evidence artifact, the CAC/PIV trust store and CRLs, and any installed CCI or Zero Trust datasets.
- **Checks:** each backup has `manifest.json` and `SHA256SUMS.txt` and is verified as soon as it is written. The result, any pruning, and downloads (with the file's SHA-256) are audited.
- **Location:** the default folder is `data/runtime/backups`, on the same disk as the data. Point it at another disk or share, and copy backups off the server regularly.
- **Encryption (CP-9(8)):** set `RMF_BACKUP_PASSPHRASE` (15 characters or more) in the server environment.
  - Every backup, downloaded or written to the folder, then becomes a single `.rmfbak` file: a ZIP sealed with AES-256-GCM under a key derived from the passphrase with scrypt (the header is authenticated too).
  - Each archive is decrypted again after writing, to prove it opens.
  - A small `.json` sidecar beside it holds only the date, counts and the archive's SHA-256, so backups can be listed without the passphrase.
  - The passphrase is never stored by the app. Keep it somewhere other than the server; without it a backup cannot be restored.
- **Handling:** without a passphrase, backups are plain folders or ZIPs holding everything in RAMP. Store them at the highest sensitivity of the systems inside.

To restore, stop the server, then:

```sh
pnpm restore <backup folder | .zip | .rmfbak>          # verify only
pnpm restore <backup folder | .zip | .rmfbak> --yes    # restore
```

- **Passphrase:** encrypted backups read it from `RMF_BACKUP_PASSPHRASE` or `--passphrase-file <file>`. It is never taken on the command line.
- **Verification:** the script checks every file against the manifest and refuses a backup that does not verify. A wrong passphrase or an altered archive is reported as such.
- **Restoring:** it moves the current data folder aside (`data/runtime.before-restore-<time>`) instead of deleting it, then copies the backup in. Newer schema migrations run when the server starts.
- **Options:** `RMF_DATA_DIR` selects a different data folder.
- **Record it:** log the restore on the Reviews tab as the CP-9(1) backup restoration test.

## Directory sign-in (LDAP) (IA-2, AC-2)

Off by default. An administrator turns it on under **Settings & reference data → Directory sign-in (LDAP)** to let people sign in on the usual form with their Active Directory (or other LDAP v3) password. RAMP binds with a service account (its DN in the settings, its password from `RMF_LDAP_BIND_PASSWORD`), searches the search base for one person object whose login name attribute (`sAMAccountName` by default, `uid` for OpenLDAP) equals what was typed, then checks the password by binding as that entry. Passwords are never stored. The connection must be encrypted: `ldaps://`, or `ldap://` with StartTLS, with the certificate verified unless that is turned off (add internal roots with `NODE_EXTRA_CA_CERTS`). Plain `ldap://` is accepted only for a directory on the same machine. The LDAP client is built into RAMP (no added packages) and handles bind, search, StartTLS and unbind only.

- **Which accounts use it.** An account linked to a directory entry signs in only through the directory. Administrators and external assessors keep their local passwords, so someone can sign in while the directory is down. **Link existing staff accounts** links a staff account whose username equals its directory login name the first time the directory accepts its password, if the account's email matches the entry's `mail` (ignoring case); its local password stops working. An account with no email, or a different one, is not linked, so someone who merely holds the same login name in the directory can't take over another person's account. **Create an account on first sign-in** makes accounts for people the directory accepts who have none (name and email from `displayName` and `mail`); they get no roles until someone assigns them or a group grants them. An empty password is refused before anything is sent, since LDAP treats it as an anonymous bind.
- **Safety checks.** More than one entry with the same login name is refused, never guessed. An account stays with the entry it was linked to: if its login name later points at a different entry, sign-in is refused until an administrator re-links it with **Unlink directory** on the Users page (the next directory sign-in then links it again, with the same email check). An entry disabled in Active Directory (`userAccountControl` flag 2) can't sign in. Wrong directory passwords count toward RAMP's own lockout (5 tries, 15 minutes).
- **Roles from groups.** The group mapping uses the same rules as single sign-on, matched against each `memberOf` group by full DN or by its CN. At each directory sign-in, roles are granted for the person's groups, and roles that groups granted earlier are removed once the group is gone. Roles given by hand are never removed. **Allow directory sign-in only for members of a mapped group** refuses everyone else.
- **Account sync (AC-2).** Once a day while it is on, and on **Check linked accounts now**, RAMP looks up every active linked account. It disables any whose entry is gone or disabled in the directory, with the reason recorded, and ends their sessions. It never re-enables an account and never disables the only active administrator.
- Every sign-in, link, account creation, group change, settings change, test and sync is in the audit log. SAML is not supported.

## Two-factor sign-in (IA-2(1), IA-2(2), IA-2(8))

A password sign-in, or a directory (LDAP) password sign-in, can also ask for a six-digit code from an authenticator app (Microsoft Authenticator, Google Authenticator, or any app that makes standard time-based codes, RFC 6238). It covers the accounts CAC/PIV and single sign-on don't: administrators' break-glass passwords, external assessors, emergency accounts, and organizations without a card reader or identity provider. CAC/PIV and single sign-on are already multi-factor and never ask. API tokens are not affected.

- **Turning it on for yourself.** **Account → Two-factor sign-in → Set up two-factor sign-in** asks for your current password, then shows a QR code and the same key as text for apps without a camera. Type the first code to finish. You get ten single-use recovery codes, shown once: keep them away from your phone. From then on a right password opens a second step that asks for the code; nothing is signed in until it is given.
- **Requiring it.** Under **Settings & data → Two-factor sign-in**, administrators choose *Optional*, *Required for administrators and external assessors*, or *Required for every password or directory sign-in*. Someone who must have it and doesn't yet is walked through setting it up at their next password sign-in, before the session starts. The settings card shows how many active accounts have it on. A person can't turn it off while it is required for them.
- **Lost phone.** A recovery code goes in the same box as the six-digit code and works once; the Account page shows how many are left and makes a new set (the old set stops working). With no phone and no codes left, an administrator chooses **Reset two-factor** on the Users page: the authenticator and recovery codes are removed and the person is signed out everywhere.
- **Safety checks.** A code is accepted for 30 seconds either side of now (for a phone clock that is a little off) and only once: a code already used to sign in is refused, even within its time. Wrong codes count toward the same lockout as wrong passwords (5 tries, 15 minutes), and at the lockout the half-done sign-in ends. The half-done sign-in lasts 10 minutes. Recovery codes are stored only as hashes. The authenticator key is stored in the database, as every time-based code server must keep it, so protect backups as the security notes describe.
- Setting it up, turning it off, each refused code, each recovery code used (with how many are left), new recovery codes, resets and policy changes are in the audit log; the sign-in entry records which second factor was used. The QR code is drawn by RAMP itself, so nothing is sent to an outside service.

## CAC / PIV sign-in

Users sign in with a DoD CAC or federal PIV card. The app matches the card to an account by DoD ID (EDIPI, from the certificate CN `LAST.FIRST.MI.1234567890`) or by PIV UPN (`1234567890@mil`, `name@agency.gov`).

1. **Serve over HTTPS with client certificates.** Either:
   - *Built-in TLS front* (simplest; good for air-gapped servers): set `RMF_TLS_CERT` and `RMF_TLS_KEY` (PEM), or `RMF_TLS_PFX` and `RMF_TLS_PFX_PASSPHRASE`, then run `start.cmd` / `pnpm start`. The front asks the browser for a certificate, removes any client-supplied certificate headers, and forwards the certificate to the app with an HMAC signature using a key generated at startup.
   - *Your reverse proxy* (IIS ARR, nginx, F5): require client certificates at the proxy, forward the certificate in a header, and set `RMF_CLIENT_CERT_HEADER` to that header name. IIS ARR sends `X-ARR-ClientCert` (base64 DER); with nginx use `proxy_set_header X-SSL-Client-Cert $ssl_client_escaped_cert;`. **Bind the app to 127.0.0.1** so only the proxy can reach it, because the app trusts that header.
2. **Import trust anchors** under Settings & data → CAC/PIV: the DoD PKI CA bundle (`.p7b` from DoD Cyber Exchange PKE) or your agency's Federal PKI bundle. Only imported CAs are trusted; the operating-system store is not used.
3. **Load CRLs.** Upload them, have a scheduled job copy them into `data/runtime/pki/crls` (or `RMF_CRL_DIR`), or in connected mode download them from the distribution points named in the certificates. CRL addresses are usually plain http; that's allowed for CRLs and OCSP because RAMP verifies their signatures, but the host must be on the outbound allow list. By default the user certificate's revocation must be checked or sign-in fails closed. CA certificates are also checked when their issuer's CRL is loaded.
   - **Automatic download (connected mode):** turn on **Download CRLs automatically** to fetch them every 12 hours, and sooner when a loaded CRL is within 6 hours of its next update or past it. A failed attempt waits an hour before the next. The last result shows on the settings page, and each run is in the audit log.
   - **OCSP:** when no current CRL is loaded for a user's certificate, in connected mode RAMP asks the OCSP responder named in the certificate (its AIA), with the responder's host on the allow list. The response must be signed by the issuing CA, or by a responder certificate it issued for OCSP signing, and be current. OCSP vouches only for the user's certificate: the CA certificates above it are still checked against their CRLs. Good and revoked answers are cached until the response's next update, at most an hour, and a responder that couldn't give an answer is remembered for two minutes. Any other outcome (no responder, unreachable, unsigned, stale, unknown) leaves sign-in failing closed with the reason.
4. **Link accounts.** Admins enter each user's DoD ID or UPN (Users page), or users link their own card from the Account page after a password sign-in.
5. **Turn it on**, and optionally **require** it for all non-administrator accounts (IA-2(12)). Administrators keep an audited password break-glass.

Certificates must chain to an imported root, be within their validity period, and carry client-authentication or smart-card-logon key usage, so the card's email-signing certificate is refused. For local trials, `pnpm pki:test` generates a throwaway test PKI under `data/runtime/test-pki`.

## Security notes

- CAC/PIV certificate sign-in with chain, CRL and key-usage validation (see above).
- Passwords: scrypt, 15-character minimum, lockout after 5 failures for 15 minutes; hashed session tokens in HTTP-only cookies. A code from an authenticator app can be required as well ([two-factor sign-in](#two-factor-sign-in-ia-21-ia-22-ia-28)).
- Sign-in banner (AC-8), set under **Settings & data → Sign-in banner**:
  - **Choices:** the standard DoD Notice and Consent Banner, a generic notice (the default), or your organization's own text.
  - **Consent:** every sign-in button reads "I agree".
  - **Record:** each sign-in's audit entry records a fingerprint of the banner text the user accepted. Banner changes are audited.
- Separation of duties (AC-5), under **Settings & data → Separation of duties**. The checks apply to administrators too.
  - **Reviews:** the person who submits a review cannot approve or return it. One person cannot approve two stages of the same review, even with both roles.
  - **POA&M closures:** closing a High or Very High item (or every item, if chosen) needs validation by a second person, the system's ISSM or SCA, never the requester. Until then:
    - the item stays open and the request waits in the **Inbox**;
    - rescans that find a weakness fixed create closure requests for these items instead of closing them.
  - **Validating:** validators can close the item or reject the request with a reason. Every request and decision is audited.
  - **Turning a check off** needs a recorded reason.
- Previous sign-in notice (AC-9):
  - **After sign-in:** users see the time, address and method of their previous sign-in, plus the number and time of failed attempts since. With failed attempts the notice shows as a warning; the user can dismiss it.
  - **History:** the Account page shows the current sign-in and recent sign-in events, including failed attempts on the account.
- Session lock and termination (AC-11, AC-12), under **Settings & data → Sessions**:
  - **Idle lock:** sessions lock after a set idle time (default 15 minutes, 2–60 allowed). The browser warns two minutes before with a countdown and a **Stay signed in** button.
  - **Locking:** when the session locks, the page is hidden and the user must sign in again. **Lock now** ends the session at once.
  - **Time limit:** every session also ends at a set limit however active (default 8 hours, 1–24 allowed).
  - **Enforcement:** the server enforces both limits; the browser only warns. Activity in any tab keeps the session open, and router prefetches don't count as activity.
  - **Admin view:** admins see the open sessions (user, sign-in time, last activity, browser and address) and can end one, or all of a user's.
  - **Auditing:** locks, time-outs and ended sessions are audited.
- Authorization: administrators plus per-system roles (AO, AODR, SO, ISSM, ISSO, SCA, CCP, PO, read-only). Every mutation checks roles on the server. Approval stages require the stage's role, risk acceptance requires the AO, and the authorization decision requires the AO after ISSM and SCA review.
- Every change, export, download and sign-in is written to the audit log, which is hash-chained and can be forwarded to a SIEM (see below).
- Account management (AC-2), under **Admin → Users**:
  - **Finding an account:** the account list is searched by username, name, email or DoD ID and shows 100 accounts a page. The account review opens on its own (**Start an account review**), so the page stays small with thousands of accounts.
  - **Choosing a person in a form** (a unit role, a system role, an owner, a supervisor, a posture viewer): a list for up to 300 active accounts; past that, a box that suggests names as you type. The server takes the username from what was typed and refuses a name that matches no active account.
  - **Inactive accounts (AC-2(3)):** they can be disabled automatically after a set number of days without sign-in, for example 35. The check runs daily after 02:00 server time.
  - **Activity:** an account's activity is its latest sign-in, creation or re-enabling, so a re-enabled account gets a fresh period.
  - **Never disabled automatically:** accounts marked exempt (such as an emergency account) and the last active administrator.
  - **Account reviews (AC-2 j):** due every 1, 3, 6 or 12 months. The reviewer marks every active account Keep or Disable, with a reason for each disable. Accounts marked Disable are disabled on submit. Each review is kept and exports as CSV for the evidence file.
  - **Auditing:** every disable is audited and ends the account's sessions.
- Uploaded artifacts are always served as downloads with `nosniff`, never rendered inline.
- Every response tells the browser not to let another site frame the app (`X-Frame-Options: DENY`, `frame-ancestors 'none'`), not to guess content types (`nosniff`), not to send page addresses to other sites (`Referrer-Policy: same-origin`), and to keep the camera, microphone and location off. HSTS is set where TLS ends: the bundled TLS front end, or your reverse proxy.
- Two people editing at once: POA&M items, control implementations, certificates, facilities and personnel security records remember when they were last changed as the form opens. If someone else saves first, the second save is refused with who-saved-when guidance instead of silently overwriting their change.
- Error messages (SI-11): a check the app makes explains itself in plain words, and a duplicate, a linked record or a busy database says so without table or column names. An unexpected failure shows only a reference such as E-7F3A2C; the detail is in the server log and the audit log under that reference.
- CSV exports neutralize spreadsheet formulas (a cell starting =, +, -, @, tab or return gets a leading apostrophe, which imports take off again; plain numbers, negative ones too, stay numbers). Every CSV download starts with the classification banner when one is set. Excel workbooks (eMASS exports, assessment workbooks) carry it in every sheet's printed header and footer, leaving the cells as eMASS and the import expect them; OSCAL documents carry it as a `marking` property in their metadata; audit log JSON exports and archives carry it as `marking`.
- Personnel security records (PS-3, PS-4) are personal data:
  - **Access:** only administrators can see, edit, import or export them, in the app and through `/api/admin/personnel`. A system's AO, SO, ISSM and ISSO see the status of each person holding a role there (no dates) on the Prepare page; everyone else sees counts only.
  - **Audit:** saving a record logs its eligibility, investigation type and yes/no flags, never dates or notes. Imports log counts and column names only. Opening one person's record logs who looked at whose record (router prefetches and the page shown again after a save are not counted).
- Certificate uploads refuse any file that holds a private key, so keys never reach the server's storage or logs. Only the certificate fields are kept; the uploaded file is not stored.

## Authorizing RAMP itself

RAMP holds every tracked system's weaknesses and configuration details, so it needs an authorization of its own. **Admin → Authorizing RAMP** gives the ISSO what to register it with, written from this installation's settings as they are now:
- **Steps:** register a system named RAMP, categorize it (usually at least as high as the most sensitive system it tracks, for confidentiality), select its baseline, then bring in RAMP's statements.
- **Implementation statements** for about 30 controls RAMP meets or shares with the hosting environment (AC-2, AC-7, AC-8, AC-11, AU-9, IA-2(1), SC-8 and others). Each says what is turned on: the session lock time, the two-factor policy, CAC/PIV, audit forwarding and retention, backups. Controls shared with the hosting environment name it as the responsible role. The statements leave out host names.
- **Bringing them in:** on the RAMP system's **Copy or import statements** page, choose *RAMP's statements about itself*. That choice is offered on a system with RAMP in its name or acronym. As with any copy, you see each control first, tick what to bring in, and copied statements stay marked until someone reviews them. The statements change when the settings change, so bring them in again after a significant change.
- **Ports and connections:** what RAMP listens on and connects to (mail relay, directory, identity provider, SIEM, eMASS, model server, allow-listed hosts), for PPSM and firewall rules.
- **Boundary and data flow:** a short description for the SSP.
- **Hardening:** items RAMP can check in its own settings (HTTPS and secure cookies, multifactor for administrators, session lock, banner, inactive accounts, account reviews, SIEM forwarding, encrypted backups, outbound limits), and items only the hosting environment can confirm (OS STIG and disk encryption, firewalling the application port, data folder permissions, off-server backups).

## Framework profiles and the control library

Other frameworks (ISO/IEC 27001, SOC 2 Trust Services Criteria, CIS Controls and Benchmarks, PCI DSS, OWASP ASVS, the NIST CSF and the optional profiles) are loaded as versioned profiles from your licensed copy or the publisher's official file; the NIST CSF 2.0, NIST SP 800-172 (enhanced CUI requirements, with NIST's mapping to SP 800-53), NIST SP 800-172A (the assessment procedures for SP 800-172), the NIST SSDF 1.1 (SP 800-218, with its references), NIST SP 800-137A (ISCM program assessment elements), NIST SP 800-190 (container security), NIST SP 800-210 (cloud access control, with NIST's mapping to SP 800-53 AC controls), NIST SP 800-161 Rev. 1 (supply chain risk management guidance for each SP 800-53 control, with its C-SCRM baseline), NIST SP 800-146 (NIST's cloud computing recommendations), the DoD CMMC Assessment Guides for Levels 1 and 2 (DoD's further discussion, examples, assessment considerations and key references for each requirement), DOE's C2M2 2.1 (the Cybersecurity Capability Maturity Model), DOE O 205.1D (the Department of Energy Cybersecurity Program Order, with its Contractor Requirements Document), NNSA SD 205.1 (NNSA's Baseline Cybersecurity Program, 2017), the NIST AI RMF 1.0 (NIST AI 100-1's Core), the HIPAA Security Rule (45 CFR Part 164 Subpart C, from the eCFR), the CUI Program rule (32 CFR Part 2002, from the eCFR), the NISPOM (32 CFR Part 117, from the eCFR), DFARS 252.204-7012 (the May 2024 clause, from the eCFR), the FTC Safeguards Rule under GLBA (16 CFR Part 314, from the eCFR), the Revised Section 508 Standards (36 CFR Part 1194, from the eCFR), IRS Publication 1075 Rev. 11-2021 (its Section 4 controls for federal tax information), the EU GDPR (Regulation (EU) 2016/679, from the Publications Office), the EU NIS2 Directive (Directive (EU) 2022/2555), the EU Digital Operational Resilience Act (Regulation (EU) 2022/2554), 12 FAM 600 (the State Department's information security technology chapter of the Foreign Affairs Manual), Army Regulation 25-2 (Army Cybersecurity, 2019 with its 2023 administrative revision), VA Enterprise Directive 6500 (VA Cybersecurity Program, September 2026), NASA NPR 2810.1F (Security of Information and Information Systems, with Change 1), the CMS IS2P2 (Information Systems Security and Privacy Policy, reviewed July 2026), Executive Order 14028 (Improving the Nation's Cybersecurity, as issued in 2021, from the Federal Register), OMB M-22-09 (the Federal zero trust strategy, Section III), OMB Circular A-130 (Managing Information as a Strategic Resource, 2016, with Appendixes I and II), HUD Handbook 2400.25 Rev. 5.0 (HUD IT Security Policy, 2020), GSA Order CIO 2100.1R (GSA IT Security Policy, 2026, with its Cybersecurity Handbook), EPA CIO 2150.6 (EPA Information Security Policy, 2024), DOI 375 DM 19 (Interior Information Security Program, 2012), NRC MD 12.5 (NRC Cybersecurity Program, 2020, with its handbook), DOJ Order 0904 (DOJ Cybersecurity Program, 2023), NSA CSfC Mobile Access Capability Package 2.8.0 (2026), NSA CSfC Data-at-Rest Capability Package 5.1.0 (2026), NSA CSfC Key Management Requirements Annex 3.0.0 (2026), NSA CSfC Symmetric Key Management Requirements Annex 3.0.0 (2026), NSA CSfC Continuous Monitoring Annex 2.0.0 (2026), NSA CSfC WIDS/WIPS Annex 2.0.0 (2024), NSA CSfC Multi-Site Connectivity Capability Package 1.3.0 (2026), NSA CSfC Enterprise Gray Implementation Requirements Annex 1.2.0 (2026), NSA CSfC Campus WLAN CP 3.2.0 (2026), FBI CJIS Security Policy 6.1 (2026, Requirements Companion Document), CISA TIC 3.0 Security Capabilities Catalog 3.3 (2026), DoD Cloud Computing SRG (CSP SRG V1R7, 2026), DoDI 8582.01 (Dec 2019), DoDI 5200.48 (Mar 2020), DoD 8140 series (DoDD 8140.01, DoDM 8140.03), DoDI 8500.01 (Change 1, 2019), EBSA Cybersecurity Program Best Practices (2024), MCO 5239.2B (2015), SECNAVINST 5239.3C + SECNAV M-5239.3, DOC Enterprise Cybersecurity Policy 1.1 (2022), ED Cybersecurity Policy ACSD-OCIO-004 (2019, rev. 2023), USDA DR 3575-004 (2023), USDA DR 3505-003 (2026), USDA DR 3505-005 (2018), USDA DM 3505-005 (2018), USDA DR 3515-001 (2011), USDA DR 3515-002 (2020), USDA DR 3515-003 (2026), USDA DR 3520-002 (2019), USDA DR 3530-004 (2026), USDA DR 3530-006 (2026), USDA DR 3530-007 (2024), USDA DR 3530-008 (2026), USDA DR 3540-004 (2023), USDA DR 3540-005 (2026), USDA DR 3545-001 (2026), USDA DR 3545-003 (2021), USDA DR 3571-001 (2026), USDA DR 3575-002 (2026), USDA DR 3575-003 (2022), USDA DR 3580-004 (2018), USDA DR 3580-005 (2018), DOT Order 1351.37 (2011), DOC Software License Management Policy (2018), DOC Controlled Unclassified Information (CUI) Policy (2019), DOC IT Product Maintenance Support and End of Product Life Cycle Management Policy (2020), DOC Internet Protocol Version 6 (IPv6) Policy (2021), DOC IT Policy Development Policy (2021), DOC SPA&A Handbook 1.1 (2025), DHS 4300B.102 v10.1 (2018), CISA HVA Control Overlay 2.0 (2021), DHS 4300A Sensitive Systems Handbook v12.0 (2015), AFI 17-101 (2020), OWASP ASVS 5.0.0 and DHS 4300A 13.3 (DHS's policy directive for its sensitive systems), whose licenses allow it, are bundled and load with one click. With the DHS 4300A module on, the Select step also offers DHS's Low, Moderate and High baselines from 4300A Attachment CC, each control page shows DHS's parameter values and core-control marking, and the SP 800-53 parameter values page can show DHS's values for a level beside the fields where an organization records its Component's own ([docs/FRAMEWORKS.md](docs/FRAMEWORKS.md#dhs-4300a-baselines-attachment-cc)). With the CMS ARS module on, it offers CMS ARS 5.2 Low, Moderate and High and the High Value Asset overlay, and each control page shows CMS's statement with its values by level and its review and assessment frequencies ([docs/FRAMEWORKS.md](docs/FRAMEWORKS.md#cms-ars-baselines)). The organization's own controls live in a shared control library, mapped to profile requirements as full, partial or supporting, with rationale, limitations, confidence and two-person review. Coverage counts accepted mappings only and is not an assessment result. See [docs/FRAMEWORKS.md](docs/FRAMEWORKS.md#framework-profiles-and-the-control-library). What is implemented, verified, awaiting content or planned, across products, frameworks and formats, is in [docs/COVERAGE.md](docs/COVERAGE.md), generated from the code.

## Tamper-evident audit log (AU-9)

Each audit entry stores a SHA-256 hash of its own fields and of the previous entry's hash. Editing, deleting or inserting an entry outside the app breaks the chain from that point.
- **Starting point:** on upgrade, the existing entries are sealed into the chain as they stand. The chain can vouch for them only from that moment, and the page shows when that was.
- **Checking it:** **Admin → Audit log → Verify chain** recomputes every hash and names the first entry that fails, with the reason. Each check is itself audited.
- **Reading it:** the Audit log page and each system's History tab show 200 entries at a time, newest first, with links to older entries. The filter carries across pages; exports hold every entry.
- **Exports:** JSON and CSV exports include each entry's previous hash and hash. The JSON export also records the head hash and the verification result.
- **Offline check:** an assessor can check an export or a copy of the database without the app. The database is opened read-only.

```sh
pnpm verify-audit audit_log_2026-11-28.json
pnpm verify-audit data/runtime/rmf.db --head <hash recorded earlier>
```

A chain alone cannot show that entries were cut from the end. Record the head hash somewhere else from time to time, for example in an assessment record or a ticket. `--head` then confirms that hash is still in the chain.

The chain proves tampering happened; it cannot prevent it. Someone with write access to the database could rebuild the whole chain, which is why the recorded head matters. Also send the log off the server; see the next section.

## Audit forwarding to syslog or a SIEM

Under **Settings & data → Audit forwarding**, the audit log can be sent to a central syslog server or SIEM (Splunk, Elastic, ArcSight, Graylog and similar), supporting AU-4(1), AU-6(4) and AU-9(2).
- **Transports:** TLS (RFC 5425, port 6514, recommended), TCP (RFC 6587 octet counting) or UDP (RFC 5426). UDP cannot confirm delivery.
- **TLS checks:** the server certificate is always verified, with TLS 1.2 or later. Paste the collector's CA (for example the DoD root) if it is not in the operating system's store.
- **Mutual TLS:** set `RMF_SYSLOG_CERT` and `RMF_SYSLOG_KEY` (file paths), plus `RMF_SYSLOG_KEY_PASSPHRASE` if the key is encrypted.
- **Receiving** syslog from network devices is separate and off by default: see the syslog receiver in [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) (`RMF_SYSLOG_IN_*` settings).
- **Formats:**
  - RFC 5424, with the entry's fields in structured data `[rmf@32473 …]`.
  - CEF, with `suser`, `act` and `externalId`, plus the system, object and hashes in `cs1`–`cs4`.
  - Both carry each entry's chain hash, so the SIEM copy can be checked against the local log.
- **Delivery:** entries go out in order within about a second, with a 15-second sweep behind that. A cursor marks the last entry delivered and only advances after the collector accepts a batch. A restart or an outage loses nothing; the backlog is sent when the collector is back.
- **Failures (AU-5):** the first failure of an outage is written to the audit log. Administrators with an email address are told by email when mail is set up. Recovery is logged too.
- **New destinations** start from the current entry unless you choose to send the existing log as well. **Send a test message** checks the connection without touching the cursor.
- **Air-gapped mode:** the collector must be on the local network. No other outbound access is opened.

## Audit record review (AU-6)

**Admin → Audit review** (also linked from the Audit log page) is where an administrator reviews what was written to the audit log since the last review, and signs off.
- **What it shows:** every entry after the last review, with the notable ones grouped in the order to read them: changes to the audit trail; failed and refused sign-ins; possible spillage; accounts, roles and credentials; security settings; failures of backups and scheduled jobs; deletions; exports and bulk reads. Routine work (editing controls, statements, POA&M items) is counted but left out of the groups; it stays in the full log. Each group shows its newest 50 entries.
- **Look at these first:** names with 5 or more failed or refused sign-ins in the period, and how many notable entries are the reviewer's own. Those should be looked over by another administrator, so nobody reviews only their own actions.
- **Sign-off:** the reviewer writes what they looked at and what they found, and what needs follow-up and who is doing it. Recording the review checks the audit chain and keeps its head hash with the review. The review covers the entries up to the newest one the page showed; anything written later is left for the next review. The review itself is audited, so the next review sees it.
- **Past reviews** lists each review with its range, counts, chain result and findings, as AU-6 evidence.
- **Frequency:** set *Review every (days)* to what your policy names (30 days by default). When a review is overdue, or none was ever recorded, and entries are waiting, administrators get an email reminder.
- This reviews RAMP's own audit log. Reviewing each system's audit records is the system's recurring AU-6 activity (*Recurring reviews*).

## Audit retention and archives (AU-11)

By default the audit log stays in the database indefinitely. Under **Admin → Audit log → Retention**, an administrator can keep it in the database for a set period (90 to 3650 days). Check your records schedule (for example NARA GRS 3.2) before choosing one.
- **Daily archiving:** after 01:00 server time, older entries are written to a compressed archive, `audit-archive-<first id>-<last id>.json.gz`.
  - The archive is read back and checked before anything is removed.
  - The entries are then deleted, in one transaction that records the archive, its SHA-256 and the new chain anchor.
  - **Archive them now** does the same on demand.
- **Safeguards:**
  - Nothing is archived while the chain is broken, so tampered entries cannot be archived away.
  - When audit forwarding is on, nothing is archived before the SIEM has received it.
  - Each run, and each failure, is audited.
- **The chain continues across the cut:** the oldest entry left in the database links to the last archived entry's hash. **Verify chain** checks from that link.
- **Location:** the default folder, `data/runtime/audit-archive`, is inside the data folder, so backups include it. A folder elsewhere must be backed up separately. Archives hold the full audit trail; protect them like the audit log itself.
- **Downloads:** archives can be downloaded from the audit page. A file that no longer matches its recorded SHA-256 is refused.

To check the full history offline, pass every archive plus the database or a recent export, in any order:

```sh
pnpm verify-audit data/runtime/audit-archive/*.json.gz data/runtime/rmf.db
```

The script checks each archive on its own, then all of them together as one chain. A missing archive in the middle shows as a break. If the earliest archive is not supplied, the script says the chain is intact only from the earliest file given.


## IAVM compliance dates

Under **Settings & data → IAVM notices**, an administrator imports the DISA IAVM notice list (IAVA, IAVB, IAVT) exported from the organization's IAVM source, as CSV or Excel with an IAV number column and a compliance date column.
- A scan finding that cites a notice falls due on the notice's compliance date when that is earlier than its CAT remediation window, so the list never loosens local policy.
- The deadline and its basis ("IAVA 2026-A-0042" or "CAT window") show on the Scans tab. They are also used for SI-2 results and for POA&M items created from scans, and appear in the scan CSV export.
- Notices are updated by IAV number on each import, and can be cleared.

## CISA Known Exploited Vulnerabilities (BOD 22-01)

Under **Settings & data → CISA Known Exploited Vulnerabilities**, an administrator loads CISA's KEV catalog, as the JSON feed or the CSV. In connected mode a button downloads the current feed from cisa.gov, and **Download it from CISA daily** does so on a schedule. With www.cisa.gov on the outbound allow list, the catalog is replaced only when CISA's version changes; a failed attempt waits an hour. The last result shows on the card, and loads and failures are in the audit log. Air-gapped installations import the file carried over from a connected machine. Each load replaces the catalog, because CISA publishes it whole.

Scan findings whose CVEs are in the catalog are then marked as known exploited, with the KEV due date and whether the CVE is known to be used in ransomware.
- **Deadlines:** a finding falls due on its KEV due date when that is earlier than its CAT window or IAVM date. The earliest of the three always wins, so the catalog never loosens local policy. This deadline drives:
  - the Scans tab;
  - SI-2 results;
  - POA&M items created from scans;
  - the scan CSV export, which has a new CISA KEV column.
- **POA&M items:** items created from scans list the KEV entries and CISA's required action. Refreshing an existing item pulls its scheduled completion in to the KEV due date when that is earlier, for example after a newer catalog is loaded.
- **Where it shows:**
  - the Scans tab, with a KEV count, the number past due, and those used in ransomware;
  - the ConMon report, where past due is "act now" and open is "watch";
  - the portfolio, as flags and two CSV columns.

## Cloud provider inheritance (customer responsibility matrix)

For systems hosted on a FedRAMP or DoD authorized cloud service, **Implement → Cloud provider inheritance** imports the provider's customer responsibility matrix (CRM) as .xlsx or .csv.
- **Layouts read:**
  - the FedRAMP CRM worksheet ("Control ID", "Can Be Inherited from CSP", "Specific Inheritance and Customer Agency/CSP Responsibilities");
  - the FedRAMP CIS worksheet (Inherited, Shared, Service Provider and Provided or Configured by Customer columns);
  - any matrix with a Control ID column and a responsibility column such as Inherited, Shared or Customer.
- **Control IDs:** forms like "AC-02 (01)" or "AC-2 b." are recognized. Rows for parts of a control are combined: if some parts are inherited and others are the customer's, the control is shared.
- **Preview first:**

  | Matrix says | Becomes |
  |---|---|
  | Inherited | Common, from the provider; a still-Planned control is marked Implemented, by the provider |
  | Shared | Hybrid |
  | Customer | System-Specific |

  - The customer responsibility and any provider statement are kept on each control. The control page and the SSP show them.
- **Left alone:**
  - controls not selected for the system;
  - controls inherited from an internal common control provider;
  - controls the provider marks not applicable, which are listed for review.
- **Providers:** each is recorded with its authorization (for example "FedRAMP High P-ATO; DoD IL5 PA") and the CRM's file name and SHA-256. A control can also be linked to an external provider by hand on its page.

**Internal providers:** when a system inherits controls from a common control provider in RAMP, and that provider is decommissioned, not authorized, or past its authorization's end, the inheriting system's next actions say so, with the number of controls that rest on it.


### FedRAMP Marketplace status of cloud providers

Each provider can carry its FedRAMP package ID (as on marketplace.fedramp.gov). An administrator loads the Marketplace's `data.json` from FedRAMP's [marketplace-fedramp-gov-data](https://github.com/FedRAMP/marketplace-fedramp-gov-data) repository under **Settings → FedRAMP Marketplace data**: imported as a file (air-gapped), downloaded on request, or daily (connected mode, raw.githubusercontent.com allowed). FedRAMP labels it its legacy certification data. The provider table then shows, from the loaded copy and its date:
- **Authorized:** FedRAMP Authorized, with the impact level, authorization date and type.
- **Below impact:** authorized below the system's FIPS 199 impact (LI-SaaS and 20x Low count as Low, 20x Moderate as Moderate); a red registration check.
- **Not authorized:** listed as FedRAMP Ready, In Process or Agency In Process; an amber check.
- **Not found:** the ID isn't in the loaded copy; an amber check to verify the ID, not a finding about the offering.

The edit form suggests IDs from the loaded data. The fields read are `id`, `csp`, `cso`, `status`, `impact_level`, `auth_type`, `auth_date`, `annual_assessment`, `independent_assessor` and `service_model` of `data.Products`, and `meta.last_change`. The tests use a hand-written file in that shape, not Marketplace data.

## OSCAL SSP import

On a system's **Implement** step, an OSCAL system security plan in JSON (OSCAL 1.0 or 1.1, from another tool or another RAMP instance) can be imported after a preview.
- **What is read:** each implemented requirement's implementation status (as the 1.1 object or the 1.0 property), narrative (including statement-level text), responsible role, control origination and parameter values.
- **Several components:** when a control is described in parts, the least-implemented part decides its status.
- **Fill or replace:** empty local fields are filled, or local values replaced if you choose that. Parameter values are merged.
- **Controls not selected here:** they can be selected as part of the import. Controls tailored out or inherited from a tracked provider are left alone.
- **System fields:** empty system fields (acronym, description, boundary, and C/I/A when uncategorized) can be filled too.
- **Information types:** a system with none yet gets the SSP's information types that carry an SP 800-60 Vol. 2 Rev. 1 code (OSCAL categorization system `https://doi.org/10.6028/NIST.SP.800-60v2r1`). It takes their selected levels and any adjustment justification. Types without a code are listed as skipped.
- **Information types in the export:** only SP 800-60 types carry that code; custom and organization-defined types don't. A level changed from the provisional one carries the system's rationale as OSCAL's `adjustment-justification`.
- **Placeholders:** text such as "Implementation not yet documented." is ignored, so importing this app's own export changes nothing.
- XML and YAML SSPs need converting to JSON first.

## Spreadsheet imports

The SCTM, inventory, PPSM, cryptographic inventory, media sanitization, maintenance, IA product, security directive, account roster and assessment procedure map imports accept CSV, TSV or Excel workbooks (`.xlsx`).
- Title rows above the table are skipped.
- In a workbook, the first sheet with the expected column headings is used.
- Excel date cells (stored as serial day numbers) are read as dates; a value that is not a real date is refused rather than stored.
- The apostrophe the app's CSV exports put before values a spreadsheet would run as formulas (=, +, -, @) is removed on import, so an export re-imports unchanged.
- Older `.xls` files need to be saved as `.xlsx`.

## Name

RAMP was first called RMF Tracker. Identifiers that other files and tools depend on keep the old name, so nothing written by an earlier version stops working:

- the backup, audit log, authorization package and 800-171 SSP format names (`rmf-tracker-backup/1`, `rmf-tracker-audit-log`, `rmf-tracker-authorization-package/1`, `rmf-tracker/ssp-800-171/1`);
- the syslog app name `rmf-tracker` and the CEF vendor and product `RMF Tracker`, which SIEM rules match on;
- the seed for the OSCAL UUIDs the app derives, so exported documents keep the same UUIDs;
- the package name and the `dist/rmf-tracker` folder.

## Known limits

- SQLite suits a single server with many concurrent users. Moving to PostgreSQL would need a data-layer port.
- No SAML or LDAP directory sync; single sign-on is OpenID Connect only. Roles from IdP groups are applied at sign-in, not by a background directory sync. OCSP is used at sign-in only as a fallback when no current CRL is loaded, in connected mode, without a nonce (DoD responders commonly serve pre-produced responses); revocation otherwise uses CRLs.
- Information types come from SP 800-60 Vol. 2 Rev. 1 (2008): its 165 types with provisional levels, bundled in `data/sp800-60` with the source's SHA-256. The Categorize step groups them by SP 800-60 area and shows each chosen type's special factors, the publication's guidance on when to raise or lower a level. SP 800-60 Rev. 2 is still a draft without provisional levels. Information Sharing (C.3.5.9) and the D.26 modes of delivery have no levels and aren't listed. Earlier versions of RAMP shipped a hand-entered list whose codes didn't match SP 800-60; on upgrade those entries are retired. Systems that chose one keep it, flagged on the Categorize step, and it is no longer offered.
- OSCAL SSP, POA&M and assessment results exports are validated in the tests against NIST's OSCAL 1.1.2 JSON schemas, and were checked by hand against the metaschema's constraints (docs/GRC-SYNC-DESIGN.md, section 12). They haven't been run through NIST's oscal-cli, which also enforces those constraints.
- Personnel security records are copied in by hand or from a spreadsheet. The app doesn't connect to DISS or any other system of record, so a record is only as current as its "verified on" date.
- The certificate inventory checks expiry dates, key size and algorithm, and issuer type, and an uploaded certificate's chain and revocation against the trust store and loaded CRLs, again whenever those change, and with OCSP in connected mode at upload and on a manual recheck. It doesn't discover certificates on the network: entries come from uploads, imports or manual entry.
- Facility approvals are recorded, not verified: the app checks the approved level, review date and linked approval document against the system, but can't confirm them with the approving authority.
- Scan import reads `.nessus` v2 files and Tenable.sc or Nessus CSV exports. CSV exports carry less detail: credentialed scanning is known only if informational results (plugin 19506) or local checks are included, and dates without a time are read in the server's time zone. IAVM compliance dates apply only when an administrator has loaded the notice list. Scan time text without a timestamp is read as server-local time.

## Accessibility (Section 508)

RAMP targets the Revised Section 508 Standards (WCAG 2.0 Level AA). See the self-assessed Accessibility Conformance Report in [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md), in VPAT 2.5 Rev 508 format.
- **Built in:**
  - a skip link and landmarks on every page;
  - labels on every form field, and contextual names on repeated "Edit" and "Delete" actions;
  - header cells on every data table;
  - visible keyboard focus;
  - 4.5:1 text contrast in both light and dark themes;
  - errors announced in an alert region;
  - a warned, extendable session timeout.
- **Testing:** the automated checks are in `scripts/a11y-audit.js`. Screen reader testing and a full 200% zoom pass are still to do; both are listed in the report.

## Contributing and security

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests and the rules for changes, and follow the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), never in a public issue. Never post classified information, CUI or real system data in issues or pull requests.

## License

Copyright 2026 The RAMP contributors. Licensed under the [Apache License, Version 2.0](LICENSE). Bundled NIST, DISA and DoD reference data are U.S. Government works; see [NOTICE](NOTICE).
