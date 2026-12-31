import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the disposable browser-test build separate from the developer's
  // normal `.next` output, which may be used by a concurrent dev server.
  distDir: process.env.NEXT_E2E_DIST_DIR ?? ".next",
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION ?? process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  // Retired pages: keep old links and search results working.
  async redirects() {
    return ["/poker-settlement-calculator", "/poker-night-planner", "/self-host"]
      .map((source) => ({ source, destination: "/", permanent: true }));
  },
  async headers() {
    return [
      {
        source: "/recover.:extension(html|js)",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
