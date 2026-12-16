# Collaboration tools: Jira, ServiceNow, Teams and SharePoint

RAMP can hand work to the tools a program office already uses:

| Tool | What RAMP does | Government cloud |
| --- | --- | --- |
| **Atlassian Jira** (Cloud and Data Center) | Opens an issue for a POA&M item and reads its status back. | Jira Data Center on your own network; Jira Cloud sites in Atlassian Government Cloud (FedRAMP Moderate) use the same Cloud REST API. |
| **ServiceNow ITSM and Change** | Opens an incident or change request for a POA&M item, opens a change request for a RAMP change request (CM-3), and reads back state and approval. | Any instance URL, including FedRAMP-authorized and on-premises instances. |
| **Microsoft Teams** | Posts a notice to a channel when a review or sign-off is waiting, a review is decided, an authorization decision is recorded, a POA&M closure needs validation, or a change is requested. | Commercial and GCC (Workflows webhooks), GCC High (incoming webhooks). **Not DoD**: see below. |
| **SharePoint or OneDrive** | Imports evidence files from a library folder as artifacts, and stores copies of artifacts there. | Commercial and GCC (`graph.microsoft.com`), GCC High (`graph.microsoft.us`), DoD (`dod-graph.microsoft.us`). |

These connections were **built from each vendor's published API documentation and tested against recorded replies in the documented shapes. They have not been run against a live Jira, ServiceNow, Teams or SharePoint.** Test each connection on the setup page before you turn it on for everyone, and report anything that differs.

## Rules every connection follows

- **Off until an administrator turns it on.** Connections are set up under **Administration → Collaboration tools**, and only administrators can change them.
- **Connected mode and the allow list.** Nothing runs in air-gapped mode. Requests use HTTPS only, follow no redirects, and reach only hosts on **Settings & data → Allowed outbound hosts**. The setup page names any host that is missing.
- **Secrets stay in the environment.** A connection stores the *name* of a server environment variable matching `RMF_INTEG_[A-Z0-9_]+`, never a token, password or webhook URL. A Teams webhook URL carries its own signature, so it is a secret too.
- **Little leaves by default.** Tickets and notices carry the record's title and tracking fields (system, control, severity, status, due date, a link back). Descriptions and remediation plans go only when the connection is set to "Also descriptions and plans".
- **Spillage screen.** Outgoing text, and any file copied out, is checked against the spillage indicators under the handling boundary. A match stops the send before anything leaves RAMP.
- **The classification banner** frames each Teams notice, above and below.
- **Closure stays in RAMP.** A ticket marked done shows on the POA&M item, but the item closes only through RAMP's own closure and validation flow.
- **Audited.** Setting changes, tests, every ticket opened, every status refresh, every notice that failed, and every file imported or copied are written to the audit log.
- **Who can push.** The system's editors and assessors (SO, ISSM, ISSO, CCP, PO, SCA) and administrators can open tickets, refresh status and move files for that system.

The links RAMP keeps (ticket keys, URLs, last status) are covered by the spillage search, under "Tickets and files linked in collaboration tools". Only RAMP's copy is redacted; follow your procedure in the other tool too.

## Jira

| Field | Value |
| --- | --- |
| Deployment | Jira Data Center or Server, or Jira Cloud |
| Base URL | `https://jira.example.mil` (with the context path, such as `/jira`, if your Data Center has one) |
| Account email | Cloud only: the account the API token belongs to |
| Token environment variable | Data Center 8.14 and later: a personal access token (sent as `Bearer`). Cloud: an API token (sent with the email as basic authentication) |
| Project key, issue type, labels | Where issues go. The issue type defaults to Task |
| Due date | Optional. Sets `duedate` from the scheduled completion. The project's create screen must include Due date, or Jira refuses the issue |

Calls: `GET /rest/api/2/myself` and `GET /rest/api/2/project/{key}` (test), `POST /rest/api/2/issue` (create, sent once, never retried, so an issue is never opened twice), `GET /rest/api/2/issue/{key}?fields=status,resolution,resolutiondate` (refresh). The status category (To Do, In Progress, Done) gives the state; a Done issue resolved as Won't Do, Duplicate, Declined or Canceled shows as canceled.

The account needs Browse Projects and Create Issues in the project.

## ServiceNow

| Field | Value |
| --- | --- |
| Instance URL | `https://<instance>.service-now.com`, or your FedRAMP or on-premises host, without a path |
| Sign-in | Basic (integration user and a password variable) or an OAuth access token variable (`Bearer`). RAMP doesn't run the OAuth flow; supply a token your instance issued |
| POA&M items become | Incidents or change requests |
| Assignment group, category | Optional; display names (sent with `sysparm_input_display_value=true`) |
| Change requests | Optional: also open change requests for RAMP change requests and read back their approval |

Calls: `POST /api/now/table/{incident|change_request}` (create, sent once), `GET /api/now/table/{table}/{sys_id}?sysparm_display_value=all` (refresh). Each record carries `correlation_id` `RAMP-POAM-{id}` or `RAMP-CHANGE-{id}` and `correlation_display` `RAMP`, so it can be found from the ServiceNow side. Severity sets incident urgency and impact (Very High and High: 1, Moderate: 2, Low and Very Low: 3).

State is read with the **base system's** values: incident 1 New, 2 In Progress, 3 On Hold, 6 Resolved, 7 Closed, 8 Canceled; change request -5 New through 0 Review, 3 Closed, 4 Canceled; approval not requested, requested, approved or rejected. If your instance changed these, the label still shows as ServiceNow sends it, but the state chip may be wrong.

The integration user needs the `itil` role (or your instance's equivalent) to create incidents and change requests. RAMP's existing ServiceNow IRM **pull** (GRC-SYNC-DESIGN.md, section 10) is separate and stays read-only.

### Change approval (CM-3)

With change requests on, a RAMP change request's page offers "Open a ServiceNow change request". After a refresh it shows the ServiceNow approval (requested, approved or rejected) beside RAMP's own change board decision, so a reviewer can see the two agree.

## Microsoft Teams

| Cloud | How to get a URL |
| --- | --- |
| Commercial, GCC | In the channel, create a Workflows flow from the "Post to a channel when a webhook request is received" template and copy its URL. |
| GCC High | Add an Incoming Webhook to the channel. Microsoft's Teams cloud overview says GCC High supports incoming webhooks only. |
| DoD | **Not supported.** Microsoft lists neither Workflows nor incoming webhooks for DoD tenants (bots only). Use RAMP's email notices instead. |

Put the URL in an environment variable (for example `RMF_INTEG_TEAMS_ISSO`), name it in the connection, choose the events, and add the URL's host to the allow list. "Send a test message" posts once.

Each notice is an Adaptive Card (version 1.4) with the banner, a title, a few facts (the system, who acted, the stage) and a link back to RAMP. Microsoft notes that Workflows may not draw buttons, so the link is also in the text. Notices are sent in the background: a failure is recorded on the connection and in the audit log, and the action that raised it still completes.

Acting on an approval from inside Teams (buttons that approve) would need a registered bot and a public callback, which a disconnected or enclave deployment usually can't offer. The link opens the review in RAMP, where separation of duties and the audit trail apply.

## SharePoint and OneDrive

Register an application in Entra ID with the Microsoft Graph application permission **Sites.Selected**, and grant it access to the one site (read for import; write if copies will be stored). Then set:

| Field | Value |
| --- | --- |
| Cloud | Commercial or GCC, GCC High, or DoD |
| Token scope | GCC High and DoD only. Microsoft's pages don't state the Graph scope for these clouds, so RAMP doesn't guess; enter the one your tenant uses (for example `https://graph.microsoft.us/.default`) |
| Tenant ID, client ID, client secret variable | From the app registration |
| Site URL | `https://<tenant>.sharepoint.com/sites/<site>` or `.sharepoint.us`; a OneDrive URL ending in `/personal/<user>` also works |
| Library, folder | The document library (default Documents) and a folder in it, such as `RAMP/Evidence`. RAMP never reads or writes outside that folder |
| Store copies | Optional: lets editors copy an artifact into a sub-folder per system |

Allow the sign-in host (`login.microsoftonline.com` or `login.microsoftonline.us`), the Graph host, and the SharePoint host (downloads come from pre-authenticated addresses on the site's own host).

Calls: `POST {sign-in}/{tenant}/oauth2/v2.0/token` (client credentials), `GET /v1.0/sites/{host}:/{path}`, `GET /v1.0/sites/{id}/drives`, `GET /v1.0/drives/{id}/root:/{folder}:/children`, `GET /v1.0/drives/{id}/items/{item}` and its `@microsoft.graph.downloadUrl` (import), `PUT /v1.0/drives/{id}/root:/{folder}/{name}:/content?@microsoft.graph.conflictBehavior=fail` (copy; never overwrites).

On a system's **Artifacts** page, editors pick a connection, browse its folder and import a file. The file passes the same marking and spillage screen as an upload, is limited to 50 MB, and records where it came from. On an artifact's Manage panel, "Store a copy in …" uploads it.

## Not built

- Confluence, Slack, Azure DevOps, GitLab, GitHub Issues, Smartsheet, Monday.com, Box and Google Workspace.
- Teams in DoD tenants (needs a bot), and approving from inside Teams.
- Two-way sync. RAMP reads ticket status when someone presses Refresh; it never changes a POA&M item or change request because a ticket changed.
- SharePoint uploads over 50 MB (Graph upload sessions).
