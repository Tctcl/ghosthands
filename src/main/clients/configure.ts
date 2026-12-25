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
  /** The MCP endpoint and that client's own token, to tell whether an existing entry is up to date. */
  readonly connection?: (id: ClientId) => McpConnection;
}

export interface ClientInfo {
  readonly id: ClientId;
  readonly name: string;
  readonly detected: boolean;
  readonly supported: boolean;
  readonly reason?: string;
  readonly configPath: string;
  readonly configured: boolean;
  readonly upToDate: boolean;
}

export interface ConfigureOptions extends DetectOptions {
  readonly connection: (id: ClientId) => McpConnection;
}

export interface ClientResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

export type ClientConfigPreview =
  | {
      readonly ok: true;
      readonly id: string;
      readonly action: "setup" | "remove";
      readonly configPath: string;
      readonly exists: boolean;
      readonly before: string | undefined;
      readonly after: string | undefined;
      readonly backupPath: string | undefined;
      readonly changed: boolean;
    }
  | { readonly ok: false; readonly error: string };

function existsSafe(fs: ConfigureFs, path: string): boolean {
  try {
    return fs.exists(path);
  } catch {
    return false;
  }
}

function readSafe(fs: ConfigureFs, path: string): string | undefined {
  try {
    return fs.readText(path);
  } catch {
    return undefined;
  }
}

function summarize(client: ClientDefinition, detected: boolean, options: DetectOptions): ClientInfo {
  const configPath = client.configPath(options.platform, options.env);
  const existing = existsSafe(options.fs, configPath) ? readSafe(options.fs, configPath) : undefined;
  const configured = client.hasEntry(existing);
  let upToDate = configured;
  if (configured && options.connection !== undefined) {
    const edit = client.update(existing, options.connection(client.id));
    upToDate = edit.ok && edit.text === existing;
  }
  const base = {
    id: client.id,
    name: client.name,
    detected,
    supported: client.supported,
    configPath,
    configured,
    upToDate,
  };
  return client.reason === undefined ? base : { ...base, reason: client.reason };
}

/** Lists every client, whether its folder or config file exists, and whether Ghosthands is configured. */
export function detectClients(options: DetectOptions): ClientInfo[] {
  return clients.map((client) => {
    const folder = client.configFolder(options.platform, options.env);
    const file = client.configPath(options.platform, options.env);
    const detected = existsSafe(options.fs, folder) || existsSafe(options.fs, file);
    return summarize(client, detected, options);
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

function readError(client: ClientDefinition, file: string, error: unknown): ClientResult {
  return {
    id: client.id,
    ok: false,
    message: `Could not read ${file}: ${describeError(error)} Check that the file is readable, then try again.`,
  };
}

function applyEdit(
  client: ClientDefinition,
  options: ConfigureOptions,
  action: "setup" | "remove",
): ClientResult {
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
    return readError(client, file, error);
  }

  const edit = action === "setup" ? client.update(existing, options.connection(client.id)) : client.remove(existing);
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

  if (action === "remove") {
    return {
      id: client.id,
      ok: true,
      message: `Removed Ghosthands from ${file}. A backup is at ${backup}.`,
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
    return applyEdit(client, options, "setup");
  });
}

/** Removes Ghosthands from the chosen clients, backing up each file first. */
export function removeClients(ids: readonly string[], options: ConfigureOptions): ClientResult[] {
  return ids.map((id) => {
    const client = clients.find((candidate) => candidate.id === id);
    if (client === undefined) {
      return { id, ok: false, message: `Unknown MCP client "${id}". Pick one from the list.` };
    }
    return applyEdit(client, options, "remove");
  });
}

/** Builds the exact file edit for one client without writing anything. */
export function previewClient(
  id: string,
  action: "setup" | "remove",
  options: ConfigureOptions,
): ClientConfigPreview {
  const client = clients.find((candidate) => candidate.id === id);
  if (client === undefined) {
    return { ok: false, error: `Unknown MCP client "${id}". Pick one from the list.` };
  }
  if (!client.supported) {
    return { ok: false, error: client.reason ?? `${client.name} is not supported yet.` };
  }
  const file = client.configPath(options.platform, options.env);
  let existing: string | undefined;
  try {
    existing = options.fs.readText(file);
  } catch (error) {
    return {
      ok: false,
      error: `Could not read ${file}: ${describeError(error)} Check that the file is readable, then try again.`,
    };
  }
  const edit = action === "setup" ? client.update(existing, options.connection(client.id)) : client.remove(existing);
  if (!edit.ok) return { ok: false, error: edit.error };
  return {
    ok: true,
    id: client.id,
    action,
    configPath: file,
    exists: existing !== undefined,
    before: existing,
    after: edit.text,
    backupPath: existing !== undefined ? `${file}.ghosthands-backup` : undefined,
    changed: existing !== edit.text,
  };
}
