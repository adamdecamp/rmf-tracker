import type { Metadata } from "next";
import "./globals.css";
import { ensureReminderScheduler } from "@/lib/reminders";
import { ensureIntegScheduler } from "@/lib/integ-connectors";
import { ensureSyslogReceiver } from "@/lib/syslog-rx";
import { ensureBackupScheduler } from "@/lib/backup";
import { ensureSyslogForwarder } from "@/lib/syslog";
import { ensureAuditArchiver } from "@/lib/audit-archive";
import { ensureLdapSync } from "@/lib/ldap";
import { ensureAccountScheduler } from "@/lib/account-review";
import { ensureConmonSnapshots } from "@/lib/conmon";
import { ensureCrlScheduler } from "@/lib/pki";
import { ensureKevScheduler } from "@/lib/kev";
import { ensureMarketplaceScheduler } from "@/lib/fedramp-mkt";
import { ensurePostureScheduler } from "@/lib/posture-pull";

export const metadata: Metadata = { title: { template: "%s · RAMP", default: "RAMP" }, description: "RAMP, the Risk Assessment Management Platform. Mission focused. Assessment ready." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  ensureReminderScheduler();
  ensureIntegScheduler();
  ensureSyslogReceiver();
  ensureBackupScheduler();
  ensureSyslogForwarder();
  ensureAuditArchiver();
  ensureLdapSync();
  ensureAccountScheduler();
  ensureConmonSnapshots();
  ensureCrlScheduler();
  ensureKevScheduler();
  ensureMarketplaceScheduler();
  ensurePostureScheduler();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
