import { configDefaults, defineConfig } from "vitest/config";
import { prepareTakeRun } from "./scripts/take/env.ts";
import TakeReporter from "./scripts/take/reporter.ts";

const take = prepareTakeRun();

/** Tests against a real, installed Firefox: `pnpm test:firefox`. Not part of `pnpm test`, which needs nothing installed. */
export default defineConfig({
  test: {
    globals: false,
    include: ["extension/**/*.firefox.ts"],
    exclude: [...configDefaults.exclude, "takes/**"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 90_000,
    ...(take.enabled
      ? {
          reporters: ["default", new TakeReporter()],
          env: { GHOSTHANDS_TAKE: take.root ?? "", GHOSTHANDS_TAKE_RUN: take.runId ?? "" },
        }
      : {}),
  },
});
