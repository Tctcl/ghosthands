import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "../config.js";
import { createCore, type Core, type CoreDeps } from "./create.js";

const CORE = fileURLToPath(new URL("./create.ts", import.meta.url));
const DRIVER_HOST = fileURLToPath(new URL("../drivers/host.ts", import.meta.url));
const APP = fileURLToPath(new URL("../index.ts", import.meta.url));

/** Everything a file loads when it runs. `import type` is gone by then, `import { type X }` is not. */
function loads(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const names = [
    ...code.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gm),
    ...code.matchAll(/\b(?:import|require)\(\s*["']([^"']+)["']/g),
  ];
  return names.flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

/** Each way from a file to Electron, as the chain of files that leads there. */
function waysToElectron(entry: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const visit = (file: string, chain: readonly string[]): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const name of loads(readFileSync(file, "utf8"))) {
      if (/^electron($|[-/])/.test(name)) found.push([...chain, name].join(" > "));
      if (!name.startsWith(".")) continue;
      const path = resolve(dirname(file), name.replace(/\?.*$/, ""));
      const next = [path.replace(/\.js$/, ".ts"), path, `${path}.ts`].find((candidate) => existsSync(candidate));
      if (next === undefined) throw new Error(`${file} imports ${name}, which was not found.`);
      if (next.endsWith(".ts")) visit(next, [...chain, name]);
    }
  };
  visit(entry, [entry]);
  return found;
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (address !== null && typeof address === "object" ? done(address.port) : fail(new Error("No port."))));
    });
  });
}

describe("the core without Electron", () => {
  let core: Core | undefined;
  let folder: string | undefined;

  afterEach(() => {
    core?.stop();
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  });

  it("never loads Electron, also not through another file", () => {
    expect(waysToElectron(CORE)).toEqual([]);
    expect(waysToElectron(DRIVER_HOST)).toEqual([]);
  });

  it("would notice Electron", () => {
    expect(waysToElectron(APP)).not.toEqual([]);
    expect(loads(`import { type App } from "electron";`)).toEqual(["electron"]);
    expect(loads(`import type { App } from "electron";`)).toEqual([]);
    expect(loads(`const app = await import("electron");`)).toEqual(["electron"]);
  });

  it("starts in plain Node and only lets agents with a token in", async () => {
    folder = mkdtempSync(join(tmpdir(), "ghosthands-core-"));
    const port = await freePort();
    core = createCore(depsIn(folder, port));
    await core.listen();
    expect(core.hub.state().listening).toBe(true);

    const ask = (token: string): Promise<Response> =>
      fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
        }),
      });
    expect((await ask("gh_wrong")).status).toBe(401);
    expect((await ask(core.openTokens().token)).status).toBe(200);
  });
});

function depsIn(dataDir: string, port: number): CoreDeps {
  const nothing = (): void => undefined;
  const missing = join(dataDir, "missing");
  const cancelled = { ok: false as const, error: "No window.", cancelled: true };
  return {
    config: { ...parseConfig({}), adbPath: missing, mcpPort: port },
    dataDir,
    paths: {
      scrcpyServer: missing,
      screenReaderDex: missing,
      dualCameraDex: missing,
      phoneAudioDex: missing,
      windowsAudioHelper: missing,
      cameraHelper: missing,
      desktopHelper: missing,
      agentTools: join(dataDir, "agent-tools.json"),
      downloads: dataDir,
      temp: dataDir,
    },
    pinCipher: { encrypt: (text) => Buffer.from(text), decrypt: (data) => data.toString() },
    tokenCipher: () => undefined,
    helperRoom: { run: () => Promise.reject(new Error("No window.")), close: nothing },
    startTextReader: () => {
      throw new Error("Not needed here.");
    },
    usage: {
      endpoint: "",
      environment: () => {
        throw new Error("Not needed here.");
      },
      crashedLastTime: false,
    },
    choose: {
      folder: () => Promise.resolve(cancelled),
      switchFolder: () => Promise.resolve(cancelled),
      switchFiles: () => Promise.resolve(cancelled),
    },
    trace: { screen: nothing, camera: nothing, dualCamera: nothing },
    pane: {
      screen: nothing,
      control: nothing,
      media: nothing,
      askPicture: () => false,
      camera: nothing,
      dualCamera: nothing,
      audio: nothing,
      agents: nothing,
      browsers: nothing,
      apps: nothing,
      ownBrowsers: nothing,
      copyText: nothing,
      clipboard: { read: () => Promise.resolve(""), write: () => Promise.resolve() },
    },
  };
}
