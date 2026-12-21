export const DEFAULT_MCP_URL = "http://127.0.0.1:47110/mcp";

export interface BridgeConfig {
  /** The running Ghosthands app's MCP endpoint on loopback. */
  readonly url: string;
  /** Bearer token from the Ghosthands Agents card. */
  readonly token: string;
}

function argValue(argv: readonly string[], name: string): string | undefined {
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === name) {
      const value = argv[index + 1];
      return value;
    }
    if (arg !== undefined && arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

/**
 * Reads GHOSTHANDS_TOKEN and GHOSTHANDS_MCP_URL from the environment, with optional
 * --token and --url arguments. The URL must point at loopback so the token never
 * leaves this computer.
 */
export function resolveBridgeConfig(
  env: Readonly<Record<string, string | undefined>>,
  argv: readonly string[] = [],
): BridgeConfig {
  const rawToken = argValue(argv, "--token") ?? env["GHOSTHANDS_TOKEN"] ?? "";
  const token = rawToken.trim();
  if (token === "") {
    throw new Error(
      "No token. Set GHOSTHANDS_TOKEN to a token from the Ghosthands Agents card, or pass --token.",
    );
  }
  const rawUrl = (argValue(argv, "--url") ?? env["GHOSTHANDS_MCP_URL"] ?? DEFAULT_MCP_URL).trim();
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`The MCP URL is not valid: ${rawUrl}. Use http://127.0.0.1:47110/mcp.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The MCP URL must start with http:// or https://.");
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error("The MCP URL must point at 127.0.0.1 or localhost. Ghosthands only listens on this computer.");
  }
  return { url: url.toString(), token };
}
