import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  experimental: {
    // The one `radix-ui` package re-exports every Radix part, and webpack kept
    // all of them — toast, menubar, slider, OTP field — on every page: 36 KB
    // gz for parts nothing renders (2026-12-14). This makes `components/ui/*`
    // resolve to the single part each one names.
    optimizePackageImports: ["radix-ui"],
    // Three upload surfaces post the FILE through a server action (store
    // orders, bulk creatives, the Budget sheet), and Next caps an action body
    // at 1 MB by default — so files over 1 MB failed while every screen said
    // 10 MB (D5, 2026-10-23). 4.5 MB is Vercel's own ceiling on a function
    // request; the app's limit is 4 MB (`MAX_FILE_BYTES`), so a 4 MB file plus
    // its multipart wrapping fits.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  // Security headers (audit round 6, 2026-12-06). The safe set only: no page
  // may be framed (clickjacking — nothing embeds the app), no MIME sniffing,
  // no full URL (with its brand and ids) leaked to other sites, HTTPS pinned
  // for two years, and no camera/mic/location. A script-src CSP is NOT here:
  // Next's inline bootstrap scripts need nonces, a change of its own.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  images: {
    // Creative thumbnails are uploaded to Vercel Blob, served from
    // <store-id>.public.blob.vercel-storage.com. Allow next/image to optimize
    // and serve responsive variants of them.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
