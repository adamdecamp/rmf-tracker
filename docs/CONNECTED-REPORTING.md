# Connecting two RAMP installations

This guide sets up the connected link between a **headquarters** RAMP and the RAMP of an **organization below** it. Once it is set up, both directions run daily without anyone moving a file:

- Headquarters pulls the organization's **posture report**.
- The organization pulls headquarters' **targets** and the **security directives** headquarters passed on, including word when headquarters closes one.

Air-gapped installations get the same results by exchanging files. The organization downloads its posture report on **Security metrics** and sends it up. Headquarters downloads its targets file and the directives pass-on file and sends them down. The pass-on file is checked below exactly as a pull is: checksum, signature, a key trusted for headquarters when signed files are required, and closures flagged. Everything below is for **connected** networks only.

Each side issues a read token to the other. A token is never stored in either database: each server reads it from an environment variable whose name starts with `RMF_INTEG_`.

## Before you start

On **both** installations, an administrator does the following:

1. **Settings & reference data → Installation:**
   - Set the **Organization name**. Reports, targets and directives carry it, and headquarters matches reports to its expected list by this name.
   - Under *Network environment*, choose **Connected**.
2. **Settings & reference data → API access:** turn on the API (off by default) and set the longest token lifetime you allow (90 days by default, at most 365).
3. **Allowed outbound hosts:** add the other installation's host name, for example `ramp.hq.example.mil`. Settings lists the hosts the current configuration needs and marks any that are missing.

Both addresses must be `https://`. RAMP follows no redirects.

## 1. Headquarters pulls the organization's posture report

**At the organization below:**

1. Pick the account whose token headquarters will use. The report covers the systems that account can see, so use an administrator, or an account with a role on every system the report should cover.
2. Signed in as that account, create a token on the **Account** page:
   - **Scope:** read.
   - **Name:** says what it is for, for example "Headquarters posture pull".
3. Copy the token when it is shown. It is shown only once.
4. Send it to headquarters' administrator by a channel your organization approves for credentials.

**At headquarters:**

1. On the server, put the token in an environment variable, for example `RMF_INTEG_RAMP_3BN`, and restart RAMP so it reads it.
2. **Reported posture → Reporting sources (connected networks):** add the organization.
   - **Organization:** a name for the source.
   - **Their RAMP address:** for example `https://ramp.3bn.example.mil`.
   - **Token variable:** the variable's name, for example `RMF_INTEG_RAMP_3BN`.
   - **Selection:** a unit number, *FISMA-reportable only*, *Include systems*, *Include directives*, *With the reports they received*.
3. Choose **Pull now**. The source shows the result. A good pull lists the report under *Latest report from each organization*.
4. Optional: add the organization under **Expected reports**, so a late report shows on the dashboard and in reminders.

With *Include directives*, the report lists each open directive the organization recorded. One not yet applied to any of its systems shows at headquarters as **No systems**, not as missing.

From then on, RAMP pulls each enabled source once a day, and retries no more than hourly after a failure. The organization below sees each pull under **Since your last posture report** on Security metrics, marked "pulled through the API".

## 2. The organization pulls headquarters' targets and directives

**At headquarters:**

1. Create an account for the organization below, or use one you already have for it. Its token needs to see reported posture or record directives, so make it a **posture viewer** (*Reported posture → Who can see reported posture*) or an ISSM. One account per organization below lets headquarters see each organization's pulls separately.
2. Signed in as that account, create a **read** token on the **Account** page.
3. Send the token to the organization's administrator by an approved channel.
4. Optional:
   - Set **Targets** on Reported posture. Without targets, the pull notes "no targets set" and still brings the directives.
   - Pass directives on from **Security directives** (*Pass on to organizations below*, or *Pass it on* on a directive). Only directives passed on are offered to the pull.

**At the organization below:**

1. On the server, put the token in an environment variable, for example `RMF_INTEG_RAMP_HQ`, and restart RAMP.
2. **Security metrics → Targets from the organization above → Pull them daily from their RAMP:**
   - Enter headquarters' address and the variable's name, and save.
3. Choose **Pull now**. *Last pull* shows the result. For example: "received 5 target(s) of 2026-12-01 from Headquarters; directives: 2 new, 0 updated". The date is when headquarters last set its targets, and the file names who set them. Later pulls of the same targets say "unchanged".

The pull runs daily. With the **Security directives** module on below, each pull:

- Records directives headquarters passed on, and updates open ones that headquarters changed. Closed ones are left alone.
- Marks each pulled directive with where it came from.
- Flags a directive headquarters closed as **Closed above**. It stays open below until someone closes it there.
- E-mails administrators and ISSMs what came in, when SMTP is set up.

With the module off below, only targets are pulled.

## 3. Check the link from headquarters

**Reported posture → Pulled from here by the organizations below** lists each account that pulls targets or directives, with when it last read each. An active account with no read for 48 hours is flagged, and appears on administrators' dashboard and in their reminders. Its token may have expired or been revoked, or its connection may be down. Disable the account of an organization that no longer pulls, and the warning stops.

## Signing (optional, recommended)

A checksum shows a file wasn't changed. A signature shows which installation produced it.

1. Set `RMF_POSTURE_SIGNING_KEY` on each server to the path of a private key in PEM form (ECDSA P-384 recommended).
2. Each side then signs what it sends: the organization's reports, and headquarters' targets and passed-on directives.
3. Each side trusts the other's key under **Reported posture → Signing keys**, after confirming the fingerprint by phone or in person. Below, the targets card on Security metrics shows headquarters' signature and links there.
4. Either side can then require signed files. Below, that covers the passed-on directives too: unsigned ones, or ones signed by a key not trusted for headquarters, are refused with the targets and nothing is applied.

Leave the key unset until both installations run a version with signing. Older installations refuse a signed report.

## When a pull fails

The failure is written on the source (headquarters) or the *Last pull* line (below), and in the audit log. Common causes:

| Message | Cause |
| --- | --- |
| Air-gapped mode is on | Settings still says air-gapped on the pulling side. |
| The environment variable … isn't set | The variable is missing, or RAMP wasn't restarted after it was set. |
| Outbound host … is not on the allow list | The other host is missing from *Allowed outbound hosts*, or the address isn't https. |
| … returned HTTP 401 | API access is turned off on the other side, or the token is wrong, expired or revoked, or its account is disabled. The other side's audit log says which ("API request refused"). |
| … returned HTTP 403 | The token's account hasn't acknowledged the current rules of behavior there, or can't read this. For targets and directives, the account must be a posture viewer, an administrator or an ISSM at headquarters. |
| … returned HTTP 409 (targets) | Not a failure: headquarters sets no targets. The pull says "no targets set by the organization above". |
| directives: not offered by the organization above | Headquarters runs an older version, or has the Security directives module off. Targets are still pulled. |
| The checksum doesn't match | The file was changed or damaged after it was produced. |
| A signature that doesn't verify, or an untrusted key when signed files are required | The file is refused. Check the key under *Signing keys* with the other side. |

Every pull, and every API read on the other side, is audited on both installations.

## Checking it without two servers of your own

After `pnpm build`, `pnpm check:two-installs` runs a headquarters and an organization below on this machine, each a production server with its own temporary data directory behind TLS with a throwaway localhost certificate. They pull from each other through the API as above, and the check confirms what each side ends up with: signed targets, directives and reports (each side refuses the other's key until it trusts it, then requires signatures), targets and directives down, a repeat pull unchanged, an amended and a closed directive, the posture report up, and headquarters seeing the pulls. Everything is removed afterwards. `HQ_PORT` and `SUB_PORT` pick the ports (3200 and 3300 by default).
