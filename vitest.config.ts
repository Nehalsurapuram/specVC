import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

const root = fileURLToPath(new URL("./", import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // server-only throws when imported outside a React Server Component bundle;
      // the tests run server modules directly in Node.
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: [
      "node_modules/**",
      ".next/**",
      "out/**",
      // The vendored kit builds file paths from URL.pathname, which is not a valid path on
      // Windows. kit/ is never edited, so this one test runs on Linux and macOS (and CI) only.
      ...(process.platform === "win32" ? ["kit/theme/theme.test.ts"] : []),
    ],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
