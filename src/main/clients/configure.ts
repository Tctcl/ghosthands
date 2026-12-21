import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  clients,
  type ClientDefinition,
  type ClientEnv,
  type ClientId,
  type ClientPlatform,
  type McpConnection,
} from "./clients.js";

/** Filesystem calls configure needs. Inject a fake in tests. */
export interface ConfigureFs {
  exists(path: string): boolean;
  readText(path: string): string | undefined;
  writeText(path: string, text: string): void;
  makeDir(path: string): void;
}

/** The real filesystem, for the main process. */
export const nodeConfigureFs: ConfigureFs = {
  exists: (path) => existsSync(path),
  readText: (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
  writeText: (path, text) => writeFileSync(path, text, "utf8"),
  makeDir: (path) => mkdirSync(path, { recursive: true }),
};

export interface DetectOptions {
  readonly platform: ClientPlatform;
  readonly env: ClientEnv;
  readonly fs: ConfigureFs;
}

export interface ClientInfo {
  readonly id: ClientId;
  readonly name: string;
  readonly detected: boolean;
  readonly supported: boolean;
  readonly reason?: string;
}

export interface ConfigureOptions extends DetectOptions {
  readonly connection: McpConnection;
}

export interface ClientResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

function existsSafe(fs: ConfigureFs, path: string): boolean {
  try {
    return fs.exists(path);
  } catch {
    return false;
  }
}

function summarize(client: ClientDefinition, detected: boolean): ClientInfo {
  if (client.reason === undefined) {
    return { id: client.id, name: client.name, detected, supported: client.supported };
  }
  return { id: client.id, name: client.name, detected, supported: client.supported, reason: client.reason };
}

/** Lists every client and whether its config folder (or config file) is present. */
export function detectClients(options: DetectOptions): ClientInfo[] {
  return clients.map((client) => {
    const folder = client.configFolder(options.platform, options.env);
    const file = client.configPath(options.platform, options.env);
    const detected = existsSafe(options.fs, folder) || existsSafe(options.fs, file);
    return summarize(client, detected);
  });
}

function parentDir(platform: ClientPlatform, path: string): string {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index <= 0 ? path : path.slice(0, index);
}

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.endsWith(".") ? message : `${message}.`;
}

function configureClient(client: ClientDefinition, options: ConfigureOptions): ClientResult {
  if (!client.supported) {
    return {
      id: client.id,
      ok: false,
      message: client.reason ?? `${client.name} is not supported yet.`,
    };
  }

  const file = client.configPath(options.platform, options.env);
  const backup = `${file}.ghosthands-backup`;

  let existing: string | undefined;
  try {
    existing = options.fs.readText(file);
  } catch (error) {
    return {
      id: client.id,
      ok: false,
      message: `Could not read ${file}: ${describeError(error)} Check that the file is readable, then try again.`,
    };
  }

  const edit = client.update(existing, options.connection);
  if (!edit.ok) {
    return { id: client.id, ok: false, message: edit.error };
  }

  try {
    options.fs.makeDir(parentDir(options.platform, file));
    if (existing !== undefined) options.fs.writeText(backup, existing);
    options.fs.writeText(file, edit.text);
  } catch (error) {
    return {
      id: client.id,
      ok: false,
      message: `Could not write ${file}: ${describeError(error)} Check that the folder is writable, then try again.`,
    };
  }

  return {
    id: client.id,
    ok: true,
    message: existing !== undefined ? `Updated ${file}. A backup is at ${backup}.` : `Created ${file}.`,
  };
}

/** Adds Ghosthands to the chosen clients. Each existing file gets a backup before it changes. */
export function configureClients(ids: readonly string[], options: ConfigureOptions): ClientResult[] {
  return ids.map((id) => {
    const client = clients.find((candidate) => candidate.id === id);
    if (client === undefined) {
      return { id, ok: false, message: `Unknown MCP client "${id}". Pick one from the list.` };
    }
    return configureClient(client, options);
  });
}
