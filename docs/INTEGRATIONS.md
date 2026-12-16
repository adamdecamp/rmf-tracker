# Security tool integrations

The Integrations area (sidebar → **Integrations**) receives findings from security tools, normalizes them into one data model, correlates them across tools, and shows them by asset, finding and system. Every source record is kept as reported, next to the normalized values.

This page covers what is built and how to set it up. Outbound collaboration tools (Jira, ServiceNow ITSM and Change, Teams, SharePoint) are in [COLLABORATION.md](COLLABORATION.md). The **Catalog and status** tab in the app shows the same status matrix as the one at the end of this page.

## What "status" means

| Status | Meaning |
| --- | --- |
| Implemented and verified | Built from the vendor's documented format and tested end to end with sanitized, synthetic samples in that format (`tests/fixtures/integ/`). Not yet run against exports from your own environment. |
| Implemented, awaiting credentials | Built from the vendor's API documentation. Tested only against a local mock of the documented responses, never against a live product. The first live sync should be watched (see the caveats below). |
| Supported through file import | No dedicated connector. Data comes in through a generic format the tool can produce (SARIF, XCCDF, CSV), an analyst entry, or an evidence reference. |
| Planned or unsupported | Not built. The catalog entry says why and what would unblock it. |

Nothing appears as a live connection unless a configured connector has synced successfully. The Overview tab shows each connector's health: Healthy, Partial, Failing, Stale (more than three scheduled intervals late), Never run or Disabled.

## Data model

- **Assets** (hosts, applications, cloud resources) and **identities**.
- **Findings** of five kinds, kept separate: vulnerabilities, configuration findings, alerts, incidents, and analyst entries.
- **Observations**: one per source report. Each keeps the original severity, status, timestamps and raw record, plus the normalized values, the provenance (file, API, analyst, narrative) and the confidence.
- **Evidence references** for large artifacts (packet captures, memory and disk images, forensic exports). Only the location, hash, size and marking are stored, never the artifact itself.

Unknown values stay unknown. A missing severity is "unknown", not "info", and a missing exploit flag is not "no".

## Correlation

**Assets** match on the strongest shared identifier, only within the same environment or enclave:

1. Agent, cloud resource or application ID
2. FQDN
3. MAC address
4. NetBIOS name or host name
5. IP address

An IP-only match is marked low confidence and flagged for review. An IP already used by an asset with a different name becomes a separate asset, because addresses get reassigned. Conflicting strong identifiers are flagged too. Administrators correct matches on the asset page in either direction:
- **Merge** two assets that are the same machine. Merging re-keys their observations and findings so later reports don't create duplicates, and keeps every source record.
- **Separate wrongly matched records:** move observations, picked one by one or everything from a source, to a new asset or an existing one in the same environment.
  - Tick the identifiers that caused the wrong match (for example the reassigned IP) to move them too, so later imports carrying them match the other asset.
  - A finding whose observations all move goes with them, keeping its owner, exception, notes and POA&M or incident links. A finding split between assets gets a counterpart on the other asset. One left empty is removed unless someone acted on it.
  - If a source later reports a moved identifier for the first asset again, both assets hold it. An address-only match then picks the asset that reported it most recently, and is flagged for review.

**Related sources count once.**
- ACAS family: Nessus files, Tenable.sc, Nessus agents, NNM and this app's Scans tab. These produce one observation per asset, plugin, port and protocol, listing every source that reported it.
- ESS/HBSS family: Trellix ePO and ESS.

**Findings group:**
- vulnerabilities, by asset and CVE across tools (a scanner plugin and an EDR finding for the same CVE);
- configuration findings, by asset and STIG rule (a checklist and an SCC result for the same rule);
- alerts and incidents, never merged across tools.

Each finding states how it was grouped. If a source later changes a record so it belongs elsewhere (for example, a plugin update adds a CVE), the observation moves and the import result says so.

**Lifecycle.** The statuses are:
- Open
- Fixed - pending verification
- Closed - verified
- Exception (with an expiry date in the future)
- False positive
- Not a finding: a configuration check that every source reports as passed or not applicable, and none has ever reported failing. It isn't active, can't be raised to the POA&M, and needs no verification. If a later result fails it, it opens. Once it has been open, a later pass moves it to Fixed - pending verification as usual.

A full scan that re-checks an asset and no longer reports a finding marks that observation "not detected", and the finding moves to "Fixed - pending verification". It is never closed automatically: a person verifies the fix with a note. A source that stops reporting, or a failed connection, changes nothing. A re-detection reopens a closed finding. Exceptions and false positives hold until they expire or are reopened.

**Risk** (0–100) is separate from source severity and compliance status. Each finding lists the reasons behind its score: severity, CISA KEV, an available exploit, system impact level, exposure, criticality, and overdue days. These weights are the app's own, set to prioritize work.
- **Exposure and criticality come from the system's inventory.** The finding's asset is matched to its hardware or service components by name, FQDN or IP, the same way the inventory's coverage view matches hosts:
  - a public-facing component adds 10;
  - a critical asset adds 5;
  - a match that is neither says so and adds nothing;
  - an asset that matches no component is shown as "exposure unknown", never assumed to be internal.
- Scores are refreshed when components are added, edited, imported or deleted.

Default due dates are 30, 30, 90, 180 and 365 days for critical down to info, or the KEV due date if that is sooner.

**Daily maintenance.** Once a day the integration scheduler does the following. It is claimed in the database, so only one server runs it, and administrators can also run it from the Overview.
- **Exceptions past their expiry lapse.** The finding opens again, or waits for verification if no source reports it. Each lapse is audited, and the findings' owners and the system's ISSM and ISSO are emailed.
- **Overdue findings are re-scored,** since days past due count toward risk.

The email digests remind the ISSO, ISSM and SO, and each finding's owner, about exceptions that expire within 14 days or have expired.

An import's result counts configuration checks that passed or are not applicable apart from new findings.

## Connector setup

An administrator adds a connector on the Overview tab: type, product, system, environment or enclave, handling marking, and an optional sync schedule. API settings are entered on the connector's page after it is created.

On a connector page you can:
- **Test connection**: signs in and makes one read call.
- **Preview sample**: fetches or parses a sample and stores nothing.
- **Sync now** or **Import** files. Each import is hashed, so re-importing the same file does nothing unless "import again" is ticked.

Every run records its counts, errors and warnings.

Who can do what:
- Administrators manage connectors.
- Editors and assessors on a connector's system can import files into it.
- Everyone else sees only connectors and findings for systems they hold a role on. The CSV export follows the same scope.

### Supported file formats

| Connector type | Files |
| --- | --- |
| Nessus / ACAS scan files | `.nessus` (v2), `.zip` of them |
| Tenable.sc vulnerability CSV | CSV export from Analysis → Vulnerabilities |
| Tenable.sc analysis response | Saved JSON from `POST /rest/analysis` (vulndetails) |
| STIG checklists | STIG Viewer `.ckl`, `.cklb`, `.zip` (Evaluate-STIG writes the same formats) |
| SCAP / XCCDF results | XCCDF results XML (SCC and other SCAP tools) |
| SARIF 2.1.0 | Fortify, Checkmarx, Veracode, SonarQube, Snyk, CodeQL, Trivy, Semgrep and others that emit SARIF |
| Nmap XML | `nmap -oX` output (assets and open ports only) |
| Suricata EVE | EVE JSON lines, also from Security Onion and Malcolm (alerts grouped by signature and flow) |
| CEF or LEEF event log | CEF (any version) and LEEF 1.0 / 2.0 lines exported from a syslog server or SIEM; a syslog header before `CEF:` or `LEEF:` is ignored. Each vendor and product becomes its own source; repeats of a signature between the same addresses are one alert with a count and first and last times. Read with the standard keys (src, dst, dhost, shost, spt, dpt, proto, act, msg, rt, devTime, sev); a product's custom fields stay in the raw record. |
| Zeek notice.log | Zeek's JSON log format (one object per line) or its tab-separated format with the `#fields` header. Each notice becomes an alert, grouped by notice type, source and destination with a count; the internal end is the asset. Zeek gives notices no severity, so it stays unknown. |
| AWS Security Finding Format (ASFF) | The Security Hub GetFindings response (`{"Findings": [...]}`), a list of findings or one finding. One source per producing product (GuardDuty, Inspector, Config, otherwise Security Hub). The first resource is the asset (an EC2 instance as a host, otherwise a cloud resource by ARN). Severity from the label, otherwise the highest CVSS score. A finding is open while ACTIVE and not PASSED; ARCHIVED or PASSED is recorded as not open, as the source reported it. The workflow status (NEW, NOTIFIED, RESOLVED, SUPPRESSED) is kept but not used. SP 800-53 Rev. 5 controls in the related requirements are kept on the observation. |
| OWASP ZAP JSON report | ZAP's traditional JSON report. One alert per alert type and site, with up to 20 affected URLs; risk 0 to 3 maps to informational, low, medium, high; CWE IDs kept; alerts marked false positive (confidence 0) skipped. A later report without an alert does not mark it not detected, because what ZAP checks depends on the scan policy. |
| Defender for Endpoint JSON | Saved `/api/alerts` or `/api/vulnerabilities/machinesVulnerabilities` responses |
| Elastic Security alerts JSON | A saved response of the detection alerts search API (`{"hits": {"hits": [...]}}`) or a list of hits |
| Microsoft Sentinel incidents JSON | A saved Incidents - List response (`{"value": [...]}`) or a list of incidents |
| CrowdStrike Falcon alerts JSON | A saved alerts entities response (`{"resources": [...]}`) or a list of alerts |
| Any tool's CSV or JSON export | CSV with a header row, a JSON array, a JSON object holding the record array, or JSON lines, read through the column mappings set on the connector (see below) |

The upload limit is 300 MB per import. A file of the wrong kind is rejected with a message, not imported as empty. Findings taken from the narrative of a report (a pen test or assessment write-up) are entered under **Analyst entries and evidence** with "from a narrative report" ticked. They are then marked for review.

### Elastic Security, Microsoft Sentinel, Splunk and CrowdStrike Falcon

These four are built from the vendors' public documentation and have not been run against a live instance, so they show as **awaiting credentials**; the first live sync should be watched.

- **Elastic Security** reads detection alerts with `POST {kibana}/s/{space}/api/detection_engine/signals/search` and a Kibana API key (the encoded value, in an `RMF_INTEG_` environment variable). The role needs read access to alerts in the space (in 9.4 and later, `Read` for the Alerts feature). Fields follow Elastic's alert schema: rule name, severity (low to critical), risk score, workflow status (closed is recorded as not open; open and acknowledged as open), original time, reason, and the ECS `host.*` and `user.*` fields Elastic copies from the source event when present. Elastic doesn't document a paging cursor for this call, so each request reads a time window from the latest alert seen, oldest first; an overlapping alert updates rather than duplicates. If more alerts than one request holds share one timestamp, the run says so. The `kbn-xsrf` header is sent: Kibana's general rule for non-GET calls, which the operation page doesn't list.
- **Microsoft Sentinel** reads incidents with Azure Resource Manager `Incidents - List` (api-version 2025-09-01), signed in as an Entra application with the **Microsoft Sentinel Reader** role. Commercial uses `login.microsoftonline.com` and `management.azure.com` with the scope `https://management.azure.com/.default`; Azure Government uses `login.microsoftonline.us` and `management.usgovcloudapi.net`, and its token scope must be entered because Microsoft's pages don't state it. Incidents are read newest first until one is older than the last sync, following `nextLink` only on the same host. A Sentinel incident groups alerts and is not a confirmed incident, so it is recorded as an alert with its classification, owner, tactics and alert count kept, and a link back to it in the portal; the list names no hosts, so these alerts aren't tied to an asset.
- **Splunk** runs a search you write through `POST /services/search/v2/jobs/export` on the management port (Splunk REST API Reference), with CSV output and a time window from the last sync (Splunk accepts UTC seconds with fractions for `earliest_time` and `latest_time`). Sign-in is a token (`Authorization: Bearer`, per Splunk's REST user manual) or a user name and password. The results go through the same column mappings as the mapped CSV/JSON connector, because Splunk's pages for Enterprise Security notable-event and findings fields could not be read here: you name the columns (rule name, urgency, host, ID, status) your search returns, for classic notable events or Enterprise Security 8 findings alike. A search that uses a command able to write or send data (`collect`, `outputlookup`, `delete`, `sendemail` and others) is refused, so the connector stays read-only. The connection test runs `| makeresults count=1`.
- **CrowdStrike Falcon** signs in with OAuth2 client credentials (an API client with the Alerts: Read scope), lists alert IDs newest first (`GET /alerts/queries/alerts/v2`, sorted by `updated_timestamp|desc`, paged by offset) and reads them with `POST /alerts/entities/alerts/v2` and their `composite_ids`, stopping at the first alert not updated since the last sync. Hosts cover US-1, US-2, US-3, EU-1 and both GovCloud regions. CrowdStrike's API reference needs a login, so this is built from its public SDK (FalconPy) source and samples; the alert fields read are those the SDK's sample reads, and device details only when an alert carries them.
  - **Hosts (optional, Hosts: Read scope):** `GET /devices/combined/devices/v1?limit=1000&fields=...`, CombinedDevicesByFilter in FalconPy's endpoint definitions, which "returns full device records".
    - The fields are device ID, host name, domain, local IP, MAC, OS, platform, product type, serial, sensor version, status, reduced functionality mode, and first and last seen.
    - FalconPy says the next page's offset is "the 'next' value" from the previous call but doesn't show where it sits, so RAMP reads `meta.pagination.next` and reports a shortfall against `meta.pagination.total`.
    - Hosts are assets keyed by the Falcon device ID (the same key alerts use).
    - RAMP's sensor check: a sensor not seen in the chosen days (default 7), or in reduced functionality mode, is an open medium finding. It is closed once the sensor reports again with full functionality.
- Saved responses of these calls import through file connectors, for enclaves without a connection.

### Access each connector needs

Each connector's page lists, under **Access it needs, and every call it makes**, the permissions the source must grant and the exact calls the connector sends. All of them only read: Tenable.sc needs API keys of a user who can view vulnerability analysis on the repositories in scope (calls: `GET /rest/currentUser`, `POST /rest/analysis` with `vulndetails`); Defender for Endpoint needs an Entra application with `Machine.Read.All` and `Alert.Read.All` (and `Vulnerability.Read.All` for vulnerabilities), and calls only `GET /api/machines`, `/api/alerts` and `/api/vulnerabilities/machinesVulnerabilities`. File connectors need nothing from the product beyond what the person exporting the file has. A test checks that every API connector documents this.

### Fields an import doesn't normalize

An import says which source fields it did not normalize: a mapped CSV/JSON import names the columns no mapping reads (each record's raw copy keeps up to 80 columns), and a CEF or LEEF import names the extension fields it doesn't read (such as `cs1` or vendor-specific keys) and keeps them in each alert's raw record. Nothing is dropped silently.

### Watched folders (scheduled exports)

Many products can export on a schedule to a folder, often a share inside the enclave. A file connector can watch such a folder: set **Watched folder** and **Check the watched folder every (minutes)** in its settings. On each check it imports every new file, oldest first, one run per file, through the same parser, marking checks and spillage screening as an upload.

- **Where:** the folder must be under `RMF_IMPORT_ROOT`, which only the server administrator sets; unset, watched folders are off. A path outside it, or a link leading outside it, is refused when saved and again on every check.
- **Which files:** plain files of the connector's accepted types, at most 300 MB, unchanged for a minute (so a file still being written waits for the next check). Hidden, temporary and partial files (`.tmp`, `.part`) are ignored.
- **Once each:** a file already imported (same SHA-256) is skipped, so the folder can keep the export history. Files are never moved, renamed or deleted.
- **Failures:** a file that fails to parse is recorded on its own run with the reason; the others still import. The connector page shows the folder, how many files are ready, and anything skipped and why; **Check the watched folder now** runs a check by hand.

### Pushing results from a pipeline or script

File connectors can also receive files over the REST API (README: **API for scripts and integrations**). For example, a CI/CD pipeline can send each build's SARIF or Trivy report, or a scan server its weekly `.nessus` export. That gives DevSecOps pipelines and continuous ATO a record of every run without anyone uploading by hand.

- Create a personal access token with the **read and import** scope for a service account that holds an editor or SCA role on the connector's system.
- Send `POST /api/v1/integrations/connectors/{id}/import` with `multipart/form-data` (one or more `file` fields), or with the raw file as the body and `?filename=`.
- The same rules apply as for a browser upload:
  - duplicate files are skipped unless `force=1` is added;
  - files of the wrong kind are refused with the reason;
  - `preview=1` parses without storing.
- The response says what was added, updated and no longer detected. Every request is audited with the token's prefix, and a connector you can't import into answers 404.

```sh
# The header comes from standard input, so the token never appears in the process list.
printf 'Authorization: Bearer %s' "$RMF_TOKEN" | curl -sf -H @- --data-binary @results.sarif   "https://rmf.example.mil/api/v1/integrations/connectors/4/import?filename=results.sarif"
```

**Webhooks.** A SIEM, SOAR or alerting tool that can send an HTTP POST with a bearer token can use the same URL as a webhook: point it at a file connector of the matching type (CEF or LEEF lines, Suricata EVE lines, ASFF findings, or JSON events through a mapped CSV/JSON connector) with `?filename=` naming the batch, for example `events-2026-11-30T10-00.json`. Each delivery is one import: a repeated delivery of the same body is skipped as already imported, and a malformed one is refused with the reason. There is no separate unauthenticated webhook endpoint.

Read tokens can pull connectors with their health, correlated findings (with filters and paging), each finding's source observations and assets. A SIEM, SOAR or dashboard can then use the same correlated view.

### Mapped CSV/JSON exports

For a tool without a dedicated parser (for example Qualys, Rapid7, CrowdStrike, Microsoft Sentinel, or Splunk search results), create a connector of type **Any tool's CSV or JSON export**. Choose the tool as its product, then map the export's columns on the connector page. No vendor format is assumed: the mapping comes from whoever knows the export, and it is checked when saved.

**What a mapping names:**
- **Record type:** vulnerability, configuration or alert.
- **Title:** the only required column.
- **Optional columns:** severity, host, IP, FQDN, CVE, port, protocol, record ID, description, remediation, first and last seen, status, STIG rule and CCIs.
- **How columns are named:** case doesn't matter. JSON uses dotted paths into nested objects, such as `properties.title`.
- **Host values:** a host value containing dots that isn't an IP address is treated as a fully qualified name, so it matches assets as one.

**Severity** is recognized without a map for:
- the words critical, high, medium or moderate, low and info;
- DoD CAT I to III;
- decimal CVSS-style scores.

Bare integers mean different things in different tools, so they need the **severity values** setting (for example `5=critical; 4=high`). An unrecognized value stays unknown, and the import says how many there were.

**Status:** with a status column, list which values mean open and which mean fixed or closed; anything else is unknown. Without one, vulnerability and configuration records are open (exports of current findings usually list only open ones) unless set to unknown. Alerts are always unknown.

**Records:**
- The record ID column keeps repeated imports of the same record together. Without it, the title, host, port and CVEs are used.
- Records without a title are skipped and counted.
- A mapped column missing from a file is reported. A missing title column stops the import and lists the columns the file has.

**Limits:** mapped imports never mark findings not detected, because an export says nothing about what was re-checked. Mapped data is recorded with medium confidence. Findings correlate with other tools as usual; a mapped Qualys row with a CVE joins the finding Tenable.sc and Defender reported for that CVE on the same host.

### Network and secrets

API connectors run only when the network mode is "connected" (shown in the sidebar and on the Overview tab). They use HTTPS only, follow no redirects, and reach only hosts on the allow-list. Add each vendor host to **Settings & data → Allowed outbound hosts**. In air-gapped mode API connectors are off and file imports still work.

Secrets are never stored in the database or typed into the app. A connector stores the **name** of a server environment variable, which must match `RMF_INTEG_[A-Z0-9_]+`. For example:

```powershell
$env:RMF_INTEG_ACAS_ACCESS = "<access key>"
```

Set these in the service's environment, not on a command line others can see. Secrets never appear in run messages or logs.

For a private or DoD certificate authority, point Node at the CA bundle before starting the server: `NODE_EXTRA_CA_CERTS=C:\path\to\dod-roots.pem`.

Scheduled syncs run every minute when one is due. Set `RMF_DISABLE_SCHEDULER=1` to turn them off.

### Tenable Security Center (REST API)

Create an API key pair for a read-only analysis account (Tenable.sc 5.13 or later). In the connector, set:

| Field | Value |
| --- | --- |
| Base URL | `https://acas.example.mil` (the app adds `/rest`) |
| Access key / Secret key | Names of `RMF_INTEG_` environment variables |
| Source type | `cumulative` (current state) or `patched` |
| Days of lastSeen | Blank for a full pull. Only a full pull can mark absent findings "not detected". |
| Records per page | Default 1000 |

Requests are `GET /rest/currentUser` for the connection test and `POST /rest/analysis` (type `vuln`, tool `vulndetails`) to read data. The connector pages through results and saves its place after each page, so an interrupted sync resumes. A full pull marks absent findings only if every page succeeded. Retries:
- network errors and 5xx: back off at 1, 2 and 4 seconds;
- 429: honours `Retry-After` (default 30 s, at most 120 s);
- 401 and 403: not retried, with a message saying what to check.

To confirm on the first live sync:
- that `firstSeen` and `lastSeen` arrive as epoch seconds (the documented samples suggest so);
- that the chosen source type suits your repositories.

### Microsoft Defender for Endpoint (REST API)

Register an application in Entra ID with the Defender for Endpoint API permissions `Machine.Read.All` and, for vulnerabilities, `Vulnerability.Read.All`. For alerts, Microsoft documents only `Alert.ReadWrite.All` for applications; there is no read-only alert permission. The connector only ever reads, but the application holds write permission, so approve it accordingly.

| Cloud | API host | Sign-in host |
| --- | --- | --- |
| Commercial | `api.security.microsoft.com` | `login.microsoftonline.com` |
| GCC | `api-gcc.securitycenter.microsoft.us` | `login.microsoftonline.com` |
| GCC High / DoD | `api-gov.securitycenter.microsoft.us` | `login.microsoftonline.us` |

The commercial token scope is `https://api.securitycenter.microsoft.com/.default`. Microsoft does not document the US Government scope, so for GCC, GCC High and DoD it must be entered. The connector refuses to guess it.

A sync:
1. reads machines;
2. reads alerts updated since the last one it saw (the first sync goes back "Days of alerts", default 7);
3. optionally reads machine vulnerabilities.

It requests at most 10,000 records per page with `$top` and `$skip`, and paces itself to stay under the documented 100 calls per minute.

### eMASS

The authorized path is the existing eMASS integration (README: **eMASS REST API push**), which needs an eMASS-issued API key and client certificate. Integration findings reach eMASS through the POA&M (next section); nothing is pushed straight from a finding.

## Identities

**Integrations → Identities** is the identity inventory: accounts that sources named (Defender alerts, and the `suser`, `duser` or `usrName` fields of CEF and LEEF events, read as `DOMAIN\user`, `user@domain` or a plain name), kept apart per environment, with how many findings name each account (open and in all), on which systems, from which sources, and when it was last seen. An account is not matched to a person or a directory entry. A CEF or LEEF event for one account is a separate alert from the same event for another. Identities aren't tied to a system, so a non-administrator sees an account only through findings on systems they can see, and only those findings are counted. **Findings** filters by identity from here. **Download CSV** exports the list with its filters, as the **Assets** page does for the asset inventory; both carry the classification banner and are audited.

## Format and version on each run

Each import or sync records the format and version it read on its run (the connector page's run list): read from the file's content, not its name. For example Nessus v2, XCCDF 1.2 results, SARIF 2.1.0, Nmap XML with the Nmap version, CEF:0 and LEEF:2.0, the AWS Security Finding Format schema version, the ZAP report version, the Zeek log type, a STIX bundle's spec version, or a ZIP archive. API syncs record the API they used. With the run's file name, SHA-256 and messages (parse errors and skipped lines), this keeps the source record's format version beside what was taken from it.

## Finding filters

**Findings** filters by text, source, system, organization unit (with the units under it), environment (of the asset), framework profile (findings linked to library controls with an accepted mapping to that edition), library control, asset, severity, status, owner (anyone), and the date range a source last reported the finding (seen since, seen until). **Download CSV** applies exactly the same filters as the page, through one shared parser, and the export's audit entry records them. (Before this, the CSV ignored the asset filter and owners other than yourself.)

The **Integrations** overview shows TAXII feeds and the syslog receiver beside the connectors, with the same health labels (never run, failing, partial, stale at three missed intervals, healthy) and the last error.

## Acting on many findings at once

On **Findings** filtered to one system, people who can change that system's findings can tick rows and act on all of them:
- assign an owner and due date;
- record an exception;
- mark false positives;
- verify fixed findings;
- raise POA&M items for just the selected findings.

On the alerts and incidents views, the same panel also escalates the selection to an incident.

Each finding is checked exactly as on its own page:
- an exception needs a note and a future expiry;
- a false positive needs a note;
- a finding is verified only when no source still reports it;
- a "Not a finding" check can't be decided.

Findings that don't qualify, or aren't on the filtered system, are skipped. The result names each one and why. Every decision is audited per finding.

## POA&M items from findings

A vulnerability or configuration finding on a system can be raised as a POA&M item, either from the finding's page or in bulk under **Findings** with a system filter. Bulk raising lets you choose the type and a minimum severity.

Each finding becomes its own item, linked both ways:

| POA&M field | From the finding |
| --- | --- |
| Weakness | DoD category and title (`CAT I …`), or `CAT II STIG SV-…: …` for configuration findings |
| Control | SI-2 for vulnerabilities, CM-6 for configuration findings |
| Severity | High for critical and high (CAT I), Moderate for medium (CAT II), Low for low and info (CAT III). An unknown severity becomes CAT II, and the description says it was assumed. |
| Description | Integration finding number, sources, asset and IP, CVEs, CISA KEV due date, STIG rule, first and last seen, risk score with reasons, how it was grouped, handling marking |
| Scheduled completion | The finding's due date |
| Remediation plan | The source's fix text |
| Owner | The finding's owner |

Rules:
- Raising again refreshes a linked item that is still open rather than creating a second one. A refresh can only move the scheduled completion earlier, for example to a new KEV due date.
- Alerts and incidents go to incident records instead (next section). False positives and verified-closed findings can't be raised.
- An active exception on a finding is written into the item as a requested risk acceptance. The item stays Open, because only the AO or AODR may accept risk on the POA&M.
- **Complete items for verified findings** (ISSM, ISSO or SO) completes linked items whose finding a person verified closed, and adds the verification note as closure evidence. Where the separation-of-duties setting requires validation, it files a closure request for the ISSM or SCA instead. Items whose finding is only pending verification or is a false positive are listed for a decision; nothing else closes them.
- The findings CSV includes each finding's POA&M item and its status.

## Controls from configuration checks

The **Controls** tab rolls configuration checks from every connected tool up to SP 800-53 controls, for one system at a time. These are SCAP/XCCDF results (such as SCC) and STIG checklists, whether uploaded, synced or pushed over the API. The roll-up goes through each check's CCIs and the DISA CCI list, in the system's own revision, using the same rule as the STIGs tab:
- a control is **Other Than Satisfied** when any mapped check is open. An exception doesn't make a check pass;
- it is **Satisfied** when every mapped check passed or is not applicable, and **Not Applicable** when all are not applicable;
- a check not yet reviewed leaves the control without a result;
- checks a source no longer reports are left out;
- checks without CCIs, or whose CCIs map only to the other revision, are counted rather than guessed.

An SCA or ISSM can record the roll-up as an In Progress continuous monitoring assessment of the selected controls. Each result lists the open checks with their rule, asset and finding number. The STIGs tab keeps its own roll-up of the checklists imported there.

## Incidents from alerts

Alerts and incidents reported by security tools can be escalated into the system's incident records (IR-4, IR-5, IR-6):
- one at a time, from the alert's page;
- several together, by ticking them on **Findings** filtered to alerts on one system.

Each escalation either records a new incident or adds the alerts to an open incident on the same system.

- **Category, impact and PII are chosen by the person escalating.** The external reporting deadline follows the CJCSM 6510.01B category and the PII flag, so they are never inferred from a tool's severity. A blank category is refused rather than read as CAT 0. CAT 8 (Investigating) fits an event still under analysis.
- **Prefilled fields** are taken from the alerts and can be edited before saving:
  - the title;
  - the affected hosts (with IPs) and accounts;
  - a description listing each alert with its source, severity, asset and times;
  - the detection time.
- **The detection time** is the earliest alert, so the reporting clock starts when the tools first saw it. Adjust it if your CSSP counts from confirmation instead.
- **Adding alerts to an existing incident** appends any new hosts and accounts to its affected list.
- **Links run both ways.** Each escalation is noted in the incident's timeline, and the alert's page shows the incident and its stage. An alert already on an open incident can't be added to a second one.

## Inventory reconciliation

A system's **Inventory** tab compares the hardware inventory with every host the tools have seen: current scans on the Scans tab and integration assets from any connector. The same host reported by several tools counts once. Hosts join on a shared FQDN or host name, and on a shared IP only when no conflicting name is present.

- **Seen by tools, not in the inventory (CM-8(3)):** possible unauthorized or unmanaged devices, with the connectors that reported them. Nmap and similar discovery tools count even when they report no findings. Administrators and editors can add them as hardware.
- **Tool coverage of hardware:** for each component, the last vulnerability scan (RA-5), configuration check (CM-6) and endpoint agent check-in (SI-4). Endpoint agents are the products in the catalog's "Endpoint protection and visibility" category. Analyst entries don't count as coverage. Each kind is Current, Stale or Missing, against a threshold you set on the page.
- The counts go into the evidence of the CM-8 assessment. They don't change its result, because coverage thresholds are set by your organization, not by the tool.

## Handling boundary and spillage screening

Under **Integrations → Overview**, an administrator sets the instance's handling boundary (AC-4, AC-16, IR-9). It is off until set.

**Authorized markings** are the markings this instance may hold, one per line, for example `UNCLASSIFIED` and `CUI`. Once they are set:
- every connector, analyst entry and evidence reference needs one of them. A blank marking is refused, because unknown handling is not assumed to be the lowest;
- a STIG Viewer checklist (`.ckl`) whose own `MARKING` or STIG `classification` is not on the list is refused. List every level the instance may hold, lower ones included: checklists mark their STIGs `UNCLASSIFIED`, and older ones may say `UNCLASSIFIED//FOR OFFICIAL USE ONLY`;
- markings are compared ignoring case and spacing. A more specific marking, such as `CUI//SP-PRVCY`, must be listed itself;
- other formats (Nessus, SCAP, SARIF, JSON and `.cklb`) carry no marking the app reads, so they rely on the indicator screen.

**Spillage indicators** ("dirty words") are terms that must never appear in this instance, one per line, for example `SECRET//` or `TOP SECRET`.
- They are matched case-sensitively and as whole terms, so `SECRET` does not match `SECRETS` or `AWS_SECRET_ACCESS_KEY`. A term that starts or ends with punctuation, like `SECRET//`, also matches next to letters.
- JSON escapes (`\n`, `\/`, `\u0053`) are decoded before matching, so escaping can't hide a term.
- They are checked in:
  - every upload, including its file names and the contents of ZIP archives and of Excel, Word and PowerPoint files. This covers integration connectors, the Scans and STIGs tabs, every spreadsheet import and document upload in the app, and the REST API;
  - every API sync page and preview, before anything is shown or stored;
  - every analyst entry and evidence reference.

**When something is refused:**
- Nothing is stored, and nothing is shown, not even a preview.
- The event is audited as "Possible spillage blocked", without content. Indicator terms are never written to the audit log or to notices: matches are reported by their position in the list, and a name that itself matches is withheld.
- A scheduled or API connector is turned off, so it can't pull the same data again. A turned-off connector refuses syncs, previews and imports until an administrator turns it back on.
- Administrators and the system's ISSM and ISSO are emailed, if email is set up. The person who submitted it is told not to try again and to follow the spillage procedure.
- An analyst entry or evidence reference marked with an unauthorized marking is treated the same way, since its text has already been submitted. A connector marked that way is simply refused, because it holds no data yet.

The screen stops a spill at this instance. It can't undo what happened before the data arrived, and data stored before an indicator was added is not re-screened on its own. That is what the spillage search is for.

### Spillage search and cleanup

**Integrations → Overview → Search stored data for spillage** (administrators) supports two steps of IR-9: identifying where spilled information went, and eradicating it.

**Searching:**
- **What to search for:** the configured indicators, or terms given just for this search. Those terms are kept in server memory for 15 minutes. They are never saved, logged or put in a URL.
- **Where it looks:**
  - security tool observations, findings, assets, identifiers, identities, evidence references, connector run records and errors;
  - scan imports, hosts and findings;
  - STIG checklists and results;
  - system descriptions (mission, boundary, environment, users and the ConMon strategy);
  - control implementations: statements, responsible roles, tailoring rationale, provider and customer responsibility text, and parameter values;
  - assessments and their results, the risk register, interconnections and inventory components;
  - evidence requests, change requests, authorization decisions and approval comments;
  - privacy threshold and impact assessments, contingency plans, functions and tests, PPSM entries, suppliers, access requests, ConMon report text and recurring reviews;
  - the policy and procedure library (titles and notes, not uploaded files) and policy review notes;
  - the organization's risk management and ConMon strategy text, and the rules of behavior;
  - information type justifications, RMF task notes, schedule milestones, POA&M closure requests, review results and account review notes;
  - SBOM documents, packages and vulnerabilities;
  - eMASS continuous monitoring fields, raw copies of imported eMASS files, and A.U.D.I.T. snapshots;
  - POA&M items and milestones;
  - incidents and their timelines;
  - SP 800-171 and CMMC assessments, result notes, affirmations, CMMC scoping notes, system security plan entries, Rev 3 parameter values and published plans;
  - contracts, their subcontractors, and each system's required frameworks;
  - conditions of authorization and reciprocity records;
  - the cryptographic inventory, the media sanitization log and role appointments;
  - the organization's values for SP 800-53 and SP 800-171 Rev 3 parameters;
  - comments;
  - artifact titles and file names, and the audit log.
- **How it matches:** the same way as the import screen.
- **What it shows:** record links, and which terms matched by their position in the list. Never the matching text.

**Redacting:**
- **What changes:** in each matching record, the place's text fields are overwritten with "[removed: spillage cleanup]" or blanked, not only the field that matched. The record itself stays, so links and history still work, and empty fields stay empty.
- **Safeguards:**
  - you must type `REDACT` to confirm;
  - the search runs again first, so only what still matches is changed;
  - SQLite's `secure_delete` is on while rewriting, so the old text is overwritten rather than left in free space, and the write-ahead log is truncated afterwards.
- **Report-only places**, which are never rewritten:
  - scanned hosts and STIG checklist identities, which tie imports together. Remove the import instead;
  - artifact files, because only their titles and names are searched;
  - the tamper-evident audit log (AU-9);
  - SBOM packages and A.U.D.I.T. snapshots, which are kept as imported. Delete the import or replace it with a corrected one.
- **Outside its reach:** backups made before the cleanup (the page counts them), copies sent elsewhere such as eMASS or email, and storage-level remnants. Handle those through your spillage procedure.

Searches and redactions are audited with counts and places only. A test checks that every table is either searched or exempt for a stated reason (reference catalogs, credentials and sessions, links, and computed counts), so new records can't be left out.

## Retention and handling

- Normalized observations and findings are kept unless a history period is set.
- The raw source record stored with each observation is cleared after the retention period (Overview → Retention; default 365 days, range 30–3650).
- **Integration history** (Overview → Retention; blank by default, which keeps everything; 90–3650 days, and at least the raw-record period): at the daily maintenance, settled findings (closed and verified, false positive, not a finding) unchanged for longer than the period are removed with their observations, and connector run logs older than it, keeping each connector's latest run. A finding is never removed while it is open, pending verification or excepted, or while a POA&M item, an incident or a library control refers to it. **Check only** counts what would go without changing anything. Each removal is audited with its counts. If a source reports a removed finding's issue again, it starts a new finding.
- The syslog receiver's spool files are kept for `RMF_SYSLOG_IN_KEEP_DAYS` (default 14).
- Every connector, observation and finding carries the connector's handling marking.
- Assets never match across environments, so separate enclaves stay separate.
- Every connector change, import, sync, merge and finding decision is written to the audit log.

## Testing

`pnpm test:integration` runs the server code against a throwaway database (a fresh temporary data directory per run; `data/runtime` is never touched): watched-folder imports (settling, repeats, failures, the root boundary), identity and library-count isolation between systems, business-unit applicability with the assessment guard, history retention, TAXII paging and resumption against a simulated server, and the syslog spool's cursor, the receiver on real loopback sockets (what it keeps and drops, the allow list), framework profiles end to end (two-person review, suggestions carried across editions, the evidence package and its hashes, gap analysis) and the reminder digest. CI runs it after the unit tests. `tests/harness/hooks.mjs` stubs the Next.js-only imports (there is no request in a test) and resolves the project's import paths.

`pnpm test` runs the parser, correlation, re-key and lifecycle tests against the synthetic fixtures in `tests/fixtures/integ/`. Those files are invented: the hosts, CVE numbers such as CVE-2026-1111, and plugin IDs do not describe real systems.

## Threat intelligence (STIX 2.1)

**Integrations → Threat intelligence** imports STIX 2.1 bundles (JSON) exported from a threat-intelligence platform or feed; administrators only.

- **Read:** indicators, vulnerabilities, malware, threat actors, intrusion sets, campaigns, attack patterns, tools and reports, with their names, descriptions, dates, confidence, labels, CVE and MITRE ATT&CK references, and markings (the four TLP 1.0 definitions fixed by STIX 2.1, and markings defined in the bundle). Other object types (relationships, identities, sightings) are counted and skipped. Objects that aren't spec_version 2.1 are skipped with a note.
- **Versions:** an object already held is replaced only by a newer version (by its modified time).
- **Untrusted data:** indicator patterns are stored as text and never evaluated. Nothing in a bundle changes a finding's status, severity or risk score.
- **KEV enrichment:** a finding whose CVE is in the CISA Known Exploited Vulnerabilities catalog shows the catalog entry (added date, federal due date, known ransomware use), which catalog version matched and when. The finding keeps that record while the same catalog still matches, and drops it if a later catalog no longer lists the CVE.
- **Enrichment:** a finding whose CVE an object names shows that object as context, with its marking, source file and modified date.
- **Verified with** a sanitized, hand-written bundle in the tests; not yet with a vendor feed.

### TAXII 2.1 feeds

The same page pulls objects from TAXII 2.1 collections (administrators add feeds). The client only reads: it lists the API root's collections (`GET {api-root}/collections/`) and gets objects (`GET {api-root}/collections/{id}/objects/` with `added_after`, `limit` and `next`), with `Accept: application/taxii+json;version=2.1`.

- **Outbound rules:** the same as API connectors: connected mode only, HTTPS, the host on the outbound allow list (Settings & data), no redirects, retries with back-off and `Retry-After` on HTTP 429.
- **Authentication:** none, HTTP Basic, or a bearer token. The password or token is an environment variable named `RMF_INTEG_…`; only its name is stored.
- **Position:** TAXII returns objects in the order they were added, so each page is stored as it arrives and the server's `X-TAXII-Date-Added-Last` saved as the next `added_after`. An interrupted pull keeps what was stored; the next continues. A pull stops after 100 pages of 500 objects and the next carries on. **Start over** clears the position (objects already held stay, and are replaced only by newer versions).
- **Schedule:** optional, every 1 to 168 hours, on the same scheduler as API connectors.
- **What is stored:** as for bundle imports; the source shows as `TAXII: <feed name>`. Deleting a feed leaves its objects.
- **Verified with** a local test server written from the TAXII 2.1 specification (paging, `added_after`, Basic and bearer authentication, a wrong password); not yet with a vendor's TAXII server.

## Syslog receiver (CEF and LEEF)

Network devices that send CEF or LEEF over syslog can send to the app directly. The receiver is **off** until the server administrator sets it in the environment and restarts:

| Variable | Meaning |
| --- | --- |
| `RMF_SYSLOG_IN_UDP_PORT`, `RMF_SYSLOG_IN_TCP_PORT` | Ports to listen on, either or both. |
| `RMF_SYSLOG_IN_BIND` | Address to bind; default `127.0.0.1`. |
| `RMF_SYSLOG_IN_ALLOW` | Senders allowed: addresses or IPv4 CIDR ranges, comma separated. Required when binding anything but loopback. |
| `RMF_SYSLOG_IN_MAX_MB` | Most spooled per day (default 200); beyond it, lines are counted and dropped. |
| `RMF_SYSLOG_IN_KEEP_DAYS` | Days of spool files kept (default 14). |

- **What it keeps:** lines containing a CEF or LEEF event, control characters removed, at most 16 KB each. Other syslog lines are counted and dropped. TCP takes newline-framed and octet-counted (RFC 6587) messages; at most 50 connections.
- **Spool, then import:** kept lines go to a daily file under the data directory (`syslog/YYYY-MM-DD.log`); nothing reaches the database until a **Syslog receiver spool** connector syncs (by hand or on its schedule). The connector reads up to 20 MB a run from where it stopped, parses the lines as the CEF / LEEF file import does (one source per vendor and product, repeats grouped), and passes them through the same spillage screening.
- **Security:** plain syslog has no authentication or encryption, and the receiver does not implement TLS (RFC 5425). On a network, receive with a relay that does TLS (rsyslog or syslog-ng) and forward to this receiver on loopback, or restrict senders with `RMF_SYSLOG_IN_ALLOW` on a protected management network. A setting that can't be used safely (a non-loopback bind with no allow list) stops the receiver and is shown on the connector page.
- **Status:** the connector page shows the listening addresses, counts of received, kept and dropped lines and refused senders, the spool files and how far the connector has imported.
- **Verified with** test lines sent over UDP and TCP on the local machine; not with any product's own output.

For the coverage of every product, framework and format in one place, see [COVERAGE.md](COVERAGE.md).

## Status matrix

Totals: 12 implemented and verified, 47 implemented, awaiting credentials or representative data, 54 supported through file import, 6 planned (119 products). The same totals, with frameworks and formats, are in [COVERAGE.md](COVERAGE.md), generated from the code.

### DoD vulnerability and compliance

| Product | Best available | Paths |
| --- | --- | --- |
| ACAS (Tenable Security Center and Nessus) | Implemented and verified | Nessus files (.nessus, .zip): implemented and verified; This app's Scans tab: implemented and verified |
| Tenable Security Center (Tenable.sc) | Implemented and verified | REST API (analysis, vulndetails): implemented, awaiting credentials; Vulnerability CSV export: implemented and verified; Saved analysis API response (JSON): implemented and verified |
| Nessus scanners and agents | Implemented and verified | Nessus files (.nessus, .zip): implemented and verified |
| Tenable Vulnerability Management (cloud) | Implemented, awaiting credentials or representative data | Vulnerability export API: implemented, awaiting credentials; export chunks (JSON): file import |
| Tenable Network Monitor (Nessus Network Monitor) | Implemented, awaiting credentials | Through Tenable.sc repositories: implemented, awaiting credentials; Direct API: planned |
| eMASS | Implemented and verified | Existing eMASS integration: implemented and verified |
| DISA STIG Viewer | Implemented and verified | Checklists (.ckl, .cklb, .zip): implemented and verified; This app's STIGs tab: implemented and verified |
| SCAP Compliance Checker (SCC) | Implemented and verified | XCCDF results file: implemented and verified |
| Evaluate-STIG | Implemented and verified | CKL / CKLB output: implemented and verified; XCCDF results: implemented and verified |

### Endpoint protection and visibility

| Product | Best available | Paths |
| --- | --- | --- |
| ESS / HBSS | Implemented, awaiting credentials or representative data | Managed systems (ePO - On-prem Web API): implemented, awaiting credentials; saved query output (JSON): file import; threat events and product properties (ENS, DLP, Application Control): planned |
| Trellix / McAfee ePO | Implemented, awaiting credentials or representative data | Managed systems (ePO - On-prem Web API): implemented, awaiting credentials; saved query output (JSON): file import; threat events and product properties, ePO - SaaS: planned |
| Microsoft Defender for Endpoint | Implemented and verified | REST API (alerts, machines, machine vulnerabilities): implemented, awaiting credentials; Saved API responses (JSON): implemented and verified |
| CrowdStrike Falcon | Implemented, awaiting credentials | Alerts and hosts API: implemented, awaiting credentials (built from CrowdStrike's public SDK source and samples; not run against a live tenant); Saved alerts entities response (JSON): supported through file import |
| SentinelOne | Planned | Vendor REST API: planned |
| Tanium | Implemented, awaiting credentials or representative data | Endpoints, Comply findings and Patch applicability (Gateway GraphQL API): implemented, awaiting credentials; saved Gateway response (JSON): file import; Asset and Threat Response data: planned |
| HCL BigFix | Implemented, awaiting credentials or representative data | Computers and relevant patch Fixlets (REST API, session relevance): implemented, awaiting credentials; compliance (SCM) checklists and saved query output: planned |
| Forescout | Implemented, awaiting credentials or representative data | Endpoints and policy-rule matches (eyeExtend Web API Plugin): implemented, awaiting credentials; host property details and classification: planned |
| Microsoft Configuration Manager | Supported through file import | Devices and software update compliance (saved AdminService or PowerShell output, JSON): file import; administration service API: planned (needs Windows or Entra ID sign-in) |
| Microsoft Intune | Implemented, awaiting credentials or representative data | Managed devices (Microsoft Graph): implemented, awaiting credentials; saved managedDevices response (JSON): file import |

### Security monitoring and automation

| Product | Best available | Paths |
| --- | --- | --- |
| Splunk Enterprise Security | Implemented, awaiting credentials | Search export API (your search, mapped columns): implemented, awaiting credentials (built from the Splunk REST API Reference; not run against a live Splunk); Exported search results (CSV or JSON): supported through file import |
| Microsoft Defender XDR (Defender for Identity, Cloud Apps and other services) | Implemented, awaiting credentials or representative data | Microsoft Graph security alerts: implemented, awaiting credentials; saved alerts_v2 response (JSON): file import |
| Microsoft Sentinel | Implemented, awaiting credentials | Incidents API (Azure Resource Manager): implemented, awaiting credentials (built from Microsoft's documentation; not run against a live workspace); Saved Incidents - List response (JSON): supported through file import |
| Elastic Security | Implemented, awaiting credentials | Detection alerts API: implemented, awaiting credentials (built from Elastic's documentation; not run against a live Kibana); Saved alerts search response (JSON): supported through file import |
| IBM QRadar | Implemented, awaiting credentials or representative data | Offenses API: implemented, awaiting credentials; saved offenses response (JSON): file import; offenses export (CSV, mapped columns): file import |
| Splunk SOAR | Implemented, awaiting credentials or representative data | Events and cases (REST API, Automation user token): implemented, awaiting credentials; saved containers response (JSON): file import |
| Cortex XSOAR | Implemented, awaiting credentials or representative data | Incidents (REST API, API key): implemented, awaiting credentials; saved incidents search response (JSON): file import |

### Network security

| Product | Best available | Paths |
| --- | --- | --- |
| Palo Alto Networks | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Cisco Secure Firewall / Firepower | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Fortinet | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Check Point | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Cisco ISE | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Aruba ClearPass | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Zscaler | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Netskope | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |
| Prisma Access | Implemented, awaiting credentials | CEF / LEEF log file: supported through file import (if the product sends CEF or LEEF; not verified with its own logs); Syslog receiver (CEF / LEEF): implemented, awaiting representative data (verified with local test lines only); Vendor API: planned |

### Identity and privileged access

| Product | Best available | Paths |
| --- | --- | --- |
| Active Directory | Supported through file import | Accounts (CSV export with LDAP attribute columns): file import; LDAP or Microsoft Graph access to on-premises directories: planned |
| Microsoft Entra ID | Implemented, awaiting credentials or representative data | Accounts and sign-in activity (Microsoft Graph): implemented, awaiting credentials; saved users response (JSON): file import; Microsoft Graph security alerts (Entra ID Protection): implemented, awaiting credentials |
| Okta | Implemented, awaiting credentials or representative data | Accounts and System Log security events (Management API, API token or OAuth 2.0 service app): implemented, awaiting credentials; saved users and System Log responses (JSON): file import |
| Ping Identity | Implemented, awaiting credentials or representative data | PingOne accounts and audit activities (Platform API, worker application): implemented, awaiting credentials; saved users and activities responses (JSON): file import; PingFederate audit: planned |
| CyberArk | Implemented, awaiting credentials or representative data | Privileged accounts (PAM - Self-Hosted PVWA or Privilege Cloud REST API): implemented, awaiting credentials; session monitoring: planned |
| BeyondTrust | Implemented, awaiting credentials or representative data | Password Safe managed account rotation (Public API v3): implemented, awaiting credentials; Privileged Remote Access and Endpoint Privilege Management: planned |
| Delinea | Implemented, awaiting credentials or representative data | Secret Server secret health (REST API, Secret Server user or Delinea Platform service user): implemented, awaiting credentials; saved Search Secrets response (JSON): file import; privileged sessions: planned |
| SailPoint | Implemented, awaiting credentials or representative data | Identity Security Cloud accounts and certification campaigns (v3 API): implemented, awaiting credentials; saved accounts or campaigns response (JSON): file import; access history and per-reviewer certifications: planned |
| Saviynt | Planned | Vendor REST API: planned |

### Email and data protection

| Product | Best available | Paths |
| --- | --- | --- |
| Microsoft Defender for Office 365 | Implemented, awaiting credentials or representative data | Microsoft Graph security alerts: implemented, awaiting credentials; saved alerts_v2 response (JSON): file import; Vendor REST API: planned |
| Proofpoint | Implemented, awaiting credentials or representative data | TAP SIEM API (service principal): implemented, awaiting credentials; saved SIEM API response (JSON): file import; Email security and Protection Server APIs: planned |
| Mimecast | Implemented, awaiting credentials or representative data | Threat events (API 2.0 SIEM stream): implemented, awaiting credentials; saved SIEM stream response (JSON): file import; batch SIEM files and Cloud Integrated threats: planned |
| Microsoft Purview | Implemented, awaiting credentials or representative data | Microsoft Graph security alerts: implemented, awaiting credentials; saved alerts_v2 response (JSON): file import (data loss prevention alerts); Vendor REST API: planned |
| Forcepoint DLP | Implemented, awaiting credentials or representative data | Incidents (Forcepoint DLP REST API): implemented, awaiting credentials; saved Get Incidents response (JSON): file import; policy management (read): planned |
| Trellix DLP | Planned | Vendor REST API: planned |
| Symantec DLP | Implemented, awaiting credentials or representative data | Incidents (Enforce Server REST API v2): implemented, awaiting credentials; saved incident list response (JSON): file import; incident details and Discover scan results: planned |

### Cloud security

| Product | Best available | Paths |
| --- | --- | --- |
| Microsoft Defender for Cloud | Implemented, awaiting credentials or representative data | Recommendations (security assessments, Resource Manager): implemented, awaiting credentials; saved Assessments - List response (JSON): file import; Microsoft Graph security alerts: implemented, awaiting credentials; Vendor REST API: planned |
| Prisma Cloud | Implemented, awaiting credentials or representative data | Alerts (CSPM API): implemented, awaiting credentials; saved GET /v2/alert response (JSON): file import; Vendor REST API: planned |
| Wiz | Planned | Vendor REST API: planned |
| AWS GuardDuty | Supported through file import | ASFF findings through Security Hub: supported through file import (built from the format's documentation; not verified with the product's own output); Vendor REST API: planned |
| AWS Security Hub | Supported through file import | ASFF findings export: supported through file import (built from the format's documentation; not verified with the product's own output); Vendor REST API: planned |
| Amazon Inspector | Supported through file import | ASFF findings through Security Hub: supported through file import (built from the format's documentation; not verified with the product's own output); Vendor REST API: planned |
| AWS Config | Supported through file import | ASFF findings through Security Hub: supported through file import (built from the format's documentation; not verified with the product's own output); Vendor REST API: planned |

### Additional vulnerability management

| Product | Best available | Paths |
| --- | --- | --- |
| Qualys | Implemented, awaiting credentials or representative data | Host List Detection API (VM / VMDR): implemented, awaiting credentials; Host List Detection output (XML): file import |
| Rapid7 InsightVM / Nexpose | Implemented, awaiting credentials or representative data | Security Console API v3: implemented, awaiting credentials |

### Governance and authorization

| Product | Best available | Paths |
| --- | --- | --- |
| Archer | Supported through file import | OSCAL POA&M and assessment results (JSON): file import; CSV, Excel or JSON export through a column mapping: file import; Archer REST and Content API: planned (documentation behind a customer sign-in) |
| ServiceNow Integrated Risk Management | Implemented, awaiting credentials or representative data | Table API pull (read-only, admin-chosen table and column mapping): implemented, awaiting credentials; OSCAL POA&M and assessment results (JSON): file import; CSV, Excel or JSON export through a column mapping: file import |
| Telos Xacta | Supported through file import | OSCAL POA&M and assessment results (JSON): file import; CSV, Excel or JSON export through a column mapping: file import; Xacta API: planned (no public documentation) |

### Generic formats

| Product | Best available | Paths |
| --- | --- | --- |
| Any tool's CSV or JSON export | Implemented and verified | Mapped CSV/JSON file: implemented and verified |

### Application and software security

| Product | Best available | Paths |
| --- | --- | --- |
| Any SARIF 2.1.0 producer | Implemented and verified | SARIF file: implemented and verified |
| GitHub Advanced Security (code scanning, Dependabot, secret scanning) | Implemented, awaiting credentials or representative data | Organization alerts API: implemented, awaiting credentials; saved alert list (JSON): file import |
| Trivy | Supported through file import | SARIF file: supported through file import |
| Snyk | Supported through file import | SARIF file: supported through file import |
| Checkmarx | Supported through file import | SARIF file: supported through file import |
| Fortify | Supported through file import | SARIF file: supported through file import |
| Veracode | Supported through file import | SARIF file: supported through file import |
| Anchore (Grype) | Supported through file import | SARIF file: supported through file import |
| JFrog Xray | Supported through file import | SARIF file: supported through file import |
| OWASP ZAP | Supported through file import | Traditional JSON report: supported through file import (built from the format's documentation; not verified with the product's own output); SARIF file: supported through file import |
| Black Duck | Supported through file import | SARIF file: supported through file import |
| SonarQube | Implemented, awaiting credentials or representative data | Security issues (Web API, user token): implemented, awaiting credentials; saved issues response (JSON): file import; security hotspots: planned |
| Burp Suite | Supported through file import | Report import: planned; Analyst entry and evidence reference: supported through file import |

### Network analysis and investigation

| Product | Best available | Paths |
| --- | --- | --- |
| Suricata | Implemented and verified | EVE JSON: implemented and verified |
| Security Onion | Supported through file import | Suricata EVE JSON export: supported through file import; Direct API: planned |
| Malcolm | Supported through file import | Suricata EVE JSON export: supported through file import; Direct API: planned |
| Zeek | Supported through file import | notice.log (JSON or tab-separated): supported through file import (built from the format's documentation; not verified with the product's own output); Analyst entry and evidence reference: supported through file import |
| Snort | Supported through file import | alert_json output (Snort 3): file import; Analyst entry and evidence reference: supported through file import |
| Wireshark | Supported through file import | Analyst entry and evidence reference: supported through file import |
| tcpdump | Supported through file import | Analyst entry and evidence reference: supported through file import |
| NetworkMiner | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Sysmon | Supported through file import | Analyst entry and evidence reference: supported through file import; Direct collection: planned |
| Sysinternals | Supported through file import | Analyst entry and evidence reference: supported through file import; Direct collection: planned |
| Velociraptor | Supported through file import | Analyst entry and evidence reference: supported through file import; Direct collection: planned |
| osquery | Supported through file import | Analyst entry and evidence reference: supported through file import; Direct collection: planned |

### Forensics and malware analysis

| Product | Best available | Paths |
| --- | --- | --- |
| EnCase | Supported through file import | Analyst entry and evidence reference: supported through file import |
| FTK | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Autopsy | Supported through file import | Analyst entry and evidence reference: supported through file import |
| X-Ways | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Magnet AXIOM | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Volatility | Supported through file import | Analyst entry and evidence reference: supported through file import |
| MemProcFS | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Ghidra | Supported through file import | Analyst entry and evidence reference: supported through file import |
| IDA Pro | Supported through file import | Analyst entry and evidence reference: supported through file import |
| x64dbg | Supported through file import | Analyst entry and evidence reference: supported through file import |
| WinDbg | Supported through file import | Analyst entry and evidence reference: supported through file import |
| YARA | Supported through file import | Analyst entry and evidence reference: supported through file import |
| capa | Supported through file import | Analyst entry and evidence reference: supported through file import |
| CyberChef | Supported through file import | Analyst entry and evidence reference: supported through file import |

### Authorized assessment outputs

| Product | Best available | Paths |
| --- | --- | --- |
| Nmap | Implemented and verified | XML output (-oX): implemented and verified |
| Metasploit | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Cobalt Strike | Supported through file import | Analyst entry and evidence reference: supported through file import |
| MITRE Caldera | Supported through file import | Analyst entry and evidence reference: supported through file import |
| Atomic Red Team | Supported through file import | Analyst entry and evidence reference: supported through file import |
| BloodHound | Supported through file import | Analyst entry and evidence reference: supported through file import |

### OT security

| Product | Best available | Paths |
| --- | --- | --- |
| Dragos | Planned | Vendor REST API: planned |
| Nozomi Networks | Implemented, awaiting credentials or representative data | Nodes, vulnerabilities and alerts (N2OS OpenAPI query endpoint): implemented, awaiting credentials; saved query results (JSON): file import |
| Claroty | Planned | Vendor REST API: planned |
| Tenable OT Security | Implemented, awaiting credentials or representative data | Assets, vulnerabilities and events (GraphQL API, API key): implemented, awaiting credentials |

### Government services and assessment tools

| Product | Best available | Paths |
| --- | --- | --- |
| CDM dashboards | Supported through file import | Report or export import: planned; Analyst entry and evidence reference: supported through file import |
| CISA Protective DNS | Supported through file import | Report or export import: planned; Analyst entry and evidence reference: supported through file import |
| ScubaGear | Supported through file import | ScubaResults JSON: file import; Analyst entry and evidence reference: supported through file import |
| ScubaGoggles | Supported through file import | ScubaResults JSON: file import; Analyst entry and evidence reference: supported through file import |
| CSET | Supported through file import | Report or export import: planned; Analyst entry and evidence reference: supported through file import |
| CISA Cyber Hygiene reports | Supported through file import | Analyst entry and evidence reference: supported through file import |


## Sync limits and gaps

- **Sentinel and CrowdStrike** read newest first and stop at the last sync's point. A sync stops at its page limit (Sentinel 50 pages of 200; CrowdStrike 10,000 alerts). If it stops before reaching the last sync's point, the run is **partial** and says which period was not read: the cursor moves to the newest item, so a later sync can't page back to that gap. Shorten the schedule, or export that period from the product and import the file.
- **Splunk** searches by event time. Each sync also re-reads a window before the last sync (default 15 minutes, "Minutes of overlap"), so events indexed late are still read. Map a Record ID column so the repeats update one record.
- **Watched folders** remember each file already imported (by name, size and modification time), so a scheduled check doesn't re-read large exports to hash them. After a server restart each file is hashed once again.
- **Syslog over TCP** with octet-counting framing counts bytes, as RFC 6587 specifies, so events with non-ASCII text (user names, for example) frame correctly.

## Snort 3 and ScubaGear files

- **Snort 3 alert_json** (connector "Snort 3 alert_json output"): the file Snort writes with alert_json = { file = true } (alert_json.txt). Built from the field names in Snort 3's alert logging documentation, read only where present. Alerts are grouped per rule, source and destination with occurrence counts. Snort's default fields have no rule message or priority, so add msg, class and priority to alert_json's fields for readable titles and a severity (priority 1 high, 2 medium, 3 low, 4 or more informational). Snort's timestamp has no year: the import's year is assumed, or the year before for dates after today.
- **CISA ScubaGear** (connector "CISA ScubaGear results"): the ScubaResults JSON file. Shaped from the sample CISA publishes in the ScubaGear repository (ScubaGear 2.0.0); a file from another version imports with a warning. Each control is a configuration finding on the Microsoft 365 tenant: Fail and Warning are open, Pass is closed, N/A is skipped, and anything else is marked for review. ScubaGear gives no severity: Shall reads as high and Should as medium.
- **CISA ScubaGoggles** (the same connector): its results file has ScubaGear's layout, as CISA's ScubaGoggles code shows. Findings are filed for the Google Workspace domain. Its other result values (No events found, Error, Omitted, Incorrect result) are kept for review.
- **Burp Suite** stays planned: PortSwigger documents only part of the XML issue export, so it needs a sanitized export from your Burp version to build from.
- Neither importer has been run against the tool's own output yet.

## IBM QRadar

Connector **IBM QRadar offenses API (read-only)**, built from IBM's QRadar REST API 29.0 reference (ibmsecuritydocs.github.io) and IBM's REST API overview on ibm.com. Not yet run against a live QRadar.

- **Sign-in:** an authorized service token, from an `RMF_INTEG_` environment variable, sent in the SEC header. Give the authorized service a role and security profile that can read offenses on the networks and domains in scope. IBM's reference doesn't name a capability for this endpoint.
- **Calls:**
  - `GET /api/siem/offenses`, filtered to offenses updated since the last sync (and not closed, unless "Closed offenses" is set to include), paged with the Range header.
  - `GET /api/siem/source_addresses` and `/api/siem/local_destination_addresses`, to turn the offense's address IDs into IPs.
  - `GET /api/siem/offense_types` and `/api/siem/offense_closing_reasons`, for names.

  Nothing is written.
- **Version:** every request sends the `Version` header (IBM's app guidance names it; the API overview says integrations that don't request a version aren't supported, because without one the latest is used and an upgrade can change it). The default is 29.0, the API the fields were read from; set **API version** to pin another, as a major (`20`) or major.minor (`20.0`). A console older than the version asked for answers with its latest.
- **Mapping:**
  - Each offense is an alert. The asset is its first local destination address, else its first source address.
  - OPEN is open, CLOSED is closed (with the closing reason kept) and HIDDEN is unknown.
  - Times are QRadar's milliseconds since the epoch.
  - Severity is RAMP's reading of QRadar's 1 to 10: 8 to 10 high, 5 to 7 medium, 3 and 4 low, 1 and 2 informational. The number, magnitude, credibility and relevance are kept.
- **Paging:** offenses come in no stated order, so the position moves only when every changed offense was read. A sync stopped at its page limit (50 pages) is partial and the next one reads from the same point.
- **Without a connection:** a saved `GET /api/siem/offenses` response imports as a file ("IBM QRadar offenses (saved ... JSON)"). It carries addresses only as QRadar IDs, so those alerts aren't tied to an asset. A console CSV export goes through the mapped connector.

## Microsoft Intune

Connector **Microsoft Intune managed devices (Microsoft Graph, read-only)**, built from Microsoft Learn. Not yet run against a live tenant.

- **Sign-in:** a Microsoft Entra application using client credentials, with admin consent to the Graph application permission DeviceManagementManagedDevices.Read.All. That is the least privileged one Microsoft lists for this call. The secret comes from an `RMF_INTEG_` environment variable. The tenant needs an active Intune license.
- **Clouds:** commercial (graph.microsoft.com), GCC High (graph.microsoft.us) and DoD (dod-graph.microsoft.us); Microsoft lists this API as available in each. For GCC High and DoD, enter the token scope your tenant uses; Microsoft's pages don't state it.
- **Call:** `GET /v1.0/deviceManagement/managedDevices`, reading the whole inventory each sync and following `@odata.nextLink` as given until there is none (only on the same host). No query options are sent, since Microsoft doesn't document which this call accepts. No device action (wipe, retire, sync) is called.
- **Mapping:**
  - Each device is an asset: name, Wi-Fi MAC (the list leaves the Ethernet MAC empty), Entra device ID and operating system.
  - Its compliance state is a configuration finding. noncompliant is open (medium) and inGracePeriod is open (low). compliant is closed. conflict and error are kept for review. unknown and configManager record no finding.
  - Devices that haven't synced in 30 days are counted in the run's warnings.
- **Without a connection:** a saved managedDevices response imports as a file.

## Microsoft Graph security alerts (Defender XDR)

Connector **Microsoft Graph security alerts (Defender XDR, read-only)**, built from Microsoft Learn. Not yet run against a live tenant. One connector covers the Microsoft services that report alerts through Graph. Each alert is filed under the catalog product its serviceSource names: Defender for Endpoint, Defender for Office 365, Defender for Cloud, Sentinel, Entra ID Protection (as Entra ID) and data loss prevention (as Purview). Defender for Identity, Defender for Cloud Apps and the rest go under Defender XDR.

- **Sign-in:** a Microsoft Entra application using client credentials, with admin consent to the Graph application permission SecurityAlert.Read.All. That is the least privileged one Microsoft lists. Microsoft lists the API as available in commercial, GCC High and DoD; enter the token scope for the government clouds.
- **Call:** `GET /v1.0/security/alerts_v2`, with `=lastUpdateDateTime ge <last sync>` (optionally limited to chosen serviceSource values), following `@odata.nextLink` on the same host. Microsoft lists lastUpdateDateTime as filterable; `ge` is standard OData, though Microsoft's examples show only `eq`. Nothing is written.
- **Mapping:**
  - A device in the evidence is the asset: its DNS name, Defender and Entra device IDs, OS, and first usable IP. Without a device, an IP in the evidence is the asset. A user in the evidence is the identity.
  - new and inProgress are open. resolved is closed, with Microsoft's classification and determination kept. Severity unknown stays unknown.
- **Paging:** the position moves only when every changed alert was read; a sync stopped at its page limit reads from the same point next time.
- **Without a connection:** a saved alerts_v2 response imports as a file.

## Microsoft Entra ID accounts

Connector **Microsoft Entra ID accounts (Microsoft Graph, read-only)**, built from Microsoft Learn, for account reviews (for example AC-2 and AC-2(3)). Not yet run against a live tenant.

- **Sign-in:** a Microsoft Entra application using client credentials. It needs the Graph application permission User.Read.All, the least privileged Microsoft lists for listing users. To read sign-in activity it also needs AuditLog.Read.All, which requires Microsoft Entra ID P1 or P2. It works in commercial, GCC High and DoD; enter the token scope for the government clouds.
- **Call:** `GET /v1.0/users` with `` (the properties needed, plus signInActivity unless sign-in activity is skipped). It uses `` 500 with sign-in activity and 999 without, Microsoft's maxima, and follows `@odata.nextLink`. Nothing is written.
- **Identities:** every account goes to the identity inventory: user principal name, on-premises account and domain when synced.
- **Inactivity check (RAMP's):** each enabled account is checked for inactivity. An account whose latest sign-in is older than "Inactive after" (default 90 days) is an open configuration finding: low for members, medium for guests. An account with no sign-in recorded by Microsoft is judged by when it was created. Microsoft records none for an account that never signed in or last signed in before April 2020. The latest successful sign-in is used when Microsoft records it, else the latest attempt, interactive or not. Disabled accounts are inventoried without the check.
- **Without a connection:** a saved users response imports as a file. The check runs when the file includes signInActivity.

## Okta System Log security events

Connector **Okta System Log security events (Management API, read-only)**, built from Okta's developer documentation (the "List all System Log events" reference, the System Log query guide, the Event Types catalog) and Okta's published management OpenAPI for the LogEvent fields. Not yet run against a live org.

- **Sign-in:** an Okta API token (SSWS) from an `RMF_INTEG_` environment variable, created by a service account whose admin role can read the System Log and nothing more.
- **OAuth 2.0 (Okta's recommendation for service integrations):** choose "OAuth 2.0 service app (private key JWT)". This follows Okta's "Implement OAuth for Okta with a service app" guide.
  - RAMP signs a client assertion with the app's private key: RS256 for an RSA key, or ES256, ES384 or ES512 for an EC key. The key's PEM comes from an `RMF_INTEG_` environment variable (line breaks or `\n`), with the registered key's `kid` if you give one.
  - The assertion's `iss` and `sub` are the client ID, `aud` is the token URL, and it expires in five minutes with a single-use `jti`.
  - RAMP posts it to `/oauth2/v1/token` (client_credentials, scope `okta.logs.read`) for a one-hour access token, used as `Authorization: Bearer` for that sync.
  - Grant the app `okta.logs.read` and an admin role for least privilege, as Okta's guide asks.
  - RAMP doesn't send DPoP proofs. If the app requires DPoP, the connection test says so; turn that requirement off on the app, or use an API token.
- **Calls:**
  - `GET /api/v1/logs?since=...&sortOrder=ASCENDING&limit=1000&filter=...` is a polling request. Okta documents that it always returns a `next` link, even when no new events have arrived.
  - RAMP follows those links and saves the last one between syncs, as Okta recommends ("always follow the next links" rather than paging by since and until).
  - A next link on another host is never followed or saved.
  - Up to 50 pages a sync. The first sync reads back the chosen days (default 7; Okta keeps 90).
  - Changing the event types starts the polling over.
- **Event types (RAMP's default set, from Okta's catalog):** threats (security.threat.detected, security.attack.start, security.breached_credential.detected, security.threat.ioc.detect), MFA (user.mfa.attempt_bypass, user.mfa.factor.suspend, user.mfa.factor.deactivate), risk (user.risk.detect), admin privilege (user.account.privilege.grant, group.privilege.grant, app.oauth2.client.privilege.grant, iam.resourceset.bindings.add), API tokens (system.api_token.create, system.api_token.request_outside_allowed_range), lockouts (user.account.lock, user.account.lock.limit), and blocked access (security.request.blocked, application.policy.sign_on.deny_access). You can list your own instead.
- **Mapping:**
  - Each event is an alert for review on the user it concerns: the target user where one is named, otherwise the actor when it is a user. The outcome, actor, target and client address and location are in the description.
  - Severity is RAMP's table: threats and MFA bypass high; privilege, token, MFA and risk changes and lockout limits medium; lockouts and blocked requests low. Types outside the table take Okta's WARN or ERROR as medium.
- **File import:** a saved System Log response (JSON).

## Okta accounts

Connector **Okta accounts (Management API, read-only)**, built from Okta's developer documentation, for account reviews. Not yet run against a live org.

- **Sign-in:** an Okta API token from an `RMF_INTEG_` environment variable, sent as `Authorization: SSWS`. A token inherits the privileges of the admin who creates it, so create it from a service account with a role that can read users and nothing more.
- **OAuth 2.0 (Okta's recommendation for service integrations):** choose "OAuth 2.0 service app (private key JWT)". This follows Okta's "Implement OAuth for Okta with a service app" guide.
  - RAMP signs a client assertion with the app's private key: RS256 for an RSA key, or ES256, ES384 or ES512 for an EC key. The key's PEM comes from an `RMF_INTEG_` environment variable (line breaks or `\n`), with the registered key's `kid` if you give one.
  - The assertion's `iss` and `sub` are the client ID, `aud` is the token URL, and it expires in five minutes with a single-use `jti`.
  - RAMP posts it to `/oauth2/v1/token` (client_credentials, scope `okta.users.read`) for a one-hour access token, used as `Authorization: Bearer` for that sync.
  - Grant the app `okta.users.read` and an admin role for least privilege, as Okta's guide asks.
  - RAMP doesn't send DPoP proofs. If the app requires DPoP, the connection test says so; turn that requirement off on the app, or use an API token.
- **Call:** `GET /api/v1/users?limit=200`, following the Link header's `rel="next"` on the same host until there is none. Okta leaves deprovisioned users out of this list. Nothing is written.
- **Identities:** every listed account goes to the identity inventory (its login).
- **Inactivity check (RAMP's):** accounts that can be used (ACTIVE, PASSWORD_EXPIRED, LOCKED_OUT, RECOVERY) are checked for inactivity. One whose last login is older than "Inactive after" (default 90 days) is an open finding. Without a recorded login, the activation or creation date is used. Staged, provisioned (not yet activated) and suspended accounts are inventoried without the check.
- **Without a connection:** a saved users response imports as a file.

## Active Directory accounts

Connector **Active Directory accounts (CSV export, LDAP attribute columns)**, for account reviews on networks with no connection out. AD has no REST API, so the accounts come from a CSV export made with the ActiveDirectory PowerShell module. Microsoft documents that properties beyond the defaults are requested by their LDAP display names:

```powershell
Get-ADUser -Filter * -Properties userAccountControl,lastLogonTimestamp,whenCreated,userPrincipalName | Select-Object sAMAccountName,userPrincipalName,userAccountControl,lastLogonTimestamp,whenCreated,distinguishedName | Export-Csv users.csv -NoTypeInformation
```

- **Columns read** (any order, any case): sAMAccountName (required), userPrincipalName, userAccountControl, lastLogonTimestamp, whenCreated, distinguishedName. Without userAccountControl, an Enabled column (True or False) is used.
- **Flags:** userAccountControl flags are cumulative. ACCOUNTDISABLE (0x2) marks a disabled account; DONT_EXPIRE_PASSWD (0x10000) is noted on the finding.
- **Last logon:** lastLogonTimestamp counts 100-nanosecond intervals since 1 January 1601 (UTC). It is replicated, but domain controllers update it only when it is older than msDS-LogonTimeSyncInterval, so it can lag the true last logon. lastLogon is kept per domain controller and isn't used.
- **Identities:** every account goes to the identity inventory as domain\account (the domain from the distinguished name's DC= parts, else from the UPN).
- **Inactivity check (RAMP's):** an enabled account whose last logon is older than "Inactive after" (default 90 days) is an open, low-severity finding. With no logon recorded, its creation date is used. Disabled accounts are inventoried without the check.

## Cortex XSOAR incidents

Connector **Cortex XSOAR incidents (REST API, read-only)**. Palo Alto's API reference portal needs a sign-in, so this is built from the server API specification Palo Alto publishes with its demisto-py client (`server_api_swagger.json`). Severity and status are plain numbers in that specification, so their meanings come from Palo Alto's content repository (CommonServerPython). Not yet run against a live server.

- **Sign-in:** an API key (Settings, Integrations, API keys) from an `RMF_INTEG_` environment variable, sent in the `Authorization` header. For keys that need it (XSOAR 8), the key ID goes in `x-xdr-auth-id`. A key acts with its user's permissions, so create it for a user whose role can only read incidents.
- **Call:** `POST /incidents/search` with `{"filter": {"query": "-category:job", "page": n, "size": 500, "sort": [{"field": "modified", "asc": false}]}}`. That leaves out scheduled job incidents, as the specification's own example does.
  - Each sync re-reads the most recently changed incidents (5,000 by default, up to 50,000), so status changes come through. Older ones keep their last recorded state.
  - Nothing is written: no incident is changed, closed or run through a playbook.
- **Mapping:**
  - Each incident is an alert, which RAMP files as an incident record.
  - Status 0 (pending) and 1 (active) are open; 2 (done) and 3 (archive) are closed. Any other value is kept for review.
  - Severity 0.5 is informational, 1 low, 2 medium, 3 high and 4 critical. 0 (unknown) stays unknown.
  - The type, category, source integration, owner, phase, playbook, due date and close reason are kept on the record.
  - Incidents carry no asset or account here: link them in the incident record.
- **Without a connection:** a saved `/incidents/search` response imports as a file.

## Splunk SOAR events and cases

Connector **Splunk SOAR events and cases (REST API, read-only)**, built from Splunk's SOAR (On-premises) REST API reference. Not yet run against a live instance.

- **Sign-in:** the token of an Automation-type user (Administration, User Management, Users), from an `RMF_INTEG_` environment variable, sent in the `ph-auth-token` header.
- **Access:** Splunk notes that the default Automation role is broad, and suggests a role with only the permissions needed. Give the user a role that can only view containers with the labels in scope, and limit its Allowed IPs to RAMP's address.
- **Call:** `GET /rest/container?sort=id&order=desc&page_size=200&page=...`, with `_filter_container_type="case"` when only cases are wanted, and `_filter_label__in=[...]` for the labels you list.
  - Splunk's reference doesn't confirm a container update time to read changes since the last sync. So each sync re-reads the newest containers (5,000 by default, up to 50,000), and status changes come through.
  - Older containers keep their last recorded state, and the sync says so.
  - Nothing is written: no container is changed, and no playbook or action runs.
- **Mapping:**
  - Each container (event or case) is an alert, which RAMP files as an incident record.
  - New and Open are open, Closed closed. A custom status is kept for review.
  - Severity Low, Medium and High map directly. A custom severity is kept as written, with the severity left unknown.
  - The label, container type, sensitivity (TLP), tags, artifact count, owner and due time are kept on the record.
  - Containers carry no asset or account here: link them in the incident record.
- **Without a connection:** a saved `/rest/container` response imports as a file.

## Tenable OT Security assets, vulnerabilities and events

Connector **Tenable OT Security assets, vulnerabilities and events (GraphQL API, read-only)**, for operational technology networks. Built from the Tenable Developer Portal (the OT Exposure GraphQL pages) and from the queries and recorded responses in Tenable's own pyTenable library, because the portal documents only the request form and a few example queries. Not yet run against a live appliance.

- **Sign-in:** an API key generated in Tenable OT Security (Local Settings, System Configuration, API Keys; at most 365 days), from an `RMF_INTEG_` environment variable, sent as `X-APIKeys: key=...` to `POST https://<appliance>/graphql`. Tenable documents that a key has the permissions of the user who created it, so create it as a read-only user.
- **Certificates:** for a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:**
  - `assets` (200 per page, following `pageInfo.endCursor`), with the documented filter that leaves hidden assets out and the risk-then-id sort. Each asset comes with its IPs, MACs, OS, vendor, model, firmware, Purdue level, first and last seen, and the plugins Tenable OT reports on it.
  - `plugins` for the description, CVEs, CVSS and solution of the plugins found on those assets.
  - `events` (when chosen), newest first by pyTenable's default sort (eventId, descending), 200 per page, until a page reaches past the last sync. The first sync reads back the chosen days (default 7).
  - Nothing is written: no scan, active query or policy is run, and no event is resolved.
- **Mapping:**
  - Assets are matched by Tenable OT asset UUID, IP and MAC. The name, vendor, model, firmware and Purdue level are kept on each finding.
  - Each Low to Critical plugin on an asset is an open vulnerability with Tenable's severity, CVEs, CVSS (v3 when given) and solution. Info plugins are facts about the asset and are left out.
  - When the asset list is read in full, a plugin no longer reported on an asset is marked not detected, pending verification.
- **Events:**
  - Each policy hit is an alert, with fields from pyTenable's events query and recorded response: policy title, event type, source and destination, protocol and Tenable OT's severity.
  - It's placed on its destination asset, or its source when there's no destination asset.
  - It's open until Tenable OT marks it resolved.
  - No server-side time filter for events is shown in Tenable's sources, so RAMP reads newest first. A resolution made after an event was read is seen only when the event falls inside a later sync's window (an hour of overlap).
  - If a sync reaches RAMP's limit of 100 pages, it says so, and older events since the last sync are not read.

## Symantec DLP incidents

Connector **Symantec DLP incidents (Enforce Server REST API v2, read-only)**, built from Broadcom's DLP API documentation (apidocs.securitycloud.symantec.com: DLP API Overview and the version 16.1 Incident Lists API swagger; the 25.1 and 26.1 definitions have the same request shape). Not yet run against a live Enforce Server.

- **Sign-in:** HTTP Basic with a dedicated API user, as Broadcom recommends. The JSESSIONID cookie the Enforce Server returns is reused for the rest of the sync. The password comes from an `RMF_INTEG_` environment variable, and a refused first request is not retried.
- **Access:** a role created for an Incident API client that can view incidents only, with no update, delete or remediation privileges. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** `POST /ProtectManager/webservices/v2/incidents` with selected columns, a `creationDate` GTE filter, ordering by creationDate and incidentId, and `limit` 1,000 (Broadcom caps it at 10,000). Nothing is written: RAMP never calls the incident update or delete APIs.
- **Paging:**
  - The swagger doesn't list the values for its pagination type, so RAMP pages by creation date instead. It starts each request at the last creation time it read and skips the incidents it already has at that time.
  - The saved cursor works the same way, so a sync never reads the same incident twice.
  - The first sync reads back the chosen days (default 7).
- **Mapping:**
  - Each incident is an alert with Symantec's severity (severityId 1 High, 2 Medium, 3 Low, 4 Info), policy, source type, sender, recipient, subject or Discover resource.
  - New, Escalated and Investigation are open and Resolved is closed (Broadcom's sample statuses).
  - Dismissed, any custom status, and hidden incidents are kept for review.
  - Endpoint incidents name the computer, which becomes an asset.
- **Time zone:** Enforce dates carry none; RAMP reads them as UTC.
- **File import:** a saved incident list response (JSON).

## Microsoft Configuration Manager devices and update compliance

Import **Configuration Manager devices and update compliance (saved AdminService or PowerShell output, JSON)**, built from Microsoft Learn ("What is the administration service", and the SDK reference for the SMS_R_System, SMS_UpdateComplianceStatus and SMS_SoftwareUpdate classes). Not yet tried with a real site's output.

- **Why a file:** the administration service accepts Windows sign-in, or Microsoft Entra ID through a cloud management gateway. RAMP's connectors don't do either yet, so an administrator saves the output and imports it.
- **What to save:** three classes, imported together.
  - Each can come from `https://<SMS Provider>/AdminService/wmi/SMS_R_System`, `.../SMS_UpdateComplianceStatus` and `.../SMS_SoftwareUpdate` (an OData `{ "value": [...] }` response).
  - Or each can be a PowerShell `Get-CimInstance -Namespace root\SMS\site_<code> -ClassName ... | ConvertTo-Json` array.
  - RAMP recognizes each file by its properties. WMI, ISO and PowerShell `/Date(...)/` times are all read.
- **Mapping:**
  - SMS_R_System records are assets (NetBIOS name, DNS name from ResourceNames, first non-link-local IPv4, first MAC, SMS unique ID, OS). Obsolete and decommissioned records are left out.
  - RAMP's client check: a system with no Configuration Manager client (Client 0), or one the client health tools mark inactive (Active 0), is an open configuration finding, medium.
  - Each update a computer requires (Status 2) is an open vulnerability, titled from SMS_SoftwareUpdate and identified by its KB article. Installed (3) is recorded as not open, and not required (1) and unknown (0) are counted only.
  - Severity comes from SeverityName (Critical, Important, Moderate, Low). Microsoft's class reference doesn't list the values, so this is RAMP's reading.
- **Not detected:** a file import never marks anything not detected. An update that has since been installed shows as installed in the next compliance file.

## Forcepoint DLP incidents

Connector **Forcepoint DLP incidents (REST API, read-only)**, built from Forcepoint's DLP REST API Guide (help.forcepoint.com, version 10.3: Authentication, Refresh Token API, Access Token API, Get Incidents API). Not yet run against a live server.

- **Sign-in:** `POST /dlp/rest/v1/auth/refresh-token` with `username` and `password` headers returns a refresh token (one day) and an access token (15 minutes); `POST /dlp/rest/v1/auth/access-token` with `refresh-token: Bearer ...` renews the access token every 12 minutes. The password comes from an `RMF_INTEG_` environment variable, and a refused sign-in is not retried.
- **Access:** an Application-type administrator created in the Forcepoint Security Manager (Forcepoint documents that only this type can request a refresh token), with a role limited to viewing incidents. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** `POST /dlp/rest/v1/incidents` with `{ type, from_date, to_date, sort_by: "INSERT_DATE" }` for DLP incidents, Discovery incidents or both. Nothing is written: RAMP never calls the Update Incidents API.
- **Windows and limits:**
  - Forcepoint returns at most 10,000 incidents a response, so RAMP reads one-day windows and splits any window that holds more, down to ten minutes.
  - Forcepoint's "none found" answer (HTTP 420) is read as an empty window.
  - The first sync reads back the chosen days (default 7); later syncs continue from the saved point with an hour of overlap.
  - The guide doesn't say which time zone `from_date` and `to_date` use; RAMP sends UTC, and the overlap covers small differences.
- **Mapping:**
  - Each incident is an alert with Forcepoint's severity (HIGH, MEDIUM, LOW), policies, channel, action, destination and file.
  - NEW, IN_PROCESS and ESCALATED are open, and CLOSE (or Closed) is closed in Forcepoint.
  - False positives, custom statuses and incidents Forcepoint marks ignored are kept for review.
  - Status changes made after an incident's window was read are picked up only by a re-read (a saved response, or a new connector with a longer lookback).
- **File import:** a saved Get Incidents response (JSON).

## Nozomi Networks Guardian / CMC nodes, vulnerabilities and alerts

Connector **Nozomi Networks Guardian / CMC nodes, vulnerabilities and alerts (OpenAPI, read-only)**, built from Nozomi's technical documentation (technicaldocs.nozominetworks.com: N2OS SDK OpenAPI Setup and Throttling policy, Data integration best practices, the data model reference for nodes, node_cves and alerts, and the Guardian query commands). Not yet run against a live sensor.

- **Sign-in:** HTTP Basic with a dedicated OpenAPI user, as Nozomi recommends; the password comes from an `RMF_INTEG_` environment variable.
- **Access:** the user's group needs the Queries and exports permission, with RBAC limited to the nodes, node_cves and (for alerts) alerts data sources. Nozomi throttles the OpenAPI to 60 requests a minute (429 with Retry-After, which RAMP honors); a sync makes two requests, three with alerts. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** `GET /api/open/query/do?query=...` (URI-encoded) with
  - `nodes | select id label ip mac_address os firmware_version vendor product_name type zone level is_broadcast is_public is_confirmed last_activity_time | head 20000`
  - `node_cves | select id node_id cve cve_score cve_summary cwe_id cwe_name time likelihood resolved resolution_reason latest_hotfix minimum_hotfix | head 50000`

  Nothing is written: no import, acknowledgement, trace or CLI command.
- **No paging:** the query endpoint documents none, so RAMP reads up to 20,000 nodes and 50,000 CVE rows and says when it reaches that.
- **Mapping:**
  - Nodes are assets (label, IP, MAC, OS or firmware), except broadcast and public-address entries.
  - Node CVEs are vulnerabilities with Nozomi's CVSS score (the version isn't given), CWE, and the Windows hotfix to install.
  - A CVE Nozomi reports as resolved by an installed patch is recorded as not open.
  - A CVE with a Nozomi likelihood under 0.5 is kept for review (RAMP's threshold).
- **Alerts (optional):**
  - Query: `alerts | where time > <last sync> OR closed_time > <last sync> | select ... | sort time asc | head 5000`, so an alert Nozomi closes after it was read is picked up and closed in RAMP. The first sync reads back the chosen days (default 7).
  - Each alert is an alert record on its source node (or its destination when only that is a known node), open while Nozomi's closed_time is 0. Acknowledging doesn't close it, and one without a closed_time is kept for review.
  - Severity is RAMP's reading of Nozomi's 0 to 10 risk: 9 and up critical, 7 high, 4 medium, above 0 low. Nozomi's own severity is described only as "syslog-like".
  - "Security alerts" leaves out network monitoring alerts (is_security false). Nozomi incidents, which group correlated alerts, are recorded as alerts, not confirmed incidents.
- **Not detected:** when both lists were read in full, a CVE that stops appearing on a node is marked not detected, pending verification, never closed.
- **File import:** saved responses to the same queries (JSON), alerts included.

## Forescout eyeSight endpoints and policy-rule matches

Connector **Forescout eyeSight endpoints and policy-rule matches (Web API Plugin, read-only)**, built from Forescout's eyeExtend Web API Plugin guide (docs.forescout.com: RESTful Web Service Interaction, Retrieve a List of Active Endpoints, Retrieve Policy Information). Not yet run against a live instance.

- **Sign-in:** `POST /api/login` with the Web API user name and password (form-encoded) returns a JWT, sent as the `Authorization` header. The password comes from an `RMF_INTEG_` environment variable. Forescout documents the token as valid for five minutes, so RAMP signs in again after four. A refused sign-in is not retried.
- **Access:** the user defined in the Web API Plugin configuration, with the plugin's client access limited to RAMP's address. In large deployments only the Enterprise Manager hosts the web service. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** `GET /api/hosts`, `GET /api/policies`, and `GET /api/hosts?matchRuleId={ruleId}` for each rule you name. Nothing is written: no policy recheck and no property update.
- **Mapping:**
  - Active endpoints are assets (IP and MAC address; Forescout's "undefined" is read as unknown).
  - You name the policy rules that mean "out of compliance" (rule IDs, or exact rule names, separated by semicolons). Each endpoint such a rule selects is an open configuration finding, medium (RAMP's reading). Names that match no rule, or more than one, are reported in the sync notes.
  - Every active endpoint is evaluated against those rules, so an endpoint that stops matching is marked not detected, pending verification, never closed.
- **IDs:** policy and rule IDs are 64-bit integers, which don't fit exactly in a JavaScript number, so RAMP reads them as text.

## Tanium endpoints and Comply findings

Connector **Tanium endpoints and Comply findings (Gateway GraphQL API, read-only)**, built from Tanium's Gateway User Guide for Cloud and On Prem (help.tanium.com: Gateway overview and Reference: Gateway examples). Not yet run against a live instance.

- **Address:** `https://<customer>-api.cloud.tanium.com/plugin/products/gateway/graphql` (Tanium Cloud) or `https://<server>/plugin/products/gateway/graphql` (on premises).
- **Sign-in:** an API token in the `session` header, read from an `RMF_INTEG_` environment variable. Gateway applies the token user's RBAC to every query, so give that user a role that can read endpoint data and Comply findings only, and restrict the token's trusted IP addresses to RAMP's.
- **Calls:** the `endpoints` query, 50 per page, following `pageInfo.endCursor` while `hasNextPage` is true (Relay pagination), with `compliance { complianceFindings { ... } cveFindings { ... } }` when you choose them. Gateway hides those fields unless Tanium Comply is installed, so turn them off otherwise. Nothing is written: no question, action, package or mutation runs.
- **Mapping:**
  - Endpoints are assets (name, domain, IP address, computer ID, operating system).
  - Compliance findings are configuration records: Fail is open, Error (the rule couldn't be evaluated) is kept for review, and Health Check results are counted only. A DISA rule ID (SV-...) is kept as the STIG rule. Gateway gives no severity for a rule, so an open one is medium (RAMP's reading).
  - CVE findings are vulnerabilities with the CVSS v3 score and severity; Unscored CVEs have no severity. CISA KEV membership, due date and required action are kept.
  - Anything excepted in Tanium is kept for review, not treated as closed.
- **Patch applicability (optional, needs Tanium Patch):**
  - Each endpoint is also asked for the `Patch - Patch List Applicability` sensor, as in the guide's "Get patch applicability" example. Its columns are read by name and row: Title, Install Status, Severity, KB Articles, CVE IDs, Superseded, Release Date, Bulletins and Classification.
  - Not Installed is an open vulnerability with the patch's CVEs and severity (Critical, Important, Moderate and Low read as critical, high, medium and low; None leaves it unrated).
  - Installed is recorded as not open, and any other status is kept for review.
  - A missing patch Tanium marks superseded is left out, because the patch that supersedes it is listed itself (RAMP's choice).
  - Gateway relays to Tanium Data Service by default, which returns registered sensors. If the sensor isn't registered there, the readings may be empty.
- **No "not detected":** Tanium reports findings, not passing results, so a finding that stops appearing is not marked not detected from this source.
- **File import:** a saved response to the same query (JSON).

## BeyondTrust Password Safe managed account rotation

Connector **BeyondTrust Password Safe managed account rotation (Public API v3, read-only)**, built from BeyondTrust's API reference (docs.beyondtrust.com/bips/reference). Not yet run against a live instance.

- **Sign-in:** `POST /api/public/v3/Auth/SignAppin` with `Authorization: PS-Auth key=...; runas=...; pwd=[...];`. The API registration key, and the RunAs password when the registration requires it, come from `RMF_INTEG_` environment variables. The session cookie it returns is sent on every call, and the session is signed out (`Auth/Signout`) after each test and sync, even when a call fails.
- **Lockout:** BeyondTrust documents that repeated password failures lock the RunAs user, so RAMP makes one sign-in attempt and stops at the first refusal.
- **Access:** an API registration that allows RAMP's source address, and a RunAs user in a group granted that key, with Password Safe System Management (Read) and Password Safe Account Management (Read) only, not credential access. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** `GET /api/public/v3/managedsystems?limit=1000&offset=...`, then `GET /api/public/v3/managedsystems/{id}/managedaccounts` for each system. The account model carries no credential. Nothing is written: no password is changed, tested or released.
- **Mapping:**
  - Managed systems backed by an asset are assets (host name, DNS name, IP address).
  - Every managed account is an identity (account at its domain or system).
- **Rotation check (RAMP's):** one configuration finding per managed account, open and medium when:
  - auto-management is on, but the next scheduled change is more than a day overdue and nothing is changing or queued (ChangeState 1 or 2);
  - the password is older than "Password older than" days (default 90; 0 turns this off), or was never changed;
  - auto-management is off, if you choose to flag that.

## Delinea Secret Server secret health

Connector **Delinea Secret Server secret health (REST API, read-only)**, built from the OpenAPI document Delinea publishes for Secret Server (version 11.4.0, at updates.thycotic.net/secretserver/restapiguide). Not yet run against a live server.

- **Sign-in:** `POST /oauth2/token` with the password grant (local or DOMAIN\\user), the password from an `RMF_INTEG_` environment variable, and the returned token sent as `Authorization: Bearer`. Enter the address that comes before `/api` and `/oauth2`, for example `https://ss.example.mil/SecretServer`.
- **Delinea Platform (Secret Server Cloud through the platform):** choose "Delinea Platform service user", following Delinea's "Using Secret Server APIs from the Platform".
  - RAMP posts the Client Credentials - Platform service account's client ID and secret (from an `RMF_INTEG_` variable) to `https://<tenant>/identity/api/oauth2/token/xpmplatform` with `scope=xpmheadless`, and sends the access token as `Authorization: Bearer` to the Secret Server URL shown under Settings > Secret Server Connection. A refused request is not retried.
  - Delinea notes Secret Server permissions are granted to the service account separately: give it List on the folders in scope.
- **Access:** List permission on the folders in scope is enough. Search Secrets filters on List by default, and a secret summary carries no secret values.
- **Call:** Search Secrets, `GET /api/v2/secrets?take=500&skip=...&filter.includeInactive=false&filter.permissionRequired=List`, following `hasNext` and `nextSkip`. RAMP warns if it read fewer secrets than the `total` Secret Server reported. Nothing is written: no heartbeat or password change is started, and no secret is checked out.
- **Secret health check (RAMP's):** one configuration finding per active secret, open and medium when Secret Server:
  - marks it out of sync (its heartbeat or last automatic password change failed), with Secret Server's reason;
  - reports a failed last heartbeat (Failed, UnableToConnect, AccountLockedOut, AccessDenied and the other failure values in Delinea's enum);
  - shows its password has expired.

  Secrets with automatic password changing off are counted, and flagged only if you choose to. The folder, template and last change attempt are kept on the record.
- **Without a connection:** a saved Search Secrets response imports as a file.

## CyberArk privileged accounts

Connector **CyberArk privileged accounts (PAM - Self-Hosted PVWA or Privilege Cloud, REST API, read-only)**, built from CyberArk's PAM - Self-Hosted REST API documentation and, for Privilege Cloud, CyberArk's "Create an API token" page (api-docs.cyberark.com). Not yet run against a live Vault or tenant.

- **Privilege Cloud:** choose "Privilege Cloud platform token".
  - Create a service user as CyberArk describes (Manage > Inventory > Identities > Users, with "Is OAuth confidential client" selected) and give it a role with List Accounts on the Safes in scope.
  - RAMP posts its login name and password (from an `RMF_INTEG_` variable) to `https://<identity-tenant-id>.id.cyberark.cloud/oauth2/platformtoken` (client_credentials) for a bearer token, which CyberArk's example shows lasting 900 seconds. A refused request is not retried.
  - It then reads the Gen 2 API at `https://<subdomain>.privilegecloud.cyberark.cloud/PasswordVault/API/Accounts` with `Authorization: Bearer`. CyberArk notes the identity tenant ID may differ from the subdomain.
  - No logoff applies. Everything below about the accounts, secrets and checks is the same.

- **Sign-in:** the 2nd gen Logon (`POST /PasswordVault/API/auth/{Cyberark|LDAP|RADIUS|Windows}/Logon/`), with the password from an `RMF_INTEG_` environment variable. The session token it returns (20 minutes by default) is sent in the Authorization header. The session is logged off at the end of every test and sync (`POST /PasswordVault/API/Auth/Logoff/`), even when a call fails.
- **Access:** CyberArk requires the List Accounts permission on the Safe for Get accounts. Give the user that on the Safes in scope and nothing more: not Retrieve or Use accounts.
- **Secrets:** CyberArk's documented Get accounts response includes each account's `secret`. RAMP drops it as soon as the response is parsed, and never stores, logs or shows it. A user who can't retrieve passwords is still the right choice. For the same reason there is no file import: a saved response could hold secrets.
- **Call:** `GET /PasswordVault/API/Accounts?offset=...&limit=1000` (CyberArk's maximum). CyberArk caps the number returned with MaxDisplayedRecords in the PVWA configuration, so RAMP warns if it read fewer accounts than the count CyberArk reported. For a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`. Nothing is written: no password is changed, verified or reconciled.
- **Identities:** every account goes to the identity inventory as address\\user name. Deleted accounts awaiting purge are left out.
- **Secret management check (RAMP's):** one configuration finding per account, open and medium when the CPM doesn't manage the account's secret (automatic management disabled, with CyberArk's recorded reason) or its last management action failed. The safe, platform, and last verified and reconciled dates are kept on the record.

## SonarQube security issues

Connector **SonarQube security issues (Web API, read-only)**. SonarQube Server publishes its Web API reference only inside each instance, so this is built from the same specification as published by SonarQube Cloud (`sonarcloud.io/api/webservices/list` and its response examples). Check it against your server's own reference (Help, then Web API). Not yet run against a live organization or server.

- **Sign-in:** a user token from an `RMF_INTEG_` environment variable, sent as `Authorization: Bearer` (SonarSource's recommended scheme). The account needs the Browse permission on the projects in scope, which SonarSource documents for `api/issues/search`.
- **Organization:** required for SonarQube Cloud; leave it blank for SonarQube Server.
- **Calls:**
  - Without project keys, `GET /api/projects/search` (500 per page) lists the projects the token can see.
  - For each project, `GET /api/issues/search?componentKeys=<project>&impactSoftwareQualities=SECURITY&issueStatuses=OPEN,CONFIRMED,FALSE_POSITIVE,ACCEPTED,FIXED,DEFERRED&ps=500`, page by page up to 20 pages.
  - Nothing is written: no issue is transitioned, assigned or commented.
- **Mapping:**
  - Each project is an application asset, and each issue with a security impact is a vulnerability on it, with its rule, file and line.
  - OPEN and CONFIRMED are open, FIXED closed. False positive, accepted and deferred are decisions made in SonarQube, so they are kept for review rather than closed.
  - Severity is the security impact's severity, with BLOCKER read as critical.
  - A project read in full is re-checked: its issues not reported again are marked not detected.
- **Security hotspots:** not read yet. SonarQube Cloud's specification marks `api/hotspots/search` deprecated since June 2026.
- **Without a connection:** a saved `api/issues/search` response imports as a file, and SARIF from SonarQube imports through the SARIF connector.

## HCL BigFix computers and patches

Connector **HCL BigFix computers and relevant patches (REST API, read-only)**, built from the BigFix developer documentation (developer.bigfix.com). Not yet run against a live server.

- **Sign-in:** a BigFix Console operator, with the password from an `RMF_INTEG_` environment variable, sent with HTTP Basic to the BigFix server (port 52311 by default).
- **Permissions:** HCL's prerequisites for the REST API are the operator permissions *Can use REST API* and *Custom Content* set to Yes, and the Web Reports service running. RAMP only reads, but HCL requires Custom Content. Limit the operator's computer assignments to the computers in scope.
- **Certificates:** for a DoD or private CA, start RAMP with `NODE_EXTRA_CA_CERTS`.
- **Calls:** three `GET /api/query?relevance=...&output=json` session relevance queries, using only inspectors in HCL's reference:
  - the computers (id, last report time, operating system, client version, IP addresses, hostname, name);
  - the patch Fixlets (`fixlet flag`, with a default action) relevant to at least one computer: site, id, source severity, CVE list, source release date and name. With **Patch Fixlets** set to *cve* (the default) only Fixlets that list CVEs are read;
  - which of those are relevant on each computer.

  HCL's documentation doesn't show how JSON results lay out tuples, so each query builds one delimited string per row. HCL documents that a `+` in a relevance query isn't read correctly, so the queries contain none and are percent-encoded. Nothing is written: no action is taken and no content is created.
- **Mapping:**
  - Computers are assets, matched by BigFix computer id, hostname and IP address.
  - **Client check (RAMP's):** a computer whose client last reported more than "Client not reporting after" days ago (default 7), or never, is an open finding of medium severity. Its patch results are left as they were until it reports.
  - Each patch Fixlet relevant to a reporting computer is an open vulnerability, with the Fixlet's CVEs. A Fixlet no longer relevant on a computer that reported is marked not detected, pending verification, never closed.
  - Severity is the Fixlet's source severity: Critical, Important (high), Moderate (medium) and Low. Others, such as Unspecified, are left unknown.

## Trellix ePO (ESS / HBSS) managed systems

Connector **Trellix ePO - On-prem managed systems (Web API, read-only)**, built from Trellix's ePO - On-prem Web API Scripting Reference Guide. It serves both the ESS / HBSS and the Trellix / McAfee ePO products: choose either when you add it. Not yet run against a live server.

- **Sign-in:** an ePO user name, and a password from an `RMF_INTEG_` environment variable, sent with HTTP Basic to `https://<server>:<port>/remote/...` (Trellix's default port is 8443).
- **Access:** Trellix documents that Web API commands follow the same role-based permissions as the console. Use a user whose permission sets can view the System Tree groups in scope and run queries, with nothing to edit or deploy.
- **Certificates:** ePO servers often use a DoD or private CA. Start RAMP with `NODE_EXTRA_CA_CERTS` pointing at the bundle, as described above.
- **Call:** one ad-hoc `core.executeQuery` on the Managed Systems target `EPOLeafNode`, with `:output=json`. It selects `NodeName`, `LastUpdate` (shown in the console as Last Communication), `os`, `ManagedState`, `AgentVersion`, `AgentGUID` and `Tags`, and `ComputerName`, `DomainName` and `Description` from the related `EPOComputerProperties`. Nothing is written: no agent is woken, no task runs and no policy changes.
- **Output:** the guide shows output beginning `OK:` but no JSON example. RAMP reads each row by its column name, or by the label the console shows (System Name, Last Communication). An `Error` reply is reported as it came.
- **Assets:** every system goes to the asset inventory, matched by agent GUID and system name.
- **Agent check (RAMP's):** a managed system whose agent last communicated more than "Agent not communicating after" days ago (default 7), or never, is an open finding of medium severity. Systems ePO lists as unmanaged are inventoried without the check.
- **Without a connection:** saved `core.executeQuery` output in JSON imports as a file.

## SailPoint Identity Security Cloud accounts

Connector **SailPoint Identity Security Cloud accounts (v3 API, read-only)**, built from SailPoint's published OpenAPI specification (sailpoint-oss/api-specs, v3) and developer documentation, for account reviews across the sources SailPoint governs. Not yet run against a live tenant.

- **Sign-in:** a personal access token (or API client) at `https://{tenant}.api.identitynow.com/oauth/token` with the client credentials grant. The secret comes from an `RMF_INTEG_` environment variable. Vanity domains work too.
- **Access:** the token needs the `idn:accounts:read` scope. SailPoint's specification lists Org Admin, Source Admin, Source Sub-Admin and Helpdesk as the user levels that may list accounts. SailPoint notes that admin APIs called with an API client's own grant often return 403, so a personal access token of the least of those levels is the usual choice. The pages read list no government domain.
- **Call:** `GET /v3/accounts?limit=250&offset=...`. The first page asks for `count=true`, and RAMP warns if fewer accounts were read than SailPoint's `X-Total-Count`. Requests are paced under SailPoint's default of 100 per 10 seconds. Nothing is written.
- **Identities:** every source account goes to the identity inventory as source\\account. SailPoint's own system accounts are left out.
- **Account review (RAMP's):** one configuration finding per account, open and medium when an enabled account is:
  - uncorrelated: no identity owns it (orphaned). Machine accounts are flagged for review as well;
  - correlated to an identity SailPoint marks inactive (INACTIVE_SHORT_TERM or INACTIVE_LONG_TERM): a leaver whose access remains.

  Disabled accounts and accounts of active identities are recorded as closed, so a fixed account closes on the next sync. Locked accounts and accounts with entitlements are noted on the finding.
- **Certification campaigns (optional):**
  - `GET /v3/campaigns?limit=250&offset=...`, from SailPoint's specification (getActiveCampaigns). It needs the `idn:campaign:read` scope, which the ORG_ADMIN, CERT_ADMIN or REPORT_ADMIN user levels can hold.
  - RAMP's access review check gives one finding per campaign. An ACTIVE or COMPLETING campaign past its deadline with certifications left is open, medium. One still within its deadline, and a COMPLETED one, are recorded as not open.
  - Staged, pending and canceling campaigns aren't recorded, and an ERROR campaign is kept for review.
  - The description shows the campaign type and how many certifications are complete.
- **Without a connection:** a saved `GET /v3/accounts` or `GET /v3/campaigns` response imports as a file.

## Mimecast threat events

Connector **Mimecast threat events (API 2.0 SIEM stream, read-only)**, for Email Security Cloud Gateway. Built from Mimecast's developer portal: the "Threats, Security Events, and Data" OpenAPI specification, the API overview, and the SIEM tutorial's field tables and sample lines. Not yet run against a live account.

- **Sign-in:** an API 2.0 application's client ID, and its secret from an `RMF_INTEG_` environment variable, exchanged at `POST /oauth/token` (client credentials; tokens last 30 minutes) for a Bearer token.
- **Gateway:** choose the global gateway, or the US, UK or DE instance to keep API traffic in that region, as Mimecast documents.
- **Access:** Mimecast requires the role permission *Security Events and Data Retrieval | Threat and Security Events (SIEM) | Read* for the stream. Give the application that and nothing else.
- **Calls:**
  - `GET /siem/v1/events/cg?types=<type>&pageSize=100` with `Accept: application/json`, once for each of *url protect*, *attachment protect* and *impersonation protect*.
  - The first sync starts at Mimecast's 24-hour limit with `dateRangeStartsAt`. Later syncs continue from the `@nextPage` token kept for each type, until `isCaughtUp`.
  - Mimecast allows 300 calls an hour here, and each sync uses at most 20 per type.
  - Nothing is written: no message is released, held or remediated.
- **Mapping:**
  - Each event is an alert on its recipient.
  - Mimecast gives no severity. RAMP's reading: a blocked URL click, a malicious attachment caught, or an impersonation that was held is informational and closed, since nothing reached the user. An impersonation detection whose action was None (the message went on, perhaps tagged) is medium and open.
  - The URL and its category, the file name, type and SHA-256, the policy, and the sender and route are kept on the record.
  - Other event types (receipt, process, delivery and so on) are left out.
- **Without a connection:** a saved stream response in JSON imports as a file.

## Proofpoint TAP

Connector **Proofpoint TAP SIEM API (read-only)**, built from Proofpoint's SIEM API documentation. Not yet run against a live account.

- **Sign-in:** a TAP service principal and secret, created on the Settings page of the Threat Insight Dashboard, both from `RMF_INTEG_` environment variables and sent with HTTP Basic.
- **Events:** *issues* reads `/v2/siem/issues` (delivered messages and permitted clicks); *all* reads `/v2/siem/all`, which adds blocked messages and clicks.
- **Calls:**
  - Proofpoint returns at most one hour per request and keeps 7 days, with no paging.
  - Each sync reads one-hour ISO 8601 intervals in JSON from where the last sync ended, at most 24 per sync. A longer gap is read over the following syncs.
  - It asks for every threat status: without the parameter, Proofpoint leaves out false positives, and they would never close.
  - Proofpoint allows 1,800 requests per rolling 24 hours (permitted clicks have their own pool).
  - If the last sync is older than Proofpoint's 7 days, the gap is reported and reading starts at the oldest hour available.
  - Proofpoint matches the window on when the event reached its SIEM feed, so events can refer to older messages and clicks.
  - Nothing is written: no message is released or quarantined.
- **Mapping:**
  - Each threat on a message or click is an alert on its recipient.
  - Proofpoint gives no severity. RAMP's reading: a delivered message or permitted click with a malware, phish, impostor or TOAD threat is high, spam low.
  - Blocked messages and clicks are informational and closed, since nothing reached the user.
  - Threats Proofpoint marks false positive are closed. Cleared ones are kept for review, because the documentation doesn't define cleared.
  - Subject, sender, sender IP, threat, quarantine folder and rule, and the scores are kept on the record.
- **Without a connection:** a saved `/v2/siem` JSON response imports as a file.

## PingOne audit activities

Connector **PingOne audit activities (Platform API, read-only)**, built from Ping Identity's PingOne API documentation (developer.pingidentity.com: Audit Activities, Paging and ordering collections, Audit reporting events, regional domains). Not yet run against a live environment.

- **Sign-in:** a worker application with the client credentials grant at `https://auth.pingone.{region}/{envID}/as/token`. The client secret comes from an `RMF_INTEG_` environment variable.
- **Access:** the worker application's role needs Ping's `audit_reporting:read:activity` permission (listed in the built-in roles as "Read audit report and event data") and nothing more.
- **Calls:** `GET https://api.pingone.{region}/v1/environments/{envID}/activities?filter=recordedAt gt "..." AND recordedAt lt "..." AND action.type eq "..."&limit=100`.
  - Ping requires a recordedAt range and allows OR only within one attribute, so RAMP asks for one action type at a time. It follows `_links.next` on the same host.
  - Ping documents a lower rate limit for /activities than other endpoints, so RAMP pauses between requests and stops at 400 requests a sync, saying where the next sync continues.
  - Windows are a day long. When Ping answers "Narrow the time range", RAMP halves the window, down to an hour.
  - The first sync reads back the chosen days (default 7). Nothing is written.
- **Action types (RAMP's default set, from Ping's Audit reporting events reference):** DEVICE.FRAUD_REPORTED and DEVICE.PAIRING_FAILED_COMPROMISED (high); USER.LOCKED, PASSWORD.LOCKED, ROLE_ASSIGNMENT.CREATED, SECRET.READ and MFA_SETTINGS.UPDATED (medium); USER.ACCESS_DENIED and DEVICE.BLOCKED (low). You can list your own instead.
- **Mapping:** each activity is an alert for review on the user resource it concerns, otherwise the acting user. The result, actor, resources and source address are in the description. Severity is RAMP's table.
- **File import:** a saved GET /activities response (JSON).

## PingOne accounts

Connector **PingOne accounts (Platform API, read-only)**, built from Ping Identity's developer documentation, for account reviews. Not yet run against a live environment.

- **Sign-in:** a PingOne worker application with the client credentials grant, at `https://auth.pingone.{region}/{envID}/as/token`. Its client secret comes from an `RMF_INTEG_` environment variable. Ping documents that a worker application's token carries the application's role assignments, and that listing users needs the `dir:read:user` permission.
- **Role:** assign the least role that grants `dir:read:user` in the environment. Ping's built-in roles include Identity Data Read-Only Admin, but the pages read don't map permissions to roles, so check it in your console.
- **Region:** Ping's region codes NA (`com`), CA (`ca`), EU (`eu`), AU (`com.au`), SG (`sg`) and AP (`asia`) choose the `api.pingone` and `auth.pingone` domains. The pages read list no PingOne for Government domain.
- **Call:** `GET https://api.pingone.{region}/v1/environments/{envID}/users?limit=200`. Paging follows Ping's "Paging and ordering collections" reference: when more pages are available, the response's `_links` includes a `next` link with a cursor. RAMP follows `_links.next.href` on the same host, and still warns when it read fewer users than the `count` PingOne reported, since the users page's own example shows only a `self` link. Nothing is written.
- **Identities:** every user goes to the identity inventory by username.
- **Inactivity check (RAMP's):** an enabled user whose last sign-on (`lastSignOn.at`) is older than "Inactive after" (default 90 days) is an open, low-severity finding; with none, the creation date is used. A PingOne account status other than OK (for example a locked account) is shown on the finding. Disabled users are inventoried without the check.
- **Without a connection:** a saved users list response imports as a file.

## Tenable Vulnerability Management (cloud)

Connector **Tenable Vulnerability Management export API (read-only)**, built from Tenable's developer documentation. Not yet run against a live container.

- **Sign-in:** API keys of a user with the Basic [16] role (or the VM.VM_EXPLORE.VM_EXPLORE.EXPORT custom privilege) and Can View on the assets to export, for example the All Assets object. Both keys come from `RMF_INTEG_` environment variables and are sent as `X-ApiKeys`.
- **Host:** Tenable documents only cloud.tenable.com; enter another host if yours differs.
- **Calls:**
  - Each sync requests two exports: findings last found since the previous sync (open, reopened or fixed), and findings fixed since then.
  - It polls each export's status and downloads its finished chunks.
  - An export Tenable is still preparing after four minutes is kept and collected by the next sync instead of being requested again.
  - The next window starts when the exports were requested.
  - The connection test starts a small export of critical findings found from now on, which is normally empty.
  - No scan is launched and nothing is changed.
- **Mapping:** each vulnerability is a finding on its asset, matched by Tenable's asset UUID, host names, IPv4, MAC and agent UUID. It carries the plugin, port, CVEs and CVSS. Severity is Tenable's (info to critical), else from CVSS. OPEN and REOPENED are open, FIXED closed. Tenable plugins are the same as Tenable.sc's and Nessus's, so the same plugin on the same host from any of them is one observation.
- **Without a connection:** export chunks saved to files import as JSON.

## Microsoft Defender for Cloud recommendations

Connector **Microsoft Defender for Cloud recommendations (Azure Resource Manager, read-only)**, built from Microsoft Learn (api-version 2020-01-01, the version those pages document). Not yet run against a live subscription.

- **Sign-in:** a Microsoft Entra application using client credentials, with read access to Defender for Cloud assessments on the subscription. Microsoft's REST pages for this call name no role, so grant the narrowest read role that lets it list them. For Azure Government, enter the Resource Manager token scope; those pages don't state it.
- **Calls:** `GET .../subscriptions/{id}/providers/Microsoft.Security/assessmentMetadata` (the recommendation definitions), then `.../assessments`, following `nextLink`. Every assessment is read each sync: Microsoft documents no changed-since filter for this call. Nothing is written.
- **Mapping:**
  - Each assessment is a configuration finding on its resource. An Azure resource is matched by its resource ID; a virtual machine is also a host. An on-premises machine is matched by name.
  - Unhealthy is open and Healthy is closed. NotApplicable (not assessed for that resource) records nothing.
  - The recommendation's name, severity (Low, Medium, High), description and remediation come from its definition.
- **Without a connection:** a saved Assessments - List response imports as a file. Without the definitions, those findings carry no severity.

## GitHub Advanced Security

Connector **GitHub Advanced Security alerts (organization, read-only)**, built from GitHub's REST documentation. Not yet run against a live organization.

- **Sign-in:** a token of an organization owner or security manager (for secret scanning, an administrator or security manager), from an `RMF_INTEG_` environment variable. Classic tokens need security_events: code scanning also accepts repo, and secret scanning repo or security_events. GitHub's pages read here don't name fine-grained permissions.
- **Version and host:** `X-GitHub-Api-Version` defaults to 2026-03-10, the version those pages show. For GitHub Enterprise Server, enter your API URL.
- **Calls:** the organization's code scanning, Dependabot and secret scanning alert lists (choose which).
  - Every state is asked for, since GitHub doesn't say what each list returns by default: code scanning open and closed, Dependabot auto_dismissed, dismissed, fixed and open, secret scanning open and resolved.
  - Each list is sorted by latest update and read until an alert is older than the last sync, 100 a page, following the Link header.
  - A list stopped at its page limit keeps its position, so the next sync reads from the same point.
  - Nothing is written.
- **Secrets:** GitHub's secret scanning list returns the literal secret unless asked not to. RAMP always sends `hide_secret=true` and also drops any secret value before storing, so a leaked credential never reaches RAMP's database.
- **Mapping:** each alert is a finding on its repository (an application asset).
  - **Code scanning:** the rule, location, tool and CWE. Severity is the security severity (low to critical), else read from the rule severity: error medium, warning low, note informational.
  - **Dependabot:** the package, manifest, CVE, GHSA, CVSS and the first patched version as the remediation.
  - **Secret scanning:** the secret type and validity. Rated high, or medium when GitHub reports it inactive (RAMP's rating).
  - **Status:** open is open; fixed, dismissed, auto-dismissed and resolved are closed, with the reason kept.
- **Without a connection:** a saved list imports as a file; its kind is recognized from its fields.

## Rapid7 InsightVM / Nexpose

Connector **Rapid7 InsightVM / Nexpose Security Console API v3 (read-only)**, built from Rapid7's published OpenAPI specification. Not yet run against a live console.

- **Sign-in:** a Security Console user, using HTTP Basic, with the password from an `RMF_INTEG_` environment variable. The optional two-factor token goes in the Token header. Rapid7's reference describes the authentication, not a minimum role: use one that can view the sites or asset groups in scope and nothing more.
- **Calls:** `GET /api/3/assets`, then each asset's `/api/3/assets/{id}/vulnerabilities`, then each vulnerability's details once (`/api/3/vulnerabilities/{id}`). All are paged by zero-based page and size 500, Rapid7's maximum. Nothing is written.
- **Mapping:**
  - Each finding result (vulnerability, asset, port) is a vulnerability: title, CVEs, CVSS (v3, else v2) and proof. Without a score, Rapid7's Moderate, Severe and Critical read as medium, high and critical.
  - A finding "vulnerable" is open, "invulnerable" closed and "no-results" unknown; each result's own status, including exceptions applied, is kept.
- **Re-checks:** an asset whose findings were all read counts as re-checked. A finding it no longer reports becomes "not detected" (pending verification), never closed. Assets never assessed are inventoried only.

## Prisma Cloud alerts

Connector **Prisma Cloud alerts (CSPM API, read-only)**, built from pan.dev. Not yet run against a live tenant.

- **Sign-in:** a Prisma Cloud access key (ID and secret from `RMF_INTEG_` environment variables), and the Prisma ID when the key spans tenants. `POST /login` returns a JWT, sent as `x-redlock-auth`. It lasts ten minutes, so a sync that runs past eight extends it with `GET /auth_token/extend`. An access key carries its creator's permission group: use one that can view alerts on the account groups in scope.
- **Stack:** enter your stack's API URL, for example api.gov.prismacloud.io for the government stack.
- **Call:** `GET /v2/alert` with `detailed=true` and a relative window, the only kind this call takes. The window is "Days of alerts read each sync" (default 30), and pages follow `nextPageToken`, paced for the documented limit of two requests a second. Each sync reads the whole window again, and repeats update the same findings. Nothing is written.
- **Mapping:**
  - Each alert is a finding on its cloud resource: configuration policies as configuration findings, network and audit event policies as alerts.
  - open and pending_resolution are open. resolved and dismissed are closed, with the dismissal note kept. snoozed is kept for review.
  - Severity is the policy's (critical to informational), with its recommendation as the remediation.
  - SP 800-53 controls named in the policy's compliance mappings are kept on the finding; the other standards are listed in its description.

## Qualys VM / VMDR

Connector **Qualys VM / VMDR host detections API (read-only)**, built from the Qualys API (VM and PA) User Guide, version 10.41.1. Not yet run against a live subscription.

- **Sign-in:** a Qualys user, using HTTP Basic, with the password from an `RMF_INTEG_` environment variable. Every call carries the X-Requested-With header Qualys requires. Qualys documents that Managers see every VM-scanned host, Unit Managers their business unit's, Scanners and Readers those in their account (by asset group), and Auditors none: a Reader scoped to the asset groups in scope is enough.
- **Platform:** enter your platform's API server, for example qualysapi.gov1.qualys.us for the US government platform.
- **Calls:**
  - Host List Detection (`/api/2.0/fo/asset/host/vm/detection/?action=list`), asking for every status: by default Qualys leaves Fixed detections out, and nothing would ever close.
  - Detections whose status changed since the last sync (`detection_updated_since`), 1,000 hosts a request, following the WARNING element's next-batch URL on the same host.
  - The KnowledgeBase (`/api/2.0/fo/knowledge_base/vuln/?action=list&details=All`), for titles, CVEs, CVSS and solutions of the QIDs found.
  - Nothing is written.
- **Mapping:**
  - Each detection (host, QID, port) is a vulnerability. Information-gathered detections are left out.
  - New, Active and Re-Opened are open, Fixed closed. A detection Qualys marks ignored or disabled is kept for review. Potential detections carry medium confidence.
  - Severity is from CVSS (v3, else v2), else Qualys' level 1 to 5 read as informational to critical.
- **Without a connection:** saved Host List Detection XML imports as a file; without the KnowledgeBase, detections are titled by QID.
