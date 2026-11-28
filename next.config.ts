import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server output so the app can be copied onto an air-gapped host.
  output: "standalone",
  serverExternalPackages: [],
  experimental: { serverActions: { bodySizeLimit: "250mb" } },
  // No telemetry, fonts, or image CDN calls: everything is served locally.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
