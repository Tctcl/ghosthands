import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    include: [
      "src/**/*.test.ts",
      "server/**/*.test.ts",
      "extension/src/**/*.test.ts",
      "packages/sdk-ts/src/**/*.test.ts",
      "packages/mcp-bridge/src/**/*.test.ts",
    ],
    environment: "node",
  },
});
