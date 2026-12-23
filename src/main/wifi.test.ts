import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "./adb.js";
import { pairAndConnect, parseConnectOutput, parseDeviceSerial, parsePairOutput } from "./wifi.js";

describe("parsePairOutput", () => {
  it("reads a successful pairing line with the address and guid", () => {
    const output = "Successfully paired to 192.168.1.20:37099 [guid=adb-3A281FDH-AbCdEf]\n";
    expect(parsePairOutput(output)).toEqual({
      ok: true,
      message: "Paired with 192.168.1.20:37099.",
      serial: "192.168.1.20:37099",
    });
  });

  it("returns the failure text when adb reports a wrong code", () => {
    expect(parsePairOutput("Failed: Wrong password or connection was dropped.\n")).toEqual({
      ok: false,
      message: "Failed: Wrong password or connection was dropped.",
    });
    expect(parsePairOutput("").ok).toBe(false);
  });
});

describe("parseConnectOutput", () => {
  it("accepts connected and already connected messages", () => {
    expect(parseConnectOutput("connected to 192.168.1.20:5555")).toMatchObject({
      ok: true,
      serial: "192.168.1.20:5555",
    });
    expect(parseConnectOutput("already connected to 192.168.1.20:5555")).toMatchObject({
      ok: true,
      serial: "192.168.1.20:5555",
    });
  });

  it("reports failed connection text even though adb exits with code 0", () => {
    expect(parseConnectOutput("failed to connect to '192.168.1.20:5555': Connection refused").ok).toBe(false);
    expect(parseConnectOutput("unable to connect to 192.168.1.20:5555: No route to host").ok).toBe(false);
  });
});

describe("parseDeviceSerial", () => {
  it("reads the first line of getprop ro.serialno and trims it", () => {
    expect(parseDeviceSerial("R5CT1234ABCD\r\n")).toBe("R5CT1234ABCD");
    expect(parseDeviceSerial("  R5CT1234ABCD  \n")).toBe("R5CT1234ABCD");
  });

  it("rejects empty, multi-word and odd output", () => {
    expect(parseDeviceSerial("")).toBeUndefined();
    expect(parseDeviceSerial("\n")).toBeUndefined();
    expect(parseDeviceSerial("error: device offline\n")).toBeUndefined();
    expect(parseDeviceSerial("two words\n")).toBeUndefined();
    expect(parseDeviceSerial(`${"X".repeat(65)}\n`)).toBeUndefined();
  });
});

describe("pairAndConnect", () => {
  it("pairs with the pairing port and code, then connects on the connect port", async () => {
    const calls: string[][] = [];
    const run = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      return Buffer.from(
        args[0] === "pair" ? "Successfully paired to 192.168.1.20:37099" : "connected to 192.168.1.20:5555\n",
      );
    });
    const result = await pairAndConnect(run, {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(result).toEqual({ ok: true, message: "Paired and connected to 192.168.1.20:5555.", serial: "192.168.1.20:5555" });
    expect(calls).toEqual([
      ["pair", "192.168.1.20:37099", "123456"],
      ["connect", "192.168.1.20:5555"],
    ]);
  });

  it("stops before connecting when pairing fails", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from("Failed: Wrong password\n"));
    const result = await pairAndConnect(run, {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "000000",
      connectPort: 5555,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Pairing failed") });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("returns a useful error when adb pair rejects", async () => {
    const run = vi.fn<AdbRunner>(async () => {
      throw new Error("adb timed out after 30000 ms.");
    });
    const result = await pairAndConnect(run, {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(result).toEqual({ ok: false, error: "adb timed out after 30000 ms." });
  });

  it("reports a pairing success followed by a failed connect", async () => {
    const run = vi.fn<AdbRunner>(async (args) =>
      Buffer.from(args[0] === "pair" ? "Successfully paired to 192.168.1.20:37099" : "failed to connect to '192.168.1.20:5555': Connection refused"),
    );
    const result = await pairAndConnect(run, {
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Paired, but connecting failed") });
  });
});
