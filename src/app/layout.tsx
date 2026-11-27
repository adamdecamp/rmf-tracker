import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "RMF Tracker", description: "NIST SP 800-37 / 800-53 Risk Management Framework tracker" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
