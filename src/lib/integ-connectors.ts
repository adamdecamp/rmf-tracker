import { asRecord, dig, asArray } from "./guards-core.ts";
import { isOneOf } from "./guards-core";
import "server-only";
import { all, get, run, getSetting } from "./db";
import type { User } from "./auth";
import { networkMode } from "./network";
import { parseCsv } from "./table-core";
import { readScanUploads } from "./scan-core";
import { parseScanCsv } from "./scan-csv-core";
import { readUploads } from "./stig";
import { fromNessus, fromChecklist, fromXccdf, fromSarif, fromNmap, fromSuricata, fromTenableSc, fromDefenderAlerts, fromDefenderVulns } from "./integ-parsers-core";
import { emptyAsset, emptyObs, sevFromTenable, sevFromStig, stigBase, isoTime, normHost, type Batch, type Obs, type AssetObs } from "./integ-core";
import { ingest, startRun, finishRun, alreadyImported, sha, configOf, dailyMaintenance, type Connector } from "./integ";
import { assertMarking, screenFiles, screenRecords } from "./handling";
import { fromMapped, validateMapping, type MappedConfig } from "./integ-mapped-core";
import { fromCefLeef } from "./integ-cef-core";
import { fromZeekNotice, fromAsff, fromZapJson, fromSnortJson, fromScubaResults } from "./integ-formats-core";
import { fromFalconHosts, falconHostsPage, FALCON_HOST_FIELDS } from "./integ-edr-core";
import { fromFalconAlerts, falconAlerts, FALCON_CLOUDS, splunkSearchProblem, dedupeCsvHeader, splunkTime } from "./integ-edr-core";
import { fromElasticAlerts, elasticHits, elasticQuery, latestElasticTime, fromSentinelIncidents, sentinelIncidents, sameHostLink } from "./integ-siem-core";
import { readSpool, parseCursor } from "./syslog-rx";
import { fromIntuneDevices, intuneDevices, GRAPH_CLOUDS } from "./integ-intune-core";
import { fromMdcAssessments, armValues } from "./integ-mdc-core";
import { fromGithubAlerts, ghAlerts, type GhKind } from "./integ-github-core";
import { fromRapid7, r7Page, type R7Input } from "./integ-rapid7-core";
import { fromPrismaAlerts, prismaPage } from "./integ-prisma-core";
import { fromAdUsers } from "./integ-ad-core";
import { fromQualys, qualysDetections, qualysKnowledgeBase, type QualysKb } from "./integ-qualys-core";
import { fromTenableVulns, tenableChunk, tenableExportBodies } from "./integ-tenablevm-core";
import { fromOktaUsers, oktaUsers, nextLink as oktaNext, oktaClientAssertion, OKTA_ASSERTION_TYPE } from "./integ-okta-core";
import { fromOktaLog, oktaLogEvents, oktaLogFilter, OKTA_LOG_EVENTS } from "./integ-oktalog-core";
import { fromPingActivities, pingActivities, pingLogFilter, PING_LOG_EVENTS } from "./integ-pinglog-core";
import { fromPingUsers, pingUsersPage, PING_REGIONS } from "./integ-ping-core";
import { fromTap, tapResponse, tapIntervals } from "./integ-proofpoint-core";
import { fromSailpointAccounts, sailpointAccounts, fromSailpointCampaigns, sailpointCampaigns } from "./integ-sailpoint-core";
import { fromEpoSystems, epoRows, EPO_SELECT } from "./integ-epo-core";
import { fromBigfix, bigfixQueries, bigfixResult } from "./integ-bigfix-core";
import { fromSonarIssues, sonarIssuesPage, sonarProjectKeys } from "./integ-sonar-core";
import { fromCyberarkAccounts, cyberarkAccountsPage } from "./integ-cyberark-core";
import { fromDelineaSecrets, delineaSecretsPage } from "./integ-delinea-core";
import { fromTenableOt, totPage, TOT_ASSETS, TOT_PLUGINS, TOT_ASSET_VARS, TOT_EVENTS, TOT_EVENT_SORT, totEventsPage, fromTenableOtEvents } from "./integ-tenableot-core";
import { fromSoarContainers, soarPage } from "./integ-soar-core";
import { fromXsoarIncidents, xsoarPage, xsoarSearch } from "./integ-xsoar-core";
import { fromMimecastEvents, mimecastPage, MIMECAST_TYPES, MIMECAST_GATEWAYS } from "./integ-mimecast-core";
import { fromBeyondTrust, btSystemsPage, btAccounts } from "./integ-beyondtrust-core";
import { fromTanium, taniumPage, taniumQuery } from "./integ-tanium-core";
import { fromForescout, fsJson, fsHosts, fsRules, fsPickRules } from "./integ-forescout-core";
import { fromMecm, mecmRows } from "./integ-mecm-core";
import { fromSymantecDlp, symdlpIncidents, symdlpQuery, symdlpDate } from "./integ-symdlp-core";
import { fromForcepoint, fpIncidents, fpDate, fpWindows } from "./integ-forcepoint-core";
import { fromNozomi, nozomiRows, NOZOMI_NODES, NOZOMI_CVES, NOZOMI_NODE_LIMIT, NOZOMI_CVE_LIMIT, fromNozomiAlerts, nozomiAlertsQuery, NOZOMI_ALERT_LIMIT } from "./integ-nozomi-core";
import { fromEntraUsers, entraUsers, ENTRA_SELECT } from "./integ-entra-core";
import { fromGraphAlerts, graphAlerts, graphAlertFilter, SERVICE_SOURCES } from "./integ-graphsec-core";
import { fromQRadarOffenses, qradarOffenses, qradarSince, chunks, noLookups, type QRadarLookups } from "./integ-qradar-core";
import { detectFormat } from "./format-detect-core";
import fs from "node:fs";
import nodePath from "node:path";
import { watchProblem, pickFiles } from "./watch-core";
import { decodeText } from "./text-decode-core";

// push(...xs) passes every element as an argument and throws RangeError past ~125k; file and export sizes are unbounded.
function pushAll<T>(out: T[], xs: readonly T[]) { for (const x of xs) out.push(x); return out; }

export type Parsed = { product: string; batch: Batch }[];
export type Impl = {
  key: string; label: string; kind: "file" | "api" | "internal";
  /** File extensions accepted, for file connectors. */
  accept?: string;
  /** Settings the connector needs (non-secret values; secrets are environment variable names). */
  fields?: { key: string; label: string; help?: string; secret?: boolean; required?: boolean; options?: string[] }[];
  parse?: (files: { name: string; data: Buffer }[], c: Connector) => Parsed;
  /** Checks the settings when they are saved. */
  validate?: (cfg: Record<string, string>) => void;
  /** The access the source must grant, and every call the connector makes. Read-only in every case. */
  access?: { permissions: string; calls: string[] };
};

/** Access for file connectors: nothing from RAMP, only whatever the person exporting the file already has. */
export const FILE_ACCESS = { permissions: "None for RAMP: it never connects to the product. Whoever exports the file needs read access in the product; the file is uploaded here or pushed with an API token that has the import scope.", calls: [] as string[] };

const text = (f: { data: Buffer }) => decodeText(f.data);

/** Column mappings, shared by the mapped file connector and the Splunk search connector. */
const MAPPED_FIELDS: NonNullable<Impl["fields"]> = [
    { key: "type", label: "Record type", options: ["vulnerability", "configuration", "alert"], required: true },
    { key: "title", label: "Title column", help: "Header of the column naming each finding or alert; for JSON, a dotted path such as rule.name", required: true },
    { key: "severity", label: "Severity column" },
    { key: "sevValues", label: "Severity values", help: "Only for values not recognized on their own (critical/high/medium/low/info, CAT I to III, CVSS decimals), e.g. 5=critical; 4=high; 3=medium" },
    { key: "host", label: "Host name column", help: "A host name or an IP address" },
    { key: "ip", label: "IP address column" },
    { key: "fqdn", label: "FQDN column" },
    { key: "cve", label: "CVE column", help: "Any text holding CVE IDs" },
    { key: "port", label: "Port column" },
    { key: "protocol", label: "Protocol column" },
    { key: "id", label: "Record ID column", help: "Keeps repeated imports of the same record together; without it, title, host, port and CVEs are used" },
    { key: "description", label: "Description column" },
    { key: "remediation", label: "Remediation column" },
    { key: "firstSeen", label: "First seen column" },
    { key: "lastSeen", label: "Last seen column" },
    { key: "status", label: "Status column" },
    { key: "openValues", label: "Status values meaning open", help: "Comma-separated, e.g. Open, Active, Reopened" },
    { key: "closedValues", label: "Status values meaning fixed or closed", help: "e.g. Fixed, Closed, Resolved" },
    { key: "noStatus", label: "Records without a status column are", options: ["open", "unknown"], help: "Exports of current findings usually list only open ones; alerts are always unknown" },
    { key: "stigRule", label: "STIG rule column (configuration)", help: "Values containing SV-numbers" },
    { key: "cci", label: "CCI column (configuration)", help: "Values containing CCI-numbers; they map checks to controls" },
];

export const IMPLS: Impl[] = [
  { key: "nessus_file", label: "Nessus / ACAS scan files (.nessus, .zip)", kind: "file", accept: ".nessus,.zip",
    parse: (files) => readScanUploads(files).map((s) => ({ product: "nessus", batch: fromNessus(s.scan, s.name) })) },
  { key: "tenable_sc_csv", label: "Tenable Security Center vulnerability CSV export", kind: "file", accept: ".csv",
    parse: (files) => files.map((f) => { const s = parseScanCsv(parseCsv(text(f)), f.name); const b = fromNessus(s, f.name); b.warnings.push(...s.warnings); return { product: "tenable_sc", batch: b }; }) },
  { key: "tenable_sc_json", label: "Tenable Security Center analysis API response (saved JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { const j = JSON.parse(text(f)); if (j.error_code) throw new Error(`${f.name}: the response carries error ${j.error_code}: ${j.error_msg}`); return { product: "tenable_sc", batch: fromTenableSc(j.response?.results ?? [], f.name, false) }; }) },
  { key: "stig_checklist", label: "DISA STIG Viewer checklists (.ckl, .cklb, .zip; also Evaluate-STIG output)", kind: "file", accept: ".ckl,.cklb,.zip",
    parse: (files) => readUploads(files).map((x) => ({ product: "stig_viewer", batch: fromChecklist(x.cl, x.name) })) },
  { key: "xccdf", label: "SCAP / XCCDF results (SCAP Compliance Checker, other SCAP tools)", kind: "file", accept: ".xml",
    parse: (files) => files.map((f) => ({ product: "scc", batch: fromXccdf(text(f), f.name) })) },
  { key: "sarif", label: "SARIF 2.1.0 (static analysis, dependency and container scanners)", kind: "file", accept: ".sarif,.json",
    parse: (files) => files.flatMap((f) => fromSarif(text(f), f.name)) },
  { key: "nmap", label: "Nmap XML (authorized discovery scans)", kind: "file", accept: ".xml",
    parse: (files) => files.map((f) => ({ product: "nmap", batch: fromNmap(text(f), f.name) })) },
  { key: "suricata_eve", label: "Suricata EVE JSON (also Security Onion and Malcolm EVE exports)", kind: "file", accept: ".json,.jsonl,.log",
    parse: (files) => files.map((f) => ({ product: "suricata", batch: fromSuricata(text(f), f.name) })) },
  { key: "cef_leef", label: "CEF or LEEF event log (exported from a syslog server or SIEM; firewalls, NAC, proxies)", kind: "file", accept: ".log,.txt,.cef,.leef,.syslog",
    parse: (files) => files.flatMap((f) => fromCefLeef(text(f), f.name)) },
  { key: "zeek_notice", label: "Zeek notice.log (JSON or tab-separated)", kind: "file", accept: ".log,.json,.jsonl,.txt",
    parse: (files) => files.map((f) => ({ product: "zeek", batch: fromZeekNotice(text(f), f.name) })) },
  { key: "asff", label: "AWS Security Finding Format (Security Hub findings, including GuardDuty, Inspector and Config)", kind: "file", accept: ".json",
    parse: (files) => files.flatMap((f) => fromAsff(text(f), f.name)) },
  { key: "zap_json", label: "OWASP ZAP JSON report", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => ({ product: "owasp_zap", batch: fromZapJson(text(f), f.name) })) },
  { key: "snort_json", label: "Snort 3 alert_json output (alert_json.txt)", kind: "file", accept: ".txt,.json,.jsonl,.log",
    parse: (files) => files.map((f) => ({ product: "snort", batch: fromSnortJson(text(f), f.name) })) },
  { key: "scuba_results", label: "CISA ScubaGear or ScubaGoggles results (ScubaResults JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { const batch = fromScubaResults(text(f), f.name); return { product: batch.assets[0]?.ref.startsWith("gws:") ? "scubagoggles" : "scubagear", batch }; }) },
  { key: "defender_json", label: "Microsoft Defender for Endpoint API responses (saved alerts or machine-vulnerability JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => {
      const v = JSON.parse(text(f)).value;
      if (!Array.isArray(v)) throw new Error(`${f.name}: expecting an API response with a "value" array.`);
      return { product: "defender_endpoint", batch: v[0]?.cveId !== undefined ? fromDefenderVulns(v, [], f.name, false) : fromDefenderAlerts(v, [], f.name) };
    }) },
  { key: "mapped_file", label: "Any tool's CSV or JSON export (mapped columns)", kind: "file", accept: ".csv,.json,.jsonl,.ndjson,.txt", fields: [
    ...MAPPED_FIELDS,
  ], validate: (cfg) => validateMapping(cfg as MappedConfig),
  parse: (files, c) => files.map((f) => ({ product: c.product || "mapped_file", batch: fromMapped(text(f), f.name, configOf(c) as MappedConfig, f.name) })) },
  { key: "tenable_sc_api", label: "Tenable Security Center REST API (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Base URL", help: "https://acas.example.mil (the /rest path is added)", required: true },
    { key: "accessKeyEnv", label: "Access key: environment variable name", help: "RMF_INTEG_..., set on the server", secret: true, required: true },
    { key: "secretKeyEnv", label: "Secret key: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "sourceType", label: "Source type", help: "The docs list individual, cumulative and patched; cumulative is the current state", options: ["cumulative", "patched"] },
    { key: "lookbackDays", label: "Days of lastSeen to pull on each sync", help: "Blank for a full pull (needed to mark absent findings as not detected)" },
    { key: "pageSize", label: "Records per page", help: "Default 1000" },
  ], access: { permissions: "API keys (access and secret) of a Tenable.sc user whose role can view vulnerability analysis on the repositories in scope. No administrative or scan-launch rights are needed or used.",
    calls: ["GET /rest/currentUser (connection test)", "POST /rest/analysis with type vuln and tool vulndetails (a search; changes nothing)"] } },
  { key: "defender_api", label: "Microsoft Defender for Endpoint API (read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "gcc", "gcc-high", "dod"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://api.securitycenter.microsoft.com/.default. Microsoft does not document the US Government value; set the one your tenant issues tokens for." },
    { key: "pull", label: "What to pull", options: ["alerts", "alerts+vulnerabilities"] },
    { key: "lookbackDays", label: "Days of alerts on the first sync", help: "Default 7; later syncs continue from the last alert update time" },
    { key: "loginBase", label: "Sign-in base URL (optional override)", help: "Only for sovereign or proxied endpoints; defaults to the documented host for the chosen cloud" },
    { key: "apiBase", label: "API base URL (optional override)", help: "Only for sovereign or proxied endpoints" },
  ], access: { permissions: "A Microsoft Entra application with admin consent to the WindowsDefenderATP application permissions Machine.Read.All and Alert.Read.All, plus Vulnerability.Read.All when pulling vulnerabilities. No write permissions, and no response actions (isolation, scans, indicators) are called.",
    calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET /api/machines", "GET /api/alerts (filtered by lastUpdateTime)", "GET /api/vulnerabilities/machinesVulnerabilities (only when pulling vulnerabilities)"] } },
  { key: "syslog_spool", label: "Syslog receiver spool (CEF and LEEF events received by this server)", kind: "internal",
    access: { permissions: "None from the senders: they send syslog to this server's receiver, which the server administrator turns on (RMF_SYSLOG_IN_* settings). RAMP never connects to them.", calls: [] } },
  { key: "elastic_api", label: "Elastic Security detection alerts API (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Kibana URL", help: "https://kibana.example.mil (Elastic Cloud or self-managed)", required: true },
    { key: "space", label: "Kibana space", help: "Blank for the default space" },
    { key: "apiKeyEnv", label: "API key (encoded): environment variable name", help: "RMF_INTEG_..., the encoded value Kibana shows when the key is created", secret: true, required: true },
    { key: "lookbackDays", label: "Days of alerts on the first sync", help: "Default 7; later syncs continue from the latest alert time" },
    { key: "includeClosed", label: "Closed alerts", options: ["skip", "include"] },
    { key: "pageSize", label: "Alerts per request", help: "Default 500" },
  ], access: { permissions: "A Kibana API key for a user or role with read access to alerts in the space: in Elastic 9.4 and later the Read privilege for the Alerts feature; earlier versions name the feature differently (Rules, Alerts, and Exceptions in 9.3; Security in 9.0 to 9.2). Index read on .alerts-security.alerts-<space> comes with it. No write access is used.",
    calls: ["POST {kibana}/s/{space}/api/detection_engine/signals/search (a search; size 0 for the connection test)"] } },
  { key: "elastic_json", label: "Elastic Security detection alerts (saved search response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "elastic", batch: fromElasticAlerts(elasticHits(d), f.name) }; }) },
  { key: "sentinel_api", label: "Microsoft Sentinel incidents API (read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "usgov"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "subscriptionId", label: "Subscription ID", required: true },
    { key: "resourceGroup", label: "Resource group", required: true },
    { key: "workspace", label: "Log Analytics workspace name", required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://management.azure.com/.default. Microsoft's pages don't state the Azure Government value; enter the one your tenant issues Resource Manager tokens for." },
    { key: "lookbackDays", label: "Days of incidents on the first sync", help: "Default 7; later syncs continue from the latest modification time" },
  ], access: { permissions: "A Microsoft Entra application (client credentials) with the Microsoft Sentinel Reader role on the workspace's resource group. Reader is Microsoft's read-level Sentinel role (view incidents and data); no Responder or Contributor rights are needed or used.",
    calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET {resource manager}/subscriptions/{id}/resourceGroups/{rg}/providers/Microsoft.OperationalInsights/workspaces/{ws}/providers/Microsoft.SecurityInsights/incidents?api-version=2025-09-01 (with $orderby and $top, following nextLink)"] } },
  { key: "sentinel_json", label: "Microsoft Sentinel incidents (saved Incidents - List response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "sentinel", batch: fromSentinelIncidents(sentinelIncidents(d), f.name) }; }) },
  { key: "crowdstrike_api", label: "CrowdStrike Falcon alerts and hosts API (read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: Object.keys(FALCON_CLOUDS), required: true },
    { key: "clientId", label: "API client ID", required: true },
    { key: "clientSecretEnv", label: "API client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "lookbackDays", label: "Days of alerts on the first sync", help: "Default 7; later syncs continue from the latest update time" },
    { key: "hosts", label: "Read hosts (asset inventory and sensor health)", help: "Needs the Hosts: Read scope", options: ["no", "yes"] },
    { key: "staleDays", label: "Sensor not seen in (days) is flagged", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.staleDays?.trim() && !(Number(cfg.staleDays) >= 1 && Number(cfg.staleDays) <= 365)) throw new Error("Sensor not seen: 1 to 365 days."); },
    access: { permissions: "An API client with the Alerts: Read scope, and Hosts: Read when hosts are read. No write scopes are needed or used, and no response actions (containment, real time response) are called.",
    calls: ["POST /oauth2/token (client_id and client_secret)", "GET /alerts/queries/alerts/v2 (sort updated_timestamp|desc, limit, offset)", "POST /alerts/entities/alerts/v2 with composite_ids (reads details; changes nothing)", "GET /devices/combined/devices/v1?limit=1000&fields=... following meta.pagination.next (when hosts are chosen)"] } },
  { key: "intune_api", label: "Microsoft Intune managed devices (Microsoft Graph, read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "usgov", "dod"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://graph.microsoft.com/.default. Microsoft's pages don't state the GCC High or DoD value; enter the one your tenant issues Graph tokens for." },
  ], access: { permissions: "A Microsoft Entra application (client credentials) with admin consent to the Microsoft Graph application permission DeviceManagementManagedDevices.Read.All, the least privileged one Microsoft lists for this call. The tenant needs an active Intune license. No device actions (wipe, retire, sync) are called.",
    calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET {graph}/v1.0/deviceManagement/managedDevices, following @odata.nextLink"] } },
  { key: "graph_alerts_api", label: "Microsoft Graph security alerts (Defender XDR, read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "usgov", "dod"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://graph.microsoft.com/.default. Microsoft's pages don't state the GCC High or DoD value; enter the one your tenant issues Graph tokens for." },
    { key: "sources", label: "Services (blank for all)", help: `Comma-separated serviceSource values, e.g. microsoftDefenderForOffice365, microsoftDefenderForIdentity. Known: ${SERVICE_SOURCES.join(", ")}` },
    { key: "lookbackDays", label: "Days of alerts on the first sync", help: "Default 7; later syncs continue from the latest update time" },
  ], validate: (cfg) => { const bad = (cfg.sources ?? "").split(/[\s,]+/).filter(Boolean).filter((x) => !isOneOf(SERVICE_SOURCES, x)); if (bad.length) throw new Error(`Not a Microsoft serviceSource value: ${bad.join(", ")}.`); },
    access: { permissions: "A Microsoft Entra application (client credentials) with admin consent to the Microsoft Graph application permission SecurityAlert.Read.All, the least privileged one Microsoft lists for this call. Nothing is written: no alert is updated, assigned or commented.",
      calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET {graph}/v1.0/security/alerts_v2 with $filter on lastUpdateDateTime (and serviceSource), following @odata.nextLink"] } },
  { key: "entra_users_api", label: "Microsoft Entra ID accounts (Microsoft Graph, read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "usgov", "dod"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://graph.microsoft.com/.default. Microsoft's pages don't state the GCC High or DoD value; enter the one your tenant issues Graph tokens for." },
    { key: "signIns", label: "Sign-in activity", options: ["read", "skip"], help: "Read needs Microsoft Entra ID P1 or P2 and AuditLog.Read.All; skip inventories accounts only" },
    { key: "inactiveDays", label: "Inactive after (days)", help: "Default 90: an enabled account with no sign-in in this many days is flagged (RAMP's check, for account reviews)" },
  ], validate: (cfg) => { if (cfg.inactiveDays?.trim() && !(Number(cfg.inactiveDays) >= 7 && Number(cfg.inactiveDays) <= 3650)) throw new Error("Inactive after: 7 to 3,650 days."); },
    access: { permissions: "A Microsoft Entra application (client credentials) with admin consent to the Microsoft Graph application permission User.Read.All (the least privileged Microsoft lists for listing users), and AuditLog.Read.All when sign-in activity is read (which also needs Microsoft Entra ID P1 or P2). Nothing is written: no account is disabled or changed.",
      calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET {graph}/v1.0/users with $select (and signInActivity when read) and $top, following @odata.nextLink"] } },
  { key: "qualys_api", label: "Qualys VM / VMDR host detections API (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "API server URL", help: "Your platform's API server, e.g. https://qualysapi.qualys.com, or https://qualysapi.gov1.qualys.us for the US government platform", required: true },
    { key: "username", label: "User name", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "lookbackDays", label: "Days of detections on the first sync", help: "Default 30; later syncs read detections whose status changed since the last one" },
  ], access: { permissions: "A Qualys user with API access. Qualys documents that Managers see every VM-scanned host, Unit Managers those of their business unit, Scanners and Readers those in their account (by asset group), and Auditors none: a Reader scoped to the asset groups in scope is enough. Nothing is written: no scan is launched and no detection is ignored.",
    calls: ["GET /api/2.0/fo/asset/host/vm/detection/?action=list&status=New,Active,Re-Opened,Fixed&detection_updated_since=...&show_results=1&truncation_limit=1000 (with X-Requested-With), following the WARNING URL", "GET /api/2.0/fo/knowledge_base/vuln/?action=list&details=All&ids=... (titles, CVEs, CVSS, solutions)"] } },
  { key: "ad_users_csv", label: "Active Directory accounts (CSV export, LDAP attribute columns)", kind: "file", accept: ".csv", fields: [
    { key: "inactiveDays", label: "Inactive after (days)", help: "Default 90: an enabled account with no logon in this many days is flagged (RAMP's check, for account reviews)" },
  ], validate: (cfg) => { if (cfg.inactiveDays?.trim() && !(Number(cfg.inactiveDays) >= 7 && Number(cfg.inactiveDays) <= 3650)) throw new Error("Inactive after: 7 to 3,650 days."); },
    parse: (files, c) => files.map((f) => ({ product: "active_directory", batch: fromAdUsers(text(f), f.name, { days: Number(configOf(c).inactiveDays) || 90 }) })) },
  { key: "qualys_xml", label: "Qualys Host List Detection output (XML)", kind: "file", accept: ".xml",
    parse: (files) => files.map((f) => ({ product: "qualys", batch: fromQualys(qualysDetections(text(f)).hosts, new Map(), f.name) })) },
  { key: "prisma_api", label: "Prisma Cloud alerts (CSPM API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "API URL", help: "Your stack's API URL, e.g. https://api.prismacloud.io, or https://api.gov.prismacloud.io for the government stack", required: true },
    { key: "accessKeyEnv", label: "Access key ID: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "secretKeyEnv", label: "Secret key: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "prismaId", label: "Prisma ID (multi-tenant)", help: "Only when your access key spans tenants" },
    { key: "lookbackDays", label: "Days of alerts read each sync", help: "Default 30. Prisma Cloud's alert list takes only a relative window, so each sync reads the whole window again; repeats update the same findings" },
  ], access: { permissions: "A Prisma Cloud access key, which carries the permissions of the permission group of the account that created it: use one whose role can view alerts on the account groups in scope and nothing more. Nothing is written: no alert is dismissed, snoozed or remediated.",
    calls: ["POST /login (access key ID and secret key; returns a JWT valid for ten minutes)", "GET /auth_token/extend when a sync runs past eight minutes", "GET /v2/alert?timeType=relative&timeAmount={days}&timeUnit=day&detailed=true&limit=1000, following nextPageToken"] } },
  { key: "prisma_json", label: "Prisma Cloud alerts (saved GET /v2/alert response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "prisma_cloud", batch: fromPrismaAlerts(prismaPage(d).items, f.name) }; }) },
  { key: "rapid7_api", label: "Rapid7 InsightVM / Nexpose Security Console API v3 (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Security Console URL", help: "https://console.example.mil:3780 (HTTPS, as Rapid7 requires)", required: true },
    { key: "username", label: "User name", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "tokenEnv", label: "Two-factor token: environment variable name (optional)", help: "RMF_INTEG_..., sent in the Token header when the console requires two-factor authentication", secret: true },
    { key: "maxAssets", label: "Most assets per sync", help: "Default 5,000" },
  ], access: { permissions: "A Security Console user (HTTP Basic) with read access to the sites or asset groups in scope. Rapid7's API reference describes the authentication, not a minimum role; use a role that can view assets and vulnerabilities and nothing more. Nothing is written: no scan is started and no exception is created.",
    calls: ["GET /api/3/assets?page=&size=500", "GET /api/3/assets/{id}/vulnerabilities?page=&size=500", "GET /api/3/vulnerabilities/{id} (details, once per vulnerability)"] } },
  { key: "github_api", label: "GitHub Advanced Security alerts (organization, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "API URL", help: "Default https://api.github.com; for GitHub Enterprise Server enter your API URL (GitHub's pages read here don't state its form)" },
    { key: "org", label: "Organization", required: true },
    { key: "tokenEnv", label: "Token: environment variable name", help: "RMF_INTEG_..., a token of an organization owner or security manager", secret: true, required: true },
    { key: "kinds", label: "Alerts", options: ["code,dependabot,secret", "code,dependabot", "code", "dependabot", "secret"] },
    { key: "apiVersion", label: "API version", help: "Sent as X-GitHub-Api-Version; default 2026-03-10, the version GitHub's REST pages show" },
    { key: "lookbackDays", label: "Days of alerts on the first sync", help: "Default 30; later syncs continue from the latest update" },
  ], validate: (cfg) => { if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(cfg.org ?? "")) throw new Error("Enter the organization's login name."); },
    access: { permissions: "A token of an organization owner or security manager (secret scanning: an administrator or security manager). Classic tokens need the security_events scope (code scanning also accepts repo; secret scanning repo or security_events). GitHub's pages read here don't name fine-grained permissions. Nothing is written: no alert is dismissed or reopened. Secret scanning is always read with hide_secret=true, and any secret value is dropped before storage.",
      calls: ["GET /orgs/{org}/code-scanning/alerts?state=open|closed&sort=updated&direction=desc&per_page=100", "GET /orgs/{org}/dependabot/alerts?state=auto_dismissed,dismissed,fixed,open&sort=updated&direction=desc&per_page=100", "GET /orgs/{org}/secret-scanning/alerts?state=open|resolved&sort=updated&direction=desc&per_page=100&hide_secret=true", "following the Link header's rel=\"next\""] } },
  { key: "github_json", label: "GitHub Advanced Security alerts (saved code scanning, Dependabot or secret scanning list JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); }
      const list = ghAlerts(d), kind: GhKind = list.some((a) => a.security_advisory) ? "dependabot" : list.some((a) => a.secret_type) ? "secret" : "code";
      return { product: "github_ghas", batch: fromGithubAlerts(kind, list, f.name) }; }) },
  { key: "mdc_api", label: "Microsoft Defender for Cloud recommendations (Azure Resource Manager, read-only)", kind: "api", fields: [
    { key: "cloud", label: "Cloud", options: ["commercial", "usgov"], required: true },
    { key: "tenantId", label: "Tenant ID", required: true },
    { key: "clientId", label: "Application (client) ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "subscriptionId", label: "Subscription ID", required: true },
    { key: "scope", label: "Token scope", help: "Commercial default: https://management.azure.com/.default. Microsoft's pages don't state the Azure Government value; enter the one your tenant issues Resource Manager tokens for." },
  ], access: { permissions: "A Microsoft Entra application (client credentials) with read access to Defender for Cloud assessments on the subscription. Microsoft's REST pages for this call name no role; grant the narrowest read role that lets the application list them. Nothing is written: no recommendation is exempted or remediated.",
    calls: ["POST {sign-in}/{tenant}/oauth2/v2.0/token (client credentials)", "GET {resource manager}/subscriptions/{id}/providers/Microsoft.Security/assessments?api-version=2020-01-01, following nextLink", "GET {resource manager}/subscriptions/{id}/providers/Microsoft.Security/assessmentMetadata?api-version=2020-01-01"] } },
  { key: "mdc_json", label: "Microsoft Defender for Cloud assessments (saved Assessments - List response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "defender_cloud", batch: fromMdcAssessments(armValues(d), [], f.name) }; }) },
  { key: "tenable_vm_api", label: "Tenable Vulnerability Management export API (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Tenable URL", help: "Default https://cloud.tenable.com; Tenable's documentation names no other host, so enter yours if it differs" },
    { key: "accessKeyEnv", label: "Access key: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "secretKeyEnv", label: "Secret key: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "lookbackDays", label: "Days of findings on the first sync", help: "Default 30; later syncs continue from the last one" },
    { key: "numAssets", label: "Assets per chunk", help: "Default 500 (Tenable allows 50 to 5,000)" },
  ], access: { permissions: "API keys of a Tenable user with the Basic [16] role (or the VM.VM_EXPLORE.VM_EXPLORE.EXPORT custom privilege) and Can View access on the assets to export (for example the All Assets object). No scans are launched and nothing is changed.",
    calls: ["POST /vulns/export (filters: last_found or last_fixed since the last sync, state)", "GET /vulns/export/{uuid}/status", "GET /vulns/export/{uuid}/chunks/{id}"] } },
  { key: "tenable_vm_json", label: "Tenable Vulnerability Management export chunks (JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "tenable_vm", batch: fromTenableVulns(tenableChunk(d), f.name) }; }) },
  { key: "okta_users_api", label: "Okta accounts (Management API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Okta org URL", help: "https://example.okta.com (or your Okta for Government org URL)", required: true },
    { key: "auth", label: "Sign-in", options: ["API token (SSWS)", "OAuth 2.0 service app (private key JWT)"], help: "Okta recommends OAuth 2.0 for service integrations" },
    { key: "tokenEnv", label: "API token: environment variable name", help: "RMF_INTEG_..., sent as SSWS (API token sign-in)", secret: true },
    { key: "clientId", label: "Service app client ID", help: "OAuth 2.0 sign-in" },
    { key: "privateKeyEnv", label: "Service app private key (PEM): environment variable name", help: "RMF_INTEG_..., the PEM with its line breaks (or \\n); OAuth 2.0 sign-in", secret: true },
    { key: "keyId", label: "Key ID (kid)", help: "The kid of the public key registered on the app (optional)" },
    { key: "inactiveDays", label: "Inactive after (days)", help: "Default 90: an account in use with no login in this many days is flagged (RAMP's check, for account reviews)" },
  ], validate: (cfg) => { if (cfg.inactiveDays?.trim() && !(Number(cfg.inactiveDays) >= 7 && Number(cfg.inactiveDays) <= 3650)) throw new Error("Inactive after: 7 to 3,650 days."); },
    access: { permissions: "An Okta API token, which inherits the privileges of the admin account that creates it (Okta recommends a service account). Use an admin role that can read users and nothing more. Or, as Okta recommends, an OAuth 2.0 service app with private key JWT client authentication, granted the okta.users.read scope and an admin role that can read users (Okta has you assign admin roles to service apps for least privilege). A service app that requires DPoP isn't supported. Nothing is written: no user is changed, suspended or deactivated.",
      calls: ["POST /oauth2/v1/token (client_credentials, scope okta.users.read, private key JWT) when OAuth 2.0 is chosen", "GET /api/v1/users?limit=200 (deprovisioned users are left out by Okta), following the Link header's rel=\"next\""] } },
  { key: "symantec_dlp_api", label: "Symantec DLP incidents (Enforce Server REST API v2, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Enforce Server address", help: "https://enforce.example.mil (with :port if not 443), without /ProtectManager", required: true },
    { key: "username", label: "API user name", help: "A dedicated Enforce user, as Broadcom recommends", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "lookbackDays", label: "First sync reads back (days)", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 365)) throw new Error("First sync lookback: 1 to 365 days."); },
    access: { permissions: "A dedicated Enforce Server user in a role created for an Incident API client (Broadcom's \"Creating a user and role for an Incident API client\"), allowed to view incidents only, with no incident update, delete or remediation privileges. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: RAMP never calls the incident update or delete APIs.",
    calls: ["POST /ProtectManager/webservices/v2/incidents { select: [...], filter: creationDate GTE <last seen>, orderBy: creationDate, incidentId ASC, limit: 1000 } (HTTP Basic, then the JSESSIONID cookie)"] } },
  { key: "symantec_dlp_json", label: "Symantec DLP incidents (saved incident list response, JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "symantec_dlp", batch: fromSymantecDlp(symdlpIncidents(d), f.name) }; }) },
  { key: "mecm_json", label: "Configuration Manager devices and update compliance (saved AdminService or PowerShell output, JSON)", kind: "file", accept: ".json",
    parse: (files) => {
      const sys: Record<string, unknown>[] = [], comp: Record<string, unknown>[] = [], upd: Record<string, unknown>[] = [];
      for (const f of files) { let d: unknown; try { d = JSON.parse(text(f).replace(/^\uFEFF/, "")); } catch { throw new Error(`${f.name} is not valid JSON.`); } const r = mecmRows(d); pushAll(r.kind === "systems" ? sys : r.kind === "compliance" ? comp : upd, r.rows); }
      return [{ product: "mecm", batch: fromMecm(sys, comp, upd, files.map((f) => f.name).join(", ")) }];
    } },
  { key: "forcepoint_dlp_api", label: "Forcepoint DLP incidents (REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "DLP Manager address", help: "https://dlp.example.mil:9443 (the Forcepoint Security Manager host and port), without a path", required: true },
    { key: "username", label: "Application administrator user name", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "kinds", label: "Incident types", options: ["INCIDENTS", "DISCOVERY", "INCIDENTS and DISCOVERY"], required: true },
    { key: "lookbackDays", label: "First sync reads back (days)", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 90)) throw new Error("First sync lookback: 1 to 90 days."); },
    access: { permissions: "An Application-type administrator created in the Forcepoint Security Manager (Forcepoint documents that only this type can request a refresh token), with a role limited to viewing incidents. RAMP never calls the Update Incidents API. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no incident status, assignment, tag or remediation changes.",
    calls: ["POST /dlp/rest/v1/auth/refresh-token (username and password headers)", "POST /dlp/rest/v1/auth/access-token (refresh-token header), every 12 minutes", "POST /dlp/rest/v1/incidents { type, from_date, to_date, sort_by: INSERT_DATE } in one-day windows, split while a window holds more than Forcepoint returns"] } },
  { key: "forcepoint_dlp_json", label: "Forcepoint DLP incidents (saved Get Incidents response, JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } const p = fpIncidents(d); return { product: "forcepoint_dlp", batch: fromForcepoint(p.incidents, p.incidents.some((i) => "file_path" in i && !("channel" in i)) ? "DISCOVERY" : "INCIDENTS", f.name) }; }) },
  { key: "nozomi_api", label: "Nozomi Networks Guardian / CMC nodes, vulnerabilities and alerts (OpenAPI, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Guardian or CMC address", help: "https://guardian.example.mil (the sensor's or CMC's web interface), without a path", required: true },
    { key: "username", label: "OpenAPI user name", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "alerts", label: "Alerts", help: "Security alerts leaves out network monitoring alerts", options: ["security alerts", "all alerts", "no"], required: true },
    { key: "lookbackDays", label: "First sync reads alerts back (days)", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 365)) throw new Error("Alert lookback: 1 to 365 days."); },
    access: { permissions: "A dedicated Nozomi user, as Nozomi recommends, in a group with the Queries and exports permission and RBAC access to the nodes, node_cves and (for alerts) alerts data sources only. Nozomi throttles the OpenAPI to 60 requests a minute; RAMP makes two or three per sync. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no import, acknowledgement, trace or CLI command.",
    calls: [`GET /api/open/query/do?query=${NOZOMI_NODES}`, `GET /api/open/query/do?query=${NOZOMI_CVES}`, `GET /api/open/query/do?query=${nozomiAlertsQuery(0).replace(/> 0/g, "> <last sync>")}`] } },
  { key: "nozomi_json", label: "Nozomi Networks query results (saved OpenAPI nodes, node_cves and alerts responses, JSON)", kind: "file", accept: ".json",
    parse: (files) => {
      const nodes: Record<string, unknown>[] = [], cves: Record<string, unknown>[] = [], alerts: Record<string, unknown>[] = [];
      for (const f of files) { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } const rows = nozomiRows(d); pushAll(rows.some((r) => "node_id" in r && "cve" in r) ? cves : rows.some((r) => "type_id" in r && ("closed_time" in r || "risk" in r)) ? alerts : nodes, rows); }
      const label = files.map((f) => f.name).join(", ");
      return [{ product: "nozomi", batch: fromNozomi(nodes, cves, label, { complete: false }) }, ...(alerts.length ? [{ product: "nozomi", batch: fromNozomiAlerts(alerts, label, { securityOnly: false, knownNodes: nodes.length ? new Set(nodes.map((n) => String(n.id))) : undefined }) }] : [])];
    } },
  { key: "forescout_api", label: "Forescout eyeSight endpoints and policy-rule matches (Web API Plugin, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Enterprise Manager address", help: "https://em.example.mil (the Enterprise Manager or standalone appliance running the Web API Plugin), without a path", required: true },
    { key: "username", label: "Web API user name", help: "The user defined in the Web API Plugin configuration", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "rules", label: "Non-compliance rules", help: "Policy rules whose matching endpoints are out of compliance: rule IDs or exact rule names, separated by semicolons (e.g. Antivirus Not Running; Not Compliant). Leave empty for endpoints only" },
  ], validate: (cfg) => { if ((cfg.rules ?? "").split(";").filter((x) => x.trim()).length > 50) throw new Error("At most 50 non-compliance rules."); },
    access: { permissions: "A Web API user defined in the eyeExtend Web API Plugin configuration, with the plugin's client access limited to RAMP's address. The plugin's user can only read through the calls below; RAMP never calls its update endpoints. In large deployments, only the Enterprise Manager hosts the web service. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no policy is rechecked and no property is changed.",
    calls: ["POST /api/login (form user name and password) for a JWT, renewed every four minutes", "GET /api/hosts", "GET /api/policies", "GET /api/hosts?matchRuleId={ruleId} for each chosen rule"] } },
  { key: "tanium_api", label: "Tanium endpoints and Comply findings (Gateway GraphQL API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Gateway address", help: "Tanium Cloud: https://<customer>-api.cloud.tanium.com; on premises: https://<server>. Without /plugin/products/gateway/graphql", required: true },
    { key: "tokenEnv", label: "API token: environment variable name", help: "RMF_INTEG_..., sent in the session header", secret: true, required: true },
    { key: "compliance", label: "Read Comply compliance findings", help: "Needs Tanium Comply installed", options: ["yes", "no"], required: true },
    { key: "cves", label: "Read Comply vulnerability (CVE) findings", help: "Needs Tanium Comply installed", options: ["yes", "no"], required: true },
    { key: "patches", label: "Read patch applicability (Tanium Patch)", help: "The Patch - Patch List Applicability sensor; needs Tanium Patch", options: ["no", "yes"] },
  ], access: { permissions: "An API token created in Tanium Console (or through Gateway) for a user whose role can read endpoint data and, for findings, Comply findings only: Gateway applies that user's RBAC to every query. Restrict the token's trusted IP addresses to RAMP's. On premises with a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no question, action, package or mutation runs.",
    calls: ["POST /plugin/products/gateway/graphql endpoints(first: 50, after: cursor) { id computerID name ipAddress serialNumber domainName os { name platform } compliance { complianceFindings { ... } cveFindings { ... } } sensorReadings(sensors: [{ name: \"Patch - Patch List Applicability\" }]) { columns { name values } } }"] } },
  { key: "tanium_json", label: "Tanium Gateway endpoints response (JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "tanium", batch: fromTanium(taniumPage(d).nodes, f.name) }; }) },
  { key: "beyondtrust_api", label: "BeyondTrust Password Safe managed account rotation (Public API v3, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "BeyondInsight URL", help: "The address before /api/public/v3, e.g. https://bi.example.mil/BeyondTrust", required: true },
    { key: "apiKeyEnv", label: "API registration key: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "runAs", label: "RunAs user", help: "The BeyondInsight user to act as (e.g. DOMAIN\\user)", required: true },
    { key: "passwordEnv", label: "RunAs password: environment variable name", help: "Only if the API registration requires the user password factor", secret: true },
    { key: "maxAgeDays", label: "Password older than (days) is flagged", help: "Default 90; 0 turns the age check off" },
    { key: "flagManual", label: "Flag accounts that aren't auto-managed", options: ["no", "yes"], required: true },
  ], validate: (cfg) => { if (cfg.maxAgeDays?.trim() && !(Number(cfg.maxAgeDays) >= 0 && Number(cfg.maxAgeDays) <= 3650)) throw new Error("Password age: 0 to 3,650 days."); if (/;/.test(cfg.runAs ?? "")) throw new Error("The RunAs user can't contain a semicolon."); },
    access: { permissions: "An API registration in BeyondInsight (allowing RAMP's source address) and a RunAs user in a group granted that key, with Password Safe System Management (Read) and Password Safe Account Management (Read) only: not Requestor or credential access. BeyondTrust documents that repeated password failures lock the RunAs user; RAMP stops at the first refusal. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no password is changed, tested or released.",
    calls: ["POST /api/public/v3/Auth/SignAppin (Authorization: PS-Auth key=...; runas=...; pwd=[...];) for a session cookie", "GET /api/public/v3/managedsystems?limit=1000&offset=...", "GET /api/public/v3/managedsystems/{id}/managedaccounts", "POST /api/public/v3/Auth/Signout"] } },
  { key: "mimecast_api", label: "Mimecast threat events (API 2.0 SIEM stream, read-only)", kind: "api", fields: [
    { key: "gateway", label: "API gateway", options: Object.keys(MIMECAST_GATEWAYS), help: "global (api.services.mimecast.com), or the US, UK or DE instance to keep traffic in that region", required: true },
    { key: "clientId", label: "API 2.0 application client ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
  ], access: { permissions: "A Mimecast API 2.0 application whose role has Security Events and Data Retrieval | Threat and Security Events (SIEM) | Read (Mimecast's requirement for the SIEM stream) and nothing else. Mimecast allows 300 calls an hour on this endpoint; each sync uses at most 20 per event type. Nothing is written: no message is released, held or remediated.",
    calls: ["POST /oauth/token (client_credentials; tokens last 30 minutes)", "GET /siem/v1/events/cg?types=url protect | attachment protect | impersonation protect&pageSize=100 (dateRangeStartsAt on the first sync, then nextPage from the last one), Accept: application/json"] } },
  { key: "mimecast_json", label: "Mimecast threat events (saved SIEM stream response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "mimecast", batch: fromMimecastEvents(mimecastPage(d).value, f.name) }; }) },
  { key: "xsoar_api", label: "Cortex XSOAR incidents (REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "XSOAR server URL", help: "https://xsoar.example.mil (XSOAR 6), or your XSOAR 8 API URL including its path, without a trailing slash", required: true },
    { key: "apiKeyEnv", label: "API key: environment variable name", help: "RMF_INTEG_..., sent in the Authorization header", secret: true, required: true },
    { key: "keyId", label: "API key ID (x-xdr-auth-id)", help: "Only for keys that need it (XSOAR 8); blank for XSOAR 6" },
    { key: "maxIncidents", label: "Most recently changed incidents to read each sync", help: "Default 5,000 (at most 50,000)" },
  ], validate: (cfg) => { if (cfg.maxIncidents?.trim() && !(Number(cfg.maxIncidents) >= 100 && Number(cfg.maxIncidents) <= 50000)) throw new Error("Incidents to read: 100 to 50,000."); if (cfg.keyId?.trim() && !/^\d+$/.test(cfg.keyId.trim())) throw new Error("The API key ID is a number."); },
    access: { permissions: "An API key (Settings, Integrations, API keys) of a user whose role can only read incidents: a key acts with its user's permissions. Nothing is written: no incident is changed, closed or run through a playbook.",
    calls: ["POST /incidents/search {\"filter\": {\"query\": \"-category:job\", \"page\": n, \"size\": 500, \"sort\": [{\"field\": \"modified\", \"asc\": false}]}}"] } },
  { key: "xsoar_json", label: "Cortex XSOAR incidents (saved /incidents/search response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "xsoar", batch: fromXsoarIncidents(xsoarPage(d).data, f.name) }; }) },
  { key: "soar_api", label: "Splunk SOAR events and cases (REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Splunk SOAR URL", help: "https://soar.example.mil, without a path", required: true },
    { key: "tokenEnv", label: "Automation user token: environment variable name", help: "RMF_INTEG_..., sent as ph-auth-token", secret: true, required: true },
    { key: "containerType", label: "Containers", options: ["all", "case"], help: "all: events and cases; case: cases only", required: true },
    { key: "labels", label: "Labels", help: "Comma-separated container labels to read (e.g. incident); blank reads every label" },
    { key: "maxContainers", label: "Newest containers to read each sync", help: "Default 5,000 (at most 50,000); each sync re-reads them so status changes come through" },
  ], validate: (cfg) => { if (cfg.maxContainers?.trim() && !(Number(cfg.maxContainers) >= 100 && Number(cfg.maxContainers) <= 50000)) throw new Error("Newest containers to read: 100 to 50,000."); },
    access: { permissions: "An Automation-type user's token (Administration, User Management, Users; Splunk notes the default Automation role is broad and suggests a role with only the permissions needed). Give it a role that can only view containers with the labels in scope. Restrict its Allowed IPs to RAMP's address. Nothing is written: no container is changed, no playbook or action runs.",
    calls: ["GET /rest/container?sort=id&order=desc&page_size=200&page=0.. (with _filter_container_type=\"case\" and _filter_label__in=[...] when chosen)"] } },
  { key: "soar_json", label: "Splunk SOAR containers (saved /rest/container response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "splunk_soar", batch: fromSoarContainers(soarPage(d).data, f.name) }; }) },
  { key: "tenable_ot_api", label: "Tenable OT Security assets, vulnerabilities and events (GraphQL API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Tenable OT Security URL", help: "https://ot.example.mil (the appliance), without a path", required: true },
    { key: "apiKeyEnv", label: "API key: environment variable name", help: "RMF_INTEG_..., sent as X-APIKeys: key=...", secret: true, required: true },
    { key: "events", label: "Read events (policy hits)", options: ["no", "yes"] },
    { key: "lookbackDays", label: "First sync reads events back (days)", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 365)) throw new Error("Event lookback: 1 to 365 days."); },
    access: { permissions: "An API key generated in Tenable OT Security (Local Settings, System Configuration, API Keys; at most 365 days). Tenable documents that a key has the same permissions as the user who created it, so create it as a read-only user. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no scan, query or policy runs.",
    calls: ["POST /graphql assets(filter: hidden = false, sort: risk, id; first: 200, after: cursor) with each asset's plugins", "POST /graphql plugins(first: 200, after: cursor) for descriptions, CVEs, CVSS and solutions", "POST /graphql events(sort: eventId newest first; first: 200, after: cursor) back to the last sync, when chosen"] } },
  { key: "delinea_secrets_api", label: "Delinea Secret Server secret health (REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Secret Server URL", help: "The address before /api and /oauth2, e.g. https://ss.example.mil/SecretServer (Delinea Platform: the URL under Settings > Secret Server Connection)", required: true },
    { key: "signIn", label: "Sign-in", options: ["Secret Server user", "Delinea Platform service user"], help: "Delinea Platform: a Client Credentials - Platform service account" },
    { key: "platformUrl", label: "Delinea Platform tenant URL", help: "https://<tenant>.delinea.app (Delinea Platform sign-in only)" },
    { key: "username", label: "User name (Delinea Platform: the client ID)", help: "A local or domain user (DOMAIN\\user)", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "flagManual", label: "Flag secrets with automatic password changing off", options: ["no", "yes"], required: true },
  ], access: { permissions: "A Secret Server user with List permission on the folders in scope (Search Secrets filters on List by default); it doesn't need View, Edit or Owner, and a secret summary carries no secret values. Nothing is written: no heartbeat or password change is started and no secret is checked out. With a Delinea Platform service user, give it List on the folders in scope in Secret Server, and add both the platform tenant host and the Secret Server host to the outbound allow list.",
    calls: ["POST /oauth2/token (grant_type=password), or with Delinea Platform: POST https://<tenant>/identity/api/oauth2/token/xpmplatform (client_credentials, scope xpmheadless)", "GET /api/v2/secrets?take=500&skip=...&filter.includeInactive=false&filter.permissionRequired=List"] } },
  { key: "delinea_secrets_json", label: "Delinea Secret Server secrets (saved Search Secrets response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "delinea", batch: fromDelineaSecrets(delineaSecretsPage(d).records, f.name) }; }) },
  { key: "cyberark_accounts_api", label: "CyberArk privileged accounts (PAM - Self-Hosted PVWA or Privilege Cloud, REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "PVWA or Privilege Cloud URL", help: "https://pvwa.example.mil, or https://<subdomain>.privilegecloud.cyberark.cloud (RAMP adds /PasswordVault/API/...), without a path", required: true },
    { key: "method", label: "Authentication method", options: ["Cyberark", "LDAP", "RADIUS", "Windows", "Privilege Cloud platform token"], required: true },
    { key: "identityTenant", label: "Identity tenant ID (Privilege Cloud)", help: "The <identity-tenant-id> in https://<identity-tenant-id>.id.cyberark.cloud; it may differ from the Privilege Cloud subdomain" },
    { key: "username", label: "User name (Privilege Cloud: the service user's login name)", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
  ], validate: (cfg) => { if (cfg.method === "Privilege Cloud platform token" && !/^[a-z0-9-]+$/i.test(cfg.identityTenant ?? "")) throw new Error("Enter the identity tenant ID (letters, digits and hyphens)."); },
    access: { permissions: "Self-hosted: a Vault user with the List Accounts permission (CyberArk's requirement for Get accounts) on the Safes in scope and nothing more: not Retrieve or Use accounts. Privilege Cloud: a service user created as CyberArk's \"Create an API token\" page describes (Is OAuth confidential client), in a role with the same List Accounts access on the Safes in scope; add both <identity-tenant-id>.id.cyberark.cloud and the Privilege Cloud host to the outbound allow list. The Get accounts response includes each account's secret field; RAMP drops it on receipt and never stores or shows it, but a user that cannot retrieve passwords is still the right choice. The number of accounts returned is capped by MaxDisplayedRecords in the PVWA configuration. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no password is changed, verified or reconciled.",
    calls: ["Self-hosted: POST /PasswordVault/API/auth/{method}/Logon/ (session token, 20 minutes by default)", "Privilege Cloud: POST https://<identity-tenant-id>.id.cyberark.cloud/oauth2/platformtoken (client_credentials; a 15-minute bearer token)", "GET /PasswordVault/API/Accounts?offset=...&limit=1000", "Self-hosted: POST /PasswordVault/API/Auth/Logoff/"] } },
  { key: "sonar_api", label: "SonarQube security issues (Web API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "SonarQube URL", help: "https://sonarcloud.io for SonarQube Cloud, or your SonarQube Server URL, without a trailing path", required: true },
    { key: "organization", label: "Organization key", help: "Required for SonarQube Cloud; leave blank for SonarQube Server" },
    { key: "tokenEnv", label: "User token: environment variable name", help: "RMF_INTEG_..., sent as Authorization: Bearer", secret: true, required: true },
    { key: "projects", label: "Project keys", help: "Comma-separated; blank reads every project the token can browse" },
  ], access: { permissions: "A user token of an account with the Browse permission on the projects in scope (SonarSource documents that api/issues/search requires Browse on the projects). Nothing is written: no issue is transitioned, assigned or commented.",
    calls: ["GET /api/projects/search?organization=...&ps=500 (when no project keys are given)", "GET /api/issues/search?componentKeys=<project>&impactSoftwareQualities=SECURITY&issueStatuses=OPEN,CONFIRMED,FALSE_POSITIVE,ACCEPTED,FIXED,DEFERRED&ps=500&p=..."] } },
  { key: "sonar_json", label: "SonarQube security issues (saved api/issues/search response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } const p = sonarIssuesPage(d); return { product: "sonarqube", batch: fromSonarIssues(p.issues, p.components, f.name) }; }) },
  { key: "bigfix_api", label: "HCL BigFix computers and relevant patches (REST API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "BigFix server URL", help: "https://bigfix.example.mil:52311 (the REST API is served by the BigFix server), without a path", required: true },
    { key: "username", label: "Console operator", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "scope", label: "Patch Fixlets", options: ["cve", "all"], help: "cve: only Fixlets that list CVEs (security patches); all: every relevant Fixlet with a default action", required: true },
    { key: "staleDays", label: "Client not reporting after (days)", help: "Default 7: a computer whose client last reported longer ago is flagged, and its patch results aren't re-checked" },
  ], validate: (cfg) => { if (cfg.staleDays?.trim() && !(Number(cfg.staleDays) >= 1 && Number(cfg.staleDays) <= 365)) throw new Error("Client not reporting after: 1 to 365 days."); },
    access: { permissions: "A BigFix Console operator. HCL's prerequisites for the REST API are the Can use REST API and Custom Content permissions set to Yes (Custom Content is required by HCL even though RAMP only reads); limit the operator's computer assignments to the computers in scope. The Web Reports service must be running. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no action is taken and no content is created.",
      calls: ["GET /api/query?relevance=<computers: id, last report time, operating system, agent version, ip addresses, hostname, name>&output=json", "GET /api/query?relevance=<patch Fixlets relevant somewhere: site, id, source severity, cve id list, source release date, name>&output=json", "GET /api/query?relevance=<relevant patch Fixlets of each computer>&output=json"] } },
  { key: "epo_api", label: "Trellix ePO - On-prem managed systems (Web API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "ePO server URL", help: "https://epo.example.mil:8443 (8443 is ePO's default), without a path", required: true },
    { key: "username", label: "User name", required: true },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "staleDays", label: "Agent not communicating after (days)", help: "Default 7: a managed system whose agent last communicated longer ago is flagged (RAMP's check)" },
  ], validate: (cfg) => { if (cfg.staleDays?.trim() && !(Number(cfg.staleDays) >= 1 && Number(cfg.staleDays) <= 365)) throw new Error("Agent not communicating after: 1 to 365 days."); },
    access: { permissions: "An ePO user whose permission sets let it view the System Tree groups in scope and run queries; Trellix documents that Web API commands follow the same role-based permissions as the console. Give it no edit or deploy permissions. For a DoD or private CA, start RAMP with NODE_EXTRA_CA_CERTS. Nothing is written: no agent is woken, no task runs and no policy changes.",
      calls: ["GET /remote/core.executeQuery?target=EPOLeafNode&select=(select EPOLeafNode.NodeName EPOLeafNode.LastUpdate EPOLeafNode.os EPOLeafNode.ManagedState EPOLeafNode.AgentVersion EPOLeafNode.AgentGUID EPOLeafNode.Tags EPOComputerProperties.ComputerName EPOComputerProperties.DomainName EPOComputerProperties.Description)&:output=json"] } },
  { key: "epo_json", label: "Trellix ePO managed systems (saved core.executeQuery JSON output)", kind: "file", accept: ".json,.txt",
    parse: (files, c) => files.map((f) => ({ product: c.product === "ess_hbss" ? "ess_hbss" : "trellix_epo", batch: fromEpoSystems(epoRows(text(f)), f.name, { days: Number(configOf(c).staleDays) || 7 }) })) },
  { key: "sailpoint_accounts_api", label: "SailPoint Identity Security Cloud accounts (v3 API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Tenant API URL", help: "https://{tenant}.api.identitynow.com (or your vanity domain), without a path", required: true },
    { key: "clientId", label: "Client ID (personal access token or API client)", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "campaigns", label: "Read certification campaigns (access reviews)", help: "Needs the idn:campaign:read scope (ORG_ADMIN, CERT_ADMIN or REPORT_ADMIN user level)", options: ["no", "yes"] },
  ], access: { permissions: "A personal access token (or API client) with the idn:accounts:read scope. SailPoint's specification lists the user levels that may list accounts as Org Admin, Source Admin, Source Sub-Admin and Helpdesk; SailPoint notes that admin APIs called with an API client's own grant often return 403, so a personal access token of the least of those levels is the usual choice. Nothing is written: no account is disabled, enabled, unlocked or correlated.",
    calls: ["POST /oauth/token (client_credentials)", "GET /v3/campaigns?limit=250&offset=... (when chosen; overdue access reviews are RAMP's check)", "GET /v3/accounts?limit=250&offset=...&count=true, paced under SailPoint's 100 requests per 10 seconds"] } },
  { key: "sailpoint_accounts_json", label: "SailPoint accounts (saved GET /v3/accounts response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } if (Array.isArray(d) && d.length && d.every((x) => x && typeof x === "object" && "deadline" in x && "status" in x && !("nativeIdentity" in x))) return { product: "sailpoint", batch: fromSailpointCampaigns(sailpointCampaigns(d), f.name) }; return { product: "sailpoint", batch: fromSailpointAccounts(sailpointAccounts(d), f.name) }; }) },
  { key: "proofpoint_tap_api", label: "Proofpoint TAP SIEM API (read-only)", kind: "api", fields: [
    { key: "principalEnv", label: "Service principal: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "secretEnv", label: "Service secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "events", label: "Events", options: ["issues", "all"], help: "issues: delivered messages and permitted clicks (Proofpoint's /v2/siem/issues); all: blocked ones as well", required: true },
    { key: "lookbackHours", label: "Hours to read on the first sync", help: "Default 24; Proofpoint keeps 7 days (168 hours)" },
  ], validate: (cfg) => { if (cfg.lookbackHours?.trim() && !(Number(cfg.lookbackHours) >= 1 && Number(cfg.lookbackHours) <= 167)) throw new Error("Hours to read on the first sync: 1 to 167."); },
    access: { permissions: "A TAP service principal and secret, created on the Settings page of the Threat Insight Dashboard and sent with HTTP Basic. Proofpoint allows 1,800 requests per rolling 24 hours (permitted clicks have their own pool); each sync uses one request per hour of events, at most 24. Nothing is written: no message is released or quarantined.",
      calls: ["GET https://tap-api-v2.proofpoint.com/v2/siem/issues (or /v2/siem/all)?format=json&threatStatus=active&threatStatus=cleared&threatStatus=falsePositive&interval=<start>/<end>, one hour per request (Proofpoint's maximum), from the end of the last sync"] } },
  { key: "proofpoint_tap_json", label: "Proofpoint TAP SIEM API response (saved JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "proofpoint", batch: fromTap(tapResponse(d), f.name) }; }) },
  { key: "ping_logs_api", label: "PingOne audit activities (Platform API, read-only)", kind: "api", fields: [
    { key: "region", label: "Region", options: Object.keys(PING_REGIONS), help: "Ping's region codes: NA (api.pingone.com), CA, EU, AU (com.au), SG, AP (asia)", required: true },
    { key: "envId", label: "Environment ID", required: true },
    { key: "clientId", label: "Worker application client ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "actionTypes", label: "Action types", help: `PingOne action types (RESOURCE.ACTION), separated by commas. Empty: RAMP's default set (${Object.keys(PING_LOG_EVENTS).length} lockout, denial, role, secret and device-fraud events)` },
    { key: "lookbackDays", label: "First sync reads back (days)", help: "Default 7" },
  ], validate: (cfg) => { if (cfg.envId && !/^[0-9a-f-]{36}$/i.test(cfg.envId)) throw new Error("The environment ID is a UUID."); if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 90)) throw new Error("First sync lookback: 1 to 90 days."); for (const t of (cfg.actionTypes ?? "").split(",").map((x) => x.trim()).filter(Boolean)) pingLogFilter("x", "x", t); },
    access: { permissions: "A PingOne worker application using the client credentials grant, with a role that carries the audit_reporting:read:activity permission (Ping's built-in roles list it as \"Read audit report and event data\") and nothing more. Ping documents a lower rate limit for /activities than other endpoints; RAMP pauses between requests. Nothing is written.",
    calls: ["POST https://auth.pingone.{region}/{envID}/as/token (client_credentials)", "GET https://api.pingone.{region}/v1/environments/{envID}/activities?filter=recordedAt gt \"...\" AND recordedAt lt \"...\" AND action.type eq \"...\"&limit=100, one action type at a time, following _links.next"] } },
  { key: "ping_logs_json", label: "PingOne audit activities (saved GET /activities response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "ping", batch: fromPingActivities(pingActivities(d).activities, f.name) }; }) },
  { key: "ping_users_api", label: "PingOne accounts (Platform API, read-only)", kind: "api", fields: [
    { key: "region", label: "Region", options: Object.keys(PING_REGIONS), help: "Ping's region codes: NA (api.pingone.com), CA, EU, AU (com.au), SG, AP (asia)", required: true },
    { key: "envId", label: "Environment ID", required: true },
    { key: "clientId", label: "Worker application client ID", required: true },
    { key: "clientSecretEnv", label: "Client secret: environment variable name", help: "RMF_INTEG_...", secret: true, required: true },
    { key: "inactiveDays", label: "Inactive after (days)", help: "Default 90: an enabled account with no sign-on in this many days is flagged (RAMP's check, for account reviews)" },
  ], validate: (cfg) => { if (cfg.inactiveDays?.trim() && !(Number(cfg.inactiveDays) >= 7 && Number(cfg.inactiveDays) <= 3650)) throw new Error("Inactive after: 7 to 3,650 days."); if (cfg.envId && !/^[0-9a-f-]{36}$/i.test(cfg.envId)) throw new Error("The environment ID is a UUID."); },
    access: { permissions: "A PingOne worker application using the client credentials grant; Ping documents that its tokens carry the application's role assignments, and that listing users needs the dir:read:user permission. Assign the least role that grants it in the environment (Ping's built-in roles include Identity Data Read-Only Admin; the pages read don't map permissions to roles, so check it in your console). Ping doesn't list a PingOne for Government domain on the pages read. Nothing is written: no user is changed or disabled.",
      calls: ["POST https://auth.pingone.{region}/{envID}/as/token (client_credentials)", "GET https://api.pingone.{region}/v1/environments/{envID}/users?limit=200, following _links.next.href when PingOne gives one"] } },
  { key: "ping_users_json", label: "PingOne accounts (saved users list response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } const p = pingUsersPage(d); return { product: "ping", batch: fromPingUsers(p.users, f.name, { days: 90 }) }; }) },
  { key: "okta_logs_api", label: "Okta System Log security events (Management API, read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "Okta org URL", help: "https://example.okta.com (or your Okta for Government org URL)", required: true },
    { key: "auth", label: "Sign-in", options: ["API token (SSWS)", "OAuth 2.0 service app (private key JWT)"], help: "Okta recommends OAuth 2.0 for service integrations" },
    { key: "tokenEnv", label: "API token: environment variable name", help: "RMF_INTEG_..., sent as SSWS (API token sign-in)", secret: true },
    { key: "clientId", label: "Service app client ID", help: "OAuth 2.0 sign-in" },
    { key: "privateKeyEnv", label: "Service app private key (PEM): environment variable name", help: "RMF_INTEG_..., the PEM with its line breaks (or \\n); OAuth 2.0 sign-in", secret: true },
    { key: "keyId", label: "Key ID (kid)", help: "The kid of the public key registered on the app (optional)" },
    { key: "eventTypes", label: "Event types", help: `Okta event types, separated by commas. Empty: RAMP's default set (${Object.keys(OKTA_LOG_EVENTS).length} security, lockout and privilege events)` },
    { key: "lookbackDays", label: "First sync reads back (days)", help: "Default 7; Okta keeps 90" },
  ], validate: (cfg) => { if (cfg.lookbackDays?.trim() && !(Number(cfg.lookbackDays) >= 1 && Number(cfg.lookbackDays) <= 90)) throw new Error("First sync lookback: 1 to 90 days."); if (cfg.eventTypes?.trim()) oktaLogFilter(cfg.eventTypes.split(",").map((x) => x.trim()).filter(Boolean)); },
    access: { permissions: "An Okta API token, which inherits the privileges of the admin account that creates it (Okta recommends a service account), with an admin role that can read the System Log (a read-only administrator) and nothing more. Or, as Okta recommends, an OAuth 2.0 service app with private key JWT client authentication, granted the okta.logs.read scope and an admin role that can read the System Log. A service app that requires DPoP isn't supported. Nothing is written.",
    calls: ["POST /oauth2/v1/token (client_credentials, scope okta.logs.read, private key JWT) when OAuth 2.0 is chosen", "GET /api/v1/logs?since=...&sortOrder=ASCENDING&limit=1000&filter=eventType eq \"...\" or ... (a polling request), then the Link header's rel=\"next\", saved between syncs as Okta recommends"] } },
  { key: "okta_logs_json", label: "Okta System Log events (saved GET /api/v1/logs response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "okta", batch: fromOktaLog(oktaLogEvents(d), f.name) }; }) },
  { key: "okta_users_json", label: "Okta accounts (saved GET /api/v1/users response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "okta", batch: fromOktaUsers(oktaUsers(d), f.name, { days: 90 }) }; }) },
  { key: "entra_users_json", label: "Microsoft Entra ID accounts (saved Graph users response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } const list = entraUsers(d);
      return { product: "entra_id", batch: fromEntraUsers(list, f.name, { days: 90, signIns: list.some((u) => u.signInActivity !== undefined) }) }; }) },
  { key: "graph_alerts_json", label: "Microsoft Graph security alerts (saved alerts_v2 response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.flatMap((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return fromGraphAlerts(graphAlerts(d), f.name); }) },
  { key: "intune_json", label: "Microsoft Intune managed devices (saved Graph managedDevices response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "intune", batch: fromIntuneDevices(intuneDevices(d), f.name) }; }) },
  { key: "qradar_api", label: "IBM QRadar offenses API (read-only)", kind: "api", fields: [
    { key: "baseUrl", label: "QRadar console URL", help: "https://qradar.example.mil", required: true },
    { key: "tokenEnv", label: "Authorized service token: environment variable name", help: "RMF_INTEG_..., sent in the SEC header", secret: true, required: true },
    { key: "lookbackDays", label: "Days of offenses on the first sync", help: "Default 7; later syncs continue from the latest update time" },
    { key: "includeClosed", label: "Closed offenses", options: ["skip", "include"] },
    { key: "pageSize", label: "Offenses per request", help: "Default 100 (the Range header)" },
    { key: "apiVersion", label: "API version", help: "Sent in the Version header. Default 29.0, the API this connector was built from; a console older than that answers with its latest version" },
  ], access: { permissions: "An authorized service (token) whose role and security profile let it read offenses on the networks and domains in scope. IBM's API reference doesn't name the capability for this endpoint; read access to offenses is what is used. Nothing is written: no offense is assigned, closed or noted.",
    calls: ["GET /api/siem/offenses with filter (last_updated_time, status) and the Range header", "GET /api/siem/source_addresses and /api/siem/local_destination_addresses with filter id in (...) and fields", "GET /api/siem/offense_types and /api/siem/offense_closing_reasons (names for the IDs)"] } },
  { key: "qradar_json", label: "IBM QRadar offenses (saved GET /api/siem/offenses response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "qradar", batch: fromQRadarOffenses(qradarOffenses(d), f.name) }; }) },
  { key: "crowdstrike_json", label: "CrowdStrike Falcon alerts (saved alerts entities response JSON)", kind: "file", accept: ".json",
    parse: (files) => files.map((f) => { let d: unknown; try { d = JSON.parse(text(f)); } catch { throw new Error(`${f.name} is not valid JSON.`); } return { product: "crowdstrike", batch: fromFalconAlerts(falconAlerts(d), f.name) }; }) },
  { key: "splunk_search_api", label: "Splunk search export (read-only; your search, mapped columns)", kind: "api", fields: [
    { key: "baseUrl", label: "Splunk management URL", help: "https://splunk.example.mil:8089 (the management port)", required: true },
    { key: "auth", label: "Sign-in", options: ["token", "basic"], required: true },
    { key: "tokenEnv", label: "Authentication token: environment variable name", help: "RMF_INTEG_... (token sign-in)", secret: true },
    { key: "username", label: "User name (basic sign-in)" },
    { key: "passwordEnv", label: "Password: environment variable name", help: "RMF_INTEG_... (basic sign-in)", secret: true },
    { key: "search", label: "Search", help: "Starts with search or a generating command, e.g. search index=notable | table _time rule_name urgency dest status. Commands that write data are refused.", required: true },
    { key: "lookbackDays", label: "Days of results on the first sync", help: "Default 7; later syncs continue from the last sync time" },
    { key: "overlapMinutes", label: "Minutes of overlap with the previous window", help: "Default 15. Each sync also re-reads this much before the last sync, so events indexed late (forwarder delay, notables written by scheduled searches) are still read; a Record ID column keeps the repeats together" },
    ...MAPPED_FIELDS,
  ], validate: (cfg) => { const p = splunkSearchProblem(cfg.search ?? ""); if (p) throw new Error(p); validateMapping(cfg as MappedConfig); },
    access: { permissions: "A Splunk user (or token for one) whose role can run searches over the indexes the search reads. Nothing is written: searches using commands that write or send data are refused.",
      calls: ["POST /services/search/v2/jobs/export with search, earliest_time, latest_time and output_mode=csv"] } },
  { key: "acas_app", label: "This app's Scans tab (ACAS / Nessus already imported per system)", kind: "internal" },
  { key: "stig_app", label: "This app's STIGs tab (checklists already imported per system)", kind: "internal" },
  { key: "analyst", label: "Analyst entries (created automatically)", kind: "internal" },
];
export const impl = (key: string) => IMPLS.find((i) => i.key === key) ?? null;

/* ---------- file imports ---------- */

/** Refuse to bring new data into a connector whose system has been decommissioned (the v1 scan and STIG routes do the same). */
export function assertSystemLive(c: Pick<Connector, "system_id">) {
  if (c.system_id && get<{ x: number }>("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NOT NULL", c.system_id)) throw new Error("This connector's system is decommissioned.");
}

export function importFiles(u: User | null, c: Connector, files: { name: string; data: Buffer }[], opts: { preview: boolean; force: boolean }) {
  assertSystemLive(c);
  const im = impl(c.impl);
  if (!im?.parse) throw new Error("This connector does not take files.");
  assertMarking(c.marking, `Connector "${c.name}"`);
  // Before anything is parsed, previewed or stored: checklist markings and spillage indicators (AC-4, IR-9).
  screenFiles(u, c, files);
  const hash = sha(Buffer.concat(files.map((f) => f.data)));
  const format = [...new Set(files.map((f) => detectFormat(f.name, f.data)))].join("; ");
  if (!opts.preview && !opts.force && alreadyImported(c.id, hash)) return { message: "These files were already imported by this connector; nothing changed. Tick \"import again\" to re-run them.", preview: null };
  let parsed: Parsed;
  try { parsed = im.parse(files, c); }
  catch (e) {
    if (!opts.preview) { const id = startRun(c, "import", u, { name: files.map((f) => f.name).join(", ").slice(0, 200), sha256: hash }, format); finishRun(c, id, "failed", {}, [e instanceof Error ? e.message : String(e)]); }
    throw e;
  }
  if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
  const runId = startRun(c, "import", u, { name: files.map((f) => f.name).join(", ").slice(0, 200), sha256: hash }, format);
  return { message: finish(c, runId, parsed, []), preview: null };
}

/** One summary line for an import or sync: what was added, updated, no longer detected and left for review. */
function resultText(verb: "Imported" | "Synced", status: string, totals: Record<string, number>, warnings: string[]) {
  return `${status === "partial" ? `Partly ${verb.toLowerCase()}` : verb}: ${totals.obs_new ?? 0} new and ${totals.obs_updated ?? 0} updated observation(s), ${totals.findings_new ?? 0} new finding(s)${totals.checks_passed ? ` (and ${totals.checks_passed} check(s) that passed or are not applicable)` : ""}, ${totals.assets_new ?? 0} new and ${totals.assets_matched ?? 0} matched asset(s)` +
    `${totals.not_detected ? `, ${totals.not_detected} no longer detected (pending verification)` : ""}${totals.refiled ? `, ${totals.refiled} observation(s) moved to a different finding because the source changed them` : ""}${totals.review ? `, ${totals.review} uncertain asset match(es) to review` : ""}.${warnings.length ? ` ${warnings.slice(0, 3).join(" ")}` : ""}`;
}

function finish(c: Connector, runId: number, parsed: Parsed, errors: string[], verb: "Imported" | "Synced" = "Imported") {
  const totals: Record<string, number> = {}, warnings: string[] = [...errors];
  for (const p of parsed) {
    const counts = ingest(c, runId, p.product, p.batch);
    for (const [k, v] of Object.entries(counts)) totals[k] = (totals[k] ?? 0) + v;
    warnings.push(...p.batch.warnings.map((w) => `${p.batch.sourceLabel}: ${w}`));
  }
  const status = errors.length ? "partial" : "ok";
  finishRun(c, runId, status, totals, warnings, parsed.map((p) => p.batch.sourceLabel).join(", "));
  return resultText(verb, status, totals, warnings);
}

export function summarizePreview(parsed: Parsed) {
  return parsed.map((p) => ({
    product: p.product, label: p.batch.sourceLabel, assets: p.batch.assets.length, warnings: p.batch.warnings,
    byType: p.batch.obs.reduce<Record<string, number>>((m, o) => ((m[o.type] = (m[o.type] ?? 0) + 1), m), {}),
    sample: p.batch.obs.slice(0, 8).map((o) => ({ type: o.type, title: o.title, severity: o.severity, severityOrig: o.severityOrig, open: o.open, asset: p.batch.assets.find((a) => a.ref === o.assetRef)?.fqdn ?? p.batch.assets.find((a) => a.ref === o.assetRef)?.ip ?? o.assetRef, cves: o.cves.slice(0, 3), stigRule: o.stigRule })),
  }));
}

/* ---------- this app's own scan and STIG data ---------- */

export function syncInternal(u: User | null, c: Connector) {
  assertSystemLive(c);
  if (!c.system_id) throw new Error("Set the system this connector reads from.");
  assertMarking(c.marking, `Connector "${c.name}"`);
  const runId = startRun(c, "sync", u, undefined, c.impl === "acas_app" ? "RAMP Scans tab" : "RAMP STIGs tab");
  try {
    let parsed: Parsed;
    if (c.impl === "acas_app") {
      const hosts = all<{ id: number; host_key: string; name: string; ip: string; fqdn: string; netbios: string; os: string; scan_end: string | null }>("SELECT * FROM scan_hosts WHERE system_id = ? AND superseded = 0", c.system_id);
      const assets: AssetObs[] = hosts.map((h) => emptyAsset({ ref: `h${h.id}`, hostname: normHost(h.name && !/^[\d.:]+$/.test(h.name) ? h.name : null), fqdn: normHost(h.fqdn), netbios: normHost(h.netbios), ip: h.ip || null, os: h.os || null }));
      const obs: Obs[] = all<{ host_id: number; plugin_id: number; plugin_name: string; family: string; severity: number; port: number; protocol: string; cves: string; iavm: string; cvss3: number | null; exploit: number; synopsis: string; solution: string; first_seen: string }>("SELECT f.* FROM scan_findings f JOIN scan_hosts h ON h.id = f.host_id WHERE h.system_id = ? AND h.superseded = 0", c.system_id).map((v) => emptyObs({
        type: "vulnerability", assetRef: `h${v.host_id}`, sourceId: `${v.plugin_id}|${v.port}|${v.protocol}`, pluginId: String(v.plugin_id), port: v.port, protocol: v.protocol, title: v.plugin_name, description: v.synopsis ?? "",
        severityOrig: `Nessus ${v.severity}`, severity: sevFromTenable(v.severity), cvss: v.cvss3 ?? null, cvssVersion: v.cvss3 != null ? "3.x" : null, cves: JSON.parse(v.cves || "[]"), exploit: v.exploit == null ? null : !!v.exploit,
        firstSeen: isoTime(v.first_seen), lastSeen: isoTime(hosts.find((h) => h.id === v.host_id)?.scan_end), open: true, remediation: v.solution || null, raw: { family: v.family, iavm: JSON.parse(v.iavm || "[]"), from: "Scans tab" },
      }));
      parsed = [{ product: "acas_app", batch: { assets, identities: [], obs, coverage: [{ assetRefs: assets.map((a) => a.ref), scope: "vuln" }], warnings: [], sourceLabel: "Scans tab" } }];
    } else {
      const cls = all<{ id: number; host_name: string; host_ip: string; host_fqdn: string; stig_id: string; stig_title: string }>("SELECT * FROM stig_checklists WHERE system_id = ? AND superseded = 0", c.system_id);
      parsed = cls.map((k) => {
        const fs = all<{ vuln_id: string; rule_id: string; rule_title: string; severity: string; severity_override: string; status: string; fix_text: string; ccis: string }>("SELECT * FROM stig_findings WHERE checklist_id = ?", k.id);
        return { product: "stig_viewer", batch: {
          assets: [emptyAsset({ ref: "h0", hostname: normHost(k.host_name), fqdn: normHost(k.host_fqdn), ip: k.host_ip || null })], identities: [],
          obs: fs.map((f) => emptyObs({ type: "configuration", assetRef: "h0", sourceId: `${k.stig_id}|${f.rule_id || f.vuln_id}`, title: f.rule_title, severityOrig: f.severity, severity: sevFromStig(f.severity_override || f.severity),
            stigRule: stigBase(f.rule_id), stigVulnId: f.vuln_id, ccis: JSON.parse(f.ccis || "[]"), statusOrig: f.status, open: f.status === "Open" ? true : f.status === "NotAFinding" || f.status === "Not_Applicable" ? false : null,
            remediation: f.fix_text || null, raw: { stigId: k.stig_id, stig: k.stig_title, from: "STIGs tab" } })),
          coverage: [{ assetRefs: ["h0"], scope: `config:${k.stig_id}` }], warnings: [], sourceLabel: `${k.host_name}: ${k.stig_title}` } };
      });
    }
    return finish(c, runId, parsed, [], "Synced");
  } catch (e) { finishRun(c, runId, "failed", {}, [e instanceof Error ? e.message : String(e)]); throw e; }
}

/* ---------- watched folders (scheduled exports) ---------- */

/** Files already imported from watched folders, by connector, name, size and time, so they aren't read again to hash them. */
const seenFiles = () => { const g = globalThis as typeof globalThis & { __rmfWatchSeen?: Set<string> }; if (!g.__rmfWatchSeen || g.__rmfWatchSeen.size > 50_000) g.__rmfWatchSeen = new Set(); return g.__rmfWatchSeen; };
const realOrNull = (p: string) => { try { return fs.statSync(p).isDirectory() ? fs.realpathSync(p) : null; } catch { return null; } };

/** Check a watched folder setting; empty means none. */
export function checkWatchDir(dir: string) {
  const p = watchProblem(process.env.RMF_IMPORT_ROOT, dir, dir.trim() ? realOrNull(dir.trim()) : null);
  if (p) throw new Error(p);
}

/** What is in a connector's watched folder now, without reading the files: for the connector page. */
export function watchedStatus(c: Connector) {
  const dir = configOf(c).watchDir;
  if (!dir) return null;
  const problem = watchProblem(process.env.RMF_IMPORT_ROOT, dir, realOrNull(dir));
  if (problem) return { dir, problem, candidates: 0, skipped: null };
  const entries = fs.readdirSync(dir, { withFileTypes: true }).map((e) => { const st = e.isFile() ? fs.statSync(nodePath.join(dir, e.name)) : null; return { name: e.name, isFile: e.isFile(), size: st?.size ?? 0, mtimeMs: st?.mtimeMs ?? 0 }; });
  const { files, skipped } = pickFiles(entries, impl(c.impl)?.accept, Date.now());
  return { dir, problem: null, candidates: files.length, skipped };
}

/**
 * Import each new file in the connector's watched folder, oldest first, one run per file. A file already imported
 * (same SHA-256) is skipped; a file that fails is recorded on its own run and the rest continue. Files are never
 * moved or deleted.
 */
export function syncWatched(u: User | null, c: Connector) {
  assertSystemLive(c);
  const dir = configOf(c).watchDir;
  if (!dir) throw new Error("This connector has no watched folder.");
  run("UPDATE integ_connectors SET last_attempt_at = datetime('now') WHERE id = ?", c.id);
  const real = realOrNull(dir), problem = watchProblem(process.env.RMF_IMPORT_ROOT, dir, real);
  if (problem) { run("UPDATE integ_connectors SET last_error = ? WHERE id = ?", problem.slice(0, 500), c.id); throw new Error(problem); }
  const entries = fs.readdirSync(real!, { withFileTypes: true }).map((e) => { const st = e.isFile() ? fs.statSync(nodePath.join(real!, e.name)) : null; return { name: e.name, isFile: e.isFile(), size: st?.size ?? 0, mtimeMs: st?.mtimeMs ?? 0 }; });
  const { files, skipped } = pickFiles(entries, impl(c.impl)?.accept, Date.now());
  let imported = 0, already = 0;
  const failed: string[] = [];
  for (const f of files) {
    const key = `${c.id}|${f.name}|${f.size}|${f.mtimeMs}`;
    if (seenFiles().has(key)) { already++; continue; }
    const data = fs.readFileSync(nodePath.join(real!, f.name));
    if (alreadyImported(c.id, sha(data))) { seenFiles().add(key); already++; continue; }
    try { importFiles(u, c, [{ name: f.name, data }], { preview: false, force: false }); imported++; seenFiles().add(key); }
    catch (e) { failed.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  if (!failed.length && imported === 0) run("UPDATE integ_connectors SET last_error = NULL WHERE id = ?", c.id);
  const extra = [skipped.settling ? `${skipped.settling} still being written (checked next time)` : "", skipped.tooBig ? `${skipped.tooBig} over 300 MB` : "", skipped.other ? `${skipped.other} of another type` : ""].filter(Boolean);
  return `Watched folder: ${imported} file(s) imported, ${already} already imported${failed.length ? `, ${failed.length} failed (${failed.slice(0, 2).join("; ")})` : ""}${extra.length ? `; skipped: ${extra.join(", ")}` : ""}. Each import is on its own run below.`;
}

/* ---------- the syslog receiver's spool ---------- */

/**
 * Import CEF and LEEF lines the receiver spooled since the last sync, at most 20 MB a run (the next run continues).
 * The cursor moves only after the lines are stored, so a failed run reads them again.
 */
export function syncSpool(u: User | null, c: Connector) {
  assertSystemLive(c);
  assertMarking(c.marking, `Connector "${c.name}"`);
  const r = readSpool(parseCursor(c.cursor));
  if (!r.text.trim()) { run("UPDATE integ_connectors SET last_attempt_at = datetime('now') WHERE id = ?", c.id); return "Nothing new in the spool."; }
  screenRecords(u, c, `${c.name}: spooled events`, r.text.split("\n").slice(0, 5000));
  const runId = startRun(c, "sync", u, { name: `spool to ${r.cursor?.file ?? "?"}:${r.cursor?.offset ?? 0}`, sha256: sha(Buffer.from(r.text)) }, `Syslog spool: ${detectFormat("spool.log", Buffer.from(r.text.slice(0, 262144)))}`);
  try {
    const msg = finish(c, runId, fromCefLeef(r.text, "Syslog receiver"), [], "Synced");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify(r.cursor), c.id);
    return msg;
  } catch (e) { finishRun(c, runId, "failed", {}, [e instanceof Error ? e.message : String(e)]); throw e; }
}

/* ---------- HTTP for API connectors: guarded, retried, rate-limit aware ---------- */

const SECRET_ENV = /^RMF_INTEG_[A-Z0-9_]{1,60}$/;
export function secret(c: Connector, field: string) {
  const name = configOf(c)[field] ?? "";
  if (!SECRET_ENV.test(name)) throw new Error(`Set "${field}" to the name of an environment variable that starts with RMF_INTEG_ (secrets are never stored in the database).`);
  const v = process.env[name];
  if (!v) throw new Error(`The environment variable ${name} is not set on the server.`);
  return v;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** The app's outbound rules: connected mode only, HTTPS, an allow-listed host, no redirects. */
export const guardedFetch: Fetcher = async (url, init) => {
  if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: API connectors are disabled. Use a file import connector instead.");
  const u = new URL(url);
  const allowed = (getSetting("allowed_hosts") ?? "").split(/[\s,]+/).filter(Boolean);
  if (u.protocol !== "https:") throw new Error("API connectors use HTTPS only.");
  if (!allowed.includes(u.hostname)) throw new Error(`Add ${u.hostname} to the outbound allow list (Settings & data) before this connector can reach it.`);
  return fetch(u, { ...init, redirect: "error", signal: AbortSignal.timeout(60_000) });
};

/**
 * Send a request with retries: network errors and 5xx back off (1, 2, 4 s); 429 waits for Retry-After (or 30 s, at
 * most 2 minutes). 401 and 403 are not retried. Error messages never include request headers or bodies.
 */
export async function request(f: Fetcher, url: string, init: RequestInit, what: string, attempts = 4): Promise<Response> {
  let last = "";
  for (let i = 0; i < attempts; i++) {
    let r: Response;
    try { r = await f(url, init); }
    catch (e) { last = e instanceof Error ? e.message : String(e); if (/allow list|Air-gapped|HTTPS only/.test(last)) throw e; await sleep(1000 * 2 ** i); continue; }
    if (r.ok) return r;
    if (r.status === 401 || r.status === 403) throw new Error(`${what}: HTTP ${r.status}. Check the credentials and that the account or application has read permission.`);
    if (r.status === 429) {
      const ra = r.headers.get("retry-after");
      const wait = ra ? (/^\d+$/.test(ra) ? Number(ra) * 1000 : Math.max(0, Date.parse(ra) - Date.now())) : 30_000;
      last = `HTTP 429 (rate limited)`; await sleep(Math.min(120_000, wait || 30_000)); continue;
    }
    if (r.status >= 500) { last = `HTTP ${r.status}`; await sleep(1000 * 2 ** i); continue; }
    const body = (await r.text()).slice(0, 300).replace(/\s+/g, " ");
    throw new Error(`${what}: HTTP ${r.status}${body ? ` (${body})` : ""}`);
  }
  throw new Error(`${what}: gave up after ${attempts} attempts (${last}).`);
}

/* ---------- Tenable Security Center ---------- */

function tscBase(c: Connector) { const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "").replace(/\/rest$/, ""); if (!/^https:\/\//.test(b)) throw new Error("Set the base URL (https://...)."); return `${b}/rest`; }
const tscHeaders = (c: Connector) => ({ "x-apikey": `accesskey=${secret(c, "accessKeyEnv")}; secretkey=${secret(c, "secretKeyEnv")};`, "Content-Type": "application/json", Accept: "application/json" });

async function tscJson(f: Fetcher, c: Connector, path: string, body?: unknown) {
  const r = await request(f, `${tscBase(c)}${path}`, { method: body ? "POST" : "GET", headers: tscHeaders(c), ...(body ? { body: JSON.stringify(body) } : {}) }, `Tenable.sc ${path}`);
  const j = await r.json() as { error_code?: number; error_msg?: string; response?: Record<string, unknown> };
  if (j.error_code) throw new Error(`Tenable.sc ${path}: error ${j.error_code}: ${j.error_msg ?? ""}`.trim());
  return asRecord(j.response);
}

/** One page of POST /rest/analysis, type vuln, tool vulndetails (per the Tenable.sc API documentation). */
function tscQuery(c: Connector, start: number, end: number) {
  const cfg = configOf(c), days = Number(cfg.lookbackDays) || 0;
  const filters = days > 0 ? [{ filterName: "lastSeen", operator: "=", value: `0:${days}` }] : [];
  return { type: "vuln", sourceType: cfg.sourceType || "cumulative", query: { type: "vuln", tool: "vulndetails", filters, startOffset: start, endOffset: end }, startOffset: start, endOffset: end };
}

/* ---------- Microsoft Defender for Endpoint ---------- */

const MDE: Record<string, { login: string; api: string; scope: string | null }> = {
  commercial: { login: "https://login.microsoftonline.com", api: "https://api.security.microsoft.com", scope: "https://api.securitycenter.microsoft.com/.default" },
  gcc: { login: "https://login.microsoftonline.com", api: "https://api-gcc.securitycenter.microsoft.us", scope: null },
  "gcc-high": { login: "https://login.microsoftonline.us", api: "https://api-gov.securitycenter.microsoft.us", scope: null },
  dod: { login: "https://login.microsoftonline.us", api: "https://api-gov.securitycenter.microsoft.us", scope: null },
};
async function mdeToken(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = MDE[cfg.cloud ?? "commercial"];
  if (!base) throw new Error("Choose the cloud.");
  const env = { ...base, login: (cfg.loginBase || base.login).replace(/\/+$/, ""), api: (cfg.apiBase || base.api).replace(/\/+$/, "") };
  if (!/^https:\/\//.test(env.login) || !/^https:\/\//.test(env.api)) throw new Error("Endpoint overrides must be https:// URLs.");
  const scope = cfg.scope || env.scope;
  if (!scope) throw new Error("Microsoft does not document the token scope for US Government clouds; enter the scope your tenant uses.");
  if (!/^[0-9a-f-]{36}$/i.test(cfg.tenantId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.clientId ?? "")) throw new Error("Enter the tenant ID and client ID (GUIDs).");
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv"), scope });
  const r = await request(f, `${env.login}/${cfg.tenantId}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }, "Defender sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Defender sign-in returned no access token.");
  return { token: j.access_token, api: env.api };
}
/** GET a Defender list with $top/$skip paging (the documented method), spacing calls to stay under 100 per minute. */
async function mdeList(f: Fetcher, t: { token: string; api: string }, path: string, query: string, max = 100_000) {
  const out: Record<string, unknown>[] = [];
  const top = 10_000;
  for (let skip = 0; skip < max; skip += top) {
    const r = await request(f, `${t.api}${path}?${query ? `${query}&` : ""}$top=${top}&$skip=${skip}`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, `Defender ${path}`).catch((e) => {
      if (/HTTP 404/.test(String(e)) && path === "/api/machines") return null; // documented: 404 when there are no recent machines
      throw e;
    });
    if (!r) break;
    const v = ((await r.json()) as { value?: Record<string, unknown>[] }).value ?? [];
    out.push(...v);
    if (v.length < top) break;
    await sleep(700);
  }
  return out;
}

/* ---------- Elastic Security ---------- */

function elasticUrl(c: Connector) {
  const cfg = configOf(c), b = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(b)) throw new Error("Set the Kibana URL (https://...).");
  const space = (cfg.space ?? "").trim();
  if (space && !/^[a-z0-9_-]{1,100}$/.test(space)) throw new Error("A Kibana space ID has lower-case letters, digits, hyphens and underscores.");
  return `${b}${space ? `/s/${space}` : ""}/api/detection_engine/signals/search`;
}
async function elasticSearch(f: Fetcher, c: Connector, body: unknown) {
  // kbn-xsrf: Kibana's general rule for non-GET API calls; the operation page doesn't list it, and Kibana accepts it either way.
  const r = await request(f, elasticUrl(c), { method: "POST", headers: { Authorization: `ApiKey ${secret(c, "apiKeyEnv")}`, "Content-Type": "application/json", "kbn-xsrf": "true", Accept: "application/json" }, body: JSON.stringify(body) }, "Elastic alerts search");
  return await r.json() as Record<string, unknown>;
}

/* ---------- Microsoft Sentinel ---------- */

const SENTINEL: Record<string, { login: string; arm: string; scope: string | null }> = {
  commercial: { login: "https://login.microsoftonline.com", arm: "https://management.azure.com", scope: "https://management.azure.com/.default" },
  usgov: { login: "https://login.microsoftonline.us", arm: "https://management.usgovcloudapi.net", scope: null },
};
async function sentinelToken(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = SENTINEL[cfg.cloud ?? "commercial"];
  if (!base) throw new Error("Choose the cloud.");
  const scope = cfg.scope || base.scope;
  if (!scope) throw new Error("Microsoft's pages don't state the Azure Government token scope for Resource Manager; enter the scope your tenant uses.");
  if (!/^[0-9a-f-]{36}$/i.test(cfg.tenantId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.clientId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.subscriptionId ?? "")) throw new Error("Enter the tenant, client and subscription IDs (GUIDs).");
  if (!/^[-\w._()]{1,90}$/.test(cfg.resourceGroup ?? "") || !/^[A-Za-z0-9][A-Za-z0-9-]+[A-Za-z0-9]$/.test(cfg.workspace ?? "")) throw new Error("Enter the resource group and workspace names.");
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv"), scope });
  const r = await request(f, `${base.login}/${cfg.tenantId}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }, "Sentinel sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Sentinel sign-in returned no access token.");
  const url = `${base.arm}/subscriptions/${cfg.subscriptionId}/resourceGroups/${encodeURIComponent(cfg.resourceGroup)}/providers/Microsoft.OperationalInsights/workspaces/${encodeURIComponent(cfg.workspace)}/providers/Microsoft.SecurityInsights/incidents?api-version=2025-09-01`;
  return { token: j.access_token, url };
}

/**
 * A newest-first read stopped by its page limit before reaching the last sync's point: what was read is kept and the
 * cursor moves to the newest item (the next sync can't page back to the gap), so the run is partial and names the gap.
 */
function capGap(what: string, n: number, since: string, times: string[]) {
  const oldest = times.filter(Boolean).sort()[0] ?? "?";
  return `Stopped at the page limit after ${n} ${what}: those changed between ${since} and ${oldest} were not read. Shorten the schedule so each sync has fewer to read, or export that period and import the file.`;
}

/* ---------- Microsoft Intune (Graph) ---------- */

async function graphToken(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = GRAPH_CLOUDS[cfg.cloud ?? "commercial"];
  if (!base) throw new Error("Choose the cloud.");
  const scope = cfg.scope || base.scope;
  if (!scope) throw new Error("Microsoft's pages don't state the Graph token scope for GCC High or DoD; enter the scope your tenant uses.");
  if (!/^[0-9a-f-]{36}$/i.test(cfg.tenantId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.clientId ?? "")) throw new Error("Enter the tenant and client IDs (GUIDs).");
  const r = await request(f, `${base.login}/${cfg.tenantId}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv"), scope }) }, "Graph sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Graph sign-in returned no access token.");
  return { token: j.access_token, url: `${base.graph}/v1.0/deviceManagement/managedDevices`, graph: base.graph };
}

/* ---------- Qualys ---------- */

function qualysBase(c: Connector) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(b)) throw new Error("Set your platform's API server URL (https://qualysapi..., without a path).");
  return b;
}
function qualysHeaders(c: Connector) {
  const cfg = configOf(c);
  if (!cfg.username) throw new Error("Enter the user name.");
  // Qualys requires X-Requested-With on every call.
  return { Authorization: `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`, "X-Requested-With": "RAMP integration (read-only)", Accept: "application/xml" };
}

/* ---------- Prisma Cloud ---------- */

function prismaBase(c: Connector) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(b)) throw new Error("Set your stack's API URL (https://api..., without a path).");
  return b;
}
/** A session: the JWT from POST /login, extended (GET /auth_token/extend) when it is older than eight minutes; Prisma Cloud's tokens last ten. */
async function prismaSession(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = prismaBase(c);
  const r = await request(f, `${base}/login`, { method: "POST", headers: { "Content-Type": "application/json; charset=UTF-8", Accept: "application/json; charset=UTF-8" },
    body: JSON.stringify({ username: secret(c, "accessKeyEnv"), password: secret(c, "secretKeyEnv"), ...(cfg.prismaId ? { prismaId: cfg.prismaId } : {}) }) }, "Prisma Cloud login");
  const j = await r.json() as { token?: string };
  if (!j.token) throw new Error("Prisma Cloud login returned no token.");
  let token = j.token, at = Date.now();
  return {
    base,
    async headers() {
      if (Date.now() - at > 8 * 60_000) {
        const x = await (await request(f, `${base}/auth_token/extend`, { headers: { "x-redlock-auth": token, Accept: "application/json" } }, "Prisma Cloud session")).json() as { token?: string };
        if (x.token) { token = x.token; at = Date.now(); }
      }
      return { "x-redlock-auth": token, Accept: "application/json" };
    },
  };
}

/* ---------- Rapid7 InsightVM / Nexpose ---------- */

function rapid7Base(c: Connector) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(b)) throw new Error("Set the Security Console URL (https://host:port, without a path).");
  return b;
}
function rapid7Headers(c: Connector) {
  const cfg = configOf(c);
  if (!cfg.username) throw new Error("Enter the user name.");
  return { Authorization: `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`, Accept: "application/json", ...(cfg.tokenEnv ? { Token: secret(c, "tokenEnv") } : {}) };
}
async function rapid7All(f: Fetcher, c: Connector, path: string, what: string, maxPages: number) {
  const out: Record<string, unknown>[] = [];
  let page = 0, total = 1;
  for (; page < total && page < maxPages; page++) {
    const r = await request(f, `${rapid7Base(c)}${path}${path.includes("?") ? "&" : "?"}page=${page}&size=500`, { headers: rapid7Headers(c) }, what);
    const p = r7Page(await r.json());
    out.push(...p.resources); total = p.totalPages;
  }
  return { items: out, complete: page >= total };
}

/* ---------- GitHub Advanced Security ---------- */

function githubBase(c: Connector) {
  const b = (configOf(c).baseUrl || "https://api.github.com").replace(/\/+$/, "");
  if (!/^https:\/\//.test(b)) throw new Error("Set the API URL (https://...).");
  return b;
}
const githubHeaders = (c: Connector) => ({ Authorization: `Bearer ${secret(c, "tokenEnv")}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": configOf(c).apiVersion || "2026-03-10" });
const GH_PATHS: Record<GhKind, string> = { code: "code-scanning/alerts", dependabot: "dependabot/alerts", secret: "secret-scanning/alerts" };
/** The state values GitHub documents for each list's state filter. */
const GH_STATES: Record<GhKind, string[]> = { code: ["open", "closed"], dependabot: ["auto_dismissed,dismissed,fixed,open"], secret: ["open", "resolved"] };

/* ---------- Microsoft Defender for Cloud (Resource Manager) ---------- */

async function armToken(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = SENTINEL[cfg.cloud ?? "commercial"];
  if (!base) throw new Error("Choose the cloud.");
  const scope = cfg.scope || base.scope;
  if (!scope) throw new Error("Microsoft's pages don't state the Azure Government token scope for Resource Manager; enter the scope your tenant uses.");
  if (!/^[0-9a-f-]{36}$/i.test(cfg.tenantId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.clientId ?? "") || !/^[0-9a-f-]{36}$/i.test(cfg.subscriptionId ?? "")) throw new Error("Enter the tenant, client and subscription IDs (GUIDs).");
  const r = await request(f, `${base.login}/${cfg.tenantId}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv"), scope }) }, "Resource Manager sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Resource Manager sign-in returned no access token.");
  return { token: j.access_token, sub: `${base.arm}/subscriptions/${cfg.subscriptionId}/providers/Microsoft.Security` };
}
async function armList(f: Fetcher, token: string, first: string, what: string, maxPages: number) {
  const out: Record<string, unknown>[] = [];
  let url: string | null = first, pages = 0;
  for (; url && pages < maxPages; pages++) {
    const r = await request(f, url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } }, what);
    const j = await r.json() as { value?: unknown; nextLink?: string };
    out.push(...armValues(j));
    url = sameHostLink(j.nextLink, first);
  }
  return { items: out, more: !!url };
}

/* ---------- Tenable Vulnerability Management ---------- */

function tenableBase(c: Connector) {
  const b = (configOf(c).baseUrl || "https://cloud.tenable.com").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(b)) throw new Error("Set the Tenable URL (https://host, without a path).");
  return b;
}
const tenableHeaders = (c: Connector) => ({ "X-ApiKeys": `accessKey=${secret(c, "accessKeyEnv")};secretKey=${secret(c, "secretKeyEnv")};`, Accept: "application/json" });

/**
 * Wait for an export, at most `waitMs`, then download its finished chunks. Returns the vulnerabilities and whether the
 * export finished; one still running is picked up again by the next sync.
 */
async function tenableCollect(f: Fetcher, c: Connector, uuid: string, waitMs: number) {
  const base = tenableBase(c), until = Date.now() + waitMs;
  for (;;) {
    const st = await (await request(f, `${base}/vulns/export/${encodeURIComponent(uuid)}/status`, { headers: tenableHeaders(c) }, "Tenable export status")).json() as { status?: string; chunks_available?: number[] };
    if (st.status === "CANCELLED" || st.status === "ERROR") throw new Error(`Tenable export ${uuid} ended ${st.status}${st.status === "ERROR" ? " (Tenable advises retrying)" : " (cancelled by an administrator)"}.`);
    if (st.status === "FINISHED") {
      const out: Record<string, unknown>[] = [];
      for (const id of (st.chunks_available ?? []).filter((x) => Number.isInteger(x))) pushAll(out, tenableChunk(await (await request(f, `${base}/vulns/export/${encodeURIComponent(uuid)}/chunks/${id}`, { headers: tenableHeaders(c) }, "Tenable export chunk")).json()));
      return { done: true, vulns: out };
    }
    if (Date.now() >= until) return { done: false, vulns: [] as Record<string, unknown>[] };
    await sleep(5000);
  }
}

/* ---------- Okta ---------- */

function oktaBase(c: Connector) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(b)) throw new Error("Set the Okta org URL (https://your-org.okta.com, without a path).");
  return b;
}
/** Okta sign-in: an API token (SSWS), or an OAuth 2.0 service app's private key JWT exchanged for a one-hour access token. */
async function oktaHeaders(f: Fetcher, c: Connector, scope: string): Promise<Record<string, string>> {
  const cfg = configOf(c);
  if (!/^OAuth/.test(cfg.auth ?? "")) return { Authorization: `SSWS ${secret(c, "tokenEnv")}`, Accept: "application/json" };
  if (!cfg.clientId) throw new Error("Enter the service app's client ID.");
  const tokenUrl = `${oktaBase(c)}/oauth2/v1/token`;
  const assertion = oktaClientAssertion(cfg.clientId, tokenUrl, secret(c, "privateKeyEnv"), { kid: cfg.keyId?.trim() || undefined });
  const r = await f(tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", scope, client_assertion_type: OKTA_ASSERTION_TYPE, client_assertion: assertion }) });
  const j = await r.json().catch(() => ({})) as { access_token?: string; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) {
    const why = `${j.error ?? `HTTP ${r.status}`}${j.error_description ? `: ${String(j.error_description).slice(0, 200)}` : ""}`;
    if (/dpop/i.test(why)) throw new Error(`Okta OAuth sign-in: ${why}. The service app asks for DPoP, which RAMP doesn't send; turn that requirement off on the app, or use an API token.`);
    throw new Error(`Okta OAuth sign-in: ${why}. Check the client ID, the registered public key and that ${scope} is granted to the app.`);
  }
  return { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" };
}

/* ---------- Symantec DLP ---------- */

function symdlpClient(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/ProtectManager(\/webservices\/v2)?$/i, "");
  if (!/^https:\/\/[^/?#]+$/.test(base)) throw new Error("Set the Enforce Server address (https://host[:port], without a path).");
  if (!cfg.username) throw new Error("Enter the API user name.");
  const basic = `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`;
  let cookie = "", first = true;
  const list = async (body: unknown) => {
    const r = await request(f, `${base}/ProtectManager/webservices/v2/incidents`, { method: "POST", headers: { Authorization: basic, ...(cookie ? { Cookie: cookie } : {}), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) }, "Symantec DLP incidents", first ? 1 : 4);
    first = false;
    const sc = (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [r.headers.get("set-cookie") ?? ""]).map((x) => x.split(";")[0].trim()).find((x) => /^JSESSIONID=/i.test(x));
    if (sc) cookie = sc;
    return symdlpIncidents(await r.json());
  };
  return { list };
}

/* ---------- Forcepoint DLP ---------- */

function forcepointClient(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/dlp\/rest\/v1$/i, "");
  if (!/^https:\/\/[^/?#]+$/.test(base)) throw new Error("Set the DLP Manager address (https://host:port, without a path).");
  if (!cfg.username) throw new Error("Enter the Application administrator user name.");
  let refresh = "", access = "", at = 0;
  const token = async () => {
    if (!refresh) {
      const j = await (await request(f, `${base}/dlp/rest/v1/auth/refresh-token`, { method: "POST", headers: { username: cfg.username!, password: secret(c, "passwordEnv"), Accept: "application/json" } }, "Forcepoint DLP sign-in", 1)).json() as { refresh_token?: string; access_token?: string };
      if (!j.refresh_token) throw new Error("Forcepoint DLP sign-in returned no refresh token.");
      refresh = j.refresh_token; access = j.access_token ?? ""; at = Date.now();
    }
    if (!access || Date.now() - at > 720_000) {
      const j = await (await request(f, `${base}/dlp/rest/v1/auth/access-token`, { method: "POST", headers: { "refresh-token": `Bearer ${refresh}`, Accept: "application/json" } }, "Forcepoint DLP access token", 1)).json() as { access_token?: string };
      if (!j.access_token) throw new Error("Forcepoint DLP returned no access token.");
      access = j.access_token; at = Date.now();
    }
    return access;
  };
  const incidents = async (type: string, from: number, to: number) => {
    try {
      const r = await request(f, `${base}/dlp/rest/v1/incidents`, { method: "POST", headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ type, from_date: fpDate(from), to_date: fpDate(to), sort_by: "INSERT_DATE" }) }, "Forcepoint DLP incidents");
      return fpIncidents(await r.json());
    } catch (e) { if (e instanceof Error && /: HTTP 420\b/.test(e.message)) return { incidents: [], total: 0, returned: 0 }; throw e; }
  };
  return { incidents };
}

/* ---------- Nozomi Networks OpenAPI ---------- */

async function nozomiQuery(f: Fetcher, c: Connector, query: string, what: string) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/?#]+$/.test(base)) throw new Error("Set the Guardian or CMC address (https://host, without a path).");
  if (!cfg.username) throw new Error("Enter the OpenAPI user name.");
  const auth = Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64");
  const r = await request(f, `${base}/api/open/query/do?query=${encodeURIComponent(query)}`, { headers: { Authorization: `Basic ${auth}`, Accept: "application/json" } }, what);
  return nozomiRows(await r.json());
}

/* ---------- Forescout Web API ---------- */

function forescoutClient(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/api$/i, "");
  if (!/^https:\/\/[^/?#]+$/.test(base)) throw new Error("Set the Enterprise Manager address (https://host, without a path).");
  if (!cfg.username) throw new Error("Enter the Web API user name.");
  let token = "", at = 0;
  const get = async (path: string, what: string) => {
    if (!token || Date.now() - at > 240000) {
      const r = await request(f, `${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ username: cfg.username!, password: secret(c, "passwordEnv") }) }, "Forescout Web API login", 1);
      token = (await r.text()).trim(); at = Date.now();
      if (!token || /\s/.test(token)) throw new Error("Forescout Web API login returned no token.");
    }
    const r = await request(f, `${base}${path}`, { headers: { Authorization: token, Accept: "application/hal+json" } }, what);
    return fsJson(await r.text());
  };
  return { get };
}

/* ---------- Tanium Gateway ---------- */

async function taniumGql(f: Fetcher, c: Connector, query: string, variables: Record<string, unknown>) {
  const base = (configOf(c).baseUrl ?? "").replace(/\/+$/, "").replace(/\/plugin\/products\/gateway\/graphql$/i, "");
  if (!/^https:\/\/[^/?#]+$/.test(base)) throw new Error("Set the Gateway address (https://host, without a path).");
  const r = await request(f, `${base}/plugin/products/gateway/graphql`, { method: "POST", headers: { session: secret(c, "tokenEnv"), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query, variables }) }, "Tanium Gateway");
  return await r.json();
}

/* ---------- BeyondTrust Password Safe ---------- */

async function beyondTrustSession<T>(f: Fetcher, c: Connector, work: (api: string, headers: Record<string, string>) => Promise<T>): Promise<T> {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/api\/public\/v3$/i, "");
  if (!/^https:\/\/[^?#]+$/.test(base)) throw new Error("Set the BeyondInsight URL (https://host/BeyondTrust).");
  if (!cfg.runAs) throw new Error("Enter the RunAs user.");
  const api = `${base}/api/public/v3`;
  const auth = `PS-Auth key=${secret(c, "apiKeyEnv")}; runas=${cfg.runAs};${cfg.passwordEnv ? ` pwd=[${secret(c, "passwordEnv")}];` : ""}`;
  const r = await request(f, `${api}/Auth/SignAppin`, { method: "POST", headers: { Authorization: auth, Accept: "application/json" } }, "Password Safe sign-in", 1);
  const cookies = (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [r.headers.get("set-cookie") ?? ""]).map((x) => x.split(";")[0].trim()).filter(Boolean);
  if (!cookies.length) throw new Error("Password Safe sign-in returned no session cookie.");
  const headers = { Cookie: cookies.join("; "), Accept: "application/json" };
  try { return await work(api, headers); }
  finally { await f(`${api}/Auth/Signout`, { method: "POST", headers }).catch(() => undefined); }
}

/* ---------- Mimecast ---------- */

async function mimecastSession(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = MIMECAST_GATEWAYS[cfg.gateway ?? ""];
  if (!base) throw new Error("Choose the API gateway.");
  if (!cfg.clientId) throw new Error("Enter the client ID.");
  const r = await request(f, `${base}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv"), grant_type: "client_credentials" }) }, "Mimecast sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Mimecast returned no access token.");
  return { base, headers: { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" } };
}

/* ---------- Cortex XSOAR ---------- */

function xsoarPost(f: Fetcher, c: Connector, page: number, size: number) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^?#]+$/.test(base)) throw new Error("Set the XSOAR server URL (https://...).");
  const headers: Record<string, string> = { Authorization: secret(c, "apiKeyEnv"), "Content-Type": "application/json", Accept: "application/json" };
  if (cfg.keyId?.trim()) headers["x-xdr-auth-id"] = cfg.keyId.trim();
  return request(f, `${base}/incidents/search`, { method: "POST", headers, body: JSON.stringify(xsoarSearch(page, size)) }, "Cortex XSOAR incidents search");
}

/* ---------- Splunk SOAR ---------- */

function soarUrl(c: Connector, page: number, size: number) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the Splunk SOAR URL (https://host, without a path).");
  const q = new URLSearchParams({ sort: "id", order: "desc", page_size: String(size), page: String(page) });
  if (cfg.containerType === "case") q.set("_filter_container_type", '"case"');
  const labels = (cfg.labels ?? "").split(",").map((x) => x.trim()).filter((x) => /^[\w .-]+$/.test(x));
  if (labels.length) q.set("_filter_label__in", `[${labels.map((l) => JSON.stringify(l)).join(", ")}]`);
  return `${base}/rest/container?${q}`;
}
const soarHeaders = (c: Connector) => ({ "ph-auth-token": secret(c, "tokenEnv"), Accept: "application/json" });

/* ---------- Tenable OT Security ---------- */

async function totQuery(f: Fetcher, c: Connector, query: string, variables: Record<string, unknown>, model: "assets" | "plugins") {
  const base = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the Tenable OT Security URL (https://host, without a path).");
  const r = await request(f, `${base}/graphql`, { method: "POST", headers: { "X-APIKeys": `key=${secret(c, "apiKeyEnv")}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query, variables }) }, "Tenable OT GraphQL");
  return totPage(await r.json(), model);
}

/* ---------- Delinea Secret Server ---------- */

async function delineaSession(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/api$/i, "");
  if (!/^https:\/\/[^?#]+$/.test(base)) throw new Error("Set the Secret Server URL (https://host/SecretServer).");
  if (!cfg.username) throw new Error("Enter the user name.");
  if (cfg.signIn === "Delinea Platform service user") {
    // Delinea's "Using Secret Server APIs from the Platform": a platform token for the service account, sent as Bearer to the
    // Secret Server API.
    const platform = (cfg.platformUrl ?? "").replace(/\/+$/, "");
    if (!/^https:\/\/[^/?#]+$/.test(platform)) throw new Error("Set the Delinea Platform tenant URL (https://<tenant>.delinea.app, without a path).");
    const t = await request(f, `${platform}/identity/api/oauth2/token/xpmplatform`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.username, client_secret: secret(c, "passwordEnv"), scope: "xpmheadless" }) }, "Delinea Platform sign-in", 1);
    const tj = await t.json() as { access_token?: string };
    if (!tj.access_token) throw new Error("Delinea Platform returned no access token.");
    return { base, headers: { Authorization: `Bearer ${tj.access_token}`, Accept: "application/json" } };
  }
  const r = await request(f, `${base}/oauth2/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "password", username: cfg.username, password: secret(c, "passwordEnv") }) }, "Secret Server sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("Secret Server returned no access token.");
  return { base, headers: { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" } };
}

/* ---------- CyberArk PAM - Self-Hosted ---------- */

const CYBERARK_METHODS = new Set(["Cyberark", "LDAP", "RADIUS", "Windows", "Privilege Cloud platform token"]);
async function cyberarkSession<T>(f: Fetcher, c: Connector, work: (base: string, headers: Record<string, string>) => Promise<T>): Promise<T> {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "").replace(/\/PasswordVault$/i, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the PVWA URL (https://host, without a path).");
  if (!CYBERARK_METHODS.has(cfg.method ?? "")) throw new Error("Choose the authentication method.");
  if (!cfg.username) throw new Error("Enter the user name.");
  if (cfg.method === "Privilege Cloud platform token") {
    // CyberArk's "Create an API token": a service user (Is OAuth confidential client) exchanges its login and password for a
    // platform token, sent as Authorization: Bearer to the Privilege Cloud (Gen 2) API. No logoff applies.
    if (!/^[a-z0-9-]+$/i.test(cfg.identityTenant ?? "")) throw new Error("Enter the identity tenant ID.");
    const t = await request(f, `https://${cfg.identityTenant}.id.cyberark.cloud/oauth2/platformtoken`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.username, client_secret: secret(c, "passwordEnv") }) }, "CyberArk platform token", 1);
    const j = await t.json() as { access_token?: string };
    if (!j.access_token) throw new Error("CyberArk returned no platform token.");
    return await work(base, { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" });
  }
  const r = await request(f, `${base}/PasswordVault/API/auth/${cfg.method}/Logon/`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ username: cfg.username, password: secret(c, "passwordEnv") }) }, "CyberArk logon");
  const token = await r.json() as unknown;
  if (typeof token !== "string" || !token) throw new Error("CyberArk logon returned no session token.");
  const headers = { Authorization: token, Accept: "application/json" };
  try { return await work(base, headers); }
  finally { await f(`${base}/PasswordVault/API/Auth/Logoff/`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" } }).catch(() => undefined); }
}

/* ---------- SonarQube ---------- */

function sonarGet(f: Fetcher, c: Connector, path: string, params: Record<string, string>, what: string) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^?#]+$/.test(base)) throw new Error("Set the SonarQube URL (https://sonarcloud.io, or your server's URL).");
  const q = new URLSearchParams({ ...params, ...(cfg.organization ? { organization: cfg.organization } : {}) });
  return request(f, `${base}${path}?${q}`, { headers: { Authorization: `Bearer ${secret(c, "tokenEnv")}`, Accept: "application/json" } }, what);
}

/* ---------- HCL BigFix ---------- */

async function bigfixQuery(f: Fetcher, c: Connector, relevance: string) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the BigFix server URL (https://host:52311, without a path).");
  if (!cfg.username) throw new Error("Enter the console operator.");
  // encodeURIComponent, not form encoding: HCL documents that a + in a relevance query isn't read correctly.
  const r = await request(f, `${base}/api/query?relevance=${encodeURIComponent(relevance)}&output=json`, { headers: { Authorization: `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`, Accept: "application/json" } }, "BigFix REST API query");
  return bigfixResult(await r.json());
}

/* ---------- Trellix ePO ---------- */

function epoQuery(f: Fetcher, c: Connector, where?: string) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the ePO server URL (https://host:8443, without a path).");
  if (!cfg.username) throw new Error("Enter the user name.");
  const q = new URLSearchParams({ target: "EPOLeafNode", select: `(select ${EPO_SELECT.join(" ")})`, ...(where ? { where } : {}), ":output": "json" });
  return request(f, `${base}/remote/core.executeQuery?${q}`, { headers: { Authorization: `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`, Accept: "application/json, text/plain" } }, "ePO Web API");
}

/* ---------- SailPoint Identity Security Cloud ---------- */

async function sailpointSession(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(base)) throw new Error("Set the tenant API URL (https://{tenant}.api.identitynow.com, without a path).");
  if (!cfg.clientId) throw new Error("Enter the client ID.");
  const r = await request(f, `${base}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv") }) }, "SailPoint sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("SailPoint sign-in returned no access token.");
  return { base, headers: { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" } };
}

/* ---------- Proofpoint TAP ---------- */

const TAP = "https://tap-api-v2.proofpoint.com";
function tapGet(f: Fetcher, c: Connector, interval: string) {
  const cfg = configOf(c);
  const q = new URLSearchParams({ format: "json", interval });
  // Without threatStatus Proofpoint returns active and cleared only; falsePositive is asked for so those close.
  for (const st of ["active", "cleared", "falsePositive"]) q.append("threatStatus", st);
  return request(f, `${TAP}/v2/siem/${cfg.events === "all" ? "all" : "issues"}?${q}`, { headers: { Authorization: `Basic ${Buffer.from(`${secret(c, "principalEnv")}:${secret(c, "secretEnv")}`).toString("base64")}`, Accept: "application/json" } }, "Proofpoint TAP SIEM API");
}

/* ---------- PingOne ---------- */

async function pingSession(f: Fetcher, c: Connector) {
  const cfg = configOf(c), tld = PING_REGIONS[cfg.region ?? ""];
  if (!tld) throw new Error("Choose the region.");
  if (!/^[0-9a-f-]{36}$/i.test(cfg.envId ?? "")) throw new Error("Enter the environment ID (a UUID).");
  if (!cfg.clientId) throw new Error("Enter the worker application's client ID.");
  const r = await request(f, `https://auth.pingone.${tld}/${cfg.envId}/as/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv") }) }, "PingOne sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("PingOne sign-in returned no access token.");
  return { headers: { Authorization: `Bearer ${j.access_token}`, Accept: "application/json" }, users: `https://api.pingone.${tld}/v1/environments/${cfg.envId}/users` };
}

/* ---------- IBM QRadar ---------- */

function qradarBase(c: Connector) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(b)) throw new Error("Set the QRadar console URL (https://...).");
  return b;
}
/** The API version to ask for: the setting, or 29.0, the version this connector was built from. Major or major.minor. */
export const QRADAR_API_VERSION = "29.0";
export function qradarVersion(c: Pick<Connector, "config">) {
  const v = (configOf(c as Connector).apiVersion ?? "").trim() || QRADAR_API_VERSION;
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(v)) throw new Error("The QRadar API version is a number such as 20.0 or 29.0.");
  return v;
}
/**
 * Headers for every QRadar call: the authorized service token in SEC, and the API version in Version. IBM: integrations
 * that don't request a version aren't supported, since without one the latest is used and an upgrade can change it
 * (QRadar API overview; apps "must specify the QRadar API version", by the Version header). A version newer than the
 * console's latest gets its latest.
 */
const qradarHeaders = (c: Connector, range?: string) => ({ SEC: secret(c, "tokenEnv"), Version: qradarVersion(c), Accept: "application/json", ...(range ? { Range: range } : {}) });
async function qradarGet(f: Fetcher, c: Connector, path: string, params: Record<string, string>, what: string, range?: string) {
  const q = new URLSearchParams(params).toString();
  const r = await request(f, `${qradarBase(c)}/api${path}${q ? `?${q}` : ""}`, { headers: qradarHeaders(c, range) }, what);
  return { body: await r.json() as unknown, contentRange: r.headers.get("content-range") };
}
/** IPs, offense type names and closing reasons for the IDs the offenses carry. */
async function qradarLookups(f: Fetcher, c: Connector, offenses: Record<string, unknown>[]): Promise<QRadarLookups> {
  const lk = noLookups();
  const ids = (k: string) => [...new Set(offenses.flatMap((o) => (Array.isArray(o[k]) ? o[k] : [])).map(Number).filter(Number.isFinite))];
  for (const part of chunks(ids("source_address_ids"), 100)) {
    const { body } = await qradarGet(f, c, "/siem/source_addresses", { filter: `id in (${part.join(",")})`, fields: "id,source_ip" }, "QRadar source addresses");
    for (const a of Array.isArray(body) ? body : []) if (a?.id != null && a?.source_ip) lk.sources.set(Number(a.id), String(a.source_ip));
  }
  for (const part of chunks(ids("local_destination_address_ids"), 100)) {
    const { body } = await qradarGet(f, c, "/siem/local_destination_addresses", { filter: `id in (${part.join(",")})`, fields: "id,local_destination_ip" }, "QRadar local destination addresses");
    for (const a of Array.isArray(body) ? body : []) if (a?.id != null && a?.local_destination_ip) lk.destinations.set(Number(a.id), String(a.local_destination_ip));
  }
  const types = [...new Set(offenses.map((o) => Number(o.offense_type)).filter(Number.isFinite))];
  for (const part of chunks(types, 100)) {
    const { body } = await qradarGet(f, c, "/siem/offense_types", { filter: `id in (${part.join(",")})`, fields: "id,name" }, "QRadar offense types");
    for (const t of Array.isArray(body) ? body : []) if (t?.id != null && t?.name) lk.types.set(Number(t.id), String(t.name));
  }
  if (offenses.some((o) => o.closing_reason_id != null)) {
    const { body } = await qradarGet(f, c, "/siem/offense_closing_reasons", { fields: "id,text" }, "QRadar closing reasons");
    for (const t of Array.isArray(body) ? body : []) if (t?.id != null && t?.text) lk.closing.set(Number(t.id), String(t.text));
  }
  return lk;
}

/* ---------- CrowdStrike Falcon ---------- */

async function falconToken(f: Fetcher, c: Connector) {
  const cfg = configOf(c), base = FALCON_CLOUDS[cfg.cloud ?? ""];
  if (!base) throw new Error("Choose the CrowdStrike cloud.");
  if (!/^[0-9a-f]{32}$/i.test(cfg.clientId ?? "")) throw new Error("Enter the API client ID (32 hexadecimal characters).");
  const r = await request(f, `${base}/oauth2/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_id: cfg.clientId, client_secret: secret(c, "clientSecretEnv") }) }, "CrowdStrike sign-in");
  const j = await r.json() as { access_token?: string };
  if (!j.access_token) throw new Error("CrowdStrike sign-in returned no access token.");
  return { base, token: j.access_token };
}

/* ---------- Splunk ---------- */

function splunkAuth(c: Connector): string {
  const cfg = configOf(c);
  if (cfg.auth === "basic") { if (!cfg.username) throw new Error("Enter the user name."); return `Basic ${Buffer.from(`${cfg.username}:${secret(c, "passwordEnv")}`).toString("base64")}`; }
  return `Bearer ${secret(c, "tokenEnv")}`;
}
async function splunkExport(f: Fetcher, c: Connector, search: string, earliest: string, latest: string) {
  const b = (configOf(c).baseUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(b)) throw new Error("Set the Splunk management URL (https://...:8089).");
  const r = await request(f, `${b}/services/search/v2/jobs/export`, { method: "POST", headers: { Authorization: splunkAuth(c), "Content-Type": "application/x-www-form-urlencoded", Accept: "text/csv" },
    body: new URLSearchParams({ search, earliest_time: earliest, latest_time: latest, output_mode: "csv" }) }, "Splunk search export");
  return dedupeCsvHeader(await r.text());
}

/* ---------- running API connectors ---------- */

export async function testApi(c: Connector, f: Fetcher = guardedFetch) {
  if (c.impl === "tenable_sc_api") { await tscJson(f, c, "/currentUser"); return "Connected: Tenable.sc accepted the API keys."; }
  if (c.impl === "defender_api") {
    const t = await mdeToken(f, c);
    const r = await request(f, `${t.api}/api/machines?$top=1`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Defender /api/machines").catch((e) => { if (/HTTP 404/.test(String(e))) return null; throw e; });
    return `Connected: signed in and read the machine list${r ? "" : " (no recent machines)"}.`;
  }
  if (c.impl === "elastic_api") { const j = await elasticSearch(f, c, { query: { match_all: {} }, size: 0 }); return `Connected: Kibana accepted the API key${dig(j.hits, "total", "value") != null ? ` (${dig(j.hits, "total", "value")} alert(s) in the space)` : ""}.`; }
  if (c.impl === "sentinel_api") { const t = await sentinelToken(f, c); await request(f, `${t.url}&$top=1`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Sentinel incidents"); return "Connected: signed in and read the incident list."; }
  if (c.impl === "qualys_api") { const r = await request(f, `${qualysBase(c)}/api/2.0/fo/asset/host/vm/detection/?${new URLSearchParams({ action: "list", truncation_limit: "1" })}`, { headers: qualysHeaders(c) }, "Qualys host detections"); qualysDetections(await r.text()); return "Connected: Qualys accepted the credentials and listed host detections."; }
  if (c.impl === "prisma_api") { const sx = await prismaSession(f, c); const r = await request(f, `${sx.base}/v2/alert?${new URLSearchParams({ timeType: "relative", timeAmount: "1", timeUnit: "day", detailed: "false", limit: "1" })}`, { headers: await sx.headers() }, "Prisma Cloud alerts"); prismaPage(await r.json()); return "Connected: Prisma Cloud accepted the access key and listed alerts."; }
  if (c.impl === "rapid7_api") { const r = await request(f, `${rapid7Base(c)}/api/3/assets?page=0&size=1`, { headers: rapid7Headers(c) }, "Rapid7 assets"); const p = r7Page(await r.json()); return `Connected: the console accepted the credentials${p.totalPages ? ` and lists assets` : ""}.`; }
  if (c.impl === "github_api") { const r = await request(f, `${githubBase(c)}/orgs/${encodeURIComponent(configOf(c).org)}/code-scanning/alerts?per_page=1`, { headers: githubHeaders(c) }, "GitHub code scanning alerts"); await r.json(); return "Connected: GitHub accepted the token and listed code scanning alerts."; }
  if (c.impl === "mdc_api") { const t = await armToken(f, c); const r = await armList(f, t.token, `${t.sub}/assessmentMetadata?api-version=2020-01-01`, "Defender for Cloud metadata", 1); return `Connected: signed in and read ${r.items.length} recommendation definition(s).`; }
  if (c.impl === "tenable_vm_api") { const r = await request(f, `${tenableBase(c)}/vulns/export`, { method: "POST", headers: { ...tenableHeaders(c), "Content-Type": "application/json" }, body: JSON.stringify({ num_assets: 50, include_plugin_output: false, filters: { severity: ["critical"], last_found: Math.floor(Date.now() / 1000) } }) }, "Tenable export"); const j = await r.json() as { export_uuid?: string }; return j.export_uuid ? "Connected: Tenable accepted the keys and started a small test export (critical findings found from now on, so normally empty)." : "Connected, but Tenable returned no export ID."; }
  if (c.impl === "symantec_dlp_api") { const rows = await symdlpClient(f, c).list(symdlpQuery(symdlpDate(Date.now() - 86400000), 1)); return `Connected: the Enforce Server accepted the sign-in and answered an incident list query (${rows.length ? "an incident in the last day" : "no incidents in the last day"}).`; }
  if (c.impl === "forcepoint_dlp_api") { const now = Date.now(); const p = await forcepointClient(f, c).incidents(configOf(c).kinds === "DISCOVERY" ? "DISCOVERY" : "INCIDENTS", now - 3_600_000, now); return `Connected: Forcepoint DLP issued tokens and answered an incidents query (${p.total} in the last hour).`; }
  if (c.impl === "nozomi_api") { const n = await nozomiQuery(f, c, "nodes | count", "Nozomi nodes"); const t = n[0] ? Object.values(n[0]).find((x) => typeof x === "number") : undefined; return `Connected: Nozomi accepted the sign-in and ran a nodes query${t != null ? ` (${t} nodes)` : ""}.`; }
  if (c.impl === "forescout_api") { const api = forescoutClient(f, c); const n = fsHosts(await api.get("/api/hosts", "Forescout hosts")).length; const rules = fsRules(await api.get("/api/policies", "Forescout policies")); const pick = fsPickRules(rules, configOf(c).rules ?? ""); return `Connected: the Forescout Web API accepted the sign-in and listed ${n} active endpoint(s) and ${rules.length} policy rule(s)${pick.missing.length ? `; not found: ${pick.missing.join("; ")}` : ""}.`; }
  if (c.impl === "tanium_api") { const p = taniumPage(await taniumGql(f, c, taniumQuery({ compliance: false, cves: false }), { first: 1 })); return `Connected: Tanium Gateway accepted the API token and listed ${p.nodes.length ? "endpoints" : "no endpoints (check the user's role)"}.`; }
  if (c.impl === "beyondtrust_api") { const n = await beyondTrustSession(f, c, async (api, h) => btSystemsPage(await (await request(f, `${api}/managedsystems?limit=1&offset=0`, { headers: h }, "Password Safe managed systems")).json()).total); return `Connected: Password Safe accepted the sign-in and listed managed systems${n != null ? ` (${n})` : ""}; the session was signed out.`; }
  if (c.impl === "mimecast_api") { const sx = await mimecastSession(f, c); mimecastPage(await (await request(f, `${sx.base}/siem/v1/events/cg?${new URLSearchParams({ types: "url protect", pageSize: "50", dateRangeStartsAt: new Date(Date.now() - 3600_000).toISOString() })}`, { headers: sx.headers }, "Mimecast SIEM events")).json()); return "Connected: Mimecast issued a token and returned SIEM events."; }
  if (c.impl === "xsoar_api") { const p = xsoarPage(await (await xsoarPost(f, c, 0, 1)).json()); return `Connected: Cortex XSOAR accepted the API key and searched incidents${p.total != null ? ` (${p.total} visible)` : ""}.`; }
  if (c.impl === "soar_api") { const p = soarPage(await (await request(f, soarUrl(c, 0, 1), { headers: soarHeaders(c) }, "Splunk SOAR containers")).json()); return `Connected: Splunk SOAR accepted the token and listed containers${p.count != null ? ` (${p.count} in scope)` : ""}.`; }
  if (c.impl === "tenable_ot_api") { const p = await totQuery(f, c, TOT_ASSETS, { ...TOT_ASSET_VARS, limit: 1 }, "assets"); return `Connected: Tenable OT Security accepted the API key and listed assets${p.count != null ? ` (${p.count} not hidden)` : ""}.`; }
  if (c.impl === "delinea_secrets_api") { const sx = await delineaSession(f, c); const p = delineaSecretsPage(await (await request(f, `${sx.base}/api/v2/secrets?take=1`, { headers: sx.headers }, "Secret Server secrets")).json()); return `Connected: Secret Server issued a token and searched secrets${p.total != null ? ` (${p.total} visible to this user)` : ""}.`; }
  if (c.impl === "cyberark_accounts_api") { const n = await cyberarkSession(f, c, async (base, h) => cyberarkAccountsPage(await (await request(f, `${base}/PasswordVault/API/Accounts?limit=1`, { headers: h }, "CyberArk accounts")).json()).count); return `Connected: CyberArk accepted the logon and listed accounts${n != null ? ` (${n} visible to this user)` : ""}; the session was logged off.`; }
  if (c.impl === "sonar_api") { sonarIssuesPage(await (await sonarGet(f, c, "/api/issues/search", { impactSoftwareQualities: "SECURITY", ps: "1" }, "SonarQube issues")).json()); return "Connected: SonarQube accepted the token and searched issues."; }
  if (c.impl === "bigfix_api") { const n = await bigfixQuery(f, c, "number of bes computers"); return `Connected: BigFix answered a relevance query (${n[0] ?? "?"} computers visible to this operator).`; }
  if (c.impl === "epo_api") { epoRows(await (await epoQuery(f, c, "(where (eq EPOLeafNode.NodeName \"RAMP-connection-test\"))")).text()); return "Connected: ePO accepted the credentials and ran the managed systems query."; }
  if (c.impl === "sailpoint_accounts_api") { const sx = await sailpointSession(f, c); sailpointAccounts(await (await request(f, `${sx.base}/v3/accounts?limit=1`, { headers: sx.headers }, "SailPoint accounts")).json()); return "Connected: SailPoint issued a token and listed accounts."; }
  if (c.impl === "proofpoint_tap_api") { const now = Date.now(); tapResponse(await (await tapGet(f, c, tapIntervals(now - 120_000, now - 60_000, 1)[0].interval)).json()); return "Connected: Proofpoint accepted the service credentials and returned the SIEM events structure."; }
  if (c.impl === "ping_users_api") { const sx = await pingSession(f, c); pingUsersPage(await (await request(f, `${sx.users}?limit=1`, { headers: sx.headers }, "PingOne users")).json()); return "Connected: PingOne issued a token and listed users."; }
  if (c.impl === "ping_logs_api") { const sx = await pingSession(f, c); const until = new Date(Date.now() - 60_000).toISOString(), since = new Date(Date.now() - 3_600_000).toISOString(); pingActivities(await (await request(f, `${sx.users.replace(/\/users$/, "/activities")}?${new URLSearchParams({ filter: pingLogFilter(since, until, "USER.LOCKED"), limit: "1" })}`, { headers: sx.headers }, "PingOne audit activities")).json()); return "Connected: PingOne issued a token and answered an audit activities query."; }
  if (c.impl === "okta_logs_api") { const r = await request(f, `${oktaBase(c)}/api/v1/logs?${new URLSearchParams({ limit: "1", since: new Date(Date.now() - 3600_000).toISOString(), until: new Date().toISOString() })}`, { headers: await oktaHeaders(f, c, "okta.logs.read") }, "Okta System Log"); oktaLogEvents(await r.json()); return "Connected: Okta accepted the token and answered a System Log query."; }
  if (c.impl === "okta_users_api") { const r = await request(f, `${oktaBase(c)}/api/v1/users?limit=1`, { headers: await oktaHeaders(f, c, "okta.users.read") }, "Okta users"); await r.json(); return "Connected: Okta accepted the token and listed users."; }
  if (c.impl === "entra_users_api") { const t = await graphToken(f, c); const sel = [...ENTRA_SELECT, ...(configOf(c).signIns === "skip" ? [] : ["signInActivity"])].join(","); const r = await request(f, `${t.graph}/v1.0/users?${new URLSearchParams({ $select: sel, $top: "1" })}`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Graph users"); await r.json(); return `Connected: signed in and read users${configOf(c).signIns === "skip" ? "" : " with sign-in activity"}.`; }
  if (c.impl === "graph_alerts_api") { const t = await graphToken(f, c); const r = await request(f, `${t.graph}/v1.0/security/alerts_v2?${new URLSearchParams({ $top: "1" })}`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Graph security alerts"); await r.json(); return "Connected: signed in and read the security alerts list."; }
  if (c.impl === "intune_api") { const t = await graphToken(f, c); const r = await request(f, t.url, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Intune managed devices"); const j = await r.json() as { value?: unknown[] }; return `Connected: signed in and read ${Array.isArray(j.value) ? j.value.length : 0} device(s) on the first page.`; }
  if (c.impl === "qradar_api") { const { contentRange } = await qradarGet(f, c, "/siem/offenses", { fields: "id" }, "QRadar offenses", "items=0-0"); const total = contentRange?.match(/\/(\d+)$/)?.[1]; return `Connected: QRadar accepted the token${total ? ` (${total} offense(s) visible to it)` : ""}.`; }
  if (c.impl === "crowdstrike_api") { const t = await falconToken(f, c); await request(f, `${t.base}/alerts/queries/alerts/v2?limit=1`, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "CrowdStrike alerts"); return "Connected: signed in and queried alerts."; }
  if (c.impl === "splunk_search_api") { const now = Date.now(); await splunkExport(f, c, "| makeresults count=1", splunkTime(now - 60_000), splunkTime(now)); return "Connected: Splunk ran a one-row test search (makeresults)."; }
  throw new Error("This connector has no connection test.");
}

/**
 * Pull from an API connector. Each page is stored as it arrives and the cursor saved, so a failure keeps what was
 * stored and the next run continues; a full Tenable.sc pull marks absent findings "not detected" only when every page
 * succeeded. `preview` reads one page and stores nothing.
 */
export async function syncApi(u: User | null, c: Connector, opts: { preview?: boolean } = {}, f: Fetcher = guardedFetch) {
  assertSystemLive(c);
  const label = c.name;
  assertMarking(c.marking, `Connector "${c.name}"`);
  if (c.impl === "tenable_sc_api") {
    const size = Math.min(10_000, Math.max(50, Number(configOf(c).pageSize) || 1000)), full = !(Number(configOf(c).lookbackDays) > 0);
    if (opts.preview) { const resp = await tscJson(f, c, "/analysis", tscQuery(c, 0, Math.min(size, 50))); screenRecords(u, c, `${label}: preview`, (resp.results ?? []) as Record<string, unknown>[]); return { message: null, preview: summarizePreview([{ product: "tenable_sc", batch: fromTenableSc((resp.results ?? []) as Record<string, unknown>[], label, false) }]) }; }
    const runId = startRun(c, "sync", u, undefined, "Tenable.sc REST API (analysis, vulndetails)");
    const totals: Record<string, number> = {}, errors: string[] = [];
    const seen: Record<string, unknown>[] = [];
    let start = 0, total = Infinity;
    try {
      while (start < total) {
        const resp = await tscJson(f, c, "/analysis", tscQuery(c, start, start + size));
        const rows = (resp.results ?? []) as Record<string, unknown>[];
        total = Number(resp.totalRecords ?? rows.length);
        screenRecords(u, c, `${label}: records ${start + 1} to ${start + rows.length}`, rows);
        const counts = ingest(c, runId, "tenable_sc", fromTenableSc(rows, label, false));
        for (const [k, v] of Object.entries(counts)) totals[k] = (totals[k] ?? 0) + v;
        if (full) seen.push(...rows);
        run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ offset: start + rows.length, total }), c.id);
        if (!rows.length) break;
        start += rows.length;
      }
      if (full) { const counts = ingest(c, runId, "tenable_sc", fromTenableSc(seen, label, true)); totals.not_detected = (totals.not_detected ?? 0) + counts.not_detected; }
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    const status = errors.length ? (Object.keys(totals).length ? "partial" : "failed") : "ok";
    finishRun(c, runId, status, totals, errors.length ? [...errors, ...(full ? ["The full pull did not finish, so no findings were marked not detected."] : [])] : [], label);
    if (status === "failed") throw new Error(errors[0]);
    return { message: resultText("Synced", status, totals, errors), preview: null };
  }
  if (c.impl === "defender_api") {
    const cfg = configOf(c), t = await mdeToken(f, c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { alertsSince?: string }; } catch { return {}; } })();
    const since = cur.alertsSince ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString().replace(/\.\d+Z$/, "Z");
    const machines = await mdeList(f, t, "/api/machines", "", opts.preview ? 1 : 100_000);
    const alerts = await mdeList(f, t, "/api/alerts", `$filter=lastUpdateTime+ge+${since}`, opts.preview ? 1 : 100_000);
    const vulns = cfg.pull === "alerts+vulnerabilities" ? await mdeList(f, t, "/api/vulnerabilities/machinesVulnerabilities", "", opts.preview ? 1 : 1_000_000) : [];
    screenRecords(u, c, `${label}: machines, alerts and vulnerabilities`, [machines, alerts, vulns]);
    const parsed: Parsed = [{ product: "defender_endpoint", batch: fromDefenderAlerts(alerts, machines, `${label}: alerts`) }];
    if (vulns.length || cfg.pull === "alerts+vulnerabilities") parsed.push({ product: "defender_endpoint", batch: fromDefenderVulns(vulns, machines, `${label}: vulnerabilities`, !opts.preview) });
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, `Defender for Endpoint REST API (alerts${cfg.pull === "alerts+vulnerabilities" ? ", machine vulnerabilities" : ""})`);
    const msg = finish(c, runId, parsed, [], "Synced");
    const latest = alerts.map((a) => String(a.lastUpdateTime ?? "")).filter(Boolean).sort().pop();
    if (latest) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ alertsSince: latest }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "elastic_api") {
    const cfg = configOf(c), size = Math.min(10_000, Math.max(10, Number(cfg.pageSize) || 500)), closed = cfg.includeClosed === "include";
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string }; } catch { return {}; } })();
    let since = cur.since ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString();
    if (opts.preview) { const j = await elasticSearch(f, c, elasticQuery(since, Math.min(size, 50), closed)); const hits = elasticHits(j); screenRecords(u, c, `${label}: preview`, hits); return { message: null, preview: summarizePreview([{ product: "elastic", batch: fromElasticAlerts(hits, label) }]) }; }
    const runId = startRun(c, "sync", u, undefined, "Elastic Security detection alerts API");
    const totals: Record<string, number> = {}, errors: string[] = [];
    try {
      // Elastic doesn't document a paging cursor for this API, so each request is a time window from the latest alert seen.
      for (let page = 0; page < 50; page++) {
        const hits = elasticHits(await elasticSearch(f, c, elasticQuery(since, size, closed)));
        screenRecords(u, c, `${label}: alerts from ${since}`, hits);
        const counts = ingest(c, runId, "elastic", fromElasticAlerts(hits, label));
        for (const [k, v] of Object.entries(counts)) totals[k] = (totals[k] ?? 0) + v;
        const latest = latestElasticTime(hits);
        if (hits.length < size || !latest) { if (latest) since = latest; break; }
        if (latest === since) { errors.push(`More than ${size} alerts share the time ${since}; raise "Alerts per request" to read them all.`); break; }
        since = latest;
        run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since }), c.id);
      }
      run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since }), c.id);
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    const status = errors.length ? (Object.keys(totals).length ? "partial" : "failed") : "ok";
    finishRun(c, runId, status, totals, errors, label);
    if (status === "failed") throw new Error(errors[0]);
    return { message: resultText("Synced", status, totals, errors), preview: null };
  }
  if (c.impl === "sentinel_api") {
    const cfg = configOf(c), t = await sentinelToken(f, c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string }; } catch { return {}; } })();
    const since = cur.since ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString();
    const got: Record<string, unknown>[] = [];
    // Newest first ($orderby is documented); stop at the first incident not modified since the last sync.
    let url: string | null = `${t.url}&$orderby=properties/lastModifiedTimeUtc desc&$top=${opts.preview ? 20 : 200}`, older = false;
    for (let page = 0; url && page < 50 && !older; page++) {
      const r = await request(f, url, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Sentinel incidents");
      const j = await r.json() as { value?: Record<string, unknown>[]; nextLink?: string };
      for (const i of j.value ?? []) { if ((dig(i?.properties, "lastModifiedTimeUtc") ?? "") < since) { older = true; break; } got.push(i); }
      url = opts.preview ? null : sameHostLink(j.nextLink, t.url);
    }
    screenRecords(u, c, `${label}: incidents`, got);
    const parsed: Parsed = [{ product: "sentinel", batch: fromSentinelIncidents(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Microsoft Sentinel REST API (Incidents - List, 2025-09-01)");
    // Read newest first, so stopping at the page limit leaves a gap between the last sync and the oldest page read.
    const gap = !older && url ? [capGap("incidents", got.length, since, got.map((i) => String(dig(i?.properties, "lastModifiedTimeUtc") ?? "")))] : [];
    const msg = finish(c, runId, parsed, gap, "Synced");
    const latest = got.map((i) => String(dig(i?.properties, "lastModifiedTimeUtc") ?? "")).filter(Boolean).sort().pop();
    if (latest) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: latest }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "qualys_api") {
    const cfg = configOf(c), base = qualysBase(c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string }; } catch { return {}; } })();
    const since = cur.since ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 30) * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const startedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    // Every status is asked for: without it Qualys leaves Fixed detections out, and nothing would ever close.
    const first = `${base}/api/2.0/fo/asset/host/vm/detection/?${new URLSearchParams({ action: "list", status: "New,Active,Re-Opened,Fixed", detection_updated_since: since, show_results: "1", truncation_limit: opts.preview ? "20" : "1000" })}`;
    const hosts: ReturnType<typeof qualysDetections>["hosts"] = [];
    let url: string | null = first, pages = 0;
    for (; url && pages < (opts.preview ? 1 : 200); pages++) {
      const p = qualysDetections(await (await request(f, url, { headers: qualysHeaders(c) }, "Qualys host detections")).text());
      hosts.push(...p.hosts); url = p.next ? sameHostLink(p.next, first) : null;
    }
    const qids = [...new Set(hosts.flatMap((h) => h.children.filter((x) => x.name === "DETECTION_LIST").flatMap((l) => l.children).map((d) => d.children.find((x) => x.name === "QID")?.text.trim() ?? "").filter(Boolean)))];
    const kb = new Map<string, QualysKb>();
    for (const part of chunks(qids, 200)) for (const [k, v] of qualysKnowledgeBase(await (await request(f, `${base}/api/2.0/fo/knowledge_base/vuln/?${new URLSearchParams({ action: "list", details: "All", ids: part.join(",") })}`, { headers: qualysHeaders(c) }, "Qualys KnowledgeBase")).text())) kb.set(k, v);
    screenRecords(u, c, `${label}: hosts`, hosts.map((h) => h.children.find((x) => x.name === "IP")?.text ?? ""));
    const parsed: Parsed = [{ product: "qualys", batch: fromQualys(hosts, kb, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Qualys API v2 Host List Detection");
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${hosts.length} hosts; the next sync reads from the same point.`] : [], "Synced");
    if (!url) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: startedAt }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "prisma_api") {
    const cfg = configOf(c), sx = await prismaSession(f, c), days = Math.min(365, Math.max(1, Math.floor(Number(cfg.lookbackDays) || 30)));
    const got: Record<string, unknown>[] = [];
    let token: string | null = null, pages = 0;
    do {
      if (pages) await sleep(600); // Prisma Cloud's rate limit for this call: 2 requests a second.
      const q = new URLSearchParams({ timeType: "relative", timeAmount: String(days), timeUnit: "day", detailed: "true", limit: opts.preview ? "20" : "1000", ...(token ? { pageToken: token } : {}) });
      const p = prismaPage(await (await request(f, `${sx.base}/v2/alert?${q}`, { headers: await sx.headers() }, "Prisma Cloud alerts")).json());
      got.push(...p.items); token = p.next; pages++;
    } while (token && !opts.preview && pages < 200);
    screenRecords(u, c, `${label}: alerts`, got);
    const parsed: Parsed = [{ product: "prisma_cloud", batch: fromPrismaAlerts(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Prisma Cloud CSPM API GET /v2/alert");
    return { message: finish(c, runId, parsed, token ? [`Stopped at the page limit after ${got.length} alerts; the rest of the ${days}-day window was not read this time.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "rapid7_api") {
    const cfg = configOf(c), maxAssets = Math.max(1, Number(cfg.maxAssets) || 5000);
    // Every asset the account can see, then each one's findings, then each vulnerability's details once.
    const assets = await rapid7All(f, c, "/api/3/assets", "Rapid7 assets", opts.preview ? 1 : Math.ceil(maxAssets / 500));
    const list = assets.items.slice(0, opts.preview ? 5 : maxAssets);
    const items: R7Input[] = [];
    for (const a of list) {
      // Never assessed: inventoried only, not re-checked. Assessed with no vulnerabilities: re-checked, nothing to read.
      if (a.assessedForVulnerabilities === false) { items.push({ asset: a, findings: [], complete: false }); continue; }
      if (a.vulnerabilities && Number(dig(a.vulnerabilities, "total")) === 0) { items.push({ asset: a, findings: [], complete: true }); continue; }
      const fs2 = await rapid7All(f, c, `/api/3/assets/${encodeURIComponent(String(a.id))}/vulnerabilities`, "Rapid7 asset vulnerabilities", 40);
      items.push({ asset: a, findings: fs2.items, complete: fs2.complete });
    }
    const defs = new Map<string, Record<string, unknown>>();
    for (const vid of [...new Set(items.flatMap((x) => x.findings.map((v) => String(v.id))))].slice(0, opts.preview ? 50 : 5000)) {
      const r = await request(f, `${rapid7Base(c)}/api/3/vulnerabilities/${encodeURIComponent(vid)}`, { headers: rapid7Headers(c) }, "Rapid7 vulnerability");
      defs.set(vid, await r.json() as Record<string, unknown>);
    }
    screenRecords(u, c, `${label}: assets and findings`, items.map((x) => ({ asset: x.asset.hostName ?? x.asset.ip, findings: x.findings.length })));
    const parsed: Parsed = [{ product: "rapid7", batch: fromRapid7(items, defs, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Rapid7 Security Console API v3");
    const gaps = [!assets.complete || assets.items.length > maxAssets ? `Read ${list.length} of the assets (the limit is ${maxAssets}); the rest were not read this time.` : "", items.some((x) => x.complete === false && x.findings.length) ? "Some assets had more findings than were read; they aren't treated as re-checked." : ""].filter(Boolean);
    return { message: finish(c, runId, parsed, gaps, "Synced"), preview: null };
  }
  if (c.impl === "github_api") {
    const cfg = configOf(c), org = encodeURIComponent(cfg.org);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as Record<string, string>; } catch { return {}; } })();
    const kinds = (cfg.kinds || "code,dependabot,secret").split(",").filter((k): k is GhKind => k in GH_PATHS);
    const parsed: Parsed = [], gaps: string[] = [], next: Record<string, string> = { ...cur };
    for (const kind of kinds) {
      const since = cur[kind] ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 30) * 86400000).toISOString();
      const got: Record<string, unknown>[] = []; let capped = false;
      // GitHub doesn't say which states each list returns by default, so every state is asked for: code scanning takes one
      // state a call (open, then closed), Dependabot a comma-separated list, secret scanning one a call (open, then resolved).
      for (const state of GH_STATES[kind]) {
        const first = `${githubBase(c)}/orgs/${org}/${GH_PATHS[kind]}?${new URLSearchParams({ state, sort: "updated", direction: "desc", per_page: opts.preview ? "20" : "100", ...(kind === "secret" ? { hide_secret: "true" } : {}) })}`;
        // Newest update first: stop at the first alert not updated since the last sync.
        let url: string | null = first, pages = 0, older = false;
        for (; url && !older && pages < (opts.preview ? 1 : 100); pages++) {
          const r = await request(f, url, { headers: githubHeaders(c) }, `GitHub ${kind} alerts (${state})`);
          for (const a of ghAlerts(await r.json())) { if (String(a.updated_at ?? a.created_at ?? "") < since) { older = true; break; } got.push(a); }
          url = sameHostLink(oktaNext(r.headers.get("link")), first);
        }
        if (!older && url) { capped = true; gaps.push(`${kind} (${state}): stopped at the page limit; the next sync reads from the same point.`); }
      }
      screenRecords(u, c, `${label}: ${kind} alerts`, got);
      parsed.push({ product: "github_ghas", batch: fromGithubAlerts(kind, got, `${label} (${kind})`) });
      const latest = got.map((a) => String(a.updated_at ?? "")).filter(Boolean).sort().pop();
      if (latest && !capped) next[kind] = latest;
    }
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "GitHub REST API (organization security alerts)");
    const msg = finish(c, runId, parsed, gaps, "Synced");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify(next), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "mdc_api") {
    const t = await armToken(f, c);
    // Every assessment each sync (Microsoft documents no changed-since filter for this call), with the recommendation definitions.
    const meta = await armList(f, t.token, `${t.sub}/assessmentMetadata?api-version=2020-01-01`, "Defender for Cloud metadata", 50);
    const list = await armList(f, t.token, `${t.sub}/assessments?api-version=2020-01-01`, "Defender for Cloud assessments", opts.preview ? 1 : 500);
    screenRecords(u, c, `${label}: assessments`, list.items);
    const parsed: Parsed = [{ product: "defender_cloud", batch: fromMdcAssessments(list.items, meta.items, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Azure Resource Manager Microsoft.Security/assessments (2020-01-01)");
    const msg = finish(c, runId, parsed, list.more ? [`Stopped at the page limit after ${list.items.length} assessments; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "tenable_vm_api") {
    const cfg = configOf(c), base = tenableBase(c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number; pending?: { uuid: string; kind: string; startedAt: number }[] }; } catch { return {}; } })();
    const since = cur.since ?? Math.floor(Date.now() / 1000) - (Number(cfg.lookbackDays) || 30) * 86400;
    const startedAt = Math.floor(Date.now() / 1000);
    // Exports already running from an earlier sync are continued; otherwise two are started: found since, and fixed since.
    // Tenable keeps export chunks for 24 hours (its pages also say three days): older pending exports are dropped and requested again.
    let pending = (cur.pending ?? []).filter((p) => startedAt - p.startedAt < 20 * 3600);
    const expired = (cur.pending?.length ?? 0) - pending.length;
    if (!pending.length) for (const x of tenableExportBodies(since, Number(cfg.numAssets) || 500)) {
      const j = await (await request(f, `${base}/vulns/export`, { method: "POST", headers: { ...tenableHeaders(c), "Content-Type": "application/json" }, body: JSON.stringify(x.body) }, "Tenable export")).json() as { export_uuid?: string };
      if (!j.export_uuid) throw new Error("Tenable returned no export ID.");
      pending.push({ uuid: j.export_uuid, kind: x.kind, startedAt });
    }
    const got: Record<string, unknown>[] = [], still: typeof pending = [];
    for (const p of pending) { const r = await tenableCollect(f, c, p.uuid, opts.preview ? 60_000 : 240_000); if (r.done) pushAll(got, r.vulns); else still.push(p); }
    if (still.length) {
      run("UPDATE integ_connectors SET cursor = ?, last_attempt_at = datetime('now') WHERE id = ?", JSON.stringify({ since, pending: still }), c.id);
      if (!got.length) return { message: `Tenable is still preparing ${still.length} export(s); the next sync collects them.`, preview: null };
    }
    screenRecords(u, c, `${label}: vulnerabilities`, got);
    const parsed: Parsed = [{ product: "tenable_vm", batch: fromTenableVulns(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Tenable Vulnerability Management export API (vulns)");
    const msg = finish(c, runId, parsed, [...(still.length ? [`${still.length} export(s) still being prepared by Tenable; the next sync collects them.`] : []), ...(expired ? [`${expired} export(s) from an earlier sync were older than 20 hours and were requested again.`] : [])], "Synced");
    // The next window starts when these exports were requested, so nothing changed meanwhile is missed.
    if (!still.length) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: Math.min(...pending.map((p) => p.startedAt)) }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "symantec_dlp_api") {
    const cfg = configOf(c), api = symdlpClient(f, c), notes: string[] = [], size = opts.preview ? 20 : 1000;
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string; ids?: string[] }; } catch { return {}; } })();
    let since = typeof cur.since === "string" ? cur.since : symdlpDate(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000);
    let atSince = new Set(Array.isArray(cur.ids) ? cur.ids : []);
    const got: Record<string, unknown>[] = [];
    for (let pages = 0; pages < (opts.preview ? 1 : 100); pages++) {
      const rows = await api.list(symdlpQuery(since, size));
      const fresh = rows.filter((r) => !(String(r.creationDate) === since && atSince.has(String(r.incidentId))));
      got.push(...fresh);
      if (rows.length < size) break;
      const last = String(rows[rows.length - 1].creationDate ?? "");
      if (!last) break;
      const ids = rows.filter((r) => String(r.creationDate) === last).map((r) => String(r.incidentId));
      if (last === since && !fresh.length) { notes.push(`More than ${size} incidents share the creation time ${since}; the rest at that time were not read.`); since = last; atSince = new Set([...atSince, ...ids]); break; }
      atSince = last === since ? new Set([...atSince, ...ids]) : new Set(ids); since = last;
      if (pages === 99) notes.push("Stopped at RAMP's page limit for one sync; the next sync continues.");
    }
    if (got.length) { const last = String(got[got.length - 1].creationDate ?? ""); if (last && last !== since) { since = last; atSince = new Set(got.filter((r) => String(r.creationDate) === last).map((r) => String(r.incidentId))); } else if (last === since) for (const r of got) if (String(r.creationDate) === since) atSince.add(String(r.incidentId)); }
    screenRecords(u, c, `${label}: incidents`, got);
    const parsed: Parsed = [{ product: "symantec_dlp", batch: fromSymantecDlp(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Symantec DLP REST API v2 (incident list)");
    const message = finish(c, runId, parsed, notes, "Synced");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since, ids: [...atSince].slice(-5000) }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "forcepoint_dlp_api") {
    const cfg = configOf(c), api = forcepointClient(f, c), now = Date.now() - 60_000, notes: string[] = [];
    const kinds: ("INCIDENTS" | "DISCOVERY")[] = cfg.kinds === "DISCOVERY" ? ["DISCOVERY"] : cfg.kinds === "INCIDENTS and DISCOVERY" ? ["INCIDENTS", "DISCOVERY"] : ["INCIDENTS"];
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number }; } catch { return {}; } })();
    const since = typeof cur.since === "number" ? cur.since - 3_600_000 : now - (Number(cfg.lookbackDays) || 7) * 86400000;
    const parsed: Parsed = [];
    let reached = since, budget = opts.preview ? 1 : 120;
    const queue = fpWindows(since, now, opts.preview ? 3_600_000 : 86400000).slice(opts.preview ? -1 : 0);
    let stop = false;
    for (const kind of kinds) {
      const got: Record<string, unknown>[] = [], todo = [...queue];
      while (todo.length) {
        if (budget-- <= 0) { notes.push("Stopped at RAMP's request limit for one sync; the next sync continues."); stop = true; break; }
        const [a, b] = todo.shift()!;
        const p = await api.incidents(kind, a, b);
        if (p.total > p.returned && b - a > 600_000 && !opts.preview) { const mid = a + Math.floor((b - a) / 2); todo.unshift([a, mid], [mid, b]); continue; }
        if (p.total > p.returned) notes.push(`${kind}: ${p.total - p.returned} incident(s) between ${fpDate(a)} and ${fpDate(b)} UTC were beyond Forcepoint's per-response limit.`);
        got.push(...p.incidents);
        if (kind === kinds[kinds.length - 1]) reached = b;
      }
      screenRecords(u, c, `${label}: ${kind.toLowerCase()}`, got);
      parsed.push({ product: "forcepoint_dlp", batch: fromForcepoint(got, kind, label) });
      if (stop) break;
    }
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Forcepoint DLP REST API (incidents)");
    const message = finish(c, runId, parsed, notes, "Synced");
    if (reached > since) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: reached }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "nozomi_api") {
    const nodes = await nozomiQuery(f, c, opts.preview ? NOZOMI_NODES.replace(/head \d+$/, "head 50") : NOZOMI_NODES, "Nozomi nodes");
    const cves = await nozomiQuery(f, c, opts.preview ? NOZOMI_CVES.replace(/head \d+$/, "head 50") : NOZOMI_CVES, "Nozomi node CVEs");
    const complete = !opts.preview && nodes.length < NOZOMI_NODE_LIMIT && cves.length < NOZOMI_CVE_LIMIT;
    screenRecords(u, c, `${label}: nodes`, nodes);
    const parsed: Parsed = [{ product: "nozomi", batch: fromNozomi(nodes, cves, label, { complete }) }];
    const notes: string[] = complete || opts.preview ? [] : [`Stopped at RAMP's row limit (${NOZOMI_NODE_LIMIT} nodes, ${NOZOMI_CVE_LIMIT} CVE rows).`];
    const cfg = configOf(c), cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { alertsSince?: number }; } catch { return {}; } })();
    let alertsSince: number | null = null;
    const wantAlerts = cfg.alerts === "security alerts" || cfg.alerts === "all alerts";
    if (wantAlerts) {
      const since = typeof cur.alertsSince === "number" ? cur.alertsSince : Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000;
      const started = Date.now();
      const alerts = await nozomiQuery(f, c, nozomiAlertsQuery(since, opts.preview ? 50 : NOZOMI_ALERT_LIMIT), "Nozomi alerts");
      screenRecords(u, c, `${label}: alerts`, alerts);
      parsed.push({ product: "nozomi", batch: fromNozomiAlerts(alerts, label, { securityOnly: cfg.alerts !== "all alerts", knownNodes: new Set(nodes.map((n) => String(n.id))) }) });
      if (alerts.length >= NOZOMI_ALERT_LIMIT) { alertsSince = Math.max(since, ...alerts.map((a) => Number(a.time) || 0)); notes.push(`Read the first ${NOZOMI_ALERT_LIMIT} alerts; the next sync continues from ${new Date(alertsSince).toISOString()}.`); }
      else alertsSince = started - 60_000;
    }
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, `Nozomi Networks OpenAPI (nodes, node_cves${wantAlerts ? ", alerts" : ""})`);
    const message = finish(c, runId, parsed, notes, "Synced");
    if (alertsSince != null) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ alertsSince }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "forescout_api") {
    const api = forescoutClient(f, c), hosts = fsHosts(await api.get("/api/hosts", "Forescout hosts"));
    const wanted = configOf(c).rules ?? "", notes: string[] = [];
    const pick = wanted.trim() ? fsPickRules(fsRules(await api.get("/api/policies", "Forescout policies")), wanted) : { rules: [], missing: [], ambiguous: [] };
    if (pick.missing.length) notes.push(`Rules not found in Forescout: ${pick.missing.join("; ")}.`);
    if (pick.ambiguous.length) notes.push(`Names matching more than one rule (all used): ${pick.ambiguous.join("; ")}.`);
    const matches = new Map<string, Record<string, unknown>[]>();
    for (const r of opts.preview ? pick.rules.slice(0, 3) : pick.rules) { matches.set(r.ruleId, fsHosts(await api.get(`/api/hosts?matchRuleId=${encodeURIComponent(r.ruleId)}`, "Forescout rule matches"))); await sleep(100); }
    screenRecords(u, c, `${label}: endpoints`, hosts);
    const parsed: Parsed = [{ product: "forescout", batch: fromForescout(opts.preview ? hosts.slice(0, 50) : hosts, matches, opts.preview ? pick.rules.slice(0, 3) : pick.rules, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Forescout Web API (hosts, policies, rule matches)");
    return { message: finish(c, runId, parsed, notes, "Synced"), preview: null };
  }
  if (c.impl === "tanium_api") {
    const cfg = configOf(c), q = taniumQuery({ compliance: cfg.compliance !== "no", cves: cfg.cves !== "no", patches: cfg.patches === "yes" }), size = opts.preview ? 5 : 50;
    const nodes: Record<string, unknown>[] = [];
    let after: string | null = null, more = true;
    for (let pages = 0; more && pages < (opts.preview ? 1 : 400); pages++) {
      const p = taniumPage(await taniumGql(f, c, q, { first: size, after }));
      nodes.push(...p.nodes); after = p.endCursor; more = p.hasNext && !!after;
    }
    screenRecords(u, c, `${label}: endpoints`, nodes);
    const parsed: Parsed = [{ product: "tanium", batch: fromTanium(nodes, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Tanium Gateway GraphQL API (endpoints, Comply findings)");
    return { message: finish(c, runId, parsed, more ? [`Stopped at the page limit after ${nodes.length} endpoints.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "beyondtrust_api") {
    const cfg = configOf(c);
    const { systems, accounts, more } = await beyondTrustSession(f, c, async (api, h) => {
      const systems: Record<string, unknown>[] = [], accounts = new Map<string, Record<string, unknown>[]>();
      let more = true;
      for (let pages = 0; more && pages < (opts.preview ? 1 : 20); pages++) {
        const size = opts.preview ? 5 : 1000;
        const p = btSystemsPage(await (await request(f, `${api}/managedsystems?limit=${size}&offset=${systems.length}`, { headers: h }, "Password Safe managed systems")).json());
        systems.push(...p.data);
        more = p.data.length === size && (p.total == null || systems.length < p.total);
      }
      for (const sys of systems) {
        const id = String(sys.ManagedSystemID ?? ""); if (!/^\d+$/.test(id)) continue;
        accounts.set(id, btAccounts(await (await request(f, `${api}/managedsystems/${id}/managedaccounts`, { headers: h }, "Password Safe managed accounts")).json()));
        await sleep(50);
      }
      return { systems, accounts, more };
    });
    screenRecords(u, c, `${label}: managed accounts`, [...accounts.values()].flat());
    const parsed: Parsed = [{ product: "beyondtrust", batch: fromBeyondTrust(systems, accounts, label, { maxAgeDays: cfg.maxAgeDays?.trim() ? Number(cfg.maxAgeDays) : 90, flagManual: cfg.flagManual === "yes" }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "BeyondTrust Password Safe Public API v3 (managed systems, managed accounts)");
    return { message: finish(c, runId, parsed, more ? [`Stopped at the page limit after ${systems.length} managed systems.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "mimecast_api") {
    const sx = await mimecastSession(f, c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as Record<string, string>; } catch { return {}; } })();
    const next: Record<string, string> = { ...cur }, got: Record<string, unknown>[] = [], notes: string[] = [];
    for (const type of MIMECAST_TYPES) {
      let token: string | null = opts.preview ? null : cur[type] ?? null, caught = false;
      for (let pages = 0; pages < (opts.preview ? 1 : 20) && !caught; pages++) {
        // Mimecast keeps 24 hours of stream data: the first sync starts there; later ones continue from the saved token.
        const q = new URLSearchParams({ types: type, pageSize: "100", ...(token ? { nextPage: token } : { dateRangeStartsAt: new Date(Date.now() - 24 * 3600_000 + 60_000).toISOString() }) });
        const p = mimecastPage(await (await request(f, `${sx.base}/siem/v1/events/cg?${q}`, { headers: sx.headers }, "Mimecast SIEM events")).json());
        got.push(...p.value); caught = p.caughtUp || !p.nextPage;
        if (p.nextPage) { token = p.nextPage; next[type] = p.nextPage; }
      }
      if (!caught && !opts.preview) notes.push(`${type}: not caught up after 20 pages; the next sync continues.`);
    }
    screenRecords(u, c, `${label}: events`, got);
    const parsed: Parsed = [{ product: "mimecast", batch: fromMimecastEvents(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Mimecast API 2.0 /siem/v1/events/cg");
    const msg = finish(c, runId, parsed, notes, "Synced");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify(next), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "xsoar_api") {
    const max = opts.preview ? 20 : Math.min(50000, Number(configOf(c).maxIncidents) || 5000), size = Math.min(500, max), got: Record<string, unknown>[] = [];
    let total: number | null = null;
    for (let page = 0; got.length < max; page++) {
      const p = xsoarPage(await (await xsoarPost(f, c, page, size)).json());
      got.push(...p.data); total ??= p.total;
      if (p.data.length < size || (total != null && got.length >= total)) break;
    }
    screenRecords(u, c, `${label}: incidents`, got);
    const parsed: Parsed = [{ product: "xsoar", batch: fromXsoarIncidents(got.slice(0, max), label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Cortex XSOAR REST API /incidents/search");
    return { message: finish(c, runId, parsed, total != null && total > max ? [`Read the ${max} most recently changed of ${total} incidents; the others keep their last recorded state.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "soar_api") {
    const max = opts.preview ? 20 : Math.min(50000, Number(configOf(c).maxContainers) || 5000), size = Math.min(200, max), got: Record<string, unknown>[] = [];
    let count: number | null = null;
    for (let page = 0; got.length < max; page++) {
      const p = soarPage(await (await request(f, soarUrl(c, page, size), { headers: soarHeaders(c) }, "Splunk SOAR containers")).json());
      got.push(...p.data); count ??= p.count;
      if (p.data.length < size || (p.numPages != null && page + 1 >= p.numPages)) break;
    }
    screenRecords(u, c, `${label}: containers`, got);
    const parsed: Parsed = [{ product: "splunk_soar", batch: fromSoarContainers(got.slice(0, max), label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Splunk SOAR REST API /rest/container");
    return { message: finish(c, runId, parsed, count != null && count > max ? [`Read the newest ${max} of ${count} containers; older ones keep their last recorded state.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "tenable_ot_api") {
    const assets: Record<string, unknown>[] = [], plugins: Record<string, unknown>[] = [];
    let cursor: string | null = null, complete = false, count: number | null = null;
    for (let pages = 0; pages < (opts.preview ? 1 : 500); pages++) {
      const p = await totQuery(f, c, TOT_ASSETS, { ...TOT_ASSET_VARS, limit: opts.preview ? 20 : 200, startAt: cursor }, "assets");
      assets.push(...p.nodes); count ??= p.count; cursor = p.endCursor;
      if (p.nodes.length < (opts.preview ? 20 : 200) || !cursor || (count != null && assets.length >= count)) { complete = !opts.preview; break; }
    }
    const wanted = new Set(assets.flatMap((a) => (asArray(dig(a.plugins, "nodes"))).filter((p: unknown) => dig(p, "severity") !== "Info").map((p: unknown) => String(dig(p, "id")))));
    let pc: string | null = null;
    for (let pages = 0; wanted.size && pages < (opts.preview ? 1 : 200); pages++) {
      const p = await totQuery(f, c, TOT_PLUGINS, { sort: [], limit: 200, startAt: pc }, "plugins");
      plugins.push(...p.nodes.filter((n) => wanted.has(String(n.id)))); pc = p.endCursor;
      if (p.nodes.length < 200 || !pc) break;
    }
    screenRecords(u, c, `${label}: assets`, assets);
    const batch = fromTenableOt(assets, plugins, label, { complete }), notes: string[] = [];
    let eventsSince: number | null = null;
    if (configOf(c).events === "yes") {
      const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { eventsSince?: number }; } catch { return {}; } })();
      const since = typeof cur.eventsSince === "number" ? cur.eventsSince : Date.now() - (Number(configOf(c).lookbackDays) || 7) * 86400000;
      const events: Record<string, unknown>[] = [];
      let ec: string | null = null, newest = since, reachedEnd = false;
      for (let pages = 0; pages < (opts.preview ? 1 : 100); pages++) {
        const r = await request(f, `${(configOf(c).baseUrl ?? "").replace(/\/+$/, "")}/graphql`, { method: "POST", headers: { "X-APIKeys": `key=${secret(c, "apiKeyEnv")}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: TOT_EVENTS, variables: { sort: TOT_EVENT_SORT, limit: opts.preview ? 20 : 200, startAt: ec } }) }, "Tenable OT GraphQL events");
        const p = totEventsPage(await r.json());
        const times = p.nodes.map((e) => Date.parse(String(e.time))).filter((t) => !Number.isNaN(t));
        events.push(...p.nodes.filter((e) => { const t = Date.parse(String(e.time)); return Number.isNaN(t) || t > since - 3_600_000; }));
        for (const t of times) newest = Math.max(newest, t);
        ec = p.endCursor;
        if (p.nodes.length < (opts.preview ? 20 : 200) || !ec || (times.length && Math.max(...times) < since - 3_600_000)) { reachedEnd = true; break; }
      }
      screenRecords(u, c, `${label}: events`, events);
      const eb = fromTenableOtEvents(events, label);
      batch.obs.push(...eb.obs); batch.warnings.push(...eb.warnings);
      if (!reachedEnd) notes.push(`Stopped at RAMP's limit of ${events.length} events; older events since the last sync were not read (the next sync starts from the newest).`);
      eventsSince = newest;
    }
    const parsed: Parsed = [{ product: "tenable_ot", batch }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, `Tenable OT Security GraphQL API (assets, plugins${configOf(c).events === "yes" ? ", events" : ""})`);
    const message = finish(c, runId, parsed, notes, "Synced");
    if (eventsSince != null) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ eventsSince }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "delinea_secrets_api") {
    const cfg = configOf(c), sx = await delineaSession(f, c), got: Record<string, unknown>[] = [];
    let skip = 0, more = true, total: number | null = null;
    for (let pages = 0; more && pages < (opts.preview ? 1 : 400); pages++) {
      const take = opts.preview ? 20 : 500;
      const p = delineaSecretsPage(await (await request(f, `${sx.base}/api/v2/secrets?${new URLSearchParams({ take: String(take), skip: String(skip), "filter.includeInactive": "false", "filter.permissionRequired": "List" })}`, { headers: sx.headers }, "Secret Server secrets")).json());
      got.push(...p.records); total ??= p.total;
      skip = p.nextSkip ?? skip + p.records.length;
      more = p.hasNext && p.records.length > 0;
    }
    screenRecords(u, c, `${label}: secrets`, got);
    const parsed: Parsed = [{ product: "delinea", batch: fromDelineaSecrets(got, label, { flagManual: cfg.flagManual === "yes", reportedTotal: opts.preview ? null : total }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Delinea Secret Server REST API /api/v2/secrets");
    return { message: finish(c, runId, parsed, more ? [`Stopped at the page limit after ${got.length} secrets.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "cyberark_accounts_api") {
    const { got, count, more } = await cyberarkSession(f, c, async (base, h) => {
      const got: Record<string, unknown>[] = []; let count: number | null = null, more = true;
      for (let pages = 0; more && pages < (opts.preview ? 1 : 200); pages++) {
        const size = opts.preview ? 20 : 1000;
        const p = cyberarkAccountsPage(await (await request(f, `${base}/PasswordVault/API/Accounts?offset=${got.length}&limit=${size}`, { headers: h }, "CyberArk accounts")).json());
        got.push(...p.accounts); count ??= p.count;
        more = p.accounts.length === size && (count == null || got.length < count);
      }
      return { got, count, more };
    });
    screenRecords(u, c, `${label}: accounts`, got);
    const parsed: Parsed = [{ product: "cyberark", batch: fromCyberarkAccounts(got, label, { reportedCount: opts.preview ? null : count }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "CyberArk PVWA REST API /PasswordVault/API/Accounts");
    return { message: finish(c, runId, parsed, more ? [`Stopped at the page limit after ${got.length} accounts.`] : [], "Synced"), preview: null };
  }
  if (c.impl === "sonar_api") {
    const cfg = configOf(c), notes: string[] = [];
    let projects = (cfg.projects ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!projects.length) {
      for (let p = 1; p <= 20; p++) {
        const r = sonarProjectKeys(await (await sonarGet(f, c, "/api/projects/search", { ps: "500", p: String(p) }, "SonarQube projects")).json());
        projects.push(...r.keys);
        if (r.keys.length < 500 || (r.total != null && projects.length >= r.total)) break;
      }
    }
    if (opts.preview) projects = projects.slice(0, 1);
    const issues: Record<string, unknown>[] = [], components: Record<string, unknown>[] = [], complete: string[] = [];
    for (const proj of projects) {
      let read = 0, done = false;
      for (let p = 1; p <= (opts.preview ? 1 : 20); p++) {
        const pg = sonarIssuesPage(await (await sonarGet(f, c, "/api/issues/search", { componentKeys: proj, impactSoftwareQualities: "SECURITY", issueStatuses: "OPEN,CONFIRMED,FALSE_POSITIVE,ACCEPTED,FIXED,DEFERRED", ps: "500", p: String(p) }, "SonarQube issues")).json());
        issues.push(...pg.issues); components.push(...pg.components); read += pg.issues.length;
        if (pg.issues.length < 500 || (pg.total != null && read >= pg.total)) { done = true; break; }
        await sleep(100);
      }
      if (done) complete.push(proj); else notes.push(`${proj}: stopped after ${read} issues (20 pages); its issues not reported this time aren't marked not detected.`);
    }
    screenRecords(u, c, `${label}: issues`, issues);
    const parsed: Parsed = [{ product: "sonarqube", batch: fromSonarIssues(issues, components, label, { complete: opts.preview ? [] : complete }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "SonarQube Web API api/issues/search");
    return { message: finish(c, runId, parsed, notes, "Synced"), preview: null };
  }
  if (c.impl === "bigfix_api") {
    const cfg = configOf(c), q = bigfixQueries(cfg.scope === "all" ? "all" : "cve");
    const d = { computers: await bigfixQuery(f, c, q.computers), fixlets: await bigfixQuery(f, c, q.fixlets), relevant: await bigfixQuery(f, c, q.relevant) };
    screenRecords(u, c, `${label}: computers`, d.computers);
    if (opts.preview) { d.computers = d.computers.slice(0, 20); }
    const parsed: Parsed = [{ product: "bigfix", batch: fromBigfix(d, label, { days: Number(cfg.staleDays) || 7 }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "HCL BigFix REST API /api/query (session relevance)");
    return { message: finish(c, runId, parsed, [], "Synced"), preview: null };
  }
  if (c.impl === "epo_api") {
    const rows = epoRows(await (await epoQuery(f, c)).text());
    const product = c.product === "ess_hbss" ? "ess_hbss" : "trellix_epo";
    screenRecords(u, c, `${label}: systems`, rows);
    const parsed: Parsed = [{ product, batch: fromEpoSystems(opts.preview ? rows.slice(0, 20) : rows, label, { days: Number(configOf(c).staleDays) || 7 }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Trellix ePO Web API core.executeQuery EPOLeafNode");
    return { message: finish(c, runId, parsed, [], "Synced"), preview: null };
  }
  if (c.impl === "sailpoint_accounts_api") {
    const sx = await sailpointSession(f, c), got: Record<string, unknown>[] = [];
    let total: number | null = null, offset = 0, more = true, pages = 0;
    for (; more && pages < (opts.preview ? 1 : 2000); pages++) {
      const size = opts.preview ? 20 : 250;
      const r = await request(f, `${sx.base}/v3/accounts?${new URLSearchParams({ limit: String(size), offset: String(offset), count: String(pages === 0) })}`, { headers: sx.headers }, "SailPoint accounts");
      if (pages === 0) { const t = Number(r.headers.get("x-total-count")); total = Number.isFinite(t) && r.headers.get("x-total-count") !== null ? t : null; }
      const page = sailpointAccounts(await r.json());
      got.push(...page); offset += page.length;
      more = page.length === size && (total == null || offset < total);
      if (more) await sleep(120); // SailPoint's default limit is 100 requests per 10 seconds.
    }
    screenRecords(u, c, `${label}: accounts`, got);
    const parsed: Parsed = [{ product: "sailpoint", batch: fromSailpointAccounts(got, label, { reportedCount: opts.preview ? null : total }) }];
    if (configOf(c).campaigns === "yes") {
      const camps: Record<string, unknown>[] = [];
      for (let off = 0, cp = 0; cp < (opts.preview ? 1 : 40); cp++) {
        const page = sailpointCampaigns(await (await request(f, `${sx.base}/v3/campaigns?${new URLSearchParams({ limit: "250", offset: String(off) })}`, { headers: sx.headers }, "SailPoint campaigns")).json());
        camps.push(...page); off += page.length;
        if (page.length < 250) break;
        await sleep(120);
      }
      screenRecords(u, c, `${label}: campaigns`, camps);
      parsed.push({ product: "sailpoint", batch: fromSailpointCampaigns(camps, label) });
    }
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "SailPoint Identity Security Cloud API v3 /v3/accounts");
    const msg = finish(c, runId, parsed, more ? [`Stopped at the page limit after ${got.length} accounts; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "proofpoint_tap_api") {
    const cfg = configOf(c), now = Date.now(), until = now - 60_000, oldest = now - 7 * 86400000 + 3_600_000;
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number }; } catch { return {}; } })();
    let since = typeof cur.since === "number" ? cur.since : until - (Number(cfg.lookbackHours) || 24) * 3_600_000;
    const notes: string[] = [];
    if (since < oldest) { notes.push(`The last sync ended ${new Date(since).toISOString().slice(0, 16)}Z, beyond Proofpoint's 7 days: events before ${new Date(oldest).toISOString().slice(0, 16)}Z could not be read.`); since = oldest; }
    const parts = tapIntervals(since, until, opts.preview ? 1 : 24);
    const all = { queryEndTime: null as string | null, messagesDelivered: [] as Record<string, unknown>[], messagesBlocked: [] as Record<string, unknown>[], clicksPermitted: [] as Record<string, unknown>[], clicksBlocked: [] as Record<string, unknown>[] };
    let reached = since;
    for (const p of parts) {
      const r = tapResponse(await (await tapGet(f, c, p.interval)).json());
      all.messagesDelivered.push(...r.messagesDelivered); all.messagesBlocked.push(...r.messagesBlocked); all.clicksPermitted.push(...r.clicksPermitted); all.clicksBlocked.push(...r.clicksBlocked);
      reached = p.end;
    }
    screenRecords(u, c, `${label}: events`, [...all.messagesDelivered, ...all.messagesBlocked, ...all.clicksPermitted, ...all.clicksBlocked]);
    const parsed: Parsed = [{ product: "proofpoint", batch: fromTap(all, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, `Proofpoint TAP SIEM API /v2/siem/${cfg.events === "all" ? "all" : "issues"}`);
    if (reached < until - 60_000) notes.push(`Read up to ${new Date(reached).toISOString().slice(0, 16)}Z (24 hours per sync); the next sync continues from there.`);
    const msg = finish(c, runId, parsed, notes, "Synced");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: reached }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "ping_users_api") {
    const cfg = configOf(c), sx = await pingSession(f, c), first = `${sx.users}?limit=${opts.preview ? 20 : 200}`;
    const got: Record<string, unknown>[] = [];
    let url: string | null = first, pages = 0, count: number | null = null;
    for (; url && pages < (opts.preview ? 1 : 500); pages++) {
      const p = pingUsersPage(await (await request(f, url, { headers: sx.headers }, "PingOne users")).json());
      got.push(...p.users); count ??= p.count;
      url = p.next ? sameHostLink(p.next, first) : null;
    }
    screenRecords(u, c, `${label}: accounts`, got);
    const parsed: Parsed = [{ product: "ping", batch: fromPingUsers(got, label, { days: Number(cfg.inactiveDays) || 90, reportedCount: opts.preview ? null : count }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "PingOne Platform API /v1/environments/{envID}/users");
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${got.length} accounts; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "ping_logs_api") {
    const cfg = configOf(c), sx = await pingSession(f, c), api = sx.users.replace(/\/users$/, "/activities");
    const types = cfg.actionTypes?.trim() ? cfg.actionTypes.split(",").map((x) => x.trim()).filter(Boolean) : Object.keys(PING_LOG_EVENTS);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number }; } catch { return {}; } })();
    const end = Date.now() - 60_000, notes: string[] = [], got: Record<string, unknown>[] = [];
    let since = typeof cur.since === "number" ? cur.since : end - (Number(cfg.lookbackDays) || 7) * 86400000;
    if (opts.preview) since = Math.max(since, end - 86400000);
    let budget = opts.preview ? types.length : 400, done = since, step = 86400000;
    outer: while (done < end) {
      const to = Math.min(end, done + step), part: Record<string, unknown>[] = [];
      for (const t of types) {
        let url: string | null = `${api}?${new URLSearchParams({ filter: pingLogFilter(new Date(done).toISOString(), new Date(to).toISOString(), t), limit: "100" })}`;
        for (let pages = 0; url && pages < 50; pages++) {
          if (budget-- <= 0) { notes.push(`Stopped at RAMP's request limit for one sync; the next sync continues from ${new Date(done).toISOString()}.`); break outer; }
          let p: { activities: Record<string, unknown>[]; next: string | null };
          try { p = pingActivities(await (await request(f, url, { headers: sx.headers }, "PingOne audit activities")).json()); }
          catch (e) { if (e instanceof Error && /HTTP 400/.test(e.message) && /narrow the time range/i.test(e.message) && step > 3_600_000) { step = Math.max(3_600_000, Math.floor(step / 2)); continue outer; } throw e; }
          part.push(...p.activities); url = sameHostLink(p.next, api);
          await sleep(150);
        }
      }
      got.push(...part); done = to;
    }
    screenRecords(u, c, `${label}: activities`, got);
    const parsed: Parsed = [{ product: "ping", batch: fromPingActivities(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "PingOne Platform API audit activities");
    const message = finish(c, runId, parsed, notes, "Synced");
    if (done > since) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: done }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "okta_logs_api") {
    const cfg = configOf(c), base = oktaBase(c);
    const types = cfg.eventTypes?.trim() ? cfg.eventTypes.split(",").map((x) => x.trim()).filter(Boolean) : Object.keys(OKTA_LOG_EVENTS);
    const filter = oktaLogFilter(types), size = opts.preview ? 50 : 1000;
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { next?: string; filter?: string }; } catch { return {}; } })();
    const start = `${base}/api/v1/logs?${new URLSearchParams({ since: new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString(), sortOrder: "ASCENDING", limit: String(size), filter })}`;
    let url: string | null = !opts.preview && cur.next && cur.filter === filter ? sameHostLink(cur.next, base) : null;
    if (!url) url = start;
    const got: Record<string, unknown>[] = [], oh = await oktaHeaders(f, c, "okta.logs.read");
    let next: string | null = url, pages = 0, caughtUp = false;
    for (; next && pages < (opts.preview ? 1 : 50); pages++) {
      const r = await request(f, next, { headers: oh }, "Okta System Log");
      const rows = oktaLogEvents(await r.json());
      got.push(...rows);
      const nl = sameHostLink(oktaNext(r.headers.get("link")), base);
      if (nl) next = nl;
      if (rows.length < size || !nl) { caughtUp = true; break; }
    }
    screenRecords(u, c, `${label}: events`, got);
    const parsed: Parsed = [{ product: "okta", batch: fromOktaLog(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Okta System Log API /api/v1/logs");
    const message = finish(c, runId, parsed, caughtUp ? [] : [`Read ${got.length} events (the page limit for one sync); the next sync continues.`], "Synced");
    if (next) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ next, filter }), c.id);
    return { message, preview: null };
  }
  if (c.impl === "okta_users_api") {
    const cfg = configOf(c), first = `${oktaBase(c)}/api/v1/users?limit=200`, oh = await oktaHeaders(f, c, "okta.users.read");
    const got: Record<string, unknown>[] = [];
    let url: string | null = first, pages = 0;
    for (; url && pages < (opts.preview ? 1 : 500); pages++) {
      const r = await request(f, url, { headers: oh }, "Okta users");
      got.push(...oktaUsers(await r.json()));
      url = sameHostLink(oktaNext(r.headers.get("link")), first);
    }
    screenRecords(u, c, `${label}: accounts`, got);
    const parsed: Parsed = [{ product: "okta", batch: fromOktaUsers(got, label, { days: Number(cfg.inactiveDays) || 90 }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Okta Management API /api/v1/users");
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${got.length} accounts; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "entra_users_api") {
    const cfg = configOf(c), t = await graphToken(f, c), signIns = cfg.signIns !== "skip";
    // Microsoft: page size up to 999, or 500 when signInActivity is selected.
    const first = `${t.graph}/v1.0/users?${new URLSearchParams({ $select: [...ENTRA_SELECT, ...(signIns ? ["signInActivity"] : [])].join(","), $top: signIns ? "500" : "999" })}`;
    const got: Record<string, unknown>[] = [];
    let url: string | null = first, pages = 0;
    for (; url && pages < (opts.preview ? 1 : 400); pages++) {
      const r = await request(f, url, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Graph users");
      const j = await r.json() as { value?: unknown; "@odata.nextLink"?: string };
      got.push(...entraUsers(j));
      url = sameHostLink(j["@odata.nextLink"], first);
    }
    screenRecords(u, c, `${label}: accounts`, got);
    const parsed: Parsed = [{ product: "entra_id", batch: fromEntraUsers(got, label, { days: Number(cfg.inactiveDays) || 90, signIns }) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Microsoft Graph v1.0 users");
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${got.length} accounts; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "graph_alerts_api") {
    const cfg = configOf(c), t = await graphToken(f, c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string }; } catch { return {}; } })();
    const since = cur.since ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString();
    const first = `${t.graph}/v1.0/security/alerts_v2?${new URLSearchParams({ $filter: graphAlertFilter(since, (cfg.sources ?? "").split(/[\s,]+/).filter(Boolean)) })}`;
    const got: Record<string, unknown>[] = [];
    let url: string | null = first, pages = 0;
    for (; url && pages < (opts.preview ? 1 : 100); pages++) {
      const r = await request(f, url, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Graph security alerts");
      const j = await r.json() as { value?: unknown; "@odata.nextLink"?: string };
      got.push(...graphAlerts(j));
      url = sameHostLink(j["@odata.nextLink"], first);
    }
    screenRecords(u, c, `${label}: alerts`, got);
    const parsed: Parsed = fromGraphAlerts(got, label);
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Microsoft Graph v1.0 security/alerts_v2");
    // The cursor moves only when every changed alert was read; a sync stopped at the page limit reads from the same point next time.
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${got.length} alerts changed since ${since}; the next sync reads from the same point.`] : [], "Synced");
    const latest = got.map((a) => String(a?.lastUpdateDateTime ?? "")).filter(Boolean).sort().pop();
    if (!url && latest) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: latest }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "intune_api") {
    const t = await graphToken(f, c);
    const got: Record<string, unknown>[] = [];
    // The whole inventory each sync (Graph paging: the nextLink as given, until there is none; only on the same host).
    let url: string | null = t.url, pages = 0;
    for (; url && pages < (opts.preview ? 1 : 200); pages++) {
      const r = await request(f, url, { headers: { Authorization: `Bearer ${t.token}`, Accept: "application/json" } }, "Intune managed devices");
      const j = await r.json() as { value?: unknown; "@odata.nextLink"?: string };
      got.push(...intuneDevices(j));
      url = sameHostLink(j["@odata.nextLink"], t.url);
    }
    screenRecords(u, c, `${label}: devices`, got);
    const parsed: Parsed = [{ product: "intune", batch: fromIntuneDevices(got, label) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Microsoft Graph v1.0 deviceManagement/managedDevices");
    const msg = finish(c, runId, parsed, url ? [`Stopped at the page limit after ${got.length} devices; the rest were not read this time.`] : [], "Synced");
    return { message: msg, preview: null };
  }
  if (c.impl === "qradar_api") {
    const cfg = configOf(c), size = Math.min(500, Math.max(10, Number(cfg.pageSize) || 100)), closed = cfg.includeClosed === "include";
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number }; } catch { return {}; } })();
    const since = cur.since ?? Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000;
    const got: Record<string, unknown>[] = [];
    let total = Infinity, capped = false;
    for (let page = 0; got.length < total; page++) {
      if (page >= (opts.preview ? 1 : 50)) { capped = !opts.preview; break; }
      const from = page * size, { body, contentRange } = await qradarGet(f, c, "/siem/offenses", { filter: qradarSince(since, closed) }, "QRadar offenses", `items=${from}-${from + (opts.preview ? Math.min(size, 20) : size) - 1}`);
      const list = qradarOffenses(body);
      got.push(...list);
      const t = contentRange?.match(/\/(\d+)$/)?.[1]; if (t) total = Number(t);
      if (list.length < size || opts.preview) break;
    }
    screenRecords(u, c, `${label}: offenses`, got);
    const lk = got.length ? await qradarLookups(f, c, got) : noLookups();
    const parsed: Parsed = [{ product: "qradar", batch: fromQRadarOffenses(got, label, lk) }];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "IBM QRadar REST API (siem/offenses)");
    // Offenses come in no stated order, so the cursor moves only when every changed offense was read.
    const gap = capped ? [`Stopped at the page limit after ${got.length} of ${total} offenses changed since ${new Date(since).toISOString()}; the next sync reads from the same point. Raise "Offenses per request" or sync more often.`] : [];
    const msg = finish(c, runId, parsed, gap, "Synced");
    const latest = Math.max(...got.map((o) => Number(o.last_updated_time)).filter(Number.isFinite));
    if (!capped && Number.isFinite(latest)) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: latest }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "crowdstrike_api") {
    const cfg = configOf(c), t = await falconToken(f, c);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: string }; } catch { return {}; } })();
    const since = cur.since ?? new Date(Date.now() - (Number(cfg.lookbackDays) || 7) * 86400000).toISOString();
    const got: Record<string, unknown>[] = [], auth = { Authorization: `Bearer ${t.token}`, Accept: "application/json" };
    // Newest first by the documented sort; details for each page of IDs; stop at the first alert not updated since the last sync.
    let offset = 0, older = false, capped = false;
    for (let page = 0; page < 100 && !older; page++) {
      const q = await (await request(f, `${t.base}/alerts/queries/alerts/v2?sort=updated_timestamp%7Cdesc&limit=100&offset=${offset}`, { headers: auth }, "CrowdStrike alerts")).json() as { resources?: string[]; meta?: { pagination?: { total?: number } } };
      const ids = q.resources ?? [];
      if (!ids.length) break;
      const d = await (await request(f, `${t.base}/alerts/entities/alerts/v2`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ composite_ids: ids }) }, "CrowdStrike alert details")).json();
      for (const a of falconAlerts(d)) { if (String(a?.updated_timestamp ?? "") < since) { older = true; continue; } got.push(a); }
      offset += ids.length;
      if (opts.preview || offset >= (q.meta?.pagination?.total ?? 0)) break;
      if (offset >= 10_000 || page === 99) { capped = true; break; }
    }
    screenRecords(u, c, `${label}: alerts`, got);
    const parsed: Parsed = [{ product: "crowdstrike", batch: fromFalconAlerts(got, label) }];
    const hostNotes: string[] = [];
    if (cfg.hosts === "yes") {
      const hosts: Record<string, unknown>[] = [];
      let next: string | null = null, total: number | null = null;
      for (let page = 0; page < (opts.preview ? 1 : 200); page++) {
        const qs = new URLSearchParams({ limit: opts.preview ? "50" : "1000", fields: FALCON_HOST_FIELDS }); if (next) qs.set("offset", next);
        const p = falconHostsPage(await (await request(f, `${t.base}/devices/combined/devices/v1?${qs}`, { headers: auth }, "CrowdStrike hosts")).json());
        hosts.push(...p.hosts); total ??= p.total; next = p.next;
        if (!next || !p.hosts.length) break;
      }
      if (!opts.preview && total != null && hosts.length < total) hostNotes.push(`Read ${hosts.length} of the ${total} hosts CrowdStrike reported.`);
      screenRecords(u, c, `${label}: hosts`, hosts);
      parsed.push({ product: "crowdstrike", batch: fromFalconHosts(hosts, label, { staleDays: Number(cfg.staleDays) || 7 }) });
    }
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "CrowdStrike Falcon Alerts API (v2)");
    const gap = capped && !older ? [capGap("alerts", got.length, since, got.map((a) => String(a?.updated_timestamp ?? "")))] : [];
    const msg = finish(c, runId, parsed, [...gap, ...hostNotes], "Synced");
    const latest = got.map((a) => String(a?.updated_timestamp ?? "")).filter(Boolean).sort().pop();
    if (latest) run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: latest }), c.id);
    return { message: msg, preview: null };
  }
  if (c.impl === "splunk_search_api") {
    const cfg = configOf(c), problem = splunkSearchProblem(cfg.search ?? "");
    if (problem) throw new Error(problem);
    const cur = (() => { try { return JSON.parse(c.cursor ?? "{}") as { since?: number }; } catch { return {}; } })();
    const lag = Math.min(24 * 60, Math.max(0, cfg.overlapMinutes?.trim() ? Number(cfg.overlapMinutes) || 0 : 15)) * 60_000;
    const now = Date.now(), from = cur.since != null ? cur.since - lag : now - (Number(cfg.lookbackDays) || 7) * 86400000;
    const csvText = await splunkExport(f, c, cfg.search!, splunkTime(from), splunkTime(now));
    const rows = csvText.split(/\r?\n/).filter((l) => l.trim()).length - 1;
    screenRecords(u, c, `${label}: search results`, csvText.slice(0, 200_000));
    const parsed: Parsed = rows > 0 ? [{ product: c.product || "splunk_es", batch: fromMapped(csvText, "splunk.csv", cfg as MappedConfig, label) }] : [];
    if (opts.preview) return { message: null, preview: summarizePreview(parsed) };
    const runId = startRun(c, "sync", u, undefined, "Splunk REST search/v2/jobs/export (CSV)");
    const msg = parsed.length ? finish(c, runId, parsed, [], "Synced") : (finishRun(c, runId, "ok", {}, ["The search returned no rows for this window."], label), "Synced: the search returned no rows for this window.");
    run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: now }), c.id);
    return { message: msg, preview: null };
  }
  throw new Error("This connector does not sync from an API.");
}

/* ---------- schedule ---------- */

/**
 * Enabled connectors whose schedule is due. A connector tied to a decommissioned system is left alone: the system no
 * longer runs, so pulling its scans and logs would only keep calling the tool with stored credentials.
 */
export const dueConnectors = () => all<Connector>(`SELECT c.* FROM integ_connectors c LEFT JOIN systems s ON s.id = c.system_id
  WHERE c.enabled = 1 AND c.schedule_minutes > 0 AND (c.system_id IS NULL OR s.disposed_at IS NULL)
    AND (c.last_attempt_at IS NULL OR c.last_attempt_at <= datetime('now', '-' || c.schedule_minutes || ' minutes'))`);

type G = typeof globalThis & { __rmfIntegTimer?: NodeJS.Timeout; __rmfIntegBusy?: boolean };
/** Every minute, run enabled API and internal connectors whose schedule is due. One at a time; failures are recorded on the run. */
export function ensureIntegScheduler() {
  const g = globalThis as G;
  if (g.__rmfIntegTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__rmfIntegTimer = setInterval(() => void integTick(g), 60_000);
  g.__rmfIntegTimer.unref?.();
}

/**
 * One scheduler pass. Every failure is caught here: an error from listing due connectors or feeds (a locked or broken
 * database, say) is logged and the next pass tries again, rather than becoming an unhandled rejection.
 */
async function integTick(g: G) {
  if (g.__rmfIntegBusy) return;
  g.__rmfIntegBusy = true;
  try {
    // Once a day (claimed in the database): lapse expired exceptions and re-score overdue findings.
    try { dailyMaintenance(null); } catch (e) { console.error("[integrations] daily maintenance", e instanceof Error ? e.message : e); }
    for (const c of dueConnectors()) {
      const kind = impl(c.impl)?.kind;
      try {
        if (kind === "file") { if (configOf(c).watchDir) syncWatched(null, c); }
        else if (c.impl === "syslog_spool") syncSpool(null, c); else if (c.impl === "acas_app" || c.impl === "stig_app") syncInternal(null, c); else if (kind === "api") await syncApi(null, c);
      }
      catch (e) { console.error("[integrations]", c.name, e instanceof Error ? e.message : e); }
    }
    // TAXII feeds due for a pull (loaded here to keep the modules free of an import cycle).
    const ti = await import("./ti");
    for (const f of ti.dueFeeds()) {
      try { await ti.pullFeed(null, f.id); } catch (e) { console.error("[taxii]", f.name, e instanceof Error ? e.message : e); }
    }
  } catch (e) {
    console.error("[integrations] scheduler", e instanceof Error ? e.message : e);
  } finally { g.__rmfIntegBusy = false; }
}

export const anyConnectors = () => !!get("SELECT 1 AS x FROM integ_connectors LIMIT 1");

/**
 * Vendor addresses a connector calls that aren't in its settings: Microsoft's sign-in and API hosts for the chosen cloud,
 * and the Mimecast gateway for the chosen region. Read from the same tables the connectors use.
 */
export function fixedConnectorUrls(impl: string, config: Record<string, string | undefined>): string[] {
  const cloud = config.cloud ?? "commercial";
  if (impl === "defender_api") { const b = MDE[cloud]; return b ? [b.login, b.api] : []; }
  if (impl === "sentinel_api" || impl === "mdc_api") { const b = SENTINEL[cloud]; return b ? [b.login, b.arm] : []; }
  if (impl === "entra_users_api" || impl === "graph_alerts_api" || impl === "intune_api") { const b = GRAPH_CLOUDS[cloud]; return b ? [b.login, b.graph] : []; }
  if (impl === "mimecast_api") { const g = MIMECAST_GATEWAYS[config.gateway ?? ""]; return g ? [g] : []; }
  return [];
}
