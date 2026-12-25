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

/** A program an agent can start to reach Ghosthands. It also starts the app when it is closed. */
export interface AgentLauncher {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface McpConnection {
  /** The MCP endpoint, for example http://127.0.0.1:47110/mcp. */
  readonly url: string;
  /** The agent's token. It is sent as a Bearer token. */
  readonly token: string;
  /** Missing where the program has no fixed place, as in an AppImage. Agents then connect by address and the app must be open. */
  readonly launcher?: AgentLauncher | undefined;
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
  /** Removes only the ghosthands server entry, keeping everything else. */
  readonly remove: (existing: string | undefined) => ConfigEdit;
  /** True when the existing config has a ghosthands server entry. */
  readonly hasEntry: (existing: string | undefined) => boolean;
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

function jsonContainerKey(name: string, key: string, parsed: JsonParse): { readonly ok: true; readonly container: Record<string, unknown> } | { readonly ok: false; readonly error: string } {
  if (!parsed.ok) return parsed;
  const current = parsed.value[key];
  if (current !== undefined && !isRecord(current)) {
    return {
      ok: false,
      error: `The existing ${name} config has a "${key}" value that is not an object. Fix or remove the file, then try again.`,
    };
  }
  return { ok: true, container: current === undefined ? {} : { ...current } };
}

function jsonUpdater(
  name: string,
  key: string,
  entry: (connection: McpConnection) => Record<string, unknown>,
): (existing: string | undefined, connection: McpConnection) => ConfigEdit {
  return (existing, connection) => {
    const parsed = parseJsonConfig(existing, name);
    const result = jsonContainerKey(name, key, parsed);
    if (!result.ok) return result;
    const container: Record<string, unknown> = { ...result.container, ghosthands: entry(connection) };
    const base = parsed.ok ? parsed.value : {};
    const next: Record<string, unknown> = { ...base, [key]: container };
    return { ok: true, text: `${JSON.stringify(next, null, 2)}\n` };
  };
}

function jsonRemover(name: string, key: string): (existing: string | undefined) => ConfigEdit {
  return (existing) => {
    if (existing === undefined) {
      return { ok: false, error: `No ${name} config file was found. Nothing to remove.` };
    }
    const parsed = parseJsonConfig(existing, name);
    if (!parsed.ok) return parsed;
    const current = parsed.value[key];
    if (current === undefined || !isRecord(current) || !("ghosthands" in current)) {
      return { ok: false, error: `Ghosthands is not set up in ${name}. Nothing to remove.` };
    }
    const container: Record<string, unknown> = { ...current };
    delete container["ghosthands"];
    const next: Record<string, unknown> = { ...parsed.value };
    if (Object.keys(container).length === 0) delete next[key];
    else next[key] = container;
    return { ok: true, text: `${JSON.stringify(next, null, 2)}\n` };
  };
}

function jsonHasEntry(name: string, key: string): (existing: string | undefined) => boolean {
  return (existing) => {
    if (existing === undefined) return false;
    const parsed = parseJsonConfig(existing, name);
    if (!parsed.ok) return false;
    const current = parsed.value[key];
    return isRecord(current) && Object.prototype.hasOwnProperty.call(current, "ghosthands");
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

function launcherEnv(connection: McpConnection, launcher: AgentLauncher): Record<string, string> {
  return { ...launcher.env, GHOSTHANDS_TOKEN: connection.token, GHOSTHANDS_MCP_URL: connection.url };
}

/** The entry most clients share for a program they start, or the client's own entry for an address. */
function startOr(extra: Record<string, unknown>, byAddress: (connection: McpConnection) => Record<string, unknown>) {
  return (connection: McpConnection): Record<string, unknown> => {
    const { launcher } = connection;
    if (launcher === undefined) return byAddress(connection);
    return { ...extra, command: launcher.command, args: [...launcher.args], env: launcherEnv(connection, launcher) };
  };
}

function codexUpdate(existing: string | undefined, connection: McpConnection): ConfigEdit {
  const newline = existing !== undefined && existing.includes("\r\n") ? "\r\n" : "\n";
  const table = [
    "[mcp_servers.ghosthands]",
    ...(connection.launcher === undefined
      ? [`url = ${tomlString(connection.url)}`, `http_headers = { Authorization = ${tomlString(`Bearer ${connection.token}`)} }`]
      : [
          `command = ${tomlString(connection.launcher.command)}`,
          `args = [${connection.launcher.args.map(tomlString).join(", ")}]`,
          `env = { ${Object.entries(launcherEnv(connection, connection.launcher))
            .map(([key, value]) => `${key} = ${tomlString(value)}`)
            .join(", ")} }`,
        ]),
  ];
  return { ok: true, text: upsertTomlSection(existing, table, newline) };
}

function codexHasEntry(existing: string | undefined): boolean {
  if (existing === undefined || existing === "") return false;
  return splitTomlLines(existing).some((line) => GHOSTHANDS_HEADER.test(line.content));
}

function codexRemove(existing: string | undefined): ConfigEdit {
  if (existing === undefined) {
    return { ok: false, error: "No Codex config file was found. Nothing to remove." };
  }
  const lines = splitTomlLines(existing);
  const mainIndex = lines.findIndex((line) => GHOSTHANDS_HEADER.test(line.content));
  if (mainIndex === -1) {
    return { ok: false, error: "Ghosthands is not set up in Codex. Nothing to remove." };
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
  const before = lines.slice(0, mainIndex).map((line) => line.raw).join("");
  let afterLines = lines.slice(end);
  // Drop a duplicated blank separator between the text before and after the removed table.
  if (before.endsWith("\n\n") || before.endsWith("\r\n\r\n")) {
    const first = afterLines[0];
    if (first !== undefined && first.content.trim() === "") afterLines = afterLines.slice(1);
  }
  const after = afterLines.map((line) => line.raw).join("");
  return { ok: true, text: before + after };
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
  const { launcher } = connection;
  if (launcher === undefined) {
    return { ok: false, error: "Claude Desktop needs an installed version of Ghosthands. Use the .deb or .rpm package instead of the AppImage." };
  }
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
    command: launcher.command,
    args: [...launcher.args],
    env: launcherEnv(connection, launcher),
  };
  const next: Record<string, unknown> = { ...parsed.value, mcpServers: container };
  return { ok: true, text: `${JSON.stringify(next, null, 2)}\n` };
}

function claudeDesktopRemove(existing: string | undefined): ConfigEdit {
  return jsonRemover("Claude Desktop", "mcpServers")(existing);
}

function claudeDesktopHasEntry(existing: string | undefined): boolean {
  return jsonHasEntry("Claude Desktop", "mcpServers")(existing);
}

export const clients: readonly ClientDefinition[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".claude.json"),
    // The file sits directly in the home folder, so look for Claude Code's own folder.
    configFolder: (platform, env) => homeDir(platform, env, ".claude"),
    update: jsonUpdater(
      "Claude Code",
      "mcpServers",
      startOr({ type: "stdio" }, (connection) => ({ type: "http", url: connection.url, headers: bearer(connection) })),
    ),
    remove: jsonRemover("Claude Code", "mcpServers"),
    hasEntry: jsonHasEntry("Claude Code", "mcpServers"),
  },
  {
    id: "codex",
    name: "Codex",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".codex", "config.toml"),
    configFolder: (platform, env) => homeDir(platform, env, ".codex"),
    update: codexUpdate,
    remove: codexRemove,
    hasEntry: codexHasEntry,
  },
  {
    id: "opencode",
    name: "OpenCode",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".config", "opencode", "opencode.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".config", "opencode"),
    update: jsonUpdater("OpenCode", "mcp", (connection) =>
      connection.launcher === undefined
        ? { type: "remote", url: connection.url, headers: bearer(connection), enabled: true }
        : {
            type: "local",
            command: [connection.launcher.command, ...connection.launcher.args],
            environment: launcherEnv(connection, connection.launcher),
            enabled: true,
          },
    ),
    remove: jsonRemover("OpenCode", "mcp"),
    hasEntry: jsonHasEntry("OpenCode", "mcp"),
  },
  {
    id: "cursor",
    name: "Cursor",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".cursor", "mcp.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".cursor"),
    update: jsonUpdater("Cursor", "mcpServers", startOr({}, (connection) => ({ url: connection.url, headers: bearer(connection) }))),
    remove: jsonRemover("Cursor", "mcpServers"),
    hasEntry: jsonHasEntry("Cursor", "mcpServers"),
  },
  {
    id: "vscode",
    name: "VS Code",
    supported: true,
    configPath: (platform, env) => joinPath(platform, vscodeFolder(platform, env), "mcp.json"),
    configFolder: vscodeFolder,
    update: jsonUpdater(
      "VS Code",
      "servers",
      startOr({ type: "stdio" }, (connection) => ({ type: "http", url: connection.url, headers: bearer(connection) })),
    ),
    remove: jsonRemover("VS Code", "servers"),
    hasEntry: jsonHasEntry("VS Code", "servers"),
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    supported: true,
    configPath: (platform, env) => homeDir(platform, env, ".gemini", "settings.json"),
    configFolder: (platform, env) => homeDir(platform, env, ".gemini"),
    update: jsonUpdater("Gemini CLI", "mcpServers", startOr({}, (connection) => ({ httpUrl: connection.url, headers: bearer(connection) }))),
    remove: jsonRemover("Gemini CLI", "mcpServers"),
    hasEntry: jsonHasEntry("Gemini CLI", "mcpServers"),
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    supported: true,
    configPath: (platform, env) => joinPath(platform, claudeDesktopFolder(platform, env), "claude_desktop_config.json"),
    configFolder: claudeDesktopFolder,
    update: claudeDesktopUpdate,
    remove: claudeDesktopRemove,
    hasEntry: claudeDesktopHasEntry,
  },
];

export function clientById(id: string): ClientDefinition | undefined {
  return clients.find((client) => client.id === id);
}
