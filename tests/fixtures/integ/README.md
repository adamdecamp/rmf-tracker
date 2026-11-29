# Synthetic integration samples

Every file here is invented for tests and demos. Host names, addresses, account names, alert text and identifiers are
fictional, and the structure follows each format's public specification or the vendor's published API examples:

| File | Format |
| --- | --- |
| `scc-results.xml` | XCCDF 1.2 results (as written by SCAP Compliance Checker) |
| `scan.sarif` | SARIF 2.1.0, two runs (a container scanner with `security-severity`, a code scanner with CWE tags) |
| `nmap.xml` | Nmap XML output (`-oX`) |
| `eve.json` | Suricata EVE JSON lines |
| `tenable-sc-analysis.json` | Tenable Security Center `POST /rest/analysis` (`vulndetails`) response |
| `defender-*.json` | Microsoft Defender for Endpoint API responses (`/api/machines`, `/api/alerts`, `/api/vulnerabilities/machinesVulnerabilities`) |

They are not real product output and must not be presented as live data.
