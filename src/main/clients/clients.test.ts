import { describe, expect, it } from "vitest";
import {
  clientById,
  clients,
  type ClientDefinition,
  type ClientEnv,
  type ConfigEdit,
  type McpConnection,
} from "./clients.js";

/** The program agents start. */
const launcher = {
  command: "C:\\Ghosthands\\Ghosthands.exe",
  args: ["C:\\Ghosthands\\bridge.js", "--tools", "C:\\data\\agent-tools.json"],
  env: { ELECTRON_RUN_AS_NODE: "1" },
};
const connection: McpConnection = {
  url: "http://127.0.0.1:47110/mcp",
  token: "gh_test-token",
};

function mustClient(id: string): ClientDefinition {
  const client = clientById(id);
  if (client === undefined) throw new Error(`Missing client: ${id}`);
  return client;
}

function editedText(client: ClientDefinition, existing: string | undefined, to: McpConnection = connection): string {
  const result = client.update(existing, to);
  if (!result.ok) throw new Error(result.error);
  return result.text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  return recordOf(value);
}

function recordOf(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Expected a JSON object.");
  return value;
}

function errorOf(edit: ConfigEdit): string {
  if (edit.ok) throw new Error("Expected the edit to fail.");
  return edit.error;
}

const winEnv: ClientEnv = {
  homeDir: "C:\\Users\\Ada",
  appData: "C:\\Users\\Ada\\AppData\\Roaming",
  localAppData: "C:\\Users\\Ada\\AppData\\Local",
};
const macEnv: ClientEnv = { homeDir: "/Users/ada" };
const linuxEnv: ClientEnv = { homeDir: "/home/ada" };

const jsonClients: readonly {
  readonly id: string;
  readonly key: string;
  readonly entry: Record<string, unknown>;
}[] = [
  {
    id: "claude-code",
    key: "mcpServers",
    entry: { type: "http", url: connection.url, headers: { Authorization: `Bearer ${connection.token}` } },
  },
  {
    id: "opencode",
    key: "mcp",
    entry: {
      type: "remote",
      url: connection.url,
      headers: { Authorization: `Bearer ${connection.token}` },
      enabled: true,
    },
  },
  {
    id: "cursor",
    key: "mcpServers",
    entry: { url: connection.url, headers: { Authorization: `Bearer ${connection.token}` } },
  },
  {
    id: "vscode",
    key: "servers",
    entry: { type: "http", url: connection.url, headers: { Authorization: `Bearer ${connection.token}` } },
  },
  {
    id: "gemini-cli",
    key: "mcpServers",
    entry: { httpUrl: connection.url, headers: { Authorization: `Bearer ${connection.token}` } },
  },
];

describe("client definitions", () => {
  it("lists every client, with Claude Desktop supported through the stdio bridge", () => {
    expect(clients.map((client) => client.id)).toEqual([
      "claude-code",
      "codex",
      "opencode",
      "cursor",
      "vscode",
      "gemini-cli",
      "claude-desktop",
    ]);
    expect(clients.map((client) => client.name)).toEqual([
      "Claude Code",
      "Codex",
      "OpenCode",
      "Cursor",
      "VS Code",
      "Gemini CLI",
      "Claude Desktop",
    ]);
    expect(clients.every((client) => client.supported)).toBe(true);
  });

  it("finds config files on Windows, macOS and Linux", () => {
    expect(mustClient("claude-code").configPath("win32", winEnv)).toBe("C:\\Users\\Ada\\.claude.json");
    expect(mustClient("codex").configPath("win32", winEnv)).toBe("C:\\Users\\Ada\\.codex\\config.toml");
    expect(mustClient("opencode").configPath("win32", winEnv)).toBe(
      "C:\\Users\\Ada\\.config\\opencode\\opencode.json",
    );
    expect(mustClient("cursor").configPath("win32", winEnv)).toBe("C:\\Users\\Ada\\.cursor\\mcp.json");
    expect(mustClient("vscode").configPath("win32", winEnv)).toBe(
      "C:\\Users\\Ada\\AppData\\Roaming\\Code\\User\\mcp.json",
    );
    expect(mustClient("gemini-cli").configPath("win32", winEnv)).toBe("C:\\Users\\Ada\\.gemini\\settings.json");
    expect(mustClient("claude-desktop").configPath("win32", winEnv)).toBe(
      "C:\\Users\\Ada\\AppData\\Roaming\\Claude\\claude_desktop_config.json",
    );

    expect(mustClient("claude-code").configPath("darwin", macEnv)).toBe("/Users/ada/.claude.json");
    expect(mustClient("codex").configPath("darwin", macEnv)).toBe("/Users/ada/.codex/config.toml");
    expect(mustClient("opencode").configPath("darwin", macEnv)).toBe("/Users/ada/.config/opencode/opencode.json");
    expect(mustClient("cursor").configPath("darwin", macEnv)).toBe("/Users/ada/.cursor/mcp.json");
    expect(mustClient("vscode").configPath("darwin", macEnv)).toBe(
      "/Users/ada/Library/Application Support/Code/User/mcp.json",
    );
    expect(mustClient("gemini-cli").configPath("darwin", macEnv)).toBe("/Users/ada/.gemini/settings.json");
    expect(mustClient("claude-desktop").configPath("darwin", macEnv)).toBe(
      "/Users/ada/Library/Application Support/Claude/claude_desktop_config.json",
    );

    expect(mustClient("claude-code").configPath("linux", linuxEnv)).toBe("/home/ada/.claude.json");
    expect(mustClient("codex").configPath("linux", linuxEnv)).toBe("/home/ada/.codex/config.toml");
    expect(mustClient("opencode").configPath("linux", linuxEnv)).toBe("/home/ada/.config/opencode/opencode.json");
    expect(mustClient("cursor").configPath("linux", linuxEnv)).toBe("/home/ada/.cursor/mcp.json");
    expect(mustClient("vscode").configPath("linux", linuxEnv)).toBe("/home/ada/.config/Code/User/mcp.json");
    expect(mustClient("gemini-cli").configPath("linux", linuxEnv)).toBe("/home/ada/.gemini/settings.json");
    expect(mustClient("claude-desktop").configPath("linux", linuxEnv)).toBe(
      "/home/ada/.config/Claude/claude_desktop_config.json",
    );
  });

  it("falls back to LOCALAPPDATA when APPDATA is missing on Windows", () => {
    const env: ClientEnv = { homeDir: "C:\\Users\\Ada", localAppData: "D:\\Profiles\\Ada\\Local" };
    expect(mustClient("vscode").configPath("win32", env)).toBe("D:\\Profiles\\Ada\\Local\\Code\\User\\mcp.json");
    expect(mustClient("claude-desktop").configPath("win32", env)).toBe(
      "D:\\Profiles\\Ada\\Local\\Claude\\claude_desktop_config.json",
    );
  });
});

describe("JSON config editors", () => {
  for (const testCase of jsonClients) {
    it(`creates and updates ${testCase.id} with 2-space JSON`, () => {
      const client = mustClient(testCase.id);
      const created = editedText(client, undefined);
      expect(created.endsWith("\n")).toBe(true);
      expect(created).toContain(`\n  "${testCase.key}": {\n    "ghosthands": {\n`);
      expect(parseObject(created)[testCase.key]).toEqual({ ghosthands: testCase.entry });

      const existing = `${JSON.stringify(
        {
          theme: "dark",
          [testCase.key]: {
            other: { command: "other-server", args: ["--flag"] },
            ghosthands: { url: "http://old.example/mcp" },
          },
        },
        null,
        2,
      )}\n`;
      const updated = editedText(client, existing);
      const parsed = parseObject(updated);
      expect(parsed["theme"]).toBe("dark");
      expect(Object.keys(parsed)).toEqual(["theme", testCase.key]);
      const container = recordOf(parsed[testCase.key]);
      expect(Object.keys(container)).toEqual(["other", "ghosthands"]);
      expect(container["other"]).toEqual({ command: "other-server", args: ["--flag"] });
      expect(container["ghosthands"]).toEqual(testCase.entry);
    });
  }

  it("refuses invalid JSON, non-object roots and non-object server maps", () => {
    for (const testCase of jsonClients) {
      const client = mustClient(testCase.id);
      const invalid = client.update("{ not json", connection);
      expect(invalid.ok).toBe(false);
      expect(errorOf(invalid)).toMatch(/not valid JSON/);

      const rootArray = client.update("[]\n", connection);
      expect(rootArray.ok).toBe(false);
      expect(errorOf(rootArray)).toMatch(/JSON object/);

      const badMap = client.update(`{"${testCase.key}": []}\n`, connection);
      expect(badMap.ok).toBe(false);
      expect(errorOf(badMap)).toContain(`"${testCase.key}"`);
    }
  });
});

describe("Codex TOML editor", () => {
  const codex = mustClient("codex");
  const table = [
    "[mcp_servers.ghosthands]",
    'url = "http://127.0.0.1:47110/mcp"',
    'http_headers = { Authorization = "Bearer gh_test-token" }',
  ].join("\n");

  it("creates the ghosthands table", () => {
    expect(editedText(codex, undefined)).toBe(`${table}\n`);
    expect(editedText(codex, "")).toBe(`${table}\n`);
  });

  it("appends the table and keeps existing text byte-for-byte", () => {
    const existing = 'model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\n';
    expect(editedText(codex, existing)).toBe(`${existing}\n${table}\n`);

    const noTrailingNewline = 'model = "o3"';
    expect(editedText(codex, noTrailingNewline)).toBe(`${noTrailingNewline}\n\n${table}\n`);
  });

  it("replaces only the ghosthands table and keeps surrounding sections", () => {
    const existing = [
      'model = "o3"',
      "",
      "[mcp_servers.other]",
      'command = "other"',
      "",
      "[mcp_servers.ghosthands]",
      'url = "http://old.example/mcp"',
      'http_headers = { Authorization = "Bearer old" }',
      "",
      "[mcp_servers.third]",
      'command = "third"',
      "",
    ].join("\n");
    const expected = existing.replace(
      '[mcp_servers.ghosthands]\nurl = "http://old.example/mcp"\nhttp_headers = { Authorization = "Bearer old" }\n',
      `${table}\n`,
    );
    expect(editedText(codex, existing)).toBe(expected);
  });

  it("removes old child tables of the ghosthands server", () => {
    const existing = [
      "[mcp_servers.ghosthands]",
      'url = "http://old.example/mcp"',
      "",
      "[mcp_servers.ghosthands.http_headers]",
      'Authorization = "Bearer old"',
      "",
      "[mcp_servers.other]",
      'command = "other"',
      "",
    ].join("\n");
    expect(editedText(codex, existing)).toBe(`${table}\n\n[mcp_servers.other]\ncommand = "other"\n`);
  });

  it("keeps CRLF line endings when replacing", () => {
    const existing = 'model = "o3"\r\n';
    const crlfTable = table.replaceAll("\n", "\r\n");
    expect(editedText(codex, existing)).toBe(`${existing}\r\n${crlfTable}\r\n`);
  });
});

describe("Claude Desktop", () => {
  const desktopEntry = {
    command: launcher.command,
    args: launcher.args,
    env: {
      ...launcher.env,
      GHOSTHANDS_TOKEN: connection.token,
      GHOSTHANDS_MCP_URL: connection.url,
    },
  };

  it("writes a stdio bridge command and token into its JSON config", () => {
    const desktop = mustClient("claude-desktop");
    const created = editedText(desktop, undefined, { ...connection, launcher });
    expect(parseObject(created)).toEqual({ mcpServers: { ghosthands: desktopEntry } });

    const existing = `${JSON.stringify(
      { mcpServers: { other: { command: "other" }, ghosthands: { command: "old" } }, theme: "dark" },
      null,
      2,
    )}\n`;
    const updated = parseObject(editedText(desktop, existing, { ...connection, launcher }));
    expect(updated["theme"]).toBe("dark");
    expect(updated["mcpServers"]).toEqual({
      other: { command: "other" },
      ghosthands: desktopEntry,
    });
  });

  it("refuses broken JSON", () => {
    const edit = mustClient("claude-desktop").update("{ broken", { ...connection, launcher });
    expect(edit.ok).toBe(false);
    expect(errorOf(edit)).toMatch(/not valid JSON/);
  });
});

describe("agents that start Ghosthands themselves", () => {
  const started = { ...connection, launcher };
  const entryOf = (id: Parameters<typeof mustClient>[0], ...path: string[]): unknown => {
    const edit = mustClient(id).update(undefined, started);
    if (!edit.ok) throw new Error(edit.error);
    return path.reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], parseObject(edit.text));
  };
  const env = { ...launcher.env, GHOSTHANDS_TOKEN: connection.token, GHOSTHANDS_MCP_URL: connection.url };
  const plain = { command: launcher.command, args: launcher.args, env };

  it("writes each client's own form of a local program", () => {
    expect(entryOf("claude-code", "mcpServers", "ghosthands")).toEqual({ type: "stdio", ...plain });
    expect(entryOf("vscode", "servers", "ghosthands")).toEqual({ type: "stdio", ...plain });
    expect(entryOf("cursor", "mcpServers", "ghosthands")).toEqual(plain);
    expect(entryOf("gemini-cli", "mcpServers", "ghosthands")).toEqual(plain);
    expect(entryOf("opencode", "mcp", "ghosthands")).toEqual({
      type: "local",
      command: [launcher.command, ...launcher.args],
      environment: env,
      enabled: true,
    });
  });

  it("writes Codex's table with escaped Windows paths", () => {
    const edit = mustClient("codex").update(undefined, started);
    expect(edit.ok && edit.text).toContain('command = "C:\\\\Ghosthands\\\\Ghosthands.exe"');
    expect(edit.ok && edit.text).toContain('ELECTRON_RUN_AS_NODE = "1", GHOSTHANDS_TOKEN = "gh_test-token"');
  });

  it("says what Claude Desktop needs when the app has no fixed place", () => {
    expect(mustClient("claude-desktop").update(undefined, connection)).toMatchObject({ ok: false, error: expect.stringContaining("installed version") });
  });
});
