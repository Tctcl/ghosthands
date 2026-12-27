/** Run: node bench/picker/run.ts --baseline, or --address <url> --model <name>. See README.md. */
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

// Node can't load the app's TypeScript as it is (constructor properties, .js imports). Vite, which is here anyway, can.
const { module } = await runnerImport<{ main(args: readonly string[]): Promise<void> }>(
  fileURLToPath(new URL("main.ts", import.meta.url)),
  { configFile: false, logLevel: "error" },
);
try {
  await module.main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
