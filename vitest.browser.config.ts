import { defineConfig } from "vitest/config";

/** Tests against a real, installed browser: `pnpm test:browser`. Not part of `pnpm test`, which needs nothing installed. */
export default defineConfig({
  test: {
    globals: false,
    include: ["src/**/*.browser.ts", "extension/**/*.browser.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 40_000,
  },
});
