import type { Metadata } from "next";
import "./globals.css";
import { ensureReminderScheduler } from "@/lib/reminders";
import { ensureBackupScheduler } from "@/lib/backup";

export const metadata: Metadata = { title: "RMF Tracker", description: "NIST SP 800-37 / 800-53 Risk Management Framework tracker" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  ensureReminderScheduler();
  ensureBackupScheduler();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
