// Entry point: `node server/stats/main.ts`. Loads the configuration from the environment, starts
// the server and closes it cleanly on SIGTERM or SIGINT. Only config.ts reads environment variables.
import { registerHooks } from "node:module";
import { resolveTs } from "./resolve-ts.mjs";

registerHooks({ resolve: resolveTs });

const { loadStatsConfig } = await import("./config.js");
const { startStatsServer } = await import("./server.js");

function writeLine(stream: NodeJS.WriteStream, line: string): void {
  stream.write(`${line}\n`);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : "The stats server could not start.";
}

function exitWith(message: string): never {
  writeLine(process.stderr, message);
  process.exit(1);
}

let config: ReturnType<typeof loadStatsConfig>;
try {
  config = loadStatsConfig();
} catch (error) {
  exitWith(describeError(error));
}

let running: Awaited<ReturnType<typeof startStatsServer>>;
try {
  running = await startStatsServer({
    config,
    log: (line) => writeLine(process.stderr, line),
  });
} catch (error) {
  exitWith(`${describeError(error)} Check PORT and HOST, or stop the program that uses the port.`);
}

writeLine(process.stdout, `Stats server listening on ${config.host}:${running.port}.`);
if (config.passwordHash === undefined) {
  writeLine(process.stdout, "DASHBOARD_PASSWORD_HASH is not set, so the dashboard stays off. Reports are still accepted.");
}

let stopping = false;
const stop = (signal: NodeJS.Signals): void => {
  if (stopping) return;
  stopping = true;
  writeLine(process.stdout, `Stopping after ${signal}.`);
  running
    .close()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
