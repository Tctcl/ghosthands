/**
 * MCP clients Ghosthands can add itself to, and pure config-file editors.
 *
 * Every editor keeps existing servers and unrelated settings. JSON files are
 * re-serialised with 2-space indentation; TOML files are edited as text so
 * everything outside the ghosthands table stays byte-for-byte.
 */

export type ClientPlatform = "win32" | "darwin" | "linux";

export interface ClientEnv {
  /** The user's home folder. */
  readonly homeDir: string;
  /** Windows' roaming app data folder (APPDATA). */
  readonly appData?: string | undefined;
  /** Windows' local app data folder (LOCALAPPDATA). */
  readonly localAppData?: string | undefined;
}

export interface McpConnection {
  /** The MCP endpoint, for example http://127.0.0.1:47110/mcp. */
  readonly url: string;
  /** The agent's token. It is sent as a Bearer token. */
  readonly token: string;
}

export type ConfigEdit =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly error: string };

export const CLIENT_IDS = [
  "claude-code",
  "codex",
  "opencode",
  "cursor",
  "vscode",
  "gemini-cli",
  "claude-desktop",
] as const;

export type ClientId = (typeof CLIENT_IDS)[number];

export interface ClientDefinition {
  readonly id: ClientId;
  readonly name: string;
  readonly supported: boolean;
  readonly reason?: string;
  /** Where the client reads its user-level MCP config file. */
  readonly configPath: (platform: ClientPlatform, env: ClientEnv) => string;
  /** The folder checked to tell whether the client is installed. */
  readonly configFolder: (platform: ClientPlatform, env: ClientEnv) => string;
  /** Adds or replaces only the ghosthands server entry. */
  readonly update: (existing: string | undefined, connection: McpConnection) => ConfigEdit;
}

function joinPath(platform: ClientPlatform, ...parts: readonly string[]): string {
  const separator = platform === "win32" ? "\\" : "/";
  const cleaned = parts
    .map((part, index) => {
      if (index === 0) {
        const stripped = part.replace(/[\\/]+$/, "");
        return stripped === "" ? part : stripped;
      }
      return part.replace(/^[\\/]+|[\\/]+$/g, "");
    })
    .filter((part) => part.length > 0);
  return cleaned.join(separator);
}

function windowsAppData(env: ClientEnv): string {
  if (env.appData !== undefined && env.appData.trim() !== "") return env.appData;
  if (env.localAppData !== undefined && env.localAppData.trim() !== "") return env.localAppData;
  return joinPath("win32", env.homeDir, "AppData", "Roaming");
}

function homeDir(platform: ClientPlatform, env: ClientEnv, ...parts: readonly string[]): string {
  return joinPath(platform, env.homeDir, ...parts);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bearer(connection: McpConnection): { Authorization: string } {
  return { Authorization: `Bearer ${connection.token}` };
}

type JsonParse = { readonly ok: true; readonly value: Record<string, unknown> } | { readonly ok: false; readonly error: string };

function parseJsonConfig(existing: string | undefined, name: string): JsonParse {
  if (existing === undefined) return { ok: true, value: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(existing);
  } catch {
    return {
      ok: false,
      error: `The existing ${name} config is not valid JSON. Fix or remove the file, then try again.`,
    };
  }
  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: `The existing ${name} config must be a JSON object. Fix or remove the file, then try again.`,
    };
  }
  return { ok: true, value: parsed };
}

function jsonUpdater(
  name: string,
  key: string,
  entry: (connection: McpConnection) => Record<string, unknown>,
): (existing: string | undefined, connection: McpConnection) => ConfigEdit {
  return (existing, connection) => {
    const parsed = parseJsonConfig(existing, name);
    if (!parsed.ok) return parsed;
    const current = parsed.value[key];
    if (current !== undefined && !isRecord(current)) {
      return {
        ok: false,
        error: `The existing ${name} config has a "${key}" value that is not an object. Fix or remove the file, then try again.`,
      };
    }
    const container: Record<string, unknown> = current === undefined ? {} : { ...current };
    container["ghosthands"] = entry(connection);
    const next: Record<string, unknown> = { ...parsed.value, [key]: container };
    return { ok: true, text: `${JSON.stringify(next, null, 2)}\n` };
  };
}

function tomlString(value: string): string {
  let out = '"';
  for (const char of value) {
    if (char === "\\") out += "\\\\";
    else if (char === '"') out += '\\"';
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else {
      const code = char.codePointAt(0);
      if (code !== undefined && code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
      else out += char;
    }
  }
  return `${out}"`;
}

interface TomlLine {
  readonly raw: string;
  readonly content: string;
}

function splitTomlLines(text: string): TomlLine[] {
  const rawLines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  return rawLines.map((raw) => ({ raw, content: raw.replace(/\r?\n$/, "") }));
}

const GHOSTHANDS_HEADER = /^\s*\[\s*mcp_servers\s*\.\s*ghosthands\s*\]\s*(?:#.*)?$/;
const GHOSTHANDS_SUBHEADER = /^\s*\[\s*mcp_servers\s*\.\s*ghosthands\s*\.[^\]]+\]\s*(?:#.*)?$/;

function isTomlHeader(content: string): boolean {
  return /^\s*\[/.test(content);
}

/**
 * Adds or replaces `[mcp_servers.ghosthands]` (and its child tables) in TOML
 * text. Lines outside that table are copied unchanged.
 */
function upsertTomlSection(text: string | undefined, tableLines: readonly string[], newline: string): string {
  const tableText = tableLines.map((line) => `${line}${newline}`).join("");
  if (text === undefined || text === "") return tableText;

  const lines = splitTomlLines(text);
  const mainIndex = lines.findIndex((line) => GHOSTHANDS_HEADER.test(line.content));
  if (mainIndex === -1) {
    if (text.endsWith(`${newline}${newline}`)) return text + tableText;
    if (text.endsWith("\n")) return text + newline + tableText;
    return text + newline + newline + tableText;
  }

  let end = lines.length;
  for (let index = mainIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (line === undefined) continue;
    if (isTomlHeader(line.content)) {
      if (GHOSTHANDS_SUBHEADER.test(line.content)) continue;
      end = index;
      break;
    }
  }

  // Keep blank lines that separated this table from whatever follows it.
  let tailStart = end;
  while (tailStart > mainIndex + 1) {
    const line = lines[tailStart - 1];
    if (line === undefined || line.content.trim() !== "") break;
    tailStart--;
  }

  const before = lines
    .slice(0, mainIndex)
    .map((line) => line.raw)
    .join("");
  const tail = lines
    .slice(tailStart, end)
    .map((line) => line.raw)
    .join("");
  const after = lines
    .slice(end)
    .map((line) => line.raw)
    .join("");
  return before + tableText + tail + after;
}

function codexUpdate(existing: string | undefined, connection: McpConnection): ConfigEdit {
  const newline = existing !== undefined && existing.includes("\r\n") ? "\r\n" : "\n";
  const table = [
    "[mcp_servers.ghosthands]",
    `url = ${tomlString(connection.url)}`,
    `http_headers = { Authorization = ${tomlString(`Bearer ${connection.token}`)} }`,
  ];
  return { ok: true, text: upsertTomlSection(existing, table, newline) };
}

function vscodeFolder(platform: ClientPlatform, env: ClientEnv): string {
  if (platform === "win32") return joinPath("win32", windowsAppData(env), "Code", "User");
  if (platform === "darwin") return joinPath("darwin", env.homeDir, "Library", "Application Support", "Code", "User");
  return joinPath("linux", env.homeDir, ".config", "Code", "User");
}

function claudeDesktopFolder(platform: ClientPlatform, env: ClientEnv): string {
  if (platform === "win32") return joinPath("win32", windowsAppData(env), "Claude");
  if (platform === "darwin") return joinPath("darwin", env.homeDir, "Library", "Application Support", "Claude");
  return joinPath("linux", env.homeDir, ".config", "Claude");
}

function claudeDesktopUpdate(existing: string | undefined, connection: McpConnection): ConfigEdit {
  const parsed = parseJsonConfig(existing, "Claude Desktop");
  if (!parsed.ok) return parsed;
  const current = parsed.value["mcpServers"];
  if (current !== undefined && !isRecord(current)) {
    return {
      ok: false,
      error: `The existing Claude Desktop config has a "mcpServers" value that is not an object. Fix or remove the file, then try again.`,
    };
  }
  const container: Record<string, unknown> = current === undefined ? {} : { ...current };
  container["ghosthands"] = {
    command: "npx",
    args: ["-y", "ghosthands-mcp"],
    env: {
      GHOSTHANDS_TOKEN: connection.token,
      GHOSTHANDS_MCP_URL: connection.url,
    },
  };
  const next: Record<string, unknown> = { ...parsed.value, mcpServers: container };
  return { ok: true, text: `${JSON.stringify(next, null, 2)}\n` };
}

export const clients: readonly ClientDefinition[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".claude.json"),
    // The file sits directly in the home folder, so look for Claude Code's own folder.
    configFolder: (platform, env) => homeDir(platform, env, ".claude"),
    update: jsonUpdater("Claude Code", "mcpServers", (connection) => ({
      type: "http",
      url: connection.url,
      headers: bearer(connection),
    })),
  },
  {
    id: "codex",
    name: "Codex",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".codex", "config.toml"),
    configFolder: (platform, env) => homeDir(platform, env, ".codex"),
    update: codexUpdate,
  },
  {
    id: "opencode",
    name: "OpenCode",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".config", "opencode", "opencode.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".config", "opencode"),
    update: jsonUpdater("OpenCode", "mcp", (connection) => ({
      type: "remote",
      url: connection.url,
      headers: bearer(connection),
      enabled: true,
    })),
  },
  {
    id: "cursor",
    name: "Cursor",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".cursor", "mcp.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".cursor"),
    update: jsonUpdater("Cursor", "mcpServers", (connection) => ({
      url: connection.url,
      headers: bearer(connection),
    })),
  },
  {
    id: "vscode",
    name: "VS Code",
    supported: true,
    configPath: (platform, env) => joinPath(platform, vscodeFolder(platform, env), "mcp.json"),
    configFolder: vscodeFolder,
    update: jsonUpdater("VS Code", "servers", (connection) => ({
      type: "http",
      url: connection.url,
      headers: bearer(connection),
    })),
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".gemini", "settings.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".gemini"),
    update: jsonUpdater("Gemini CLI", "mcpServers", (connection) => ({
      httpUrl: connection.url,
      headers: bearer(connection),
    })),
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    supported: true,
    configPath: (platform, env) => joinPath(platform, claudeDesktopFolder(platform, env), "claude_desktop_config.json"),
    configFolder: claudeDesktopFolder,
    update: claudeDesktopUpdate,
  },
];

export function clientById(id: string): ClientDefinition | undefined {
  return clients.find((client) => client.id === id);
}
