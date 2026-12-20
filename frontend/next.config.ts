import type { NextConfig } from "next"

// The frontend is a standalone app: it talks to the backend ONLY through NEXT_PUBLIC_API_URL (inlined at build time).
// A production build without it would ship a client that can reach nothing, so fail the build loudly instead.
if (process.argv.includes("build") && !process.env.NEXT_PUBLIC_API_URL) {
  throw new Error("NEXT_PUBLIC_API_URL is required to build the frontend (the backend's public URL, e.g. https://api.example.com). See frontend/.env.example")
}

const nextConfig: NextConfig = {
  reactStrictMode: false, // avoid double-mounting WebGL canvases & sockets in dev
  output: "standalone", // minimal self-contained server for the Docker image (.next/standalone/server.js)
  poweredByHeader: false,
  compress: true,
  // Static media in /public: long-lived cache (filenames are not hashed, so 7d + stale-while-revalidate instead of immutable).
  // HTML stays uncached (Next sets no-store for dynamic pages).
  async headers() {
    const media = "public, max-age=604800, stale-while-revalidate=2592000"
    return [
      { source: "/audio/:path*", headers: [{ key: "Cache-Control", value: media }] },
      { source: "/:file(.*\\.(?:png|jpg|jpeg|webp|avif|gif|svg|ico|woff2?|ttf|otf|json|webmanifest))", headers: [{ key: "Cache-Control", value: media }] },
    ]
  },
  experimental: {
    optimizePackageImports: ["@react-three/drei", "three"],
  },
}

export default nextConfig
