import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { connectManual, parsePhoneWifiAddress, switchWiredToWifi } from "./switch-wifi.js";

describe("parsePhoneWifiAddress", () => {
  it("reads the source address from ip route on wlan0", () => {
    const route = [
      "default via 192.168.1.1 dev wlan0 proto dhcp src 192.168.1.20 metric 305",
      "192.168.1.0/24 dev wlan0 proto kernel scope link src 192.168.1.20 metric 305",
    ].join("\n");
    expect(parsePhoneWifiAddress(route)).toBe("192.168.1.20");
  });

  it("reads inet from ip addr show wlan0 and ignores mobile data", () => {
    const addr = [
      "3: wlan0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP",
      "    inet 10.0.0.42/24 brd 10.0.0.255 scope global wlan0",
      "5: rmnet_data0: <UP> mtu 1500",
      "    inet 100.64.1.9/30 scope global rmnet_data0",
    ].join("\n");
    expect(parsePhoneWifiAddress(addr)).toBe("10.0.0.42");
  });

  it("returns undefined for loopback, link-local and missing addresses", () => {
    expect(parsePhoneWifiAddress("    inet 127.0.0.1/8 scope host lo")).toBeUndefined();
    expect(parsePhoneWifiAddress("    inet 169.254.10.2/16 scope link wlan0")).toBeUndefined();
    expect(parsePhoneWifiAddress("")).toBeUndefined();
  });
});

describe("switchWiredToWifi", () => {
  it("reads the IP, runs adb tcpip 5555, connects and remembers the phone", async () => {
    const calls: string[][] = [];
    const run = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args[3] === "ip") {
        return Buffer.from("192.168.1.0/24 dev wlan0 proto kernel scope link src 192.168.1.20\n");
      }
      if (args[2] === "tcpip") return Buffer.from("restarting in TCP mode port: 5555\n");
      return Buffer.from("connected to 192.168.1.20:5555\n");
    });
    const remember = vi.fn<(address: string) => void>();
    const result = await switchWiredToWifi(run, "ABC123", { wait: async () => undefined, remember });
    expect(result).toMatchObject({
      ok: true,
      serial: "192.168.1.20:5555",
      message: expect.stringContaining("Switched the phone to Wi-Fi at 192.168.1.20:5555."),
    });
    expect(calls).toEqual([
      ["-s", "ABC123", "shell", "ip", "route"],
      ["-s", "ABC123", "tcpip", "5555"],
      ["connect", "192.168.1.20:5555"],
    ]);
    expect(remember).toHaveBeenCalledWith("192.168.1.20:5555");
  });

  it("explains how to fix a missing Wi-Fi address before changing the phone", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from(""));
    const result = await switchWiredToWifi(run, "ABC123", { wait: async () => undefined });
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("Connect the phone to Wi-Fi first"),
    });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("reports a connect failure after switching to TCP mode", async () => {
    const run = vi.fn<AdbRunner>(async (args) => {
      if (args[3] === "ip") return Buffer.from("default via 192.168.1.1 dev wlan0 src 192.168.1.20\n");
      if (args[2] === "tcpip") return Buffer.from("restarting in TCP mode port: 5555\n");
      return Buffer.from("failed to connect to '192.168.1.20:5555': Connection refused\n");
    });
    const result = await switchWiredToWifi(run, "ABC123", { wait: async () => undefined });
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("Switched the phone to TCP mode, but connecting failed"),
    });
  });
});

describe("connectManual", () => {
  it("connects to a manual ip:port and remembers it", async () => {
    const remember = vi.fn<(address: string) => void>();
    const run = vi.fn<AdbRunner>(async () => Buffer.from("connected to 192.168.1.30:37055\n"));
    const result = await connectManual(run, "192.168.1.30:37055", { remember });
    expect(result).toMatchObject({ ok: true, serial: "192.168.1.30:37055" });
    expect(remember).toHaveBeenCalledWith("192.168.1.30:37055");
  });

  it("returns adb's failed connect text with a next step", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from("failed to connect to '192.168.1.30:37055': Connection refused\n"));
    const result = await connectManual(run, "192.168.1.30:37055");
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("Could not connect to 192.168.1.30:37055"),
      raw: expect.stringContaining("Connection refused"),
    });
  });
});
