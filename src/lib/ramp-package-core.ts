// The package for authorizing RAMP itself: implementation statements for the controls RAMP meets or helps meet, the
// ports and connections it uses, its data flow and a hardening checklist, all written from this installation's own
// settings so they describe what is actually turned on. Pure: ramp-package.ts reads the settings.
import type { CopyFrom } from "./statement-copy-core.ts";

export type Deployment = {
  version: string | null;
  networkMode: "airgapped" | "connected";
  allowedHosts: string[];
  /** How the app is reached: the bundled TLS front, a reverse proxy passing certificates, or neither recorded. */
  tls: "front" | "proxy" | "none";
  secureCookies: boolean;
  port: number;
  mfaPolicy: "optional" | "admins" | "all";
  cacLogin: boolean; cacRequired: boolean; certRevocation: boolean;
  sso: boolean; ldap: boolean; ldapStartTls: boolean; ldapUrl: string;
  idleMinutes: number; maxHours: number;
  bannerMode: string;
  inactiveDays: number | null; accountReviewMonths: number | null;
  sodReviews: boolean; sodPoamClosure: string;
  syslog: { enabled: boolean; transport: string; host: string; port: number };
  syslogIn: { udp: number | null; tcp: number | null };
  retentionDays: number | null;
  auditReviewDays: number;
  backup: { frequency: string; keep: number; encrypted: boolean };
  smtp: { host: string; port: number; security: string };
  ai: { enabled: boolean; url: string };
  emassUrl: string;
  apiEnabled: boolean; apiMaxDays: number | null;
  kevAuto: boolean; crlAuto: boolean;
  modulesOff: string[];
};

const ROLE_ADMIN = "RAMP administrator";
const ROLE_HOST = "Hosting environment (server and network administrators)";
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Each statement says what RAMP does, as configured now, and what it leaves to the hosting environment. */
export function rampStatements(d: Deployment): CopyFrom[] {
  const signIn = [
    d.cacLogin && `CAC/PIV certificate sign-in${d.cacRequired ? " (required for all accounts except administrators and external assessors)" : ""}`,
    d.sso && "single sign-on through the organization's identity provider (OpenID Connect)",
    d.ldap && "the organization's directory (LDAP)",
    "local passwords",
  ].filter(Boolean) as string[];
  const mfa = d.mfaPolicy === "all" ? "Every account that signs in with a password must also give a code from an authenticator app (TOTP, RFC 6238)."
    : d.mfaPolicy === "admins" ? "Administrators and external assessors who sign in with a password must also give a code from an authenticator app (TOTP, RFC 6238); other users may turn it on."
    : "Users who sign in with a password may turn on a code from an authenticator app (TOTP, RFC 6238); it is not required by policy at present.";
  const tls = d.tls === "front" ? "RAMP's bundled TLS front end terminates HTTPS and passes client certificates to the application."
    : d.tls === "proxy" ? "A reverse proxy in the hosting environment terminates HTTPS and passes client certificates to RAMP in a trusted header."
    : "A reverse proxy in the hosting environment terminates HTTPS in front of RAMP.";
  const out: CopyFrom[] = [];
  const add = (control_id: string, statement: string, responsible_role = ROLE_ADMIN) => out.push({ control_id, statement, responsible_role });

  add("ac-2", `RAMP accounts are created by administrators, one at a time or from a roster import, ${d.sso || d.ldap ? `or on first sign-in through ${[d.sso && "single sign-on", d.ldap && "the directory"].filter(Boolean).join(" or ")} when provisioning is turned on, ` : ""}and every account is tied to a named person. Access within RAMP is granted per system by role (AO, AODR, SO, ISSM, ISSO, SCA, CCP, PO, read-only) and per organization unit. ${d.accountReviewMonths ? `Administrators review every active account every ${s(d.accountReviewMonths, "month")}, marking each Keep or Disable with a reason; the reviews are kept as evidence.` : "Account reviews are recorded in RAMP's account review, which records Keep or Disable with a reason for every account."} Creating, changing, disabling and removing accounts and roles is written to the audit log.`);
  add("ac-2.3", d.inactiveDays ? `RAMP disables an account automatically after ${s(d.inactiveDays, "day")} without a sign-in. The check runs daily; accounts marked exempt (such as an emergency account) and the last active administrator are not disabled. Each disable is audited and ends the account's sessions.` : `RAMP can disable accounts automatically after a set number of days without a sign-in; the setting is off at present, and inactive accounts are found in the periodic account review.`);
  add("ac-3", "RAMP checks the signed-in user's roles on the server for every page, export and change. A user sees only the systems they hold a role on, directly or through an organization unit, unless they are an administrator. Approval stages require the stage's role, risk acceptance requires the AO, and the authorization decision requires the AO after ISSM and SCA review.");
  add("ac-5", `RAMP separates duties in its workflows: ${d.sodReviews ? "the person who submits a review cannot approve or return it, and one person cannot approve two stages of the same review; " : ""}${d.sodPoamClosure !== "off" ? `closing ${d.sodPoamClosure === "all" ? "any" : "a High or Very High"} POA&M item needs validation by a second person (the system's ISSM or SCA); ` : ""}roster imports warn of conflicting roles, such as an SCA who also secures the system. Turning a separation check off requires a recorded reason and is audited.`);
  add("ac-6", "RAMP grants the least access by default: a new account has no system roles and sees nothing until a role is assigned. Administrator rights are separate from system roles and are never granted by a roster import. The read-only role allows viewing without change.");
  add("ac-7", "RAMP locks an account for 15 minutes after 5 consecutive failed password attempts, and counts failed authenticator codes toward the same limit. Unknown usernames take the same time to refuse as wrong passwords, so the response does not reveal which accounts exist. Failed sign-ins are audited.");
  add("ac-8", `RAMP shows ${d.bannerMode === "dod" ? "the standard DoD Notice and Consent Banner" : d.bannerMode === "custom" ? "the organization's approved system use notification" : "a system use notification"} before every sign-in, and every sign-in button reads "I agree". Each sign-in's audit entry records a fingerprint of the banner text the user accepted.`);
  add("ac-9", "After each sign-in, RAMP shows the time, address and method of the user's previous sign-in and the number of failed attempts since, as a warning when there were failures. The Account page lists recent sign-in events.");
  add("ac-11", `RAMP locks a session after ${s(d.idleMinutes, "minute")} without activity. The browser warns two minutes before, and once locked the page is hidden until the user signs in again. Users can lock a session at once with Lock now. The server enforces the limit.`);
  add("ac-12", `RAMP ends every session after ${s(d.maxHours, "hour")} however active, and on sign-out. Administrators can see open sessions and end any of them. Session ends and locks are audited.`);
  add("au-2", "RAMP writes an audit record for every sign-in and sign-out, failed sign-in, change to any record, export, download, administrative action and security setting change.");
  add("au-3", "Each RAMP audit record holds the time (UTC), the user, the system concerned, the action, the record changed and the details of the change, and is chained by SHA-256 to the record before it.");
  if (d.syslog.enabled) add("au-4.1", `RAMP forwards every audit record, in order, to the organization's central log server over syslog (${d.syslog.transport.toUpperCase()}). If the server cannot be reached nothing is skipped: the backlog is sent once it is back, and administrators are told.`);
  add("au-6", `Administrators review RAMP's audit records every ${s(d.auditReviewDays, "day")} on the Audit review page, which groups the notable records since the last review (audit trail changes, failed sign-ins, account and role changes, setting changes, failures, deletions and exports), calls out repeated failures, and records the reviewer's findings, follow-up and the audit chain's state. Administrators are reminded when a review is overdue.`);
  if (d.syslog.enabled) add("au-6.4", "RAMP's audit records are forwarded to the organization's SIEM, where they are correlated with other sources.", ROLE_HOST);
  add("au-9", "RAMP chains every audit record to the one before it with SHA-256, so a record edited, deleted or inserted outside the application breaks the chain from that point. Administrators can verify the chain and export it with its head hash; audit records cannot be changed or deleted through the application. The database files are protected by the hosting environment's file permissions.");
  add("au-11", d.retentionDays ? `RAMP keeps audit records in its database for ${s(d.retentionDays, "day")}. Older records are written to compressed archive files, read back and checked, and only then removed; the chain continues across archives. Archives are kept and backed up with the data folder.` : "RAMP keeps all audit records in its database; nothing is archived or removed. Records are kept for the period the organization's records schedule requires.");
  add("au-12", "RAMP generates the audit records itself when each event happens, for every user including administrators; no user can turn auditing off.");
  add("cm-7", `RAMP listens only on its HTTPS port${d.syslogIn.udp || d.syslogIn.tcp ? " and the syslog receiver ports turned on for security tool events" : ""}. It opens outbound connections only to the services the administrator has set up (listed in the RAMP ports and connections table)${d.networkMode === "connected" ? ", and in connected mode only to hosts on its allow list" : "; in air-gapped mode it downloads nothing"}. Modules not in use are turned off${d.modulesOff.length ? ` (${d.modulesOff.length} at present)` : ""}.`);
  add("cp-9", d.backup.frequency !== "Off" ? `RAMP backs up its database and uploaded files ${d.backup.frequency.toLowerCase()}, keeping the last ${d.backup.keep}${d.backup.encrypted ? ", encrypted with a passphrase held outside the application" : ""}. The hosting environment copies the backup folder off the server.` : "RAMP's data folder (database and uploaded files) is backed up by the hosting environment's backup system.", d.backup.frequency !== "Off" ? ROLE_ADMIN : ROLE_HOST);
  add("ia-2", `RAMP identifies and authenticates every user before any access, by ${signIn.join(", ")}. Shared accounts are not used; each account belongs to one person.`);
  add("ia-2.1", mfa + (d.cacLogin ? " CAC/PIV sign-in is itself multifactor (card and PIN)." : ""));
  add("ia-2.2", mfa + (d.cacLogin ? " CAC/PIV sign-in is itself multifactor (card and PIN)." : ""));
  add("ia-2.8", "RAMP's authenticator codes are accepted once only: a code already used cannot be replayed, and each code is valid for one 30-second step either side of the server's clock. Session tokens are random, stored only as hashes, and sent in HTTP-only cookies.");
  if (d.cacLogin) add("ia-2.12", `RAMP accepts DoD CAC and federal PIV credentials, validating the certificate chain against the configured trust store, key usage${d.certRevocation ? " and revocation (CRL)" : ""}.`);
  add("ia-5", "RAMP stores passwords only as scrypt hashes, never in clear text. Recovery codes and API tokens are stored only as hashes and shown once. Users change their own passwords after giving the current one; administrators can reset passwords and two-factor sign-in, and each reset is audited.");
  add("ia-5.1", "RAMP requires passwords of at least 15 characters and at most 256, and locks the account after repeated failures. Passwords are hashed with scrypt with a random salt.");
  if (d.cacLogin) add("ia-5.2", `RAMP maps a certificate to an account by the DoD ID (EDIPI) or UPN in the certificate, after validating the chain to a trusted CA${d.certRevocation ? " and checking revocation" : ""}. Certificates presented without a matching account are refused and audited.`);
  add("sc-8", `${tls} RAMP marks its session cookie ${d.secureCookies ? "Secure, HTTP-only and SameSite" : "HTTP-only and SameSite"}, and tells browsers not to frame it or guess content types.`, ROLE_HOST);
  add("sc-23", "RAMP's session tokens are 256-bit random values, bound to the account on the server, renewed at every sign-in and invalidated on sign-out, lock and time-out. Forms are protected against cross-site requests by the framework's origin checks.");
  add("sc-28", "RAMP's database and uploaded files are kept in its data folder on the server. Protection at rest (full-disk or volume encryption) is provided by the hosting environment; backups made by RAMP can be encrypted with a passphrase.", ROLE_HOST);
  add("si-10", "RAMP validates input on the server: identifiers, dates, numbers and choices are checked against allowed values, uploaded files are checked for type and size before they are read, and text fields have length limits. Database queries use bound parameters.");
  add("si-11", "RAMP's error messages explain a problem in plain words without table or column names. An unexpected failure shows only a reference code; the detail goes to the server log and the audit log under that code.");
  return out;
}

export type Connection = { direction: "Inbound" | "Outbound"; protocol: string; port: string; peer: string; purpose: string };

/** The ports and connections this installation uses, for the PPSM registration and the boundary diagram. */
export function rampConnections(d: Deployment): Connection[] {
  const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };
  const out: Connection[] = [
    { direction: "Inbound", protocol: "HTTPS (TCP)", port: d.tls === "front" ? "443 (TLS front)" : "443 at the reverse proxy", peer: "Users' browsers", purpose: "The web application" },
    { direction: "Inbound", protocol: "HTTP (TCP)", port: String(d.port), peer: d.tls === "front" ? "The bundled TLS front, on the same server" : "The reverse proxy only", purpose: "Application server behind the TLS termination; do not expose it" },
  ];
  if (d.syslogIn.udp) out.push({ direction: "Inbound", protocol: "Syslog (UDP)", port: String(d.syslogIn.udp), peer: "Security tools", purpose: "CEF and LEEF events from security tools" });
  if (d.syslogIn.tcp) out.push({ direction: "Inbound", protocol: "Syslog (TCP)", port: String(d.syslogIn.tcp), peer: "Security tools", purpose: "CEF and LEEF events from security tools" });
  if (d.smtp.host) out.push({ direction: "Outbound", protocol: `SMTP${d.smtp.security === "tls" ? "S" : d.smtp.security === "starttls" ? " with STARTTLS" : ""}`, port: String(d.smtp.port), peer: d.smtp.host, purpose: "Reminder and alert email" });
  if (d.ldap) out.push({ direction: "Outbound", protocol: d.ldapUrl.startsWith("ldaps:") ? "LDAPS" : d.ldapStartTls ? "LDAP with StartTLS" : "LDAP", port: (/:(\d+)/.exec(d.ldapUrl.replace(/^ldaps?:\/\//, "x:"))?.[1]) ?? (d.ldapUrl.startsWith("ldaps:") ? "636" : "389"), peer: host(d.ldapUrl.replace(/^ldaps?:/, "http:")), purpose: "Directory sign-in and account sync" });
  if (d.sso) out.push({ direction: "Outbound", protocol: "HTTPS", port: "443", peer: "The single sign-on identity provider", purpose: "Token exchange at sign-in" });
  if (d.syslog.enabled) out.push({ direction: "Outbound", protocol: `Syslog (${d.syslog.transport.toUpperCase()})`, port: String(d.syslog.port), peer: d.syslog.host, purpose: "Audit record forwarding to the SIEM" });
  if (d.emassUrl) out.push({ direction: "Outbound", protocol: "HTTPS (mutual TLS)", port: "443", peer: host(d.emassUrl), purpose: "eMASS API" });
  if (d.ai.enabled && d.ai.url) out.push({ direction: "Outbound", protocol: "HTTPS", port: "443", peer: host(d.ai.url), purpose: "Drafting statements with the approved model server" });
  if (d.networkMode === "connected") {
    for (const h of d.allowedHosts) out.push({ direction: "Outbound", protocol: "HTTPS", port: "443", peer: h, purpose: "Allow-listed downloads (catalog, KEV, connectors)" });
    if (d.crlAuto) out.push({ direction: "Outbound", protocol: "HTTP", port: "80", peer: "CRL distribution points of the trusted CAs", purpose: "Certificate revocation lists" });
  }
  return out;
}

export type Check = { ok: boolean | null; text: string; fix: string };

/** Hardening steps: what RAMP can see of its own setup, and steps only the hosting environment can confirm (ok null). */
export function hardeningChecks(d: Deployment): Check[] {
  return [
    { ok: d.tls !== "none" || d.secureCookies, text: "HTTPS in front of the application, with secure cookies", fix: "Start with RMF_TLS_CERT and RMF_TLS_KEY, or put it behind an HTTPS reverse proxy and set RMF_SECURE_COOKIES=1." },
    { ok: d.mfaPolicy !== "optional" || d.cacRequired || d.sso, text: "Multifactor sign-in for privileged accounts", fix: "Settings & data: require two-factor sign-in for administrators, or require CAC/PIV." },
    { ok: d.idleMinutes <= 15, text: `Session lock after 15 minutes or less (now ${d.idleMinutes})`, fix: "Settings & data, Sessions." },
    { ok: d.bannerMode !== "generic", text: "The organization's approved sign-in banner", fix: "Settings & data, Sign-in banner: choose the DoD banner or your organization's text." },
    { ok: !!d.inactiveDays, text: "Inactive accounts disabled automatically", fix: "Users, Account management: set a number of days, for example 35." },
    { ok: !!d.accountReviewMonths, text: "Periodic account reviews scheduled", fix: "Users, Account management: choose how often." },
    { ok: d.syslog.enabled, text: "Audit records forwarded to the SIEM", fix: "Settings & data, Audit forwarding." },
    { ok: d.backup.frequency !== "Off" && d.backup.encrypted, text: "Encrypted backups made by RAMP", fix: "Settings & data, Backups; set RMF_BACKUP_PASSPHRASE to encrypt them." },
    { ok: d.networkMode === "airgapped" || d.allowedHosts.length > 0, text: "Outbound connections limited (air-gapped, or an allow list)", fix: "Settings & data, Network mode." },
    { ok: null, text: "The server's operating system hardened to its STIG, with full-disk encryption", fix: "Hosting environment." },
    { ok: null, text: "The application port reachable only from the TLS front or reverse proxy", fix: "Host firewall." },
    { ok: null, text: "The data folder readable only by the service account RAMP runs as", fix: "Host file permissions." },
    { ok: null, text: "The backup folder copied off the server", fix: "Hosting environment's backup." },
  ];
}

/** The data flow in plain sentences, for the SSP's boundary and data flow section. */
export function dataFlow(d: Deployment, org: string): string[] {
  return [
    `Users at ${org || "the organization"} reach RAMP from a web browser over HTTPS${d.tls === "front" ? " at RAMP's bundled TLS front end" : " through a reverse proxy"}, which passes requests to the application server on the same host.`,
    "The application server keeps everything in one SQLite database and an uploads folder in its data folder; nothing is stored in the browser except the session cookie.",
    `Sign-in is checked by the application${[d.cacLogin && "against the CAC/PIV trust store", d.sso && "with the identity provider", d.ldap && "against the directory"].filter(Boolean).map((x) => `, ${x}`).join("")}.`,
    [d.smtp.host && "sends email reminders through the mail relay", d.syslog.enabled && "forwards audit records to the SIEM", d.emassUrl && "exchanges records with eMASS", d.ai.enabled && "sends draft requests to the approved model server"].filter(Boolean).length
      ? `Outbound, RAMP ${[d.smtp.host && "sends email reminders through the mail relay", d.syslog.enabled && "forwards audit records to the SIEM", d.emassUrl && "exchanges records with eMASS", d.ai.enabled && "sends draft requests to the approved model server"].filter(Boolean).join(", ")}.`
      : "RAMP makes no outbound connections at present.",
    d.networkMode === "connected" ? "In connected mode it may also download catalog updates and the CISA KEV list from allow-listed hosts." : "It is in air-gapped mode: catalog and reference updates are imported as files.",
    "Exports (CSV, Excel, Word, OSCAL, the authorization package) are downloaded by signed-in users and carry the classification banner when one is set.",
  ];
}
