import { describe, expect, it } from "vitest";
import {
  parseWifiDevices,
  serializeWifiDevices,
  WifiDeviceStore,
  type WifiDeviceFile,
} from "./wifi-store.js";

function memoryFile(initial?: string): WifiDeviceFile & { text: string | undefined } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => {
      file.text = text;
    },
  };
  return file;
}

const now = () => new Date("2026-12-21T12:00:00.000Z");

describe("parseWifiDevices", () => {
  it("parses saved devices, skipping duplicates and malformed entries", () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      devices: [
        { address: "192.168.1.20:5555", enabled: true, lastConnectedAt: "2026-12-21T10:00:00.000Z" },
        { address: "192.168.1.21:5555", enabled: false, lastError: "Connection refused" },
        { address: "192.168.1.20:5555", enabled: false },
        { address: "not an address", enabled: true },
        { address: "192.168.1.22:5555", enabled: "yes" },
      ],
    });
    expect(parseWifiDevices(raw)).toEqual([
      { address: "192.168.1.20:5555", enabled: true, lastConnectedAt: "2026-12-21T10:00:00.000Z" },
      { address: "192.168.1.21:5555", enabled: false, lastError: "Connection refused" },
    ]);
  });

  it("ignores missing, broken and wrong-shaped files", () => {
    expect(parseWifiDevices(undefined)).toEqual([]);
    expect(parseWifiDevices("{ broken")).toEqual([]);
    expect(parseWifiDevices(JSON.stringify([]))).toEqual([]);
    expect(parseWifiDevices(JSON.stringify({ devices: "nope" }))).toEqual([]);
  });

  it("round trips through the saved format", () => {
    const devices = [
      { address: "192.168.1.20:5555", enabled: true },
      { address: "10.0.0.5:37099", enabled: false, lastError: "No route to host" },
    ];
    expect(parseWifiDevices(serializeWifiDevices(devices))).toEqual(devices);
  });
});

describe("WifiDeviceStore", () => {
  it("remembers a paired device, persists it and enables auto reconnect", () => {
    const file = memoryFile();
    const store = new WifiDeviceStore(file, now);
    const record = store.remember("192.168.1.20:5555");
    expect(record).toEqual({
      address: "192.168.1.20:5555",
      enabled: true,
      lastConnectedAt: "2026-12-21T12:00:00.000Z",
    });
    const loaded = new WifiDeviceStore(file, now);
    expect(loaded.list()).toEqual([record]);
    expect(file.text).not.toContain("undefined");
  });

  it("re-pairing an existing device enables it again and clears its error", () => {
    const file = memoryFile();
    const store = new WifiDeviceStore(file, now);
    store.remember("192.168.1.20:5555");
    store.setEnabled("192.168.1.20:5555", false);
    store.setStatus("192.168.1.20:5555", { lastError: "Connection refused" });
    expect(store.remember("192.168.1.20:5555")).toEqual({
      address: "192.168.1.20:5555",
      enabled: true,
      lastConnectedAt: "2026-12-21T12:00:00.000Z",
    });
    expect(store.list()).toHaveLength(1);
  });

  it("toggles one device, updates status and removes it", () => {
    const store = new WifiDeviceStore(memoryFile(), now);
    store.remember("192.168.1.20:5555");
    store.remember("192.168.1.21:5555");
    expect(store.setEnabled("192.168.1.20:5555", false)).toMatchObject({ enabled: false });
    expect(store.setEnabled("missing:5555", true)).toBeUndefined();
    expect(store.find("192.168.1.20:5555")?.enabled).toBe(false);
    expect(store.find("192.168.1.21:5555")?.enabled).toBe(true);

    expect(store.setStatus("192.168.1.20:5555", { lastError: "offline" })).toMatchObject({ lastError: "offline" });
    expect(store.setStatus("192.168.1.20:5555", { lastError: null })).not.toHaveProperty("lastError");
    expect(store.remove("192.168.1.20:5555")).toBe(true);
    expect(store.remove("192.168.1.20:5555")).toBe(false);
    expect(store.list().map((device) => device.address)).toEqual(["192.168.1.21:5555"]);
  });

  it("rejects a malformed address", () => {
    const store = new WifiDeviceStore(memoryFile(), now);
    expect(() => store.remember("not-an-address")).toThrow("Not a Wi-Fi device address");
  });

  it("parses and saves the serial alongside the address", () => {
    const serials = [
      { address: "192.168.1.20:37055", serial: "R5CT1234ABCD", enabled: true },
      { address: "192.168.1.21:5555", serial: "bad serial", enabled: true },
    ];
    expect(parseWifiDevices(JSON.stringify({ schemaVersion: 1, devices: serials }))).toEqual([
      { address: "192.168.1.20:37055", serial: "R5CT1234ABCD", enabled: true },
    ]);
    const devices = [{ address: "192.168.1.20:37055", serial: "R5CT1234ABCD", enabled: true, lastConnectedAt: "2026-12-21T12:00:00.000Z" }];
    expect(parseWifiDevices(serializeWifiDevices(devices))).toEqual(devices);
  });

  it("stores a serial, keeps it on re-pair and status updates", () => {
    const file = memoryFile();
    const store = new WifiDeviceStore(file, now);
    store.remember("192.168.1.20:37055");
    expect(store.setSerial("missing:5555", "R5CT1234ABCD")).toBeUndefined();
    expect(store.setSerial("192.168.1.20:37055", "bad serial")).toBeUndefined();
    expect(store.setSerial("192.168.1.20:37055", "R5CT1234ABCD")).toMatchObject({
      address: "192.168.1.20:37055",
      serial: "R5CT1234ABCD",
      enabled: true,
    });
    expect(store.remember("192.168.1.20:37055").serial).toBe("R5CT1234ABCD");
    expect(store.setStatus("192.168.1.20:37055", { lastError: "offline" })?.serial).toBe("R5CT1234ABCD");
    expect(store.setStatus("192.168.1.20:37055", { lastError: null })).toMatchObject({
      serial: "R5CT1234ABCD",
      enabled: true,
      lastConnectedAt: "2026-12-21T12:00:00.000Z",
    });
    expect(new WifiDeviceStore(file, now).find("192.168.1.20:37055")?.serial).toBe("R5CT1234ABCD");
  });

  it("moves a device to a new address, keeping its settings and serial", () => {
    const store = new WifiDeviceStore(memoryFile(), now);
    store.remember("192.168.1.20:37055");
    store.setSerial("192.168.1.20:37055", "R5CT1234ABCD");
    store.setEnabled("192.168.1.20:37055", false);
    const moved = store.relocate("192.168.1.20:37055", "192.168.1.24:41023");
    expect(moved).toMatchObject({
      address: "192.168.1.24:41023",
      serial: "R5CT1234ABCD",
      enabled: false,
    });
    expect(store.find("192.168.1.20:37055")).toBeUndefined();
    expect(store.find("192.168.1.24:41023")?.address).toBe("192.168.1.24:41023");
    expect(store.relocate("missing:5555", "192.168.1.24:41023")).toBeUndefined();
    expect(() => store.relocate("192.168.1.24:41023", "not-an-address")).toThrow("Not a Wi-Fi device address");
  });

  it("folds a stale record into one already remembering the new address", () => {
    const store = new WifiDeviceStore(memoryFile(), now);
    store.remember("192.168.1.20:37055");
    store.setSerial("192.168.1.20:37055", "R5CT1234ABCD");
    store.remember("192.168.1.24:41023");
    const merged = store.relocate("192.168.1.20:37055", "192.168.1.24:41023");
    expect(merged).toMatchObject({
      address: "192.168.1.24:41023",
      serial: "R5CT1234ABCD",
      enabled: true,
    });
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]?.address).toBe("192.168.1.24:41023");
  });
});
