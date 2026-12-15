import "server-only";
// The package for authorizing RAMP itself (ramp-package-core.ts), written from this installation's settings.
import fs from "node:fs";
import path from "node:path";
import { getSetting, APP_ROOT } from "./db";
import { sessionPolicy, loginBanner } from "./auth";
import { networkMode } from "./network";
import { transport, pkiConfig } from "./pki";
import { mfaPolicy } from "./mfa";
import { syslogConfig } from "./syslog";
import { retentionSettings } from "./audit-archive";
import { backupSettings, encryption } from "./backup";
import { accountSettings } from "./account-review";
import { sodSettings } from "./sod";
import { apiSettings } from "./api";
import { everyDays } from "./audit-review";
import type { Deployment } from "./ramp-package-core";

export * from "./ramp-package-core";

const num = (v: string | undefined) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : null; };
const version = () => { try { return (JSON.parse(fs.readFileSync(path.join(APP_ROOT, "package.json"), "utf8")) as { version?: string }).version ?? null; } catch { return null; } };

export function deployment(): Deployment {
  const pol = sessionPolicy();
  const sys = syslogConfig();
  const bk = backupSettings();
  const acct = accountSettings();
  const pki = pkiConfig();
  let off: string[] = [];
  try { off = JSON.parse(getSetting("modules_off") || "[]"); } catch { off = []; }
  const sec = getSetting("smtp_security");
  return {
    version: version(),
    networkMode: networkMode(),
    allowedHosts: (getSetting("allowed_hosts") ?? "raw.githubusercontent.com").split(/[\s,]+/).filter(Boolean),
    tls: transport(),
    secureCookies: process.env.RMF_SECURE_COOKIES === "1",
    port: num(process.env.PORT) ?? 3100,
    mfaPolicy: mfaPolicy(),
    cacLogin: pki.enabled, cacRequired: pki.enabled && pki.requireForUsers, certRevocation: getSetting("cert_revocation") !== "off",
    sso: getSetting("oidc_enabled") === "1", ldap: getSetting("ldap_enabled") === "1", ldapStartTls: getSetting("ldap_starttls") === "1", ldapUrl: getSetting("ldap_url") ?? "",
    idleMinutes: pol.idleMinutes, maxHours: pol.maxHours,
    bannerMode: loginBanner().mode,
    inactiveDays: acct.inactiveDays, accountReviewMonths: acct.reviewMonths,
    sodReviews: sodSettings().reviews, sodPoamClosure: sodSettings().closureScope,
    syslog: { enabled: sys.enabled && !!sys.host, transport: sys.transport, host: sys.host, port: sys.port },
    syslogIn: { udp: num(process.env.RMF_SYSLOG_IN_UDP_PORT), tcp: num(process.env.RMF_SYSLOG_IN_TCP_PORT) },
    retentionDays: retentionSettings().days ?? null,
    auditReviewDays: everyDays(),
    backup: { frequency: bk.frequency, keep: bk.keep, encrypted: encryption().on },
    smtp: { host: getSetting("smtp_host") ?? "", port: num(getSetting("smtp_port")) ?? 587, security: sec ?? "starttls" },
    ai: { enabled: getSetting("ai_enabled") === "1", url: getSetting("ai_url") ?? "" },
    emassUrl: (getSetting("emass_url") ?? "").trim(),
    apiEnabled: apiSettings().enabled, apiMaxDays: apiSettings().maxDays,
    kevAuto: getSetting("kev_auto") === "1", crlAuto: getSetting("crl_auto") === "1",
    modulesOff: off,
  };
}
