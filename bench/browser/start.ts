/** Run: node bench/browser/start.ts --tools <folder>, with a model: --model <provider/model>. See README.md. */
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

// Node can't run the app's own TypeScript as it is (constructor properties, .js imports). Vite, which is here anyway, can.
const { module } = await runnerImport<{ main(args: readonly string[]): Promise<void> }>(fileURLToPath(new URL(process.argv.includes("--model") ? "model.ts" : "run.ts", import.meta.url)), {
  configFile: false,
  logLevel: "error",
});
await module.main(process.argv.slice(2));
process.exit();
