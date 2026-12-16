# GRC tool sync: design

Status: **decided 2026-11-30**; building in the order of section 6. Covers Archer, ServiceNow Integrated Risk Management (IRM) and Telos Xacta, the three "Governance and authorization" products still planned in [INTEGRATIONS.md](INTEGRATIONS.md).

## 1. Why these differ from the other connectors

Every other connector brings **security tool output** (vulnerabilities, configuration checks, alerts, accounts) into RAMP's findings layer (`integ_findings` / `integ_obs`). Those records are evidence; RAMP decides what they mean.

A GRC tool holds **the same kind of records RAMP owns**: system controls and their implementation status, assessments and their results, POA&M items and milestones, risks and issues. Syncing them means two systems can both claim to be right about the same control or the same POA&M. So the design is mostly about **who owns which record, and what happens on a conflict**, not about API calls.

## 2. What the vendors publicly document (checked 2026-11-30)

| Product | Public API documentation | Data model | OSCAL |
|---|---|---|---|
| ServiceNow IRM | The generic **Table API** is public: `GET /api/now/table/{table}` with `sysparm_query`, `sysparm_fields`, `sysparm_limit` / `sysparm_offset`, `Link` and `X-Total-Count` headers, basic authentication shown; "the calling user must have sufficient roles to access the data in the table". | The IRM and Continuous Authorization and Monitoring (CAM) **table names and state values could not be confirmed** from public pages. Customers also customize them. | Not found in public docs. |
| Archer | Help and community sites require a sign-in; nothing could be verified. | Archer applications are configured per customer. | Not found. |
| Telos Xacta | No public REST API documentation. Telos says Xacta Xchange uses "JSON-based data exchange" and ingests "OSCAL, Microsoft Word, spreadsheets, JSON, and more". | Not public. | Telos describes OSCAL **ingest** (via Xchange). OSCAL export not stated. |

**Consequence:** RAMP can't hard-code any of these three schemas without inventing them, which the integration rules forbid. The design therefore uses:
- **OSCAL** where the tool speaks it;
- the **ServiceNow Table API**, which is documented, with the table and fields chosen by the administrator;
- **mapped exports** (CSV or JSON) with admin-defined columns everywhere else.

That covers all three products with only verified interfaces. Product-specific presets can be added later once a customer supplies their schema.

## 3. What RAMP has today to build on

- **OSCAL export:** SSP, POA&M and assessment results (`src/lib/oscal.ts`), with stable UUIDs (`uuidFor`) so repeated exports keep identifiers.
- **OSCAL import:** SSP only (`oscal-import-core.ts`), as a plan with **fill** (only empty fields) or **overwrite**, previewed before applying.
- **eMASS:** pushes POA&Ms and test results (`emass-api-core.ts`: planned create or update per item, batch results logged), and imports the system profile, controls and POA&Ms as a reviewed plan (`emass-import-core.ts`). The eMASS POA&M ID is kept on the local item.
- **Approval flow:** POA&M closures already need an approver (`poam_closures`).
- **Mapped file import:** for security findings (`mapped_file`). The column-mapping UI and parsing can be reused.

## 4. Proposed design

### 4.1 Record types and default direction

| RAMP record | Default direction | Notes |
|---|---|---|
| System controls: implementation status, statement, responsible role, parameters | **Import into RAMP, reviewed** | The GRC tool is usually where the control narrative is written in an enterprise. |
| Assessment results (per control or objective) | **Import into RAMP, reviewed** | Becomes an assessment in RAMP with the GRC tool named as the source. |
| POA&M items and milestones | **Either direction, one owner per system** (see 4.2) | The most contested record type. |
| Risks / issues (ServiceNow issues, Archer findings) | **Import as POA&M drafts**, never auto-created | An analyst promotes a draft to a POA&M item, as with tool findings today. |
| RAMP's tool-derived findings | **Export** (OSCAL assessment results or POA&M) | So the GRC tool sees continuous-monitoring results. |

### 4.2 Ownership and conflicts

- **System of record, per system and per record type.** For example, "POA&Ms for System X are owned by ServiceNow".
  - Records owned elsewhere are read-only in RAMP. They show their source and last sync, and a change in RAMP is refused with the reason.
  - Records owned by RAMP are pushed out and never pulled back over.
- **External IDs are kept on each record** (like `emass_poam_id`), so re-syncs update rather than duplicate. Matching on first sync uses the external ID, then the control ID plus title for POA&Ms, and asks when that isn't unique.
- **Every import is a plan first.** A preview shows creates, updates and conflicts, and nothing changes until someone with the system's ISSO (or admin) role applies it. "Fill" and "overwrite" work as in OSCAL SSP import.
- **Closures still need approval.** An imported POA&M status of Completed or Closed becomes a pending closure in RAMP's existing approval flow, unless the system of record for POA&Ms is the GRC tool.
- **Every applied change is audited**, with the source, the run and the before and after values.

### 4.3 Transports

1. **OSCAL files (all three, Xacta especially).**
   - Add **OSCAL POA&M import** and **OSCAL assessment results import**, next to the existing SSP import, using the same plan and preview.
   - Export already exists. The work is making re-import of RAMP's own exports idempotent, using the stable UUIDs.
2. **ServiceNow Table API connector (live).**
   - The administrator names the table for each record type and maps its columns to RAMP fields (control ID, status, narrative, due date and so on). RAMP doesn't assume IRM or CAM table names.
   - Read: `GET /api/now/table/{table}` with `sysparm_fields` and `sysparm_offset` paging.
   - Write, only for record types RAMP owns: `POST` / `PATCH` on the same documented endpoint.
   - Writing is a separate, explicit setting, off by default. It's the first connector that writes, so it needs its own decision (see 5).
3. **Mapped GRC export (Archer, Xacta, ServiceNow without API access).**
   - A file connector that takes a CSV or JSON export and an admin-defined column mapping for controls, assessment results or POA&Ms. It produces the same reviewed plan.
   - It reuses the `mapped_file` mapping UI.

### 4.4 Out of scope

- Re-implementing a GRC tool's workflow (approvals, attestations) inside RAMP.
- Real-time two-way sync. Syncs are scheduled or on demand, and always planned before they change anything.
- Product-specific presets for Archer or Xacta schemas until a customer provides their configuration. Presets would be clearly labeled as taken from that customer's export.

## 5. Decisions (made 2026-11-30)

- **First:** OSCAL (POA&M and assessment results import), which also covers Xacta.
- **POA&M owner:** chosen per system.
- **Writes to GRC tools:** no. Connectors stay read-only, and RAMP exports OSCAL for the GRC tool to import. Section 4.3 item 2 is therefore read-only, and its write option is dropped. (2026-12-16: this still holds for GRC records. Opening ITSM tickets, incidents and change requests that point back to RAMP records, which RAMP keeps owning, was asked for separately and is in [COLLABORATION.md](COLLABORATION.md).)
- **Who applies an import plan:** the system's ISSO or a RAMP admin.

The questions as asked:


1. **Which GRC tool(s) matter first?** ServiceNow (live API possible), Xacta (OSCAL), Archer (mapped export).
2. **Default owner of POA&Ms:** RAMP, the GRC tool, or chosen per system. The design assumes per system.
3. **May RAMP write to a GRC tool?** Today every connector is read-only by rule. Pushing POA&Ms or results to ServiceNow would be the first exception, like the existing eMASS push. If no, RAMP exports OSCAL and the GRC tool imports it.
4. **Who approves an import plan?** The system's ISSO, an admin, or either.

## 6. Suggested order of work

1. **Done (2026-11-30):** OSCAL POA&M import and OSCAL assessment results import, with plan and preview. These are useful on their own and cover Xacta. See section 7.
2. **Done for POA&Ms (2026-11-30):** ownership flag and external IDs, with read-only display for records owned elsewhere. See section 8. Controls and assessments keep RAMP as owner for now; assessments already carry external IDs.
3. **Done (2026-11-30):** the mapped GRC export import, which covers Archer and anything else with an export. See section 9.
4. **Done (2026-11-30):** the ServiceNow Table API pull, read-only (decision 3 was no). See section 10.

## 7. Built: OSCAL POA&M and assessment results import

The **POA&M** and **Assess** pages each have an import card, shown to the system's ISSO and to admins.
- Upload an OSCAL JSON file and name its source (for example Xacta or ServiceNow). RAMP reads it and shows the plan; nothing is saved until **Import**. The upload is kept for a day.
- Applying writes one audit entry with the file's name, SHA-256, source and counts.

**POA&M** (`plan-of-action-and-milestones`, `src/lib/oscal-results-import-core.ts`):
- **Fields read:**
  - Each `poam-items` entry, with its related risk: title, description, `control-id` and `severity` props, `status`, `deadline`, and the first remediation's description and milestone tasks.
  - Status is mapped from OSCAL's risk-status values (NIST metaschema): open and investigating are Open; remediating and deviation-requested are Ongoing; deviation-approved is Risk Accepted; closed is Completed.
- **Matching:**
  - Items keep the other tool's UUID (`poam_items.ext_id`, `ext_source`). A later file updates them with "fill" (empty fields only) or "overwrite", and never adds a duplicate.
  - Items RAMP exported itself are recognized by their UUID and POAM-ID and left alone.
- **Statuses:**
  - A reported closure goes through closure validation when this system requires it for that severity (by default High and Very High). Otherwise it applies directly.
  - Risk acceptance is never imported: it is decided in RAMP.
  - New items the file reports as closed are left out unless you ask to import them as closed records.

**Assessment results** (`assessment-results`):
- Each result becomes one assessment, In Progress, with the kind you choose. It records one result per finding:
  - `objective-id` targets keep the objective (`ac-2_obj.a-1`), and `<control>_obj` or a statement is the whole control;
  - satisfied is Satisfied, not-satisfied is Other Than Satisfied, and the not-applicable reason is Not Applicable;
  - related observations become the evidence.
- **Scope:** findings for controls not selected for the system are listed and left out.
- **Re-imports:**
  - A re-import updates an assessment that is still open; a Complete one is skipped, with the reason shown.
  - RAMP's own exports are recognized and left alone.
- **Control status:** changes only when someone marks the assessment Complete, as for any assessment.

All four steps are built (sections 7 to 10).

## 8. Built: POA&M ownership per system

The POA&M page has a **POA&M owner** card once a system has imported POA&M items.
- **Who chooses:** the system's ISSO or an admin.
- **Choices:** RAMP (the default), or a tool this system has imported from, named exactly as the import's source.
- **Audit:** the change is recorded with the before and after owner.

When a tool owns the POA&M:
- **Read-only items:** items imported from that tool are read-only in RAMP (`src/lib/poam-owner.ts`).
  - Editing an item or its milestones is refused, with the reason, on the server and in the page.
  - Requesting or validating a closure is refused too.
  - Evidence, the person assigned and the discussion can still be added.
- **Items made in RAMP:** these stay editable. The list labels each imported item "Owned by <tool>" or "Imported".
- **The owner's imports are the record:** its values replace RAMP's (fill and overwrite don't apply), and its statuses apply as reported, closures and risk acceptances included. A closure request still pending here for an item the owner closes is withdrawn, noting it was superseded.
- **Switching back to RAMP** makes the items editable again, and later imports from the tool follow RAMP's rules (section 7).

## 9. Built: GRC tool exports through a column mapping

The same import cards (POA&M and Assess pages, ISSO or admin) take a tool's **CSV, TSV, Excel or JSON export**, for Archer or anything else (`src/lib/grc-mapped-core.ts`).
- **Upload:** upload it and name the tool. RAMP lists the file's columns.
- **Map once:** choose the column for each field.
  - **POA&M:** record ID, which is required so a later export updates the same item; weakness, which is required; description, control, severity, status, scheduled date, remediation plan and remarks.
  - **Assessment results:** control and result, both required; objective, assessment, finding and evidence.
  - Common header names are guessed as a starting point.
  - **Value lists:** translate the tool's words, for example `New=Open; In Progress=Ongoing; Closed=Completed` or `Pass=Satisfied; Fail=Other Than Satisfied; N/A=Not Applicable`.
- **Saved for next time:** the mapping is saved for the system and tool (`grc_mappings`, schema v100), so the next export from the same tool goes straight to the plan. Saving checks that the required columns are chosen and present, and that every value maps to one of RAMP's.
- **Same records as OSCAL:** the rows become the same records the OSCAL import plans, so the preview, fill or overwrite, POA&M ownership, closure validation, risk acceptance rule and audit all work as in section 7.
- **Grouping:** assessment rows are grouped into one assessment per value of the assessment column, or one per file. Its ID is the tool and that value, so the same assessment exported again updates.
- **Reported, not guessed:** rows without an ID or title, repeated IDs, unreadable controls or dates (ISO, M/D/YYYY or an Excel day number are read), and values outside the lists are reported in the preview.

## 10. Built: ServiceNow Table API pull (read-only)

Each import card has a **Pull from ServiceNow** section (ISSO or admin; `src/lib/grc-pull.ts`).
- **Settings (one per system, source and kind, `grc_pulls`, schema v101, searched for spillage):** the instance URL, user name, the name of the environment variable holding the password (never the password), the table, optional fields, and an optional encoded query that selects this system's records.
  - RAMP doesn't assume IRM or CAM table names, because ServiceNow's public documentation doesn't give them and instances change them.
  - The instance host must be on the outbound allow list.
- **Pull now:**
  - Reads `GET /api/now/table/<table>` with `sysparm_query`, `sysparm_fields`, `sysparm_display_value=true` (so states and references come back as their labels), `sysparm_exclude_reference_link=true`, and `sysparm_limit` 1,000 with `sysparm_offset` paging. It stops at `X-Total-Count` or 50,000 records.
  - A refused first request is not retried, and nothing is written to ServiceNow.
  - The pull is audited with the instance, table, count and a hash of what was read.
- **After the pull:** the rows land exactly as an uploaded export does (section 9). Map the columns once, then preview and apply, with POA&M ownership and closure validation as in sections 7 and 8.
- **Access:** give the user only roles that can read the chosen table; ServiceNow applies them to every request.

## 11. Built: control implementations from GRC exports and ServiceNow

The **Implement** page has a third import card for control implementations, next to the OSCAL SSP and SCTM imports. It takes a GRC tool's CSV, Excel or JSON export (Archer control standards, for example) or a ServiceNow Table API pull.
- **Map once per system and tool:** control (required), implementation status, statement, responsible role and designation. Value lists translate the tool's words into RAMP's six implementation statuses and three designations.
- **Same plan as OSCAL SSP import:** fill or overwrite, controls the tool has that aren't selected here offered separately, and unknown controls listed. One row per control; a repeated control keeps the first row.
- **Who and audit:** the ISSO or an admin applies it, and the audit entry reads "Imported GRC control implementations" with the source.
- **Not yet:** controls and assessments have no per-system owner the way POA&Ms do (section 8); RAMP stays their owner and imports are reviewed plans.

## 12. RAMP's OSCAL exports checked against NIST's constraints

GRC tools import RAMP's OSCAL exports, so those were checked against NIST's OSCAL 1.1.2 metaschema (usnistgov/OSCAL at v1.1.2: the SSP, POA&M, assessment-results, assessment-common, implementation-common and metadata modules). Three problems were fixed:

- **SSP users:** every user `role-id` must name a role defined in metadata (`index-metadata-role-id`). A system with no role assignments used to get a placeholder user with role `so`, which no role defined. The placeholder now names no role.
- **Empty POA&M or results:** a POA&M needs at least one `poam-item`, and assessment results at least one `result`. The download now answers that there is nothing to export (HTTP 409 with the reason) instead of writing an invalid file. The authorization package leaves the file out and says why in its notes.
- **Assessment scope:** a control selection needs `include-all` or at least one `include-control`. An assessment with no listed scope (all selected controls, in RAMP) now exports `include-all` instead of an empty list.

Also confirmed against the metaschema:
- an `inherited` entry needs only a UUID and a description;
- a finding's status reason accepts other values (`not-applicable` is used);
- observations need methods and a collected time, which RAMP always writes.

A test exports a POA&M from one system and imports it into another: severity, status, due date, plan and milestone carry over. Imported back into the first system, the file is recognized as its own export.

**Validated against NIST's JSON schemas (added 2026-11-30, with approval):**
- **Test:** `tests/integration/oscal-schema.test.ts` validates the SSP, POA&M and assessment results exports of a populated system and of an empty one, using Ajv against NIST's published OSCAL 1.1.2 JSON schemas.
- **Schemas:** `tests/fixtures/oscal-1.1.2`, downloaded unchanged from the official release, with their sizes and SHA-256 in SOURCE.md. Ajv and ajv-formats are dev dependencies only.
- **Problems the schemas found beyond the metaschema reading:**
  - empty `roles` and `responsible-parties` lists in metadata (now left out when empty);
  - empty `observations` and `findings` for an assessment with no results yet (now left out);
  - an SSP with no selected controls (OSCAL requires an implemented requirement). It now gets the same "nothing to export yet" answer as an empty POA&M, and the package leaves it out with a note.

## 13. Imports tried on NIST's own example documents

RAMP's parsers were run on NIST's official OSCAL examples (usnistgov/oscal-content, `examples/poam`, `examples/ar`, `examples/ssp`; read, not stored).

- **Assessment results and SSP:** both parsed cleanly. The finding, its control (AC-6(1)), the evidence and the full narrative come through.
- **POA&M:** the example showed two gaps, both now handled:
  - **Dangling reference:** one item points at a risk the file doesn't contain. It is now reported in the preview instead of passing silently, with status, severity and due date taken only from what is there.
  - **Likelihood and impact:** risks are rated with NIST "characterization facets" (likelihood, impact, and also risk and severity). RAMP now reads them into the item's likelihood and impact, and uses a severity facet (or, failing that, the risk facet) as the severity.
    - A rating counts only when it is one of RAMP's five levels, ignoring case. Anything else is reported, not guessed.
    - Where a risk is rated twice, the "adjusted" (residual) rating wins over the initial one.
  - **Export:** RAMP's own POA&M export now writes likelihood and impact the same way, so they round-trip. That is checked against NIST's schema and by a round-trip test.
