import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  devIndicators: { position: "bottom-right" },
  // next build type-checks with tsconfig.build.json, which leaves the tests out:
  // vitest is a devDependency, and installs that skip those must still build.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // Keep `next dev` from writing its own AGENTS.md; docs/ already covers the project.
  agentRules: false,
  // Database drivers load native or WebAssembly code at run time; keep them out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "@neondatabase/serverless"],
  // The SQL migrations are read from disk when DB_AUTO_SETUP=true, so ship them with every function.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ]
  },
}

export default nextConfig
