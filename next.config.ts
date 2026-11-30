import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { createSecurityHeaders } from "./src/lib/security/headers";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  cacheOnNavigation: false,
  reloadOnOnline: false,
  globPublicPatterns: ["icons/*"],
});

const supabaseUrl = process.env.SUPABASE_URL;
let publicMediaPattern: URL | undefined;

if (supabaseUrl) {
  try {
    publicMediaPattern = new URL("/storage/v1/object/public/**", supabaseUrl);
  } catch {
    publicMediaPattern = undefined;
  }
}

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  turbopack: {},
  async headers() {
    return [
      {
        source: "/:path*",
        headers: createSecurityHeaders(),
      },
    ];
  },
  images: {
    // Local Storage is loopback-only. Production keeps Next's private-IP denial.
    dangerouslyAllowLocalIP:
      process.env.NODE_ENV === "development" &&
      publicMediaPattern?.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(publicMediaPattern.hostname),
    remotePatterns: publicMediaPattern ? [publicMediaPattern] : [],
  },
};

export default withSerwist(nextConfig);
