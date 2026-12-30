import { configDefaults, defineConfig } from "vitest/config";
import { prepareTakeRun } from "./scripts/take/env.ts";
import TakeReporter from "./scripts/take/reporter.ts";

const take = prepareTakeRun();

export default defineConfig({
  test: {
    globals: false,
    include: [
      "src/**/*.test.ts",
      "scripts/**/*.test.ts",
      "extension/src/page/**/*.test.ts",
      "server/**/*.test.ts",
      "extension/src/**/*.test.ts",
      "packages/sdk-ts/src/**/*.test.ts",
      "packages/mcp-bridge/src/**/*.test.ts",
    ],
    exclude: [...configDefaults.exclude, "takes/**"],
    environment: "node",
    ...(take.enabled
      ? {
          reporters: ["default", new TakeReporter()],
          env: { GHOSTHANDS_TAKE: take.root ?? "", GHOSTHANDS_TAKE_RUN: take.runId ?? "" },
        }
      : {}),
  },
});
