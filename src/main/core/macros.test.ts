import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "../config.js";
import { createCore, type Core, type CoreDeps } from "./create.js";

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

describe("macros in the core", () => {
  let core: Core | undefined;
  let folder: string | undefined;

  afterEach(() => {
    core?.stop();
    core = undefined;
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  });

  it("opens browsers and programs through openSessionDevice and gives the hub the same runs", async () => {
    folder = mkdtempSync(join(tmpdir(), "ghosthands-macros-"));
    const port = await freePort();
    core = createCore(depsIn(folder, port));
    const saved = core.hub.saveMacro("user", "Shop", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "shop", kind: "browser" }],
    });
    const started = await core.macroRuns.start(
      { macroId: saved.id, devices: [{ slot: "shop", device: "new" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const finished = await core.macroRuns.wait(started.runId);
    expect(finished).toMatchObject({ state: "failed" });
    expect(finished.error).toMatch(/Browsers aren't turned on/);
  });
});
