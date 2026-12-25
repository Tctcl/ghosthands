import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import type { Device } from "../../shared/devices.js";
import {
  copyFileToPhoneInputSchema,
  listFilesInputSchema,
  readFileInputSchema,
} from "../../shared/actions/schemas.js";
import { PermissionStore, type PermissionFile } from "./permission-store.js";
import {
  AGENT_FOLDER_NAME,
  MAX_IMAGE_FILE_BYTES,
  MAX_LIST_ENTRIES,
  MAX_TEXT_FILE_BYTES,
  PhoneFiles,
  isPlainPcFileName,
  sanitizePcFileName,
  uniquePcName,
} from "./phone-files.js";

const DEVICE: Device = { serial: "SERIAL1", state: "device", model: "Pixel_8" };

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ghosthands-files-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function line(options: { name: string; size?: number; kind?: "file" | "directory"; modified?: string }): string {
  const modified = options.modified ?? "2026-10-27 09:35";
  if (options.kind === "directory") {
    return `drwxrws--- 6 u0_a238 media_rw 3452 ${modified} ${options.name}/`;
  }
  return `-rw-rw---- 1 u0_a238 media_rw ${String(options.size ?? 12)} ${modified} ${options.name}`;
}

function agentFolder(downloads: string): string {
  const folder = join(downloads, AGENT_FOLDER_NAME);
  mkdirSync(folder, { recursive: true });
  return folder;
}

describe("PC file names", () => {
  it("accepts only plain file names", () => {
    for (const good of ["photo.jpg", "notes 2026.txt", ".nomedia", "a-b_c.tar.gz"]) {
      expect(isPlainPcFileName(good)).toBe(true);
    }
    for (const bad of [
      "",
      ".",
      "..",
      "a..b",
      "../secret.txt",
      "folder/file.txt",
      "folder\\file.txt",
      "C:\\secret.txt",
      "C:secret.txt",
      "CON",
      "con.txt",
      "NUL",
      "COM1.log",
      "LPT9",
      "trailing.",
      "trailing ",
      "ads:stream",
      "bad<name",
      "bad|name",
      "bad?name",
      "bad*name",
      " leading",
      "line\nbreak",
    ]) {
      expect(isPlainPcFileName(bad)).toBe(false);
    }
  });

  it("cleans phone names into plain PC names and adds (2) on a collision", () => {
    expect(sanitizePcFileName("CON")).toBe("_CON");
    expect(sanitizePcFileName("nul.txt")).toBe("_nul.txt");
    expect(sanitizePcFileName("a:b?.png")).toBe("a_b_.png");
    expect(sanitizePcFileName("trailing. ")).toBe("trailing");
    expect(sanitizePcFileName("..")).toBe("file");
    expect(sanitizePcFileName("a..txt")).toBe("a.txt");
    for (const raw of ["CON", "NUL.txt", "C:\\evil", "a:b", " dots. ", "x".repeat(300)]) {
      expect(isPlainPcFileName(sanitizePcFileName(raw))).toBe(true);
    }
    const taken = new Set(["photo.jpg", "photo (2).jpg"]);
    expect(uniquePcName("photo.jpg", (name) => taken.has(name))).toBe("photo (3).jpg");
    expect(uniquePcName("notes", (name) => name === "notes")).toBe("notes (2)");
  });
});

describe("file action schemas", () => {
  it("validates phone paths, defaults and copy_file_to_phone choices", () => {
    expect(listFilesInputSchema.parse({})).toEqual({ path: "/sdcard" });
    expect(listFilesInputSchema.safeParse({ path: "/sdcard/../data" }).success).toBe(false);
    expect(readFileInputSchema.safeParse({ path: "/data/secret" }).success).toBe(false);
    expect(readFileInputSchema.safeParse({ path: "/sdcard/note.txt" }).success).toBe(true);
    expect(copyFileToPhoneInputSchema.parse({ file: "note.txt" })).toEqual({
      file: "note.txt",
      path: "/sdcard/Download",
    });
    expect(copyFileToPhoneInputSchema.safeParse({ file: "a.txt", text: "x", name: "a.txt" }).success).toBe(false);
    expect(copyFileToPhoneInputSchema.safeParse({ text: "x" }).success).toBe(false);
    expect(copyFileToPhoneInputSchema.safeParse({ file: "a.txt", name: "a.txt" }).success).toBe(false);
    expect(copyFileToPhoneInputSchema.safeParse({ text: "x", name: "a.txt", overwrite: true }).success).toBe(true);
    expect(copyFileToPhoneInputSchema.safeParse({ file: "a.txt", path: "/sdcard/../x" }).success).toBe(false);
  });

  it("remembers the files capability separately and parses it from disk", () => {
    const file: PermissionFile & { text: string | undefined } = {
      text: undefined,
      read: () => file.text,
      write: (text: string) => {
        file.text = text;
      },
    };
    const store = new PermissionStore(file, () => new Date("2026-12-21T12:00:00.000Z"));
    store.grant("ci", "SERIAL1", "Pixel 8", "files");
    const loaded = new PermissionStore(file, () => new Date("2026-12-21T12:00:00.000Z"));
    expect(loaded.allows("ci", "SERIAL1", "files")).toBe(true);
    expect(loaded.allows("ci", "SERIAL1", "view")).toBe(false);
    expect(loaded.allows("ci", "SERIAL1", "control")).toBe(false);
  });
});

describe("phone-files listing and reading", () => {
  it("lists up to 500 entries with sizes and modified times and marks the rest truncated", async () => {
    const downloads = tempDir();
    const output = [line({ name: "DCIM", kind: "directory" })]
      .concat(
        Array.from({ length: MAX_LIST_ENTRIES }, (_, index) =>
          line({ name: `file-${String(index).padStart(4, "0")}.txt`, size: index + 1 }),
        ),
      )
      .join("\n");
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from(output));
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    const listed = await files.listFiles(DEVICE, "/sdcard");
    expect(listed.path).toBe("/sdcard");
    expect(listed.truncated).toBe(true);
    expect(listed.entries).toHaveLength(MAX_LIST_ENTRIES);
    expect(listed.entries[1]).toMatchObject({
      name: "file-0000.txt",
      path: "/sdcard/file-0000.txt",
      kind: "file",
      size: 1,
      modified: "2026-10-27 09:35",
    });
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "ls", "-lAp", "'/sdcard/'"],
      expect.objectContaining({ timeoutMs: 15_000 }),
    );
  });

  it("rejects unsafe paths before calling adb", async () => {
    const downloads = tempDir();
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from(""));
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    await expect(files.listFiles(DEVICE, "/sdcard/../data")).rejects.toThrow(/under \/sdcard/);
    await expect(files.readFile(DEVICE, "/data/local")).rejects.toThrow(/under \/sdcard/);
    await expect(files.copyFileToPc(DEVICE, "/sdcard/a\nb")).rejects.toThrow(/under \/sdcard/);
    expect(runAdb).not.toHaveBeenCalled();
  });

  it("reads text up to 200 KB and images up to 4 MB, and points bigger or other files to copy_file_to_pc", async () => {
    const downloads = tempDir();
    const calls: string[][] = [];
    const listing = [
      line({ name: "note.txt", size: 5 }),
      line({ name: "edge.txt", size: MAX_TEXT_FILE_BYTES }),
      line({ name: "big.txt", size: MAX_TEXT_FILE_BYTES + 1 }),
      line({ name: "pic.png", size: 4 }),
      line({ name: "big.png", size: MAX_IMAGE_FILE_BYTES + 1 }),
      line({ name: "clip.mp4", size: 4 }),
      line({ name: "binary.txt", size: 4 }),
    ].join("\n");
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args.includes("ls")) return Buffer.from(listing);
      if (args.some((arg) => arg.startsWith("head "))) {
        const path = args.at(-1) ?? "";
        if (path.includes("edge.txt")) return Buffer.alloc(MAX_TEXT_FILE_BYTES, "a");
        if (path.includes("binary.txt")) return Buffer.from([1, 0, 2, 0]);
        return Buffer.from("hello");
      }
      if (args.some((arg) => arg.startsWith("cat "))) return Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });

    const text = await files.readFile(DEVICE, "/sdcard/note.txt");
    expect(text).toMatchObject({ kind: "text", text: "hello", path: "/sdcard/note.txt" });
    const edge = await files.readFile(DEVICE, "/sdcard/edge.txt");
    expect(edge.kind).toBe("text");
    expect(edge.kind === "text" ? edge.text.length : -1).toBe(MAX_TEXT_FILE_BYTES);

    const image = await files.readFile(DEVICE, "/sdcard/pic.png");
    expect(image).toMatchObject({ kind: "image", mimeType: "image/png", size: 4 });
    expect(image.kind === "image" ? Array.from(image.data) : []).toEqual([0x89, 0x50, 0x4e, 0x47]);

    calls.length = 0;
    await expect(files.readFile(DEVICE, "/sdcard/big.txt")).rejects.toThrow(/copy_file_to_pc/);
    await expect(files.readFile(DEVICE, "/sdcard/big.png")).rejects.toThrow(/copy_file_to_pc/);
    await expect(files.readFile(DEVICE, "/sdcard/clip.mp4")).rejects.toThrow(/copy_file_to_pc/);
    expect(calls.some((args) => args.some((arg) => /^(head|cat) /.test(arg)))).toBe(false);
    await expect(files.readFile(DEVICE, "/sdcard/binary.txt")).rejects.toThrow(/copy_file_to_pc/);
    await expect(files.readFile(DEVICE, "/sdcard/missing.txt")).rejects.toThrow(/No file .*missing\.txt/);
  });
});

describe("copy_file_to_pc", () => {
  it("copies into Downloads/Ghosthands, cleans the name and never replaces a PC file", async () => {
    const downloads = tempDir();
    const listing = [line({ name: "photo.jpg", size: 7 }), line({ name: "CON", size: 3 })].join("\n");
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from("List of devices attached\nSERIAL1  device model:Pixel_8\n");
      if (args.includes("ls")) return Buffer.from(listing);
      if (args.includes("pull")) {
        const destination = args.at(-1) ?? "";
        const source = args.at(-2) ?? "";
        writeFileSync(destination, source.endsWith("CON") ? "con" : "content");
        return Buffer.from("");
      }
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });

    const first = await files.copyFileToPc(DEVICE, "/sdcard/photo.jpg");
    expect(first.path).toBe(join(downloads, AGENT_FOLDER_NAME, "photo.jpg"));
    expect(first.name).toBe("photo.jpg");
    expect(readFileSync(first.path, "utf8")).toBe("content");
    const second = await files.copyFileToPc(DEVICE, "/sdcard/photo.jpg");
    expect(second.path).toBe(join(downloads, AGENT_FOLDER_NAME, "photo (2).jpg"));
    expect(readFileSync(first.path, "utf8")).toBe("content");

    const reserved = await files.copyFileToPc(DEVICE, "/sdcard/CON");
    expect(reserved.name).toBe("_CON");
    expect(isPlainPcFileName(reserved.name)).toBe(true);
    expect(readFileSync(reserved.path, "utf8")).toBe("con");
  });

  it("rejects files over 2 GB before pulling", async () => {
    const downloads = tempDir();
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("ls")) return Buffer.from(line({ name: "huge.bin", size: 2 * 1024 * 1024 * 1024 + 1 }));
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    await expect(files.copyFileToPc(DEVICE, "/sdcard/huge.bin")).rejects.toThrow(/up to 2 GB/);
    expect(runAdb.mock.calls.some(([args]) => args.includes("pull"))).toBe(false);
  });

  it("removes a half-written PC file when the copy times out", async () => {
    const downloads = tempDir();
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("ls")) return Buffer.from(line({ name: "photo.jpg", size: 7 }));
      if (args.includes("pull")) {
        const destination = args.at(-1) ?? "";
        writeFileSync(destination, "half");
        throw new Error("adb timed out after 600000 ms.");
      }
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    await expect(files.copyFileToPc(DEVICE, "/sdcard/photo.jpg")).rejects.toThrow(/timed out/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("refuses a Ghosthands folder that links outside Downloads", async () => {
    const downloads = tempDir();
    const outside = tempDir();
    try {
      symlinkSync(outside, join(downloads, AGENT_FOLDER_NAME), process.platform === "win32" ? "junction" : "dir");
    } catch {
      return;
    }
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("ls")) return Buffer.from(line({ name: "photo.jpg", size: 7 }));
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    expect(() => files.agentFolder()).toThrow(/links outside Downloads/);
    await expect(files.copyFileToPc(DEVICE, "/sdcard/photo.jpg")).rejects.toThrow(/links outside Downloads/);
  });
});

function setupPhone(options: { listing?: string; pushError?: Error } = {}) {
  const downloads = tempDir();
  const calls: string[][] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    calls.push([...args]);
    if (args.includes("ls")) return Buffer.from(options.listing ?? "");
    if (args.includes("push")) {
      if (options.pushError !== undefined) throw options.pushError;
      return Buffer.from("");
    }
    if (args.includes("rm")) return Buffer.from("");
    return Buffer.from("");
  });
  const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
  return { downloads, files, calls, runAdb };
}

describe("copy_file_to_phone", () => {
  it("copies a plain file from the agent folder into the target folder", async () => {
    const downloads = tempDir();
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args.includes("ls")) return Buffer.from("");
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    await expect(files.copyFileToPhone(DEVICE, { file: "note.txt", path: "/sdcard/Documents" })).rejects.toThrow(
      /No file named note\.txt/,
    );

    writeFileSync(join(agentFolder(downloads), "note.txt"), "hello phone", "utf8");
    calls.length = 0;
    const result = await files.copyFileToPhone(DEVICE, { file: "note.txt", path: "/sdcard/Documents" });
    expect(result).toMatchObject({
      device: DEVICE,
      name: "note.txt",
      path: "/sdcard/Documents/note.txt",
      size: 11,
    });
    const push = calls.find((args) => args.includes("push"));
    expect(push).toEqual([
      "-s",
      "SERIAL1",
      "push",
      join(downloads, AGENT_FOLDER_NAME, "note.txt"),
      expect.stringMatching(/^\/sdcard\/Documents\/\.ghosthands-[\w-]+\.part$/),
    ]);
    expect(calls.at(-1)?.at(-1)).toBe(`[ ! -e '/sdcard/Documents/note.txt' ] && mv -f '${push?.at(-1)}' '/sdcard/Documents/note.txt'`);
  });

  it("copies text under the requested phone name and leaves nothing on the PC", async () => {
    const { downloads, files, calls } = setupPhone();
    const result = await files.copyFileToPhone(DEVICE, {
      text: "secret content",
      name: "message.txt",
      path: "/sdcard/Download",
    });
    expect(result.path).toBe("/sdcard/Download/message.txt");
    expect(calls.at(-1)?.at(-1)).toContain("'/sdcard/Download/message.txt'");
    expect(calls.flat().join(" ")).not.toContain("secret content");
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("refuses an existing target unless overwrite is true, and never overwrites a folder", async () => {
    const { downloads, files, calls } = setupPhone({ listing: line({ name: "note.txt", size: 5 }) });
    writeFileSync(join(agentFolder(downloads), "note.txt"), "new", "utf8");
    await expect(files.copyFileToPhone(DEVICE, { file: "note.txt" })).rejects.toThrow(/already exists/);
    expect(calls.some((args) => args.includes("push"))).toBe(false);
    await files.copyFileToPhone(DEVICE, { file: "note.txt", overwrite: true });
    expect(calls.some((args) => args.includes("push"))).toBe(true);

    const folder = setupPhone({ listing: line({ name: "docs", kind: "directory" }) });
    writeFileSync(join(agentFolder(folder.downloads), "docs"), "new", "utf8");
    await expect(folder.files.copyFileToPhone(DEVICE, { file: "docs", overwrite: true })).rejects.toThrow(/folder named docs/);
  });

  it("rejects unsafe names and links outside the agent folder", async () => {
    const { downloads, files, calls } = setupPhone();
    for (const name of ["../secret.txt", "folder/a.txt", "folder\\a.txt", "C:evil.txt", "CON", "NUL", "note.", "note ", "a:b", "COM1.txt", " leading"]) {
      await expect(files.copyFileToPhone(DEVICE, { file: name })).rejects.toThrow(/plain file name/);
      await expect(files.copyFileToPhone(DEVICE, { text: "x", name })).rejects.toThrow(/plain file name/);
    }
    expect(calls.some((args) => args.includes("push") || args.includes("ls"))).toBe(false);

    const outside = tempDir();
    const secret = join(outside, "secret.txt");
    writeFileSync(secret, "do not read", "utf8");
    try {
      symlinkSync(secret, join(agentFolder(downloads), "link.txt"), "file");
    } catch {
      return;
    }
    await expect(files.copyFileToPhone(DEVICE, { file: "link.txt" })).rejects.toThrow(/links outside the Ghosthands folder/);
    expect(calls.some((args) => args.includes("push"))).toBe(false);
  });

  it("removes a half-written copy and never touches the file it would replace", async () => {
    const created = setupPhone({ pushError: new Error("adb timed out after 600000 ms.") });
    writeFileSync(join(agentFolder(created.downloads), "note.txt"), "new", "utf8");
    await expect(created.files.copyFileToPhone(DEVICE, { file: "note.txt" })).rejects.toThrow(/timed out/);
    expect(created.calls.at(-1)?.slice(2, 5)).toEqual(["shell", "rm", "-f"]);
    expect(created.calls.at(-1)?.at(-1)).toMatch(/\.part'$/);

    const replaced = setupPhone({
      listing: line({ name: "note.txt", size: 5 }),
      pushError: new Error("adb timed out after 600000 ms."),
    });
    writeFileSync(join(agentFolder(replaced.downloads), "note.txt"), "new", "utf8");
    await expect(replaced.files.copyFileToPhone(DEVICE, { file: "note.txt", overwrite: true })).rejects.toThrow(
      /timed out/,
    );
    expect(replaced.calls.filter((args) => !args.includes("ls")).flat().join(" ")).not.toContain("/sdcard/Download/note.txt");
  });

  it("removes its local text file and the half-written phone file when a text copy fails", async () => {
    const { downloads, files, calls } = setupPhone({ pushError: new Error("phone disconnected") });
    await expect(files.copyFileToPhone(DEVICE, { text: "x", name: "note.txt" })).rejects.toThrow(/phone disconnected/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
    expect(calls.some((args) => args.includes("rm"))).toBe(true);
  });
});

describe("phone-files cancellation", () => {
  it("stops a running copy on abort and removes the half-written PC file", async () => {
    const downloads = tempDir();
    const controller = new AbortController();
    let started: (() => void) | undefined;
    const pullStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("ls")) return Buffer.from(line({ name: "video.bin", size: 100 }));
      if (args.includes("pull")) {
        const destination = args.at(-1) ?? "";
        writeFileSync(destination, "partial");
        started?.();
        return await new Promise<Buffer>(() => undefined);
      }
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    const copy = files.copyFileToPc(DEVICE, "/sdcard/video.bin", { signal: controller.signal });
    await pullStarted;
    controller.abort(new Error("The user paused. "));
    await expect(copy).rejects.toThrow(/paused/);
    expect(readdirSync(join(downloads, AGENT_FOLDER_NAME))).toEqual([]);
  });

  it("removes a half-written phone file when a push is stopped", async () => {
    const downloads = tempDir();
    writeFileSync(join(agentFolder(downloads), "note.txt"), "new", "utf8");
    const controller = new AbortController();
    const calls: string[][] = [];
    let started: (() => void) | undefined;
    const pushStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args.includes("ls")) return Buffer.from("");
      if (args.includes("push")) {
        started?.();
        return await new Promise<Buffer>(() => undefined);
      }
      return Buffer.from("");
    });
    const files = new PhoneFiles({ runAdb, downloadsDir: downloads });
    const copy = files.copyFileToPhone(DEVICE, { file: "note.txt" }, { signal: controller.signal });
    await pushStarted;
    controller.abort(new Error("The agent disconnected."));
    await expect(copy).rejects.toThrow(/disconnected/);
    expect(calls.at(-1)?.slice(2, 5)).toEqual(["shell", "rm", "-f"]);
    expect(calls.at(-1)?.at(-1)).toMatch(/\.part'$/);
  });
});
