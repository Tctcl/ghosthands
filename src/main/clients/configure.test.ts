import { describe, expect, it } from "vitest";
import { configureClients, detectClients, previewClient, removeClients, type ConfigureFs } from "./configure.js";
import type { ClientEnv, ClientPlatform, McpConnection } from "./clients.js";

interface MemoryFs extends ConfigureFs {
  readonly files: Map<string, string>;
  readonly dirs: Set<string>;
  readonly writes: { readonly path: string; readonly text: string }[];
}

function memoryFs(options: { readonly files?: Record<string, string>; readonly dirs?: readonly string[] } = {}): MemoryFs {
  const files = new Map(Object.entries(options.files ?? {}));
  const dirs = new Set(options.dirs ?? []);
  const writes: { readonly path: string; readonly text: string }[] = [];
  return {
    files,
    dirs,
    writes,
    exists: (path) => files.has(path) || dirs.has(path),
    readText: (path) => files.get(path),
    writeText: (path, text) => {
      writes.push({ path, text });
      files.set(path, text);
    },
    makeDir: (path) => {
      dirs.add(path);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  return recordOf(value);
}

function recordOf(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Expected an object.");
  return value;
}

function fileText(files: ReadonlyMap<string, string>, path: string): string {
  const text = files.get(path);
  if (text === undefined) throw new Error(`Expected a file at ${path}.`);
  return text;
}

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
const platform: ClientPlatform = "linux";
const env: ClientEnv = { homeDir: "/home/ada" };
const cursorFile = "/home/ada/.cursor/mcp.json";
const cursorDir = "/home/ada/.cursor";

describe("detectClients", () => {
  it("marks a client detected when its config folder or file exists", () => {
    const fs = memoryFs({
      dirs: [cursorDir, "/home/ada/.claude", "/home/ada/.config/Claude"],
      files: { "/home/ada/.gemini/settings.json": "{}" },
    });
    const info = detectClients({ platform, env, fs });
    const byId = new Map(info.map((client) => [client.id, client]));
    expect(byId.get("cursor")?.detected).toBe(true);
    expect(byId.get("claude-code")?.detected).toBe(true);
    expect(byId.get("gemini-cli")?.detected).toBe(true);
    expect(byId.get("codex")?.detected).toBe(false);
    expect(byId.get("opencode")?.detected).toBe(false);
    expect(byId.get("vscode")?.detected).toBe(false);
    expect(byId.get("claude-desktop")?.detected).toBe(true);
    expect(byId.get("claude-desktop")?.supported).toBe(true);
  });

  it("detects Claude Code from its user config file", () => {
    const fs = memoryFs({ files: { "/home/ada/.claude.json": "{}" } });
    const claude = detectClients({ platform, env, fs }).find((client) => client.id === "claude-code");
    expect(claude?.detected).toBe(true);
  });
});

describe("configureClients", () => {
  it("creates a new config file when none exists", () => {
    const fs = memoryFs();
    const results = configureClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results).toHaveLength(1);
    expect(results[0]?.ok).toBe(true);
    expect(results[0]?.message).toContain(`Created ${cursorFile}`);
    expect(fs.dirs.has(cursorDir)).toBe(true);
    expect(fs.files.has(`${cursorFile}.ghosthands-backup`)).toBe(false);
    expect(fs.writes.map((write) => write.path)).toEqual([cursorFile]);
    expect(parseObject(fileText(fs.files, cursorFile))["mcpServers"]).toEqual({
      ghosthands: {
        url: connection.url,
        headers: { Authorization: `Bearer ${connection.token}` },
      },
    });
  });

  it("writes a backup first, then updates while keeping other servers", () => {
    const original = `${JSON.stringify(
      {
        mcpServers: {
          other: { command: "other-server", args: ["--flag"] },
          ghosthands: { url: "http://old.example/mcp" },
        },
      },
      null,
      2,
    )}\n`;
    const fs = memoryFs({ files: { [cursorFile]: original }, dirs: [cursorDir] });
    const results = configureClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(true);
    expect(results[0]?.message).toContain(`Updated ${cursorFile}`);
    expect(results[0]?.message).toContain(`${cursorFile}.ghosthands-backup`);
    expect(fs.writes.map((write) => write.path)).toEqual([`${cursorFile}.ghosthands-backup`, cursorFile]);
    expect(fs.files.get(`${cursorFile}.ghosthands-backup`)).toBe(original);
    const servers = recordOf(parseObject(fileText(fs.files, cursorFile))["mcpServers"]);
    expect(servers["other"]).toEqual({ command: "other-server", args: ["--flag"] });
    expect(servers["ghosthands"]).toEqual({
      url: connection.url,
      headers: { Authorization: `Bearer ${connection.token}` },
    });
  });

  it("refuses an invalid JSON config and changes nothing", () => {
    const broken = "{ not json";
    const fs = memoryFs({ files: { [cursorFile]: broken }, dirs: [cursorDir] });
    const results = configureClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.message).toMatch(/not valid JSON/);
    expect(fs.files.get(cursorFile)).toBe(broken);
    expect(fs.files.has(`${cursorFile}.ghosthands-backup`)).toBe(false);
    expect(fs.writes).toEqual([]);
  });

  it("writes Claude Desktop's stdio bridge config and refuses unknown clients without writing", () => {
    const fs = memoryFs({ dirs: ["/home/ada/.config/Claude"] });
    const results = configureClients(["claude-desktop", "nope"], { platform, env, connection: () => ({ ...connection, launcher }), fs });
    expect(results.map((result) => [result.id, result.ok])).toEqual([
      ["claude-desktop", true],
      ["nope", false],
    ]);
    const file = "/home/ada/.config/Claude/claude_desktop_config.json";
    expect(parseObject(fileText(fs.files, file))["mcpServers"]).toEqual({
      ghosthands: {
        command: launcher.command,
        args: launcher.args,
        env: { ...launcher.env, GHOSTHANDS_TOKEN: connection.token, GHOSTHANDS_MCP_URL: connection.url },
      },
    });
    expect(results[1]?.message).toContain("Unknown MCP client");
  });

  it("handles several clients and reports each result", () => {
    const fs = memoryFs({ dirs: [cursorDir, "/home/ada/.gemini"] });
    const results = configureClients(["cursor", "claude-desktop", "gemini-cli"], {
      platform,
      env,
      connection: () => ({ ...connection, launcher }),
      fs,
    });
    expect(results.map((result) => [result.id, result.ok])).toEqual([
      ["cursor", true],
      ["claude-desktop", true],
      ["gemini-cli", true],
    ]);
    expect(fs.files.has(cursorFile)).toBe(true);
    expect(fs.files.has("/home/ada/.gemini/settings.json")).toBe(true);
  });

  it("uses Windows app data paths for VS Code", () => {
    const winEnv: ClientEnv = {
      homeDir: "C:\\Users\\Ada",
      appData: "C:\\Users\\Ada\\AppData\\Roaming",
    };
    const file = "C:\\Users\\Ada\\AppData\\Roaming\\Code\\User\\mcp.json";
    const fs = memoryFs({ files: { [file]: '{"servers":{}}\n' } });
    const results = configureClients(["vscode"], { platform: "win32", env: winEnv, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(true);
    expect(fs.files.get(`${file}.ghosthands-backup`)).toBe('{"servers":{}}\n');
    expect(parseObject(fileText(fs.files, file))["servers"]).toEqual({
      ghosthands: {
        type: "http",
        url: connection.url,
        headers: { Authorization: `Bearer ${connection.token}` },
      },
    });
  });
});

describe("client list state", () => {
  it("reports the config path, configured and up-to-date state", () => {
    const fs = memoryFs({
      dirs: [cursorDir, "/home/ada/.codex"],
      files: {
        [cursorFile]: `${JSON.stringify(
          {
            mcpServers: {
              other: { command: "other" },
              ghosthands: {
                url: connection.url,
                headers: { Authorization: `Bearer ${connection.token}` },
              },
            },
          },
          null,
          2,
        )}\n`,
        "/home/ada/.codex/config.toml": [
          "[mcp_servers.ghosthands]",
          'url = "http://old.example/mcp"',
          'http_headers = { Authorization = "Bearer old" }',
          "",
        ].join("\n"),
      },
    });
    const info = detectClients({ platform, env, fs, connection: () => connection });
    const cursor = info.find((client) => client.id === "cursor");
    expect(cursor).toMatchObject({
      detected: true,
      configPath: cursorFile,
      configured: true,
      upToDate: true,
    });
    const codex = info.find((client) => client.id === "codex");
    expect(codex).toMatchObject({
      detected: true,
      configPath: "/home/ada/.codex/config.toml",
      configured: true,
      upToDate: false,
    });
    const gemini = info.find((client) => client.id === "gemini-cli");
    expect(gemini).toMatchObject({ configured: false, upToDate: false, configPath: "/home/ada/.gemini/settings.json" });
  });

  it("reports broken config files as not configured without throwing", () => {
    const fs = memoryFs({ files: { [cursorFile]: "{ broken" }, dirs: [cursorDir] });
    const cursor = detectClients({ platform, env, fs, connection: () => connection }).find((client) => client.id === "cursor");
    expect(cursor).toMatchObject({ detected: true, configured: false, upToDate: false });
  });
});

describe("config preview", () => {
  it("previews a new file, an update and a removal without writing", () => {
    const fs = memoryFs();
    const created = previewClient("cursor", "setup", { platform, env, connection: () => connection, fs });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.exists).toBe(false);
    expect(created.before).toBeUndefined();
    expect(created.backupPath).toBeUndefined();
    expect(created.changed).toBe(true);
    expect(created.after).toContain('"ghosthands"');
    expect(fs.writes).toEqual([]);

    const original = `${JSON.stringify(
      {
        theme: "dark",
        mcpServers: {
          other: { command: "other" },
          ghosthands: { url: "http://old.example/mcp" },
        },
      },
      null,
      2,
    )}\n`;
    const existingFs = memoryFs({ files: { [cursorFile]: original }, dirs: [cursorDir] });
    const updated = previewClient("cursor", "setup", { platform, env, connection: () => connection, fs: existingFs });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.exists).toBe(true);
    expect(updated.before).toBe(original);
    expect(updated.backupPath).toBe(`${cursorFile}.ghosthands-backup`);
    expect(updated.after).toContain(connection.url);
    expect(existingFs.writes).toEqual([]);

    const removed = previewClient("cursor", "remove", { platform, env, connection: () => connection, fs: existingFs });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.before).toBe(original);
    expect(parseObject(removed.after ?? "{}")["mcpServers"]).toEqual({ other: { command: "other" } });
    expect(parseObject(removed.after ?? "{}")["theme"]).toBe("dark");
    expect(removed.changed).toBe(true);
  });

  it("explains invalid JSON in a preview result", () => {
    const fs = memoryFs({ files: { [cursorFile]: "{ broken" }, dirs: [cursorDir] });
    const preview = previewClient("cursor", "setup", { platform, env, connection: () => connection, fs });
    expect(preview.ok).toBe(false);
    expect(preview.ok ? "" : preview.error).toMatch(/not valid JSON/);
    const remove = previewClient("cursor", "remove", { platform, env, connection: () => connection, fs });
    expect(remove.ok).toBe(false);
  });
});

describe("removeClients", () => {
  it("removes only the ghosthands entry, keeps other settings and writes a backup", () => {
    const original = `${JSON.stringify(
      {
        theme: "dark",
        mcpServers: {
          other: { command: "other" },
          ghosthands: { url: connection.url },
        },
      },
      null,
      2,
    )}\n`;
    const fs = memoryFs({ files: { [cursorFile]: original }, dirs: [cursorDir] });
    const results = removeClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(true);
    expect(results[0]?.message).toContain(`Removed Ghosthands from ${cursorFile}`);
    expect(fs.writes.map((write) => write.path)).toEqual([`${cursorFile}.ghosthands-backup`, cursorFile]);
    expect(fs.files.get(`${cursorFile}.ghosthands-backup`)).toBe(original);
    const parsed = parseObject(fileText(fs.files, cursorFile));
    expect(parsed["theme"]).toBe("dark");
    expect(parsed["mcpServers"]).toEqual({ other: { command: "other" } });
  });

  it("removes the container when ghosthands was the only entry", () => {
    const fs = memoryFs({
      files: { [cursorFile]: `${JSON.stringify({ mcpServers: { ghosthands: { url: connection.url } } })}\n` },
      dirs: [cursorDir],
    });
    const results = removeClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(true);
    expect(parseObject(fileText(fs.files, cursorFile))).toEqual({});
  });

  it("refuses when there is nothing to remove", () => {
    const fs = memoryFs({ files: { [cursorFile]: "{}\n" }, dirs: [cursorDir] });
    const results = removeClients(["cursor"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.message).toMatch(/not set up/);
    expect(fs.writes).toEqual([]);
  });

  it("removes only the Codex ghosthands table and keeps other text", () => {
    const original = [
      'model = "o3"',
      "",
      "[mcp_servers.other]",
      'command = "other"',
      "",
      "[mcp_servers.ghosthands]",
      `url = "${connection.url}"`,
      'http_headers = { Authorization = "Bearer ghosthands" }',
      "",
      "[mcp_servers.third]",
      'command = "third"',
      "",
    ].join("\n");
    const codexFile = "/home/ada/.codex/config.toml";
    const fs = memoryFs({ files: { [codexFile]: original }, dirs: ["/home/ada/.codex"] });
    const preview = previewClient("codex", "remove", { platform, env, connection: () => connection, fs });
    expect(preview.ok).toBe(true);
    expect(preview.ok ? preview.after : undefined).toBe(
      ['model = "o3"', "", "[mcp_servers.other]", 'command = "other"', "", "[mcp_servers.third]", 'command = "third"', ""].join("\n"),
    );
    const results = removeClients(["codex"], { platform, env, connection: () => connection, fs });
    expect(results[0]?.ok).toBe(true);
    expect(fs.files.get(codexFile)).not.toContain("ghosthands");
    expect(fs.files.get(codexFile)).toContain('[mcp_servers.other]\ncommand = "other"');
  });
});
