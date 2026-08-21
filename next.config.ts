import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Emits `.next/standalone` — a self-contained server with only the runtime
   * files and dependencies it actually needs, rather than the whole
   * node_modules tree. This is what the Docker image copies, and it is the
   * difference between a ~200 MB image and a ~1 GB one.
   *
   * Harmless outside Docker: `next dev` and `next start` are unaffected, and
   * Vercel ignores it.
   */
  output: "standalone",
};

export default nextConfig;
