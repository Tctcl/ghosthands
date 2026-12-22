import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildZip } from "../../platform-tools/zip-fixture.js";
import { hasTitleTakeoverKey } from "./homebrew.js";
import { SwitchService } from "./service.js";
import { FakeByteSocket } from "./test-socket.js";
import type { OpenSocketOptions, SocketOpener } from "./tcp.js";

const ZIP = buildZip([{ name: "atmosphere/package3", data: "package3" }]);
const FUSEE = Buffer.from("fusee");

function atmospherePayload(zipSize: number, fuseeSize: number) {
  return {
    tag_name: "1.8.0",
    assets: [
      {
        name: "atmosphere-1.8.0-master-abc.zip",
        size: zipSize,
        browser_download_url: "https://github.com/Atmosphere-NX/Atmosphere/releases/download/1.8.0/atmosphere-1.8.0-master-abc.zip",
      },
      {
        name: "fusee.bin",
        size: fuseeSize,
        browser_download_url: "https://github.com/Atmosphere-NX/Atmosphere/releases/download/1.8.0/fusee.bin",
      },
    ],
  };
}

function fakeFtpOpen(uploads: Buffer[]): SocketOpener {
  let pendingData: FakeByteSocket | undefined;
  return async (options: OpenSocketOptions) => {
    if (options.port !== 5000) {
      const data = pendingData;
      pendingData = undefined;
      if (data === undefined) throw new Error("No pending data socket.");
      return data;
    }
    return new FakeByteSocket({
      incoming: "220 ftpd ready\r\n",
      onWrite: (data, socket) => {
        const command = data.toString("utf8").replace(/\r?\n$/, "");
        if (command.startsWith("USER ")) socket.push("331 Password\r\n");
        else if (command.startsWith("PASS ")) socket.push("230 Logged in\r\n");
        else if (command === "TYPE I") socket.push("200 Binary\r\n");
        else if (command.startsWith("MKD ")) socket.push("257 Created\r\n");
        else if (command === "EPSV") {
          pendingData = new FakeByteSocket({
            onWrite: (chunk) => {
              uploads.push(Buffer.from(chunk));
            },
          });
          socket.push("229 Entering Extended Passive Mode (|||50001|)\r\n");
        } else if (command.startsWith("STOR ")) {
          socket.push("150 Opening\r\n");
          socket.push("226 Complete\r\n");
        } else socket.push("500 Unknown\r\n");
      },
    });
  };
}

describe("Switch service", () => {
  it("requires the user to choose a PC folder before writing files", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        fetchJson: async () => atmospherePayload(ZIP.length, FUSEE.length),
        fetchAsset: async (url) =>
          url.endsWith("fusee.bin")
            ? new Response(FUSEE, { status: 200, headers: { "content-length": String(FUSEE.length) } })
            : new Response(ZIP, { status: 200, headers: { "content-length": String(ZIP.length) } }),
      });
      const before = await service.copyFromSwitch("192.168.1.50", "/switch/app.nro", "app.nro");
      expect(before).toMatchObject({ ok: false, error: expect.stringContaining("Choose a folder") });

      expect(await service.chooseFolder()).toEqual({ ok: true, path: root });
      const installed = await service.installSd("atmosphere");
      expect(installed).toMatchObject({
        ok: true,
        version: "1.8.0",
        files: ["atmosphere/package3", "bootloader/payloads/fusee.bin"],
      });
      expect(readFileSync(join(root, "atmosphere", "package3"), "utf8")).toBe("package3");
      expect(readFileSync(join(root, "bootloader", "payloads", "fusee.bin"), "utf8")).toBe("fusee");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects path escapes and installing non-nro files", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      let opened = 0;
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        open: async () => {
          opened += 1;
          throw new Error("Should not open a connection.");
        },
      });
      await service.chooseFolder();
      const escape = await service.copyFromSwitch("192.168.1.50", "/switch/a.txt", "../escape.txt");
      expect(escape).toMatchObject({ ok: false, error: expect.stringContaining("relative path") });
      writeFileSync(join(root, "app.zip"), "zip");
      const wrongKind = await service.installHomebrew("192.168.1.50", "app.zip");
      expect(wrongKind).toMatchObject({ ok: false, error: expect.stringContaining(".nro") });
      expect(opened).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("installs a homebrew .nro into /switch/ from the chosen folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      writeFileSync(join(root, "app.nro"), "homebrew");
      const uploads: Buffer[] = [];
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        open: fakeFtpOpen(uploads),
      });
      await service.chooseFolder();
      const result = await service.installHomebrew("192.168.1.50", "app.nro");
      expect(result).toMatchObject({ ok: true, files: 1, bytes: 8 });
      expect(uploads.map((chunk) => chunk.toString("utf8")).join("")).toBe("homebrew");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function dropRequest(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: "127.0.0.1", port }, () => {
        socket.write("DROP / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
        socket.end();
      });
      socket.resume();
      socket.on("close", () => resolve());
      socket.on("error", reject);
    });
  }

  it("serves picked game files over LAN HTTP and sends the Awoo URL list", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      writeFileSync(join(root, "game.nsp"), "0123456789");
      let sentPort: number | undefined;
      const open: SocketOpener = async (options: OpenSocketOptions) => {
        if (options.port !== 2000) throw new Error(`Unexpected port ${options.port}`);
        return new FakeByteSocket({
          onWrite: (data) => {
            const length = data.readUInt32BE(0);
            const text = data.subarray(4, 4 + length).toString("utf8");
            const first = text.split("\n")[0] ?? "";
            sentPort = Number(new URL(first).port);
            setTimeout(() => {
              if (sentPort !== undefined) void dropRequest(sentPort);
            }, 10);
          },
        });
      };
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        lanAddress: "127.0.0.1",
        open,
        networkInstallTimeoutMs: 2_000,
      });
      await service.chooseFolder();
      const result = await service.networkInstall("192.168.1.50", ["game.nsp"]);
      expect(result).toMatchObject({ ok: true, files: 1, bytes: 10 });
      expect(sentPort).toBeGreaterThan(0);
      const port = sentPort ?? 0;
      await expect(fetch(`http://127.0.0.1:${port}/0/game.nsp`)).rejects.toThrow(/fetch failed|ECONNREFUSED/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("requires the user to pick install files and stops the server on timeout", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        lanAddress: "127.0.0.1",
        networkInstallTimeoutMs: 20,
        open: async () => new FakeByteSocket(),
      });
      const none = await service.networkInstall("192.168.1.50", undefined);
      expect(none).toMatchObject({ ok: false, error: expect.stringContaining("Pick the files") });

      writeFileSync(join(root, "game.xci"), "cart");
      await service.chooseFolder();
      const timedOut = await service.networkInstall("192.168.1.50", ["game.xci"]);
      expect(timedOut).toMatchObject({ ok: false, error: expect.stringContaining("did not finish") });

      const chosen = await new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        chooseFiles: async () => ({
          ok: true,
          files: [{ name: "game.xci", path: join(root, "game.xci"), size: 4 }],
        }),
        lanAddress: "127.0.0.1",
        networkInstallTimeoutMs: 20,
        open: async () => new FakeByteSocket(),
      }).chooseInstallFiles();
      expect(chosen).toMatchObject({ ok: true, files: [{ name: "game.xci" }] });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("installs a user-selected sigpatch zip into atmosphere/ only after target checks", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      const archive = buildZip([
        { name: "manifest.json", data: JSON.stringify({ atmosphere: "1.8.0", firmware: "19.0.0" }) },
        { name: "atmosphere/exefs_patches/a.nip", data: "patch" },
        { name: "bootloader/other.bin", data: "skip" },
      ]);
      writeFileSync(join(root, "patches.zip"), archive);
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        installedAtmosphereVersion: "1.8.0",
        installedFirmwareVersion: "19.0.0",
        fetchAsset: async () =>
          new Response(archive, { status: 200, headers: { "content-length": String(archive.length) } }),
      });
      await service.chooseFolder();
      const local = await service.installSigpatches({ localPath: "patches.zip" });
      expect(local).toMatchObject({ ok: true, files: ["atmosphere/exefs_patches/a.nip"], skipped: 2 });
      expect(readFileSync(join(root, "atmosphere", "exefs_patches", "a.nip"), "utf8")).toBe("patch");
      expect(existsSync(join(root, "bootloader", "other.bin"))).toBe(false);

      const remote = await service.installSigpatches({ url: "https://example.com/patches.zip" });
      expect(remote).toMatchObject({ ok: true });
      const insecure = await service.installSigpatches({ url: "http://example.com/patches.zip" });
      expect(insecure).toMatchObject({ ok: false, error: expect.stringContaining("https") });
      const both = await service.installSigpatches({ localPath: "patches.zip", url: "https://example.com/p.zip" });
      expect(both).toMatchObject({ ok: false, error: expect.stringContaining("not both") });

      const wrong = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        installedAtmosphereVersion: "1.7.0",
        installedFirmwareVersion: "19.0.0",
      });
      await wrong.chooseFolder();
      const mismatch = await wrong.installSigpatches({ localPath: "patches.zip" });
      expect(mismatch).toMatchObject({ ok: false, error: expect.stringContaining("targets Atmosphere 1.8.0") });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const HBMENU_RELEASE = {
    tag_name: "v2.4.4",
    assets: [
      {
        name: "hbmenu.nro",
        size: 4,
        browser_download_url: "https://github.com/switchbrew/nx-hbmenu/releases/download/v2.4.4/hbmenu.nro",
      },
    ],
  };

  it("fixes hbmenu.nro and the title takeover key, and opens hbmenu through sys-botbase", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      let fetched = 0;
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        fetchJson: async () => {
          fetched += 1;
          return HBMENU_RELEASE;
        },
        fetchAsset: async () =>
          new Response(Buffer.from("nro!"), { status: 200, headers: { "content-length": "4" } }),
      });
      await service.chooseFolder();
      const fixed = await service.fixHomebrew();
      expect(fixed).toMatchObject({ ok: true });
      expect(readFileSync(join(root, "hbmenu.nro"), "utf8")).toBe("nro!");
      const ini = readFileSync(join(root, "atmosphere", "config", "override_config.ini"), "utf8");
      expect(hasTitleTakeoverKey(ini)).toBe(true);
      expect(fetched).toBe(1);

      const commands: string[] = [];
      const botbase = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        sleep: async () => undefined,
        open: async () =>
          new FakeByteSocket({
            onWrite: (data) => {
              commands.push(data.toString("utf8").trim());
            },
          }),
      });
      const opened = await botbase.openHomebrewMenu("192.168.1.50");
      expect(opened).toMatchObject({ ok: true });
      expect(commands).toEqual(["press R", "click HOME", "click A", "release R"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("runs Switch doctor checks and reports missing modules and files", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-service-"));
    try {
      const service = new SwitchService({
        chooseFolder: async () => ({ ok: true, path: root }),
        open: async () => {
          throw new Error("offline");
        },
        fetchJson: async () => {
          throw new Error("offline");
        },
      });
      await service.chooseFolder();
      const checks = await service.doctorChecks("192.168.1.50");
      expect(checks.map((check) => check.id)).toEqual([
        "switch_sys_botbase",
        "switch_sysdvr",
        "switch_ftpd",
        "switch_hbmenu",
        "switch_takeover_key",
        "switch_atmosphere_current",
      ]);
      expect(checks.find((check) => check.id === "switch_sys_botbase")?.status).toBe("fail");
      expect(checks.find((check) => check.id === "switch_hbmenu")?.status).toBe("fail");
      expect(checks.find((check) => check.id === "switch_atmosphere_current")?.status).toBe("warn");
      await expect(service.doctorRunCheck("192.168.1.50", "nope")).rejects.toThrow(/Unknown Switch check/);
      await expect(service.doctorFix("192.168.1.50", "nope")).rejects.toThrow(/Unknown Switch fix/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
