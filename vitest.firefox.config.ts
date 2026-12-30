import { defineConfig } from "vitest/config";

/** Tests against a real, installed Firefox: `pnpm test:firefox`. Not part of `pnpm test`, which needs nothing installed. */
export default defineConfig({
  test: {
    globals: false,
    include: ["extension/src/page/**/*.firefox.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 90_000,
  },
});
