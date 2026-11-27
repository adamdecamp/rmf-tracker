# RMF Tracker

A multi-user web application for managing systems through the NIST Risk Management Framework (SP 800-37 Rev. 2) against SP 800-53 controls, similar in scope to eMASS or Xacta. It runs fully offline (air-gapped) or connected; administrators choose the mode at first-time setup.

## What it covers

| RMF step | In the app |
| --- | --- |
| **Prepare** (P-1 to P-18) | Organization tasks, risk strategy and risk register, common control providers; per-system description, boundary, roles, assets/components, system risk assessment, registration |
| **Categorize** (C-1 to C-3) | SP 800-60 information types with provisional impacts, FIPS 199 high-water mark, adjustment rationale, ISSM → AO approval |
| **Select** (S-1 to S-6) | SP 800-53B Low/Moderate/High, Rev. 4 Low/Moderate/High, CNSSI 1253 (NSS) baselines; privacy, DoD Zero Trust (Target / Target+Advanced) and CNSSI 1253E classified overlays; tailoring with justification; control allocation and common-control inheritance; ConMon strategy; SSP approval |
| **Implement** (I-1, I-2) | Implementation statements, organization-defined parameters, status, responsible role, CSV SCTM import |
| **Assess** (A-1 to A-6) | Assessment plans with SAP approval, results per control or per SP 800-53A objective (examine/interview/test), findings, POA&M generation |
| **Authorize** (R-1 to R-5) | Authorization package routed ISSM → SCA → AO; ATO, ATO with conditions, IATT or DATO with termination date and conditions; decision history |
| **Monitor** (M-1 to M-7) | Controls due for reassessment, change requests with security impact analysis, POA&M aging, ATO countdown, decommissioning |

Also: every SP 800-37 task tracked per system, POA&M with milestones and AO risk acceptance, artifact store with SHA-256, printable SSP/SAR/POA&M, OSCAL 1.1 export (SSP, POA&M, assessment results), CSV exports, and a full audit log.

### SP 800-53 Rev. 4 or Rev. 5

Each system picks its revision when it is registered (it can change only while no controls are selected). Both catalogs, with SP 800-53A objectives, ship with the app. Rev. 4 systems get the Rev. 4 Low/Moderate/High baselines. The privacy baseline, CNSSI 1253, Zero Trust and classified overlays are published against Rev. 5, so they are offered only for Rev. 5 systems. The Zero Trust view still works for Rev. 4 systems, matched by control number and labeled approximate.

### Integrations

**R.A.P.T.O.R.** (`../usertracking`). Import RAPTOR *Organization Status* snapshots (`.raptor-status.json`, plain or AES-256-GCM encrypted) on a system's **RAPTOR** tab. The app checks each file exactly as RAPTOR does (SHA-256 for plain files; PBKDF2 + AES-GCM with the passphrase for encrypted ones), evaluates every user with RAPTOR's rule set, and maps the evidence to controls:

| Control | RAPTOR evidence |
| --- | --- |
| AC-2, AC-2(7) | SAAR (privileged SAARs for AC-2(7)) |
| PS-6, PL-4 | User Agreement |
| AT-2 | DoD Cyber Awareness certificate |
| AT-3 | Privileged-user training, DTA training, 8140 memo |
| PM-13 | DoDM 8140.03 qualification memo |
| AT-4 | All of the above (training and access records) |

From there you can record the snapshot as a continuous monitoring assessment (with a pass threshold) and generate POA&M items. No changes to RAPTOR are needed. `tests/raptor.test.ts` builds snapshots with RAPTOR's own export code to prove compatibility.

**Zero Trust** (ZT Control Compliance Mapper). The mapper's dataset (DoD ZT Overlays v1.1, 152 activities in 7 pillars, NSA ZIG phases, predecessors, CNSSI 1253 and CSfC cross-references) is bundled in `data/zt/`. Each system's **Zero Trust** tab rolls the system's own control status up to activity, capability, pillar and Target/Advanced readiness, using the mapper's standard, strict or threshold rules. Assessment results override implementation status, and inherited controls use the provider's status. It also lists Advanced activities blocked by unfinished Target predecessors and can open POA&M items for gaps. Administrators can install a newer mapper `.html` or `.json` under **Settings & data**.

## Running it

Requires Node.js 22.13 or later (uses the built-in `node:sqlite`) and pnpm.

```powershell
pnpm install
pnpm dev          # http://localhost:3100, first visit opens first-time setup
pnpm test         # unit tests (RAPTOR cross-checks run when ../usertracking is present)
pnpm typecheck
```

Development test accounts: after setup, `pnpm seed:dev` adds the accounts in `tests/fixtures/dev-accounts.json` (git-ignored) and three demo systems. Never run it against a real deployment.

### Deploying (air-gapped or connected)

```powershell
pnpm build
pnpm package      # writes dist/rmf-tracker with SHA256SUMS.txt
```

Copy `dist/rmf-tracker` to the server and run `start.cmd` (Windows) or `start.sh`. The server needs only Node.js; there are no package installs and no network calls. Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` / `HOSTNAME` | `3100` / `0.0.0.0` | Listen address |
| `RMF_DATA_DIR` | `./data/runtime` | Database and uploaded artifacts; back this up |
| `RMF_SECURE_COOKIES` | unset | Set to `1` when served over HTTPS |

Put it behind an HTTPS reverse proxy (IIS, nginx) for any multi-user deployment, and set `RMF_SECURE_COOKIES=1`.

**Network modes.** *Air-gapped* (the default): the server never opens an outbound connection, and catalog or ZT updates are imported as files under **Settings & data**. *Connected*: administrators may also pull NIST catalog updates from allow-listed hosts (default `raw.githubusercontent.com`). Next.js telemetry is disabled in both modes.

## Security notes

- Passwords: scrypt, 15-character minimum, lockout after 5 failures for 15 minutes; 8-hour sessions with hashed tokens in HTTP-only cookies; AC-8 banner at sign-in.
- Authorization: administrators plus per-system roles (AO, AODR, SO, ISSM, ISSO, SCA, CCP, PO, read-only). Every mutation checks roles on the server. Approval stages require the stage's role, risk acceptance requires the AO, and the authorization decision requires the AO after ISSM and SCA review.
- Every change, export, download and sign-in is written to the audit log.
- Uploaded artifacts are always served as downloads with `nosniff`, never rendered inline.
- CSV exports neutralize spreadsheet formulas.

## Known limits

- SQLite suits a single server with many concurrent users. Moving to PostgreSQL would need a data-layer port.
- There is no SSO, CAC/PIV or LDAP sign-in yet; accounts are local.
- SP 800-60 information types are a representative subset; add custom types as needed.
- OSCAL output follows the 1.1 model but has not been run through NIST's validator.
- Import of OSCAL SSPs and `.xlsx` SCTMs is not built (CSV SCTM import is).
