import type { Metadata } from "next";
import "./globals.css";
import { ensureReminderScheduler } from "@/lib/reminders";
import { ensureIntegScheduler } from "@/lib/integ-connectors";
import { ensureBackupScheduler } from "@/lib/backup";
import { ensureSyslogForwarder } from "@/lib/syslog";
import { ensureAuditArchiver } from "@/lib/audit-archive";
import { ensureAccountScheduler } from "@/lib/account-review";
import { ensureConmonSnapshots } from "@/lib/conmon";

export const metadata: Metadata = { title: { template: "%s · RMF Tracker", default: "RMF Tracker" }, description: "NIST SP 800-37 / 800-53 Risk Management Framework tracker" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  ensureReminderScheduler();
  ensureIntegScheduler();
  ensureBackupScheduler();
  ensureSyslogForwarder();
  ensureAuditArchiver();
  ensureAccountScheduler();
  ensureConmonSnapshots();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
