import type { AgentLauncher } from "../clients/clients.js";

export interface BridgeOptions {
  readonly port: number;
  /** File with the app's last description of its tools. */
  readonly toolsFile: string;
  /** Arguments the app needs before --live, such as the project folder in development. */
  readonly launch: readonly string[];
}

export function parseBridgeOptions(argv: readonly string[], url: string | undefined): BridgeOptions {
  const target = new URL(url ?? "http://127.0.0.1:47110/mcp");
  // The token must never leave this PC.
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1") throw new Error("Ghosthands is only reached at 127.0.0.1.");
  let toolsFile: string | undefined;
  const launch: string[] = [];
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1];
    if (value === undefined) break;
    if (argv[i] === "--tools") toolsFile = value;
    if (argv[i] === "--launch") launch.push(value);
  }
  if (toolsFile === undefined) throw new Error("Set this agent up again in Ghosthands, under Agents and permissions.");
  return { port: Number(target.port), toolsFile, launch };
}

/** How agents start the relay: the app's own program, run as plain Node. */
export function agentLauncher(options: { readonly program: string; readonly script: string; readonly toolsFile: string; readonly launch: readonly string[] }): AgentLauncher {
  return {
    command: options.program,
    args: [options.script, "--tools", options.toolsFile, ...options.launch.flatMap((arg) => ["--launch", arg])],
    env: { ELECTRON_RUN_AS_NODE: "1" },
  };
}
