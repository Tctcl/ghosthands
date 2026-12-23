// Demo server with made-up data: `node server/stats/demo.ts`.
// Starts the real stats server on 127.0.0.1:8787 with a throwaway data folder, loads about 500
// made-up runs through the store's normal acceptReport, and prints a random password. Every page
// says "Demo data". Stop it with Ctrl+C: the data folder is deleted again.
import { randomBytes } from "node:crypto";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";
import { resolveTs } from "./resolve-ts.mjs";

registerHooks({ resolve: resolveTs });

const { DEMO_RUN_COUNT, makeDemoDeliveries } = await import("./demo-data.js");
const { hashPassword } = await import("./password.js");
const { startStatsServer } = await import("./server.js");

const HOST = "127.0.0.1";
const PORT = 8787;

const started = Date.now();
const dataDir = mkdtempSync(join(tmpdir(), "ghosthands-stats-demo-"));
const password = randomBytes(12).toString("base64url");
const passwordHash = await hashPassword(password);

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}

let running: Awaited<ReturnType<typeof startStatsServer>>;
try {
  running = await startStatsServer({
    config: { port: PORT, host: HOST, dataDir, passwordHash, keepDays: 90, trustProxy: false },
    demo: true,
  });
} catch (error) {
  rmSync(dataDir, { recursive: true, force: true });
  const reason = error instanceof Error ? error.message : "The server could not start.";
  process.stderr.write(`${reason} Stop the program that uses port ${PORT}, then run the demo again.\n`);
  process.exit(1);
}

const deliveries = makeDemoDeliveries(started);
for (const delivery of deliveries) {
  running.store.acceptReport(delivery.report, delivery.receivedAt);
}

out("Ghosthands stats demo. All data is made up.");
out(`Loaded ${deliveries.length} reports for ${DEMO_RUN_COUNT} runs in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
out(`Open http://${HOST}:${running.port}/login`);
out(`Password: ${password}`);
out("Stop with Ctrl+C. The demo data folder is deleted on exit.");

let stopping = false;
const stop = (signal: NodeJS.Signals): void => {
  if (stopping) return;
  stopping = true;
  out(`Stopping after ${signal}.`);
  running
    .close()
    .then(() => {
      rmSync(dataDir, { recursive: true, force: true });
      process.exit(0);
    })
    .catch(() => {
      rmSync(dataDir, { recursive: true, force: true });
      process.exit(1);
    });
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
