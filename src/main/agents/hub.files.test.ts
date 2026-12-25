import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { AdbRunner } from "../adb.js";
import { AGENT_FOLDER_NAME, MAX_LIST_ENTRIES } from "./phone-files.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const READY = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const NONE = "List of devices attached\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n  mIsPowered=true\n";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ghosthands-hub-files-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function listingLine(name: string, size: number): string {
  return `-rw-rw---- 1 u0_a238 media_rw ${size} 2026-10-27 09:35 ${name}`;
}

function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve: (() => void) | undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve: () => resolve?.() };
}

function setup(options: {
  readonly handler: (args: readonly string[]) => Promise<Buffer> | Buffer;
  readonly downloadsDir?: string;
  readonly phoneFilePollMs?: number;
}) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(READY);
    return await options.handler(args);
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
    },
    appendLog: (text) => log.push(text),
    screenshotMaxSide: 1280,
    ...(options.downloadsDir === undefined ? {} : { downloadsDir: options.downloadsDir }),
    ...(options.phoneFilePollMs === undefined ? {} : { phoneFilePollMs: options.phoneFilePollMs }),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, log, runAdb };
}

describe("hub file tools", () => {
  it("asks for the separate files permission and summarizes list and read without file contents", async () => {
    const downloads = tempDir();
    const listing = [
      listingLine("note.txt", 12),
      ...Array.from({ length: MAX_LIST_ENTRIES + 1 }, (_, index) =>
        listingLine(`file-${String(index).padStart(4, "0")}.txt`, 5),
      ),
    ].join("\n");
    const { hub, agent, events, log } = setup({
      downloadsDir: downloads,
      handler: (args) => {
        if (args.includes("ls")) return Buffer.from(listing);
        if (args.some((arg) => arg.startsWith("head "))) return Buffer.from("private text");
        return Buffer.from("");
      },
    });

    const listed = await hub.listFiles(agent, undefined);
    expect(listed.path).toBe("/sdcard");
    expect(listed.entries).toHaveLength(MAX_LIST_ENTRIES);
    expect(listed.truncated).toBe(true);
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "files")).toBe(true);
    expect(JSON.parse(log.at(-1) ?? "{}")).toMatchObject({ tool: "list_files", ok: true });
    expect(log.at(-1)).toContain("listed files in /sdcard");

    const read = await hub.readFile(agent, undefined, "/sdcard/note.txt");
    expect(read).toMatchObject({ kind: "text", text: "private text" });
    expect(log.at(-1)).toContain("read note.txt from the phone");
  });

  it("stops a running copy on pause and removes the half-written file", async () => {
    const downloads = tempDir();
    const started = deferred();
    const { hub, agent } = setup({
      downloadsDir: downloads,
      handler: async (args) => {
        if (args.includes("ls")) return Buffer.from(listingLine("video.bin", 100));
        if (args.includes("pull")) {
          const destination = args.at(-1) ?? "";
          writeFileSync(destination, "partial");
          started.resolve();
          return await new Promise<Buffer>(() => undefined);
        }
        return Buffer.from("");
      },
    });

    const copy = hub.copyFileToPc(agent, undefined, "/sdcard/video.bin");
    await started.promise;
    hub.setPaused(true);
    await expect(copy).rejects.toThrow(/paused all agents/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("stops a running copy when the agent disconnects and removes the half-written file", async () => {
    const downloads = tempDir();
    const started = deferred();
    const { hub, agent } = setup({
      downloadsDir: downloads,
      handler: async (args) => {
        if (args.includes("ls")) return Buffer.from(listingLine("video.bin", 100));
        if (args.includes("pull")) {
          writeFileSync(args.at(-1) ?? "", "partial");
          started.resolve();
          return await new Promise<Buffer>(() => undefined);
        }
        return Buffer.from("");
      },
    });

    const copy = hub.copyFileToPc(agent, undefined, "/sdcard/video.bin");
    await started.promise;
    hub.closeSession(agent);
    await expect(copy).rejects.toThrow(/agent disconnected/i);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("stops a running copy when the phone disconnects", async () => {
    const downloads = tempDir();
    const started = deferred();
    let devices = READY;
    const screens: ScreenControl = {
      isRunning: () => false,
      size: () => undefined,
      waitRunning: async () => undefined,
      input: () => undefined,
      startApp: () => undefined,
      pasteText: () => undefined,
    };
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(devices);
      if (args.includes("power")) return Buffer.from(AWAKE);
      if (args.includes("ls")) return Buffer.from(listingLine("video.bin", 100));
      if (args.includes("pull")) {
        writeFileSync(args.at(-1) ?? "", "partial");
        devices = NONE;
        started.resolve();
        return await new Promise<Buffer>(() => undefined);
      }
      return Buffer.from("");
    });
    const hub = new AgentHub({
      screens,
      runAdb,
      port: 47110,
      send: (event) => {
        if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      },
      appendLog: () => undefined,
      screenshotMaxSide: 1280,
      downloadsDir: downloads,
      phoneFilePollMs: 5,
    });
    const agent = hub.openSession(createSession("session-1"), "claude-code");

    const copy = hub.copyFileToPc(agent, undefined, "/sdcard/video.bin");
    await started.promise;
    await expect(copy).rejects.toThrow(/No device SERIAL1/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("removes a half-written file after an adb timeout", async () => {
    const downloads = tempDir();
    const { hub, agent, log } = setup({
      downloadsDir: downloads,
      handler: (args) => {
        if (args.includes("ls")) return Buffer.from(listingLine("video.bin", 100));
        if (args.includes("pull")) {
          writeFileSync(args.at(-1) ?? "", "partial");
          throw new Error("adb timed out after 600000 ms.");
        }
        return Buffer.from("");
      },
    });
    await expect(hub.copyFileToPc(agent, undefined, "/sdcard/video.bin")).rejects.toThrow(/timed out/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
    expect(JSON.parse(log.at(-1) ?? "{}")).toMatchObject({ tool: "copy_file_to_pc", ok: false });
  });

  it("keeps copied text out of the activity timeline and action log", async () => {
    const downloads = tempDir();
    const { hub, agent, events, log } = setup({
      downloadsDir: downloads,
      handler: (args) => {
        if (args.includes("ls")) return Buffer.from("");
        return Buffer.from("");
      },
    });
    const result = await hub.copyFileToPhone(agent, undefined, {
      text: "top secret content",
      name: "note.txt",
      path: "/sdcard/Download",
    });
    expect(result.path).toBe("/sdcard/Download/note.txt");
    const activity = events.filter((event) => event.kind === "activity");
    expect(activity).toHaveLength(1);
    const entry = activity[0]?.kind === "activity" ? activity[0].entry : undefined;
    expect(entry?.summary).toContain("note.txt");
    expect(entry?.summary).toContain("to the phone");
    expect(JSON.stringify(events)).not.toContain("top secret content");
    expect(log.join("")).not.toContain("top secret content");
  });

  it("records copy_file_to_pc and copy_file_to_phone directions with names only", async () => {
    const downloads = tempDir();
    const { hub, agent, events } = setup({
      downloadsDir: downloads,
      handler: (args) => {
        if (args.includes("ls")) return Buffer.from(listingLine("photo.jpg", 3));
        if (args.includes("pull")) {
          writeFileSync(args.at(-1) ?? "", "img");
          return Buffer.from("");
        }
        return Buffer.from("");
      },
    });
    const pulled = await hub.copyFileToPc(agent, undefined, "/sdcard/photo.jpg");
    expect(pulled.path).toContain("photo.jpg");
    const entry = events
      .filter((event) => event.kind === "activity")
      .at(-1);
    expect(entry?.kind === "activity" ? entry.entry.summary : "").toBe(
      "copied photo.jpg from the phone to the PC",
    );
  });
});
