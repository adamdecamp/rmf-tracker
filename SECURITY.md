# Security policy

RAMP holds security plans, findings, vulnerability scan results and POA&Ms. Treat weaknesses in it seriously, and report them privately.

## Reporting a vulnerability

**Do not open a public issue, discussion or pull request for a security problem.**

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Include:

- what an attacker can do, and what access they need first (none, any signed-in user, a particular system role, an administrator);
- the version or commit, and the deployment mode (air-gapped or connected; built-in TLS front or reverse proxy; CAC/PIV, single sign-on, directory (LDAP) or password sign-in);
- steps to reproduce, or a proof of concept.

**Never include classified information, CUI, real system data, real credentials or real scan results in a report.** Reproduce with the demo data (`pnpm seed:dev`) or synthetic data.

## What to expect

- Acknowledgement within 5 business days.
- An initial assessment, with severity, within 10 business days.
- A fix, or a mitigation with a timeline, coordinated with you before anything is disclosed. We will credit you in the advisory unless you ask us not to.

## Supported versions

Security fixes go to the latest release and the `main` branch. Upgrade to the latest release to receive them; database migrations run automatically on start.

## Scope

In scope: the application, its server actions and API routes, sign-in (password, CAC/PIV, OpenID Connect), authorization between system roles, file import parsers (STIG checklists, `.nessus`, CSV, OSCAL, A.U.D.I.T. snapshots, CCI lists, ZT datasets), exports, the built-in TLS front, the SMTP client and the packaging scripts.

Out of scope: weaknesses that need an administrator to configure the server insecurely on purpose (for example turning off TLS verification), denial of service by an administrator, and vulnerabilities in third-party dependencies that this project does not reach (report those upstream; tell us if RAMP is affected).

## Hardening

See **Security notes** and **Deploying** in the [README](README.md) for TLS, cookies, CAC/PIV, single sign-on, directory sign-in, secrets handled through environment variables, and air-gapped operation.
