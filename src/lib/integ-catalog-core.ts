// Integration catalog: every product the layer is meant to cover, how it connects, and the honest status of each path.
// Status meanings:
//   verified  - implemented and verified with sanitized representative data (tests and the browser)
//   awaiting  - implemented against the vendor's documented API or a standard, not yet verified against a live product; needs credentials or real output
//   file      - supported through a generic file import, an analyst entry or an evidence reference (no product-specific connector)
//   planned   - not implemented; the note says the intended method and what is needed
// Pure data.

export type PathStatus = "verified" | "awaiting" | "file" | "planned";
export type Path = { method: string; status: PathStatus; impl?: string; note?: string };
export type Product = { key: string; name: string; category: string; paths: Path[]; family?: string; note?: string };

export const STATUS_LABEL: Record<PathStatus, string> = {
  verified: "Implemented and verified", awaiting: "Implemented, awaiting credentials", file: "Supported through file import", planned: "Planned",
};
const ORDER: Record<PathStatus, number> = { verified: 0, awaiting: 1, file: 2, planned: 3 };
export const bestStatus = (p: Product): PathStatus => p.paths.reduce<PathStatus>((b, x) => (ORDER[x.status] < ORDER[b] ? x.status : b), "planned");

const P = (method: string, note: string): Path => ({ method, status: "planned", note });
const ANALYST: Path = { method: "Analyst entry and evidence reference", status: "file", impl: "analyst", note: "Record extracted findings by hand with a reference to the stored artifact; entries from narrative reports are marked for review." };
const SARIF = (note = "Import the tool's SARIF 2.1.0 output; confirm your version and license can produce it."): Path => ({ method: "SARIF file", status: "file", impl: "sarif", note });
const API = (what: string) => P("Vendor REST API", `Needs the vendor's API documentation for your version (to be verified before building), a read-only account, and sanitized sample responses${what ? `; ${what}` : ""}.`);
const SIEM = "Usually reaches the layer through the SIEM; direct connector planned.";
const DOCS = "Built from the vendor's API documentation; not yet run against a live instance.";
/** SIEM products with a connector built from their documentation. */
/** Microsoft Graph security alerts: one connector, filed under the Defender product each alert names. */
const GRAPH_ALERTS: Path = { method: "Microsoft Graph security alerts", status: "awaiting", impl: "graph_alerts_api", note: "Built from Microsoft Learn: GET /security/alerts_v2 (v1.0) with SecurityAlert.Read.All, available in commercial, GCC High and DoD. One connector for Defender XDR; each alert is filed under the product its serviceSource names. The changed-since filter uses lastUpdateDateTime ge, standard OData (Microsoft lists the property as filterable; its examples show only eq). Not yet run against a live tenant." };
const GRAPH_ALERTS_FILE: Path = { method: "Saved alerts_v2 response (JSON)", status: "file", impl: "graph_alerts_json", note: "The same response saved to a file." };

const SIEM_PATHS: Record<string, Path[]> = {
  elastic: [{ method: "Detection alerts API", status: "awaiting", impl: "elastic_api", note: `POST /api/detection_engine/signals/search with a Kibana API key (Alerts read). Elastic documents no paging cursor for this call, so the connector reads time windows from the latest alert seen. ${DOCS}` },
    { method: "Saved alerts search response (JSON)", status: "file", impl: "elastic_json", note: "The same response saved to a file, for an enclave without a connection to Kibana." }],
  splunk_es: [{ method: "Search export API (your search, mapped columns)", status: "awaiting", impl: "splunk_search_api", note: `POST /services/search/v2/jobs/export (Splunk REST API Reference) with CSV output, a time window from the last sync, and token or basic sign-in. You write the search (for example over notable events, or Enterprise Security 8 findings) and map its columns, so no Enterprise Security field names are assumed: Splunk's pages for those could not be read here. Searches using commands that write or send data are refused. ${DOCS}` },
    { method: "Exported search results (CSV or JSON)", status: "file", impl: "mapped_file", note: "Results exported from a search, read through the mapped CSV/JSON connector." }],
  crowdstrike: [{ method: "Alerts API", status: "awaiting", impl: "crowdstrike_api", note: `OAuth2 client credentials, GET /alerts/queries/alerts/v2 and POST /alerts/entities/alerts/v2, with an API client scoped Alerts: Read; commercial and GovCloud hosts. Built from CrowdStrike's public SDK (FalconPy) source and samples, because the API reference needs a login; device details are read only when an alert carries them. ${DOCS}` },
    { method: "Saved alerts entities response (JSON)", status: "file", impl: "crowdstrike_json", note: "The same response saved to a file." }],
  sentinel: [{ method: "Incidents API (Azure Resource Manager)", status: "awaiting", impl: "sentinel_api", note: `Incidents - List, api-version 2025-09-01, with an Entra application holding Microsoft Sentinel Reader. Commercial and Azure Government; the Government token scope is entered by you because Microsoft's pages don't state it. Incidents are recorded as alerts (a Sentinel incident groups alerts; it is not a confirmed incident). ${DOCS}` },
    { method: "Saved Incidents - List response (JSON)", status: "file", impl: "sentinel_json", note: "The same response saved to a file." }],
  intune: [{ method: "Managed devices (Microsoft Graph)", status: "awaiting", impl: "intune_api", note: "Built from Microsoft Learn: GET /deviceManagement/managedDevices (v1.0) with DeviceManagementManagedDevices.Read.All, the complianceState values, Graph paging and the national clouds (commercial, GCC High at graph.microsoft.us, DoD at dod-graph.microsoft.us; Microsoft lists this API as available in both). Devices go to the asset inventory; noncompliant and in-grace-period devices are open configuration findings, compliant ones closed. The government token scope is entered by you. Not yet run against a live tenant." },
    { method: "Saved managedDevices response (JSON)", status: "file", impl: "intune_json", note: "The same response saved to a file." }],
  qradar: [{ method: "Offenses API", status: "awaiting", impl: "qradar_api", note: "Built from IBM's QRadar REST API 29.0 reference (GET /siem/offenses, source and local destination addresses, offense types, closing reasons) and IBM's REST API overview (SEC token header, Range paging, filter syntax). Offenses changed since the last sync, with addresses and type names looked up; OPEN is open, CLOSED closed, HIDDEN unknown. No Version header is sent, so QRadar answers with its latest API version. Not yet run against a live QRadar." },
    { method: "Saved offenses response (JSON)", status: "file", impl: "qradar_json", note: "The GET /api/siem/offenses response saved to a file. It carries addresses only as QRadar IDs, so these alerts aren't tied to an asset." },
    { method: "Offenses export (CSV, mapped columns)", status: "file", impl: "mapped_file", note: "A console export read through the mapped CSV/JSON connector: you map the columns." }],
};

export const CATALOG: Product[] = [
  // DoD vulnerability and compliance
  { key: "acas", name: "ACAS (Tenable Security Center and Nessus)", category: "DoD vulnerability and compliance", family: "acas", paths: [
    { method: "Nessus files (.nessus, .zip)", status: "verified", impl: "nessus_file" },
    { method: "This app's Scans tab", status: "verified", impl: "acas_app", note: "Brings scans already imported per system into the unified view." },
  ], note: "ACAS components are one source family: the same plugin on the same host and port from a Nessus file and from Tenable.sc is one observation." },
  { key: "tenable_sc", name: "Tenable Security Center (Tenable.sc)", category: "DoD vulnerability and compliance", family: "acas", paths: [
    { method: "REST API (analysis, vulndetails)", status: "awaiting", impl: "tenable_sc_api", note: "Built from the Tenable.sc API documentation (API keys, 5.13 or later). Not yet run against a live Tenable.sc. To confirm on first use: that firstSeen and lastSeen are epoch seconds (the samples suggest so), and that the cumulative source type suits your repositories." },
    { method: "Vulnerability CSV export", status: "verified", impl: "tenable_sc_csv" },
    { method: "Saved analysis API response (JSON)", status: "verified", impl: "tenable_sc_json" },
  ] },
  { key: "nessus", name: "Nessus scanners and agents", category: "DoD vulnerability and compliance", family: "acas", paths: [{ method: "Nessus files (.nessus, .zip)", status: "verified", impl: "nessus_file", note: "Agent results come through the same .nessus export." }] },
  { key: "tenable_vm", name: "Tenable Vulnerability Management (cloud)", category: "DoD vulnerability and compliance", family: "acas", paths: [
    { method: "Vulnerability export API", status: "awaiting", impl: "tenable_vm_api", note: "Built from Tenable's developer documentation: X-ApiKeys, POST /vulns/export with last_found / last_fixed filters, status polling and chunk download; the Basic [16] role (or the export privilege) with Can View on the assets. Plugins match Tenable.sc and Nessus findings on the same host. Tenable documents only cloud.tenable.com; enter another host if yours differs. Not yet run against a live container." },
    { method: "Export chunks (JSON)", status: "file", impl: "tenable_vm_json", note: "Chunks downloaded from the export API, saved to files." },
  ] },
  { key: "tenable_nnm", name: "Tenable Network Monitor (Nessus Network Monitor)", category: "DoD vulnerability and compliance", family: "acas", paths: [{ method: "Through Tenable.sc repositories", status: "awaiting", impl: "tenable_sc_api", note: "Its results are pulled with the Tenable.sc connector when stored in Tenable.sc." }, P("Direct API", "Planned.")] },
  { key: "emass", name: "eMASS", category: "DoD vulnerability and compliance", paths: [{ method: "Existing eMASS integration", status: "verified", note: "Uses the app's eMASS REST API push and eMASS import workbooks (the system's eMASS tab and Reports & export)." }] },
  { key: "stig_viewer", name: "DISA STIG Viewer", category: "DoD vulnerability and compliance", paths: [
    { method: "Checklists (.ckl, .cklb, .zip)", status: "verified", impl: "stig_checklist" },
    { method: "This app's STIGs tab", status: "verified", impl: "stig_app" },
  ] },
  { key: "scc", name: "SCAP Compliance Checker (SCC)", category: "DoD vulnerability and compliance", paths: [{ method: "XCCDF results file", status: "verified", impl: "xccdf", note: "Rules match STIG checklist findings by rule (SV-number), so a checklist and an SCC scan of the same host share one configuration finding per rule." }] },
  { key: "evaluate_stig", name: "Evaluate-STIG", category: "DoD vulnerability and compliance", paths: [{ method: "CKL / CKLB output", status: "verified", impl: "stig_checklist" }, { method: "XCCDF results", status: "verified", impl: "xccdf" }] },
  // Endpoint protection and visibility
  { key: "ess_hbss", name: "ESS / HBSS", category: "Endpoint protection and visibility", family: "ess", paths: [API("ePO-managed products share one source family so the same event is counted once")] },
  { key: "trellix_epo", name: "Trellix / McAfee ePO", category: "Endpoint protection and visibility", family: "ess", paths: [API("part of the ESS/HBSS family")] },
  { key: "defender_endpoint", name: "Microsoft Defender for Endpoint", category: "Endpoint protection and visibility", paths: [
    { method: "REST API (alerts, machines, machine vulnerabilities)", status: "awaiting", impl: "defender_api", note: "Built from Microsoft Learn: client-credentials token, /api/alerts, /api/machines and /api/vulnerabilities/machinesVulnerabilities with $top/$skip, commercial, GCC, GCC High and DoD hosts. Microsoft documents only Alert.ReadWrite.All (not a read-only alert permission) for applications; the connector only ever reads. The US Government token scope is not documented and must be entered." },
    { method: "Saved API responses (JSON)", status: "verified", impl: "defender_json" },
  ] },
  ...([["crowdstrike", "CrowdStrike Falcon"], ["sentinelone", "SentinelOne"], ["tanium", "Tanium"], ["bigfix", "HCL BigFix"], ["forescout", "Forescout"], ["mecm", "Microsoft Configuration Manager"], ["intune", "Microsoft Intune"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Endpoint protection and visibility", paths: SIEM_PATHS[key] ?? [API("")] })),
  // Security monitoring and automation
  { key: "splunk_es", name: "Splunk Enterprise Security", category: "Security monitoring and automation", paths: SIEM_PATHS.splunk_es },
  { key: "defender_xdr", name: "Microsoft Defender XDR (Defender for Identity, Cloud Apps and other services)", category: "Security monitoring and automation", paths: [GRAPH_ALERTS, GRAPH_ALERTS_FILE] },
  ...([["sentinel", "Microsoft Sentinel"], ["elastic", "Elastic Security"], ["qradar", "IBM QRadar"], ["splunk_soar", "Splunk SOAR"], ["xsoar", "Cortex XSOAR"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Security monitoring and automation", paths: SIEM_PATHS[key] ?? [API("read-only; response actions stay disabled")] })),
  // Network security
  ...([["palo_alto", "Palo Alto Networks"], ["cisco_firepower", "Cisco Secure Firewall / Firepower"], ["fortinet", "Fortinet"], ["checkpoint", "Check Point"], ["cisco_ise", "Cisco ISE"], ["clearpass", "Aruba ClearPass"], ["zscaler", "Zscaler"], ["netskope", "Netskope"], ["prisma_access", "Prisma Access"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Network security", paths: [
      { method: "CEF / LEEF log file", status: "file" as const, impl: "cef_leef", note: "Where the product is configured to send CEF or LEEF (check its documentation for your version): export the log from your syslog server or SIEM and import it. Read with the standard CEF and LEEF keys; not verified with this product's own logs." },
      { method: "Syslog receiver (CEF / LEEF)", status: "awaiting" as const, impl: "syslog_spool", note: "The product sends CEF or LEEF over syslog to this server's receiver (off until the server administrator sets RMF_SYSLOG_IN_UDP_PORT or RMF_SYSLOG_IN_TCP_PORT), and a Syslog receiver spool connector imports what arrived. Verified with test lines sent on the local machine, not with this product's own output. Plain syslog: put a TLS relay in front on a network." },
      P("Vendor API", SIEM)] })),
  // Identity and privileged access
  ...([["active_directory", "Active Directory"], ["entra_id", "Microsoft Entra ID"], ["okta", "Okta"], ["ping", "Ping Identity"], ["cyberark", "CyberArk"], ["beyondtrust", "BeyondTrust"], ["delinea", "Delinea"], ["sailpoint", "SailPoint"], ["saviynt", "Saviynt"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Identity and privileged access", paths: key === "entra_id" ? [{ method: "Accounts and sign-in activity (Microsoft Graph)", status: "awaiting" as const, impl: "entra_users_api", note: "Built from Microsoft Learn: GET /users (v1.0) with User.Read.All, and signInActivity with AuditLog.Read.All and Entra ID P1 or P2; commercial, GCC High and DoD. Accounts go to the identity inventory; enabled accounts with no sign-in in the chosen number of days (default 90) are flagged for account review. The check and its threshold are RAMP's. Not yet run against a live tenant." },
      { method: "Saved users response (JSON)", status: "file" as const, impl: "entra_users_json", note: "A saved GET /users response; the inactivity check runs when it includes signInActivity." },
      { ...GRAPH_ALERTS, note: `Entra ID Protection alerts (serviceSource azureAdIdentityProtection). ${GRAPH_ALERTS.note}` }] : key === "active_directory" ? [{ method: "Accounts (CSV export with LDAP attribute columns)", status: "file" as const, impl: "ad_users_csv", note: "Export with Get-ADUser and -Properties userAccountControl,lastLogonTimestamp,whenCreated,userPrincipalName (Microsoft documents that non-default properties are requested by their LDAP names), then Export-Csv. Columns read: sAMAccountName, userPrincipalName, userAccountControl (ACCOUNTDISABLE 0x2, DONT_EXPIRE_PASSWD 0x10000), lastLogonTimestamp (FILETIME), whenCreated, distinguishedName. Accounts go to the identity inventory; enabled accounts with no logon in the chosen days are flagged (RAMP's check). lastLogonTimestamp can lag the true last logon. Works on an air-gapped network." }, API("LDAP or Microsoft Graph access to on-premises directories")]
     : key === "sailpoint" ? [{ method: "Identity Security Cloud accounts (v3 API)", status: "awaiting" as const, impl: "sailpoint_accounts_api", note: "Built from SailPoint's published OpenAPI specification (sailpoint-oss/api-specs, v3): a client credentials token from /oauth/token (personal access token), GET /v3/accounts with limit 250, offset and X-Total-Count, and the account fields uncorrelated, disabled, locked, isMachine, systemAccount and identityState. Accounts on each source go to the identity inventory; enabled orphaned accounts and enabled accounts of inactive identities are open findings (RAMP's account review). Not yet run against a live tenant." },
      { method: "Saved accounts response (JSON)", status: "file" as const, impl: "sailpoint_accounts_json", note: "A saved GET /v3/accounts response." }, API("Certification campaigns and access history")]
     : key === "ping" ? [{ method: "PingOne accounts (Platform API, worker application)", status: "awaiting" as const, impl: "ping_users_api", note: "Built from Ping Identity's developer documentation: a worker application's client credentials token from auth.pingone.{region}/{envID}/as/token, GET /v1/environments/{envID}/users (limit 200, _embedded.users, count), the regional domains, and the user fields enabled, createdAt, lastSignOn.at and account.status. Ping's pages don't name the next-page link: a HAL _links.next.href is followed when present, and a shortfall against the reported count is warned about. Accounts go to the identity inventory; enabled accounts with no sign-on in the chosen days are flagged (RAMP's check). Not yet run against a live environment." },
      { method: "Saved users list response (JSON)", status: "file" as const, impl: "ping_users_json", note: "A saved GET /v1/environments/{envID}/users response." }, API("PingFederate and PingOne audit activities")]
    : key === "okta" ? [{ method: "Accounts (Management API, API token)", status: "awaiting" as const, impl: "okta_users_api", note: "Built from Okta's developer documentation: GET /api/v1/users with an SSWS API token, Link-header paging, the user statuses and lastLogin. Accounts go to the identity inventory; accounts in use with no login in the chosen number of days (default 90) are flagged for account review (RAMP's check). OAuth 2.0 (okta.users.read, private-key JWT) isn't built yet. Not yet run against a live org." },
      { method: "Saved users response (JSON)", status: "file" as const, impl: "okta_users_json", note: "A saved GET /api/v1/users response." }, API("System Log and OAuth 2.0 access")]
    : [API("identity records exist in the model (from Defender alerts today)")] })),
  // Email and data protection
  ...([["defender_o365", "Microsoft Defender for Office 365"], ["proofpoint", "Proofpoint"], ["mimecast", "Mimecast"], ["purview", "Microsoft Purview"], ["forcepoint_dlp", "Forcepoint DLP"], ["trellix_dlp", "Trellix DLP"], ["symantec_dlp", "Symantec DLP"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Email and data protection", paths: key === "defender_o365" || key === "purview" ? [GRAPH_ALERTS, GRAPH_ALERTS_FILE, API("")]
      : key === "proofpoint" ? [{ method: "TAP SIEM API (service principal)", status: "awaiting" as const, impl: "proofpoint_tap_api", note: "Built from Proofpoint's SIEM API documentation: HTTP Basic with a TAP service principal, /v2/siem/issues or /v2/siem/all in JSON, one-hour ISO 8601 intervals (Proofpoint's maximum) within its 7 days, every threat status, and the message and click event fields. Each threat on an event is an alert on its recipient; Proofpoint gives no severity, so RAMP reads it from the classification and whether the threat reached the user. Not yet run against a live account." },
        { method: "Saved SIEM API response (JSON)", status: "file" as const, impl: "proofpoint_tap_json", note: "A saved /v2/siem response in JSON format." }, API("Email security and Protection Server APIs")]
      : [API("")] })),
  // Cloud security
  ...([["defender_cloud", "Microsoft Defender for Cloud"], ["prisma_cloud", "Prisma Cloud"], ["wiz", "Wiz"], ["aws_guardduty", "AWS GuardDuty"], ["aws_security_hub", "AWS Security Hub"], ["aws_inspector", "Amazon Inspector"], ["aws_config", "AWS Config"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Cloud security", paths: [
      ...(key === "prisma_cloud" ? [{ method: "Alerts (CSPM API)", status: "awaiting" as const, impl: "prisma_api", note: "Built from pan.dev: POST /login with an access key (JWT in x-redlock-auth, extended after eight minutes), GET /v2/alert with a relative window, detailed=true and nextPageToken; commercial and government stacks (api.gov.prismacloud.io). Configuration policies are configuration findings, network and audit event policies alerts; SP 800-53 controls in a policy's compliance mappings are kept. Not yet run against a live tenant." },
        { method: "Saved GET /v2/alert response (JSON)", status: "file" as const, impl: "prisma_json", note: "The same response saved to a file." }] : []),
      ...(key === "defender_cloud" ? [{ method: "Recommendations (security assessments, Resource Manager)", status: "awaiting" as const, impl: "mdc_api", note: "Built from Microsoft Learn: Assessments - List and Assessments Metadata - List By Subscription, api-version 2020-01-01. Unhealthy resources are open configuration findings, healthy ones closed; title, severity and remediation from the recommendation. Microsoft's REST pages name no role and no Azure Government host for this call; the Government token scope is entered by you. Not yet run against a live subscription." },
        { method: "Saved Assessments - List response (JSON)", status: "file" as const, impl: "mdc_json", note: "Without the metadata list, these carry no severity." }, GRAPH_ALERTS, GRAPH_ALERTS_FILE] : []),
      ...(["aws_security_hub", "aws_guardduty", "aws_inspector", "aws_config"].includes(key) ? [{ method: key === "aws_security_hub" ? "ASFF findings export" : "ASFF findings through Security Hub", status: "file" as const, impl: "asff",
        note: `Export with Security Hub GetFindings (for example aws securityhub get-findings > findings.json) and import. Findings are split by the product that raised them; SP 800-53 Rev. 5 controls named in the related requirements are kept. ${"Built from the format's public documentation and verified with a sanitized hand-written file, not with this product's own output."}` }] : []),
      API("cloud resource IDs are already a stable asset identifier in the model")] })),
  // Additional vulnerability management
  { key: "qualys", name: "Qualys", category: "Additional vulnerability management", paths: [
    { method: "Host List Detection API (VM / VMDR)", status: "awaiting", impl: "qualys_api", note: "Built from the Qualys API (VM and PA) User Guide 10.41.1: HTTP Basic with the required X-Requested-With header, Host List Detection with every status (by default Qualys leaves Fixed out), detection_updated_since, truncation and the WARNING next-batch URL, and the KnowledgeBase for titles, CVEs, CVSS and solutions; commercial and US government platforms. Not yet run against a live subscription." },
    { method: "Host List Detection output (XML)", status: "file", impl: "qualys_xml", note: "Saved API output; without the KnowledgeBase, detections are titled by QID." },
  ] },
  { key: "rapid7", name: "Rapid7 InsightVM / Nexpose", category: "Additional vulnerability management", paths: [
    { method: "Security Console API v3", status: "awaiting", impl: "rapid7_api", note: "Built from Rapid7's published OpenAPI specification for the Security Console API v3: HTTP Basic (with the optional two-factor Token header), page and size paging (at most 500), assets, each asset's vulnerability findings and results, and the vulnerability details. Assets read completely count as re-checked, so a finding no longer reported becomes not detected (pending verification), never closed. Not yet run against a live console." },
  ] },
  // Governance and authorization
  ...([["archer", "Archer"], ["servicenow_irm", "ServiceNow Integrated Risk Management"], ["xacta", "Telos Xacta"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Governance and authorization", paths: [API("this app already exports OSCAL SSP, POA&M and assessment results, which may be the simpler exchange")] })),
  // Application and software security
  { key: "mapped_any", name: "Any tool's CSV or JSON export", category: "Generic formats", paths: [{ method: "Mapped CSV/JSON file", status: "verified", impl: "mapped_file", note: "No vendor format is assumed: an administrator maps the export's columns on the connector. Verified with synthetic CSV, JSON and JSON-lines exports. Mapped imports never mark findings not detected, since an export says nothing about what was re-checked." }] },
  { key: "sarif_any", name: "Any SARIF 2.1.0 producer", category: "Application and software security", paths: [{ method: "SARIF file", status: "verified", impl: "sarif", note: "Verified with synthetic SARIF shaped like a container scanner (security-severity) and a code scanner (CWE tags). Severity uses security-severity when present; otherwise the result level, marked medium confidence." }] },
  { key: "github_ghas", name: "GitHub Advanced Security (code scanning, Dependabot, secret scanning)", category: "Application and software security", paths: [
    { method: "Organization alerts API", status: "awaiting", impl: "github_api", note: "Built from GitHub's REST documentation: the organization code scanning, Dependabot and secret scanning alert lists, sorted by update, with Link-header paging. Each alert is a finding on its repository. Secret scanning is read with hide_secret=true and secret values are never stored. GitHub Enterprise Server: enter your API URL. Not yet run against a live organization." },
    { method: "Saved alert list (JSON)", status: "file", impl: "github_json", note: "A saved response of one of the three lists; the kind is recognized from its fields." },
  ] },
  { key: "trivy", name: "Trivy", category: "Application and software security", paths: [SARIF("Run with --format sarif.")] },
  { key: "snyk", name: "Snyk", category: "Application and software security", paths: [SARIF("Run the CLI with --sarif.")] },
  { key: "checkmarx", name: "Checkmarx", category: "Application and software security", paths: [SARIF()] },
  { key: "fortify", name: "Fortify", category: "Application and software security", paths: [SARIF("If your Fortify version cannot export SARIF, a converter is needed; native FPR import is planned.")] },
  { key: "veracode", name: "Veracode", category: "Application and software security", paths: [SARIF("Pipeline scan results converted to SARIF.")] },
  { key: "anchore", name: "Anchore (Grype)", category: "Application and software security", paths: [SARIF("Grype: -o sarif.")] },
  { key: "jfrog_xray", name: "JFrog Xray", category: "Application and software security", paths: [SARIF()] },
  { key: "owasp_zap", name: "OWASP ZAP", category: "Application and software security", paths: [{ method: "Traditional JSON report", status: "file", impl: "zap_json", note: "Alerts per site with affected URLs, risk 0 to 3 as informational to high, CWE IDs; alerts marked false positive are skipped. Built from the format's public documentation and verified with a sanitized hand-written file, not with this product's own output." }, SARIF("Or a SARIF report.")] },
  { key: "black_duck", name: "Black Duck", category: "Application and software security", paths: [SARIF()] },
  { key: "sonarqube", name: "SonarQube", category: "Application and software security", paths: [P("Web API (issues and security hotspots)", "Planned. Confirmed from SonarSource's documentation: a User token in the Authorization: Bearer header carries the user's permissions, and the Web API reference is published inside each SonarQube Server instance (Help, then Web API). The issues and hotspots parameters and fields aren't in SonarSource's public pages, so they need your instance's reference (or a sanitized response) to build from.")] },
  { key: "burp", name: "Burp Suite", category: "Application and software security", paths: [P("Report import", "Planned: Burp's XML issue export. PortSwigger's documentation names only some of its elements (serialNumber, type, name, path, location, and request and response with a base64 attribute) and says the file carries its own DTD; it does not document the root, the issue element, host or the severity and confidence values in the XML. Needs a sanitized export from your Burp version to build from."), ANALYST] },
  // Network analysis and investigation
  { key: "suricata", name: "Suricata", category: "Network analysis and investigation", paths: [{ method: "EVE JSON", status: "verified", impl: "suricata_eve", note: "Alerts are grouped per signature, source and destination within a file, with counts." }] },
  { key: "security_onion", name: "Security Onion", category: "Network analysis and investigation", paths: [{ method: "Suricata EVE JSON export", status: "file", impl: "suricata_eve" }, P("Direct API", "Planned.")] },
  { key: "malcolm", name: "Malcolm", category: "Network analysis and investigation", paths: [{ method: "Suricata EVE JSON export", status: "file", impl: "suricata_eve" }, P("Direct API", "Planned.")] },
  { key: "zeek", name: "Zeek", category: "Network analysis and investigation", paths: [{ method: "notice.log (JSON or tab-separated)", status: "file", impl: "zeek_notice", note: "Notices become alerts, grouped by notice type, source and destination. Zeek gives notices no severity, so it stays unknown. Built from the format's public documentation and verified with a sanitized hand-written file, not with this product's own output." }, ANALYST] },
  { key: "snort", name: "Snort", category: "Network analysis and investigation", paths: [{ method: "alert_json output (Snort 3)", status: "file", impl: "snort_json", note: "Built from Snort 3's alert logging documentation (docs.snort.org): the documented field names, read only where present. The default fields carry no rule message or priority, so add msg, class and priority to alert_json's fields. Snort's timestamp has no year; the import's year is assumed. Not verified with Snort's own output." }, ANALYST] },
  ...([["wireshark", "Wireshark"], ["tcpdump", "tcpdump"], ["networkminer", "NetworkMiner"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Network analysis and investigation", paths: [{ ...ANALYST, note: "Packet captures stay in controlled storage and are recorded as evidence references; findings drawn from them are analyst entries." }] })),
  ...([["sysmon", "Sysmon"], ["sysinternals", "Sysinternals"], ["velociraptor", "Velociraptor"], ["osquery", "osquery"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Network analysis and investigation", paths: [ANALYST, P("Direct collection", SIEM)] })),
  // Forensics and malware analysis
  ...([["encase", "EnCase"], ["ftk", "FTK"], ["autopsy", "Autopsy"], ["xways", "X-Ways"], ["axiom", "Magnet AXIOM"], ["volatility", "Volatility"], ["memprocfs", "MemProcFS"], ["ghidra", "Ghidra"], ["ida", "IDA Pro"], ["x64dbg", "x64dbg"], ["windbg", "WinDbg"], ["yara", "YARA"], ["capa", "capa"], ["cyberchef", "CyberChef"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Forensics and malware analysis", paths: [{ ...ANALYST, note: "Disk images, memory dumps and other large artifacts are not loaded into the database: record a reference (location, hash, size, marking) and the findings extracted from them." }] })),
  // Authorized assessment outputs
  { key: "nmap", name: "Nmap", category: "Authorized assessment outputs", paths: [{ method: "XML output (-oX)", status: "verified", impl: "nmap", note: "Hosts and open services go to the asset inventory; open ports are not recorded as vulnerabilities." }] },
  ...([["metasploit", "Metasploit"], ["cobalt_strike", "Cobalt Strike"], ["caldera", "MITRE Caldera"], ["atomic_red_team", "Atomic Red Team"], ["bloodhound", "BloodHound"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Authorized assessment outputs", paths: [{ ...ANALYST, note: "For authorized engagements only: record results as analyst entries with the engagement reference." }] })),
  // OT security
  ...([["dragos", "Dragos"], ["nozomi", "Nozomi Networks"], ["claroty", "Claroty"], ["tenable_ot", "Tenable OT Security"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "OT security", paths: [API("OT assets will use the same asset model with their own environment label")] })),
  // Government services and assessment tools
  { key: "scubagear", name: "ScubaGear", category: "Government services and assessment tools", paths: [{ method: "ScubaResults JSON", status: "file", impl: "scuba_results", note: "Shaped from the sample results file CISA publishes in the ScubaGear repository (ScubaGear 2.0.0): one configuration finding per control on the Microsoft 365 tenant, Fail and Warning open, Pass closed, N/A skipped. ScubaGear gives no severity; Shall reads as high and Should as medium. Not verified with output from your tenant." }, ANALYST] },
  { key: "scubagoggles", name: "ScubaGoggles", category: "Government services and assessment tools", paths: [{ method: "ScubaResults JSON", status: "file", impl: "scuba_results", note: "The same results layout as ScubaGear (confirmed in CISA's ScubaGoggles code: MetaData with Tool ScubaGoggles, Results by product, groups, Controls with Control ID, Requirement, Result, Criticality, Details). One configuration finding per control on the Google Workspace domain; results other than Pass, Fail, Warning and N/A (No events found, Error, Omitted ...) are kept for review. Not verified with output from your domain." }, ANALYST] },
  ...([["cdm", "CDM dashboards"], ["cisa_pdns", "CISA Protective DNS"], ["cset", "CSET"]] as [string, string][])
    .map(([key, name]) => ({ key, name, category: "Government services and assessment tools", paths: [P("Report or export import", "Planned: needs the output format for your version and a sanitized sample."), ANALYST] })),
  { key: "cyber_hygiene", name: "CISA Cyber Hygiene reports", category: "Government services and assessment tools", paths: [{ ...ANALYST, note: "Report findings are entered as analyst entries from the narrative report and marked for review." }] },
];

export const CATEGORIES = [...new Set(CATALOG.map((p) => p.category))];
export function matrix() {
  const n = (s: PathStatus) => CATALOG.filter((p) => bestStatus(p) === s).length;
  return { verified: n("verified"), awaiting: n("awaiting"), file: n("file"), planned: n("planned"), total: CATALOG.length };
}
