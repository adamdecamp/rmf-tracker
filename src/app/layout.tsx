import type { Metadata } from "next";
import "./globals.css";
import { ensureReminderScheduler } from "@/lib/reminders";
import { ensureBackupScheduler } from "@/lib/backup";
import { ensureSyslogForwarder } from "@/lib/syslog";
import { ensureAuditArchiver } from "@/lib/audit-archive";
import { ensureAccountScheduler } from "@/lib/account-review";

export const metadata: Metadata = { title: "RMF Tracker", description: "NIST SP 800-37 / 800-53 Risk Management Framework tracker" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  ensureReminderScheduler();
  ensureBackupScheduler();
  ensureSyslogForwarder();
  ensureAuditArchiver();
  ensureAccountScheduler();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
