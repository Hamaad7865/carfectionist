import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // OpenNext bundles the standalone server. It normally sets this itself when it runs the
  // Next build — but we run the build ourselves (`next build --webpack`, see package.json:
  // Turbopack's bracketed chunk names are unloadable in the Worker), so we must declare it.
  output: "standalone",
  experimental: {
    // A document warmed on hover (features/documents/intent-prefetch.ts) is reused for this long
    // instead of Next's default 5 minutes. A server action or router.refresh() clears it, so edits
    // made in this browser show at once; a change made on another device can lag by at most this.
    staleTimes: { dynamic: 0, static: 30 },
  },
};

export default nextConfig;

// Cloudflare Workers (OpenNext) — makes getCloudflareContext() work in `next dev`.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
void initOpenNextCloudflareForDev();
