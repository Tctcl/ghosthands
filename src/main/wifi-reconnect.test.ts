import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "./adb.js";
import { WifiDeviceStore, type WifiDeviceFile } from "./wifi-store.js";
import { WifiReconnector, WIFI_CHECK_INTERVAL_MS } from "./wifi-reconnect.js";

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

const HEADER = "List of devices attached\n";

function deviceTable(serials: readonly string[]): string {
  return `${HEADER}${serials.map((serial) => `${serial}\tdevice`).join("\n")}${serials.length === 0 ? "" : "\n"}`;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("WifiReconnector", () => {
  it("connects enabled remembered devices on start and skips disabled ones", async () => {
    vi.useFakeTimers();
    const file = memoryFile();
    const store = new WifiDeviceStore(file, () => new Date("2026-12-21T12:00:00.000Z"));
    store.remember("192.168.1.20:5555");
    store.remember("192.168.1.21:5555");
    store.setEnabled("192.168.1.21:5555", false);
    const calls: string[][] = [];
    const connected: string[] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args[0] === "devices") return Buffer.from(deviceTable([]));
      return Buffer.from("connected to 192.168.1.20:5555\n");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date("2026-12-21T12:00:05.000Z"),
      onConnected: (address) => connected.push(address),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([
      ["devices", "-l"],
      ["connect", "192.168.1.20:5555"],
    ]);
    expect(calls[1]).toBeDefined();
    expect(connected).toEqual(["192.168.1.20:5555"]);
    expect(store.find("192.168.1.20:5555")).toMatchObject({
      enabled: true,
      lastConnectedAt: "2026-12-21T12:00:05.000Z",
    });
    expect(store.find("192.168.1.21:5555")?.lastConnectedAt).toBe("2026-12-21T12:00:00.000Z");
    reconnector.stop();
  });

  it("backs off after failed connects at 2, 5, 15, 30 and 60 seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    const errors: string[] = [];
    let connects = 0;
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(deviceTable([]));
      connects += 1;
      return Buffer.from("failed to connect to '192.168.1.20:5555': Connection refused\n");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date(),
      onError: (_address, message) => errors.push(message),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(connects).toBe(1);
    expect(store.find("192.168.1.20:5555")?.lastError).toContain("Connection refused");
    expect(errors).toHaveLength(1);

    const delays = [2_000, 5_000, 15_000, 30_000, 60_000];
    for (const [index, delay] of delays.entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(connects, `before attempt ${index + 2}`).toBe(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(connects, `attempt ${index + 2}`).toBe(index + 2);
    }
    // The last delay repeats.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connects).toBe(7);
    reconnector.stop();
  });

  it("detects a dropped device and reconnects it with backoff, then clears the error when it returns", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    let present = true;
    let connectOk = false;
    const connects: string[] = [];
    const connected: string[] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(deviceTable(present ? ["192.168.1.20:5555"] : []));
      if (args[0] === "-s") return Buffer.from("R5CT1234ABCD\n");
      if (args[0] === "mdns") return Buffer.from("List of discovered mdns services\n");
      connects.push(args[1] ?? "");
      if (connectOk) {
        present = true;
        return Buffer.from("connected to 192.168.1.20:5555\n");
      }
      return Buffer.from("failed to connect to '192.168.1.20:5555': Connection refused\n");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date(),
      onConnected: (address) => connected.push(address),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(connects).toEqual([]);
    expect(store.find("192.168.1.20:5555")?.lastConnectedAt).toBe("2026-12-21T12:00:00.000Z");

    // The phone drops off the network; the next check tries at once and backs off on failure.
    present = false;
    await vi.advanceTimersByTimeAsync(WIFI_CHECK_INTERVAL_MS);
    expect(connects).toHaveLength(1);
    expect(store.find("192.168.1.20:5555")?.lastError).toContain("Connection refused");

    // It comes back before the next attempt after 2 seconds.
    connectOk = true;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(connects).toHaveLength(2);
    expect(connected).toEqual(["192.168.1.20:5555"]);
    expect(store.find("192.168.1.20:5555")?.lastError).toBeUndefined();

    // When the next check sees it ready, no reconnect happens and the error stays gone.
    const before = connects.length;
    await vi.advanceTimersByTimeAsync(WIFI_CHECK_INTERVAL_MS);
    expect(connects).toHaveLength(before);
    reconnector.stop();
  });

  it("retries right away when asked, clearing a pending backoff", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    let connects = 0;
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(deviceTable([]));
      connects += 1;
      return Buffer.from("failed to connect to '192.168.1.20:5555': Connection refused\n");
    });
    const reconnector = new WifiReconnector({ runAdb, store, now: () => new Date() });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(connects).toBe(1);
    reconnector.retryNow("192.168.1.20:5555");
    await vi.advanceTimersByTimeAsync(0);
    expect(connects).toBe(2);
    reconnector.stop();
  });

  it("looks a remembered phone up by serial when its connect port changes", async () => {
    vi.useFakeTimers();
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:37055");
    store.setSerial("192.168.1.20:37055", "R5CT1234ABCD");
    const connected: string[] = [];
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args[0] === "devices") return Buffer.from(deviceTable([]));
      if (args[0] === "mdns") {
        return Buffer.from(
          [
            "List of discovered mdns services",
            "adb-R5CT1234ABCD-AbCdEf\t_adb-tls-connect._tcp\t192.168.1.24:41023",
          ].join("\n"),
        );
      }
      if (args[0] === "connect" && args[1] === "192.168.1.24:41023") {
        return Buffer.from("connected to 192.168.1.24:41023\n");
      }
      return Buffer.from("failed to connect to '192.168.1.20:37055': Connection refused\n");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date("2026-12-21T12:00:05.000Z"),
      onConnected: (address) => connected.push(address),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([
      ["devices", "-l"],
      ["connect", "192.168.1.20:37055"],
      ["mdns", "services"],
      ["connect", "192.168.1.24:41023"],
    ]);
    expect(connected).toEqual(["192.168.1.24:41023"]);
    expect(store.find("192.168.1.20:37055")).toBeUndefined();
    expect(store.find("192.168.1.24:41023")).toMatchObject({
      serial: "R5CT1234ABCD",
      enabled: true,
      lastConnectedAt: "2026-12-21T12:00:05.000Z",
    });
    expect(store.find("192.168.1.24:41023")?.lastError).toBeUndefined();
    reconnector.stop();
  });

  it("learns the serial of a ready phone and folds a stale duplicate record into it", async () => {
    vi.useFakeTimers();
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    store.setSerial("192.168.1.20:5555", "R5CT1234ABCD");
    store.remember("192.168.1.24:37055");
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(deviceTable(["192.168.1.24:37055"]));
      if (args[0] === "-s") return Buffer.from("R5CT1234ABCD\n");
      return Buffer.from("");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date("2026-12-21T12:00:05.000Z"),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]).toMatchObject({
      address: "192.168.1.24:37055",
      serial: "R5CT1234ABCD",
      enabled: true,
    });
    expect(runAdb).toHaveBeenCalledWith(["-s", "192.168.1.24:37055", "shell", "getprop", "ro.serialno"], {
      timeoutMs: 8000,
    });
    reconnector.stop();
  });

  it("leaves a phone alone that adb already reaches through its network name", async () => {
    vi.useFakeTimers();
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:37055");
    store.setSerial("192.168.1.20:37055", "R5CT1234ABCD");
    const runAdb = vi.fn<AdbRunner>(async (args) =>
      Buffer.from(args[0] === "devices" ? deviceTable(["adb-R5CT1234ABCD-AbCdEf._adb-tls-connect._tcp"]) : ""),
    );
    const reconnector = new WifiReconnector({ runAdb, store });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(WIFI_CHECK_INTERVAL_MS + 1);
    expect(runAdb.mock.calls.every(([args]) => args[0] === "devices")).toBe(true);
    reconnector.stop();
  });

  it("asks for the serial again when the phone did not answer the first time", async () => {
    vi.useFakeTimers();
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    let asked = 0;
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from(deviceTable(["192.168.1.20:5555"]));
      asked += 1;
      if (asked === 1) throw new Error("timed out");
      return Buffer.from("R5CT1234ABCD\n");
    });
    const reconnector = new WifiReconnector({ runAdb, store });
    await reconnector.checkNow();
    expect(store.find("192.168.1.20:5555")?.serial).toBeUndefined();
    await reconnector.checkNow();
    expect(store.find("192.168.1.20:5555")?.serial).toBe("R5CT1234ABCD");
    reconnector.stop();
  });

  it("does not poll adb when every remembered device is disabled", async () => {
    vi.useFakeTimers();
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    store.setEnabled("192.168.1.20:5555", false);
    const runAdb = vi.fn<AdbRunner>(async () => Buffer.from(deviceTable([])));
    const reconnector = new WifiReconnector({ runAdb, store });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runAdb).not.toHaveBeenCalled();
    reconnector.stop();
  });

  it("backs off and reports the error when adb itself cannot list devices", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const store = new WifiDeviceStore(memoryFile());
    store.remember("192.168.1.20:5555");
    const errors: string[] = [];
    const runAdb = vi.fn<AdbRunner>(async () => {
      throw new Error("adb was not found. Install Android platform tools, or set ADB_PATH.");
    });
    const reconnector = new WifiReconnector({
      runAdb,
      store,
      now: () => new Date(),
      onError: (_address, message) => errors.push(message),
    });
    reconnector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(errors).toEqual(["adb was not found. Install Android platform tools, or set ADB_PATH."]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(runAdb).toHaveBeenCalledTimes(2);
    reconnector.stop();
  });
});
