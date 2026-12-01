import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // OAuth metadata for MCP clients lives at /.well-known/…, served by one route.
  async rewrites() {
    return [{ source: "/.well-known/:path*", destination: "/api/oauth/well-known/:path*" }];
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
