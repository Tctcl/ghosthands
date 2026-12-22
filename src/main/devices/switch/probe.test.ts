import { describe, expect, it } from "vitest";
import { SWITCH_ONLINE_BAN_WARNING } from "../../../shared/switch.js";
import { buildSwitchCapabilities, parseAtmosphereVersion, probeSwitch } from "./probe.js";
import { FakeByteSocket } from "./test-socket.js";
import type { OpenSocketOptions, SocketOpener } from "./tcp.js";

function fakeFtpControl(versionText: string): { open: SocketOpener; commands: string[] } {
  const commands: string[] = [];
  let pendingData: FakeByteSocket | undefined;
  const open: SocketOpener = async ({ port }: OpenSocketOptions) => {
    if (port === 50001) {
      const data = pendingData;
      pendingData = undefined;
      if (data === undefined) throw new Error("No pending FTP data socket.");
      return data;
    }
    return new FakeByteSocket({
      incoming: "220 ftpd ready\r\n",
      onWrite: (data, socket) => {
        const command = data.toString("utf8").replace(/\r?\n$/, "");
        commands.push(command);
        if (command.startsWith("USER ")) {
          socket.push("331 Password\r\n");
        } else if (command.startsWith("PASS ")) {
          socket.push("230 Logged in\r\n");
        } else if (command === "TYPE I") {
          socket.push("200 Binary\r\n");
        } else if (command === "EPSV") {
          pendingData = new FakeByteSocket({ incoming: versionText, ended: true });
          socket.push("229 Entering Extended Passive Mode (|||50001|)\r\n");
        } else if (command.startsWith("RETR ")) {
          socket.push("150 Opening\r\n");
          socket.push("226 Complete\r\n");
        } else {
          socket.push("500 Unknown\r\n");
        }
      },
    });
  };
  return { open, commands };
}

const onlySysBotbase: SocketOpener = async (options) => {
  if (options.port === 6000) return new FakeByteSocket({ incoming: "2.4.0\n" });
  throw new Error(`refused port ${options.port}`);
};

describe("Switch capability probe", () => {
  it("detects sys-botbase, SysDVR TCP and RTSP, ftpd and Atmosphere version", async () => {
    const { open: ftpOpen, commands } = fakeFtpControl("Atmosphere 1.8.0\n");
    const open: SocketOpener = async (options) => {
      if (options.port === 6000) return new FakeByteSocket({ incoming: "2.4.0\n" });
      if (options.port === 9911) return new FakeByteSocket({ incoming: "SysDVR|02\0" });
      if (options.port === 6666) {
        const socket = new FakeByteSocket({
          onWrite: (_data, self) => self.push("RTSP/1.0 200 OK\r\nCSeq: 1\r\n"),
        });
        return socket;
      }
      if (options.port === 5000 || options.port === 50001) return ftpOpen(options);
      throw new Error(`Unexpected port ${options.port}`);
    };
    const capabilities = await probeSwitch({ host: "192.168.1.50", open, timeoutMs: 100 });
    expect(capabilities.probe).toEqual({
      sysBotbaseVersion: "2.4.0",
      sysDvrModes: ["tcp-bridge", "rtsp"],
      ftpd: true,
      atmosphereVersion: "1.8.0",
    });
    expect(capabilities.actions.every((action) => action.available)).toBe(true);
    expect(capabilities.warning).toBe(SWITCH_ONLINE_BAN_WARNING);
    expect(commands).toContain("RETR /atmosphere/version.txt");
  });

  it("returns a partial capability list when only sys-botbase answers", async () => {
    const capabilities = await probeSwitch({ host: "192.168.1.50", open: onlySysBotbase, timeoutMs: 100 });
    expect(capabilities.probe).toEqual({ sysBotbaseVersion: "2.4.0" });
    const byId = new Map(capabilities.actions.map((action) => [action.id, action]));
    expect(byId.get("screenshot")?.available).toBe(true);
    expect(byId.get("input")?.available).toBe(true);
    expect(byId.get("video")?.available).toBe(false);
    expect(byId.get("video")?.reason).toContain("SysDVR");
    expect(byId.get("files")?.available).toBe(false);
    expect(byId.get("atmosphere_update")?.available).toBe(true);
  });

  it("builds capabilities for a console with no modules and parses version files", () => {
    const capabilities = buildSwitchCapabilities({ ip: "10.0.0.9" });
    expect(capabilities.probe).toEqual({});
    expect(capabilities.actions.find((action) => action.id === "screenshot")?.available).toBe(false);
    expect(capabilities.actions.find((action) => action.id === "atmosphere_update")?.available).toBe(true);
    expect(parseAtmosphereVersion("1.8.0\n")).toBe("1.8.0");
    expect(parseAtmosphereVersion("version 1.10.2")).toBe("1.10.2");
    expect(parseAtmosphereVersion("")).toBeUndefined();
  });

  it("rejects a bad IPv4 address", async () => {
    await expect(probeSwitch({ host: "switch.local" })).rejects.toThrow(/IPv4/);
  });
});
