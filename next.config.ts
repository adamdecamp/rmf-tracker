import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server output so the app can be copied onto an air-gapped host.
  output: "standalone",
  serverExternalPackages: [],
  experimental: { serverActions: { bodySizeLimit: "250mb" } },
  // No telemetry, fonts, or image CDN calls: everything is served locally.
  images: { unoptimized: true },
  poweredByHeader: false,
  // The calendar feed's address carries its token: keep it out of the development server's request log. (A production
  // server logs no requests.)
  logging: { incomingRequests: { ignore: [/^\/api\/v1\/calendar\.ics/] } },
  // Browser protections on every response: no framing by other sites (clickjacking), no content-type guessing, no
  // full URLs (which can carry ids and search terms) sent to other sites, and no camera, microphone or location.
  // HSTS is set where TLS ends: the bundled TLS front end, or the organization's reverse proxy.
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

export default nextConfig;
