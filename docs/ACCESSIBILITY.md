# RAMP Accessibility Conformance Report

Section 508 edition, based on VPAT® 2.5 Rev 508 (Information Technology Industry Council).

| | |
|---|---|
| **Name of product** | RAMP |
| **Version** | 0.1.0 (main branch, November 2026) |
| **Report date** | 2026-12-01 |
| **Product description** | Web application for managing NIST SP 800-37 Risk Management Framework packages: systems, controls, POA&M, assessments, authorizations and continuous monitoring. Used in a current desktop web browser. |
| **Contact** | Open an issue in the project repository. |
| **Standard** | Revised Section 508 Standards (36 CFR 1194), which incorporate WCAG 2.0 Level A and AA. |

## Evaluation methods

This is a **self-assessment by the project maintainers**. It has not been independently audited. Agencies should test with their own tools and assistive technology before relying on it.

- **Automated checks** (`scripts/a11y-audit.js`) run in the browser on 155 pages, found by following every link from the dashboard as an administrator (one page per kind, and each filtered or editing view of it), covering every page an administrator can reach, including each tab of a system, detail pages and the printable reports, in both light and dark themes. The checks cover:
  - page language and titles;
  - accessible names for form fields, buttons and links, and link and button purpose;
  - image alternatives and duplicate IDs;
  - heading structure, landmarks and bypass blocks;
  - table header cells, positive tabindex, and the presence of focus styles;
  - text contrast computed against the actual background, including transparency.

  After the fixes in this release, both themes report no failures. The latest full pass also found the controls list on an assessment with more than one control in scope marked up as a table without header cells; it is a layout table, now marked as one.
- **200% zoom check** on the same 155 pages, every page an administrator can reach plus detail pages and the printable reports, with every disclosure opened:
  - each page is laid out 640 CSS pixels wide, as a 1280-pixel window is at 200% browser zoom;
  - the check flags any text that is clipped, and any content pushed past the right edge outside a scrolling region.

  The first pass found tables clipped inside cards on 16 pages, and wide tables widening the whole page on the user, settings and printable report pages. Cards and report tables now scroll sideways on their own, and print in full. A later pass found the two-column detail layout widened by long host names on the security tool asset page; its columns now shrink to fit. The pass then reported nothing.
- **Pages added since** were put through the automated checks in both themes and the 200% zoom check, with no failures. They are the cryptographic inventory, the media sanitization log, the organization values for SP 800-53 and SP 800-171 Rev 3 parameters, contracts with subcontractors, and the CMMC readiness checklist. The latest full pass also covers the pages added later: software packages, security directives, IA products, the maintenance log and its personnel list, the cATO indicators, and the printable SAP, RAR, contingency plan summary, security impact analysis, interconnection agreement summary and security categorization. The personnel security page, the PKI certificates page, the facilities page and the Prepare tab's personnel card were checked the same way in both themes, with their edit forms open: form labels, table headers, contrast, and layout 640 pixels wide. The one failure, the certificates table running past the page edge at 640 pixels, was fixed by letting the table scroll within its own region. The later pages were checked the same way in both themes at full width and 640 pixels, with no failures: the cross-system PKI certificates and Facilities pages, My work with its certificate and facility sections, the personnel security list with its filter, the certificate form with its owner field, the facility list with its copy form, and the security metrics page with its new groups. All 188 distinct pages were also rendered in the browser with no uncaught errors, hydration mismatches or React warnings.
- **Accreditation pages** (2026-12-01) were put through the same automated checks, run in same-origin frames of a signed-in session, in both themes at full width and 640 pixels: Accreditation (all systems) with and without its program filter, My work with its accreditation section, a system's Accreditation tab, and each program's workflow (FedRAMP, GovRAMP, TX-RAMP, ICD 503, JSIG) with its record and attestation forms. None failed, and none ran past the page edge. A control run on the same page with an unlabelled field added reported it, confirming the checks ran in the frames.
- **Reported posture pages** (2026-12-01) were put through the same automated checks in same-origin frames of a signed-in session, in both themes at full width, with a received report, an expected organization and a target loaded: Reported posture with its expected-reports and targets cards, a received report with its history, the printable briefing, the dashboard with its reported-posture card, and Security metrics with targets imported from the organization above. The one failure, a "Remove" button for the imported targets that did not say what it removed, was fixed by naming the organization; the same fix was applied to the ServiceNow pull buttons. The checks then reported nothing. These pages have not yet had the 200% zoom or 640 pixel check.
- **Manual keyboard checks** were done on a sample of pages. Tab order follows the visual order, every control shows a 2 px focus outline, and the "Skip to main content" link is the first tab stop and moves focus to the main region.
- **Not yet done:**
  - testing with screen readers (JAWS, NVDA, VoiceOver);
  - testing with speech input and screen magnifiers;
  - text-only zoom, where a browser enlarges text but not the layout.

  Ratings below that depend on these say so.

Terms: **Supports**, **Partially Supports**, **Does Not Support**, **Not Applicable**, as defined by the VPAT.

## Table 1: WCAG 2.0 Level A

| Criteria | Conformance | Remarks |
|---|---|---|
| 1.1.1 Non-text Content | Supports | The app has no informative images. Icons used in text (for example the lock symbol) sit next to a text label. The risk heat maps show the count as text in each cell and have an accessible table label. |
| 1.2.1 Audio-only and Video-only (Prerecorded) | Not Applicable | No audio or video. |
| 1.2.2 Captions (Prerecorded) | Not Applicable | No audio or video. |
| 1.2.3 Audio Description or Media Alternative (Prerecorded) | Not Applicable | No audio or video. |
| 1.3.1 Info and Relationships | Supports | Native headings, lists, tables with header cells (each with `scope`: `col` in header rows, `row` where a cell heads a body row), labels for every form field, `main` and `nav` landmarks. Key-value and event tables have header rows that are visually hidden but available to assistive technology. Not yet confirmed with a screen reader. |
| 1.3.2 Meaningful Sequence | Supports | Reading order follows the DOM, which matches the visual order. |
| 1.3.3 Sensory Characteristics | Supports | Instructions refer to labels and headings, not shape, colour, size or position alone. |
| 1.4.1 Use of Color | Supports | Status chips and concerns always carry text, for example "Overdue", "Act now" or "Met". Inactive rows are shown with muted text and also labelled (for example "withdrawn" or "Closed"). |
| 1.4.2 Audio Control | Not Applicable | No audio. |
| 2.1.1 Keyboard | Supports | All controls are native links, buttons, form fields and `details`/`summary` elements, which are keyboard operable. The session-lock warning dialog puts focus on "Stay signed in". |
| 2.1.2 No Keyboard Trap | Supports | No custom focus handling that could trap focus. |
| 2.2.1 Timing Adjustable | Supports | The idle session lock (AC-11) warns two minutes ahead with a "Stay signed in" button, and any activity extends the session. The absolute session limit is a security requirement set by the administrator (an essential exception) and is also warned two minutes ahead. |
| 2.2.2 Pause, Stop, Hide | Not Applicable | No moving, blinking or auto-updating content, apart from the session countdown inside the warning dialog. |
| 2.3.1 Three Flashes or Below Threshold | Supports | Nothing flashes. |
| 2.4.1 Bypass Blocks | Supports | A "Skip to main content" link is the first tab stop on every signed-in page. Pages use `main` and `nav` landmarks and headings. |
| 2.4.2 Page Titled | Supports | Each page title names the page and, inside a system, the system: for example "POA&M #24 · DMA · RAMP". A system's name appears only to users who can see that system. |
| 2.4.3 Focus Order | Supports | Focus order follows the visual order. Checked on a sample of pages. |
| 2.4.4 Link Purpose (In Context) | Supports | Repeated actions such as "Edit", "Delete" and "Remove" have accessible names that include the item, for example "Delete checklist Windows Server 2019 STIG for web01". |
| 3.1.1 Language of Page | Supports | `lang="en"`. |
| 3.2.1 On Focus | Supports | Focus never triggers a change of context. |
| 3.2.2 On Input | Supports | Changing a field never submits a form or changes context. Every form has an explicit submit button. |
| 3.3.1 Error Identification | Supports | Errors are described in text in an alert region at the top of the page, naming the field or item, for example "Enter the test date." Required fields use the HTML `required` attribute. |
| 3.3.2 Labels or Instructions | Supports | Every field has a visible label or, in compact table rows, an accessible label naming the row. |
| 4.1.1 Parsing | Supports | Generated by React. The automated check found no duplicate IDs. |
| 4.1.2 Name, Role, Value | Supports | Native elements throughout. Every form control has an accessible name from a label or `aria-label`; an automated test in `tests/conventions.test.ts` checks this and the table header scopes on every build. The session warning uses `role="alertdialog"` with a labelled title and description. Not yet confirmed with a screen reader. |

## Table 2: WCAG 2.0 Level AA

| Criteria | Conformance | Remarks |
|---|---|---|
| 1.2.4 Captions (Live) | Not Applicable | No media. |
| 1.2.5 Audio Description (Prerecorded) | Not Applicable | No media. |
| 1.4.3 Contrast (Minimum) | Supports | Measured on every page in light and dark themes: all text is at least 4.5:1, or 3:1 for large text. Inactive rows used to be dimmed with transparency, which failed. They now use the muted text colour (at least 5.2:1 in light and 6.6:1 in dark). |
| 1.4.4 Resize Text | Supports | Every page was checked at 200% browser zoom with nothing clipped. Layout uses relative sizes and wraps, and wide tables scroll horizontally within their own region. Text-only zoom has not been tested. |
| 1.4.5 Images of Text | Supports | No images of text. |
| 2.4.5 Multiple Ways | Supports | Sidebar navigation, system tabs, the dashboard, the portfolio report and links from related items (for example POA&M ↔ risk ↔ incident). |
| 2.4.6 Headings and Labels | Supports | Headings name each section, and labels describe each field. |
| 2.4.7 Focus Visible | Supports | 2 px outline in the primary colour on links, buttons and form fields (`:focus`/`:focus-visible`). Checked with keyboard navigation. |
| 3.1.2 Language of Parts | Supports | All content is English. |
| 3.2.3 Consistent Navigation | Supports | The same sidebar and system tabs on every page, in the same order. |
| 3.2.4 Consistent Identification | Supports | The same functions use the same names and controls throughout. |
| 3.3.3 Error Suggestion | Supports | Error messages say how to fix the problem, for example "An acceptance can last at most 365 days; renew it when it expires." |
| 3.3.4 Error Prevention (Legal, Financial, Data) | Supports | Actions with formal effect (authorization decisions, risk acceptance, closure validation, account review) need explicit submission, often a second person (separation of duties), and are recorded in the audit log. Permanent deletions require an explicit button. |

## Chapter 3: Functional Performance Criteria

| Criteria | Conformance | Remarks |
|---|---|---|
| 302.1 Without Vision | Partially Supports | Structure, labels and names support screen readers, but screen reader testing has not been done yet. |
| 302.2 With Limited Vision | Partially Supports | Meets contrast in both themes, follows the operating system's dark mode, and every page works at 200% browser zoom. Not yet tested with screen magnifiers. |
| 302.3 Without Perception of Color | Supports | Colour is never the only cue. |
| 302.4 Without Hearing | Not Applicable | No audio. |
| 302.5 With Limited Hearing | Not Applicable | No audio. |
| 302.6 Without Speech | Supports | No speech input is required. |
| 302.7 With Limited Manipulation | Supports | Fully keyboard operable; no timed or fine-motor gestures. |
| 302.8 With Limited Reach and Strength | Supports | Fully keyboard operable. |
| 302.9 With Limited Language, Cognitive, and Learning Abilities | Partially Supports | Plain-language messages and consistent layout. The subject matter (RMF and NIST SP 800-53) is necessarily technical. |

## Chapter 4: Hardware

Not Applicable: RAMP is software.

## Chapter 5: Software

| Criteria | Conformance | Remarks |
|---|---|---|
| 501.1 Scope: Incorporation of WCAG 2.0 AA | See Tables 1 and 2 | RAMP is a web application evaluated under WCAG 2.0 (Section 508 E205.4 and E207.2). |
| 502 Interoperability with Assistive Technology | Supports | Uses standard HTML controls and ARIA only where needed, so platform accessibility services are used. Not yet confirmed with assistive technology. |
| 503 Applications | Supports | Respects the user's colour scheme and browser text settings. |
| 504 Authoring Tools | Not Applicable | Not an authoring tool for web content. Exported documents (CSV, OSCAL JSON, eMASS workbooks, printable HTML reports) are data or plain structured HTML. |

## Chapter 6: Support Documentation and Services

| Criteria | Conformance | Remarks |
|---|---|---|
| 602.2 Accessibility and Compatibility Features | Supports | This report and the README describe the accessibility features. |
| 602.3 Electronic Support Documentation | Supports | The documentation is Markdown in the repository, readable as plain text or rendered HTML. |
| 603 Support Services | Supports | Accessibility problems can be reported as issues in the project repository. |

## Known limitations and planned work

1. Screen reader testing with JAWS and NVDA on Windows and VoiceOver on macOS.
2. Screen magnifier and text-only zoom testing.
3. Printable reports (SSP, SAR, POA&M) and their print layout have not been tested with assistive technology.

## Keeping these results current

The automated checks behind this report are in `scripts/a11y-audit.js`. Re-run them on every page in both themes before a release. Fix any failure, or record it above as a known limitation, and update this report's date.
