import type { NextConfig } from "next";

// The Python API (FastAPI) runs separately; the browser reaches it through
// this app under /api, so both share one origin.
const API = process.env.STUDIO_API_URL ?? "http://127.0.0.1:8770";

const nextConfig: NextConfig = {
  distDir: process.env.STUDIO_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
  experimental: {
    // Rendering a long mix or uploading a big file takes longer than the 30 s default.
    proxyTimeout: 10 * 60 * 1000,
  },
};

export default nextConfig;
