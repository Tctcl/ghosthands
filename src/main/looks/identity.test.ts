import { describe, expect, it } from "vitest";
import type { AdbRunner } from "../adb.js";
import {
  HardwareIdentityResolver,
  normalizeMac,
  parseSerialnoOutput,
  switchHardwareId,
} from "./identity.js";

describe("hardware identity parsing", () => {
  it("parses ro.serialno output", () => {
    expect(parseSerialnoOutput("8F3CA19D2B7E4C10\n")).toBe("8F3CA19D2B7E4C10");
    expect(parseSerialnoOutput("\r\nR5CT1234567\r\n")).toBe("R5CT1234567");
    expect(parseSerialnoOutput("")).toBeUndefined();
    expect(parseSerialnoOutput("   \n")).toBeUndefined();
    expect(parseSerialnoOutput("has spaces")).toBeUndefined();
    expect(parseSerialnoOutput("bad\u0000serial")).toBeUndefined();
  });

  it("normalises MAC addresses", () => {
    expect(normalizeMac("a4-c3-8f-12-9e-07")).toBe("A4:C3:8F:12:9E:07");
    expect(normalizeMac("A4:C3:8F:12:9E:07")).toBe("A4:C3:8F:12:9E:07");
    expect(normalizeMac("not a mac")).toBeUndefined();
    expect(normalizeMac(undefined)).toBeUndefined();
  });

  it("prefers the Switch serial, then MAC, then IP", () => {
    expect(switchHardwareId("192.168.1.42", { serial: "XKW10012345678", mac: "A4:C3:8F:12:9E:07" })).toBe(
      "XKW10012345678",
    );
    expect(switchHardwareId("192.168.1.42", { mac: "a4-c3-8f-12-9e-07" })).toBe("A4:C3:8F:12:9E:07");
    expect(switchHardwareId("192.168.1.42", {})).toBe("192.168.1.42");
    expect(switchHardwareId(" 192.168.1.42 ", undefined)).toBe("192.168.1.42");
  });
});

const failing: AdbRunner = () => Promise.reject(new Error("device offline"));
const empty: AdbRunner = () => Promise.resolve(Buffer.from("\n"));

describe("HardwareIdentityResolver", () => {
  it("reads Android ro.serialno through adb with an argument array and caches per connection", async () => {
    const calls: (readonly string[])[] = [];
    const runAdb: AdbRunner = (args) => {
      calls.push(args);
      return Promise.resolve(Buffer.from("8F3CA19D2B7E4C10\n"));
    };
    const resolver = new HardwareIdentityResolver({ runAdb });
    expect(await resolver.resolveAndroid("192.168.1.5:5555")).toBe("8F3CA19D2B7E4C10");
    expect(await resolver.resolveAndroid("192.168.1.5:5555")).toBe("8F3CA19D2B7E4C10");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(["-s", "192.168.1.5:5555", "shell", "getprop", "ro.serialno"]);

    resolver.pruneAndroid([]);
    await resolver.resolveAndroid("192.168.1.5:5555");
    expect(calls).toHaveLength(2);
  });

  it("falls back to the connection serial when getprop fails or is empty", async () => {
    const resolver = new HardwareIdentityResolver({ runAdb: failing, log: () => undefined });
    expect(await resolver.resolveAndroid("emulator-5554")).toBe("emulator-5554");

    const resolver2 = new HardwareIdentityResolver({ runAdb: empty });
    expect(await resolver2.resolveAndroid("R5CT1234567")).toBe("R5CT1234567");
  });

  it("never passes an invalid serial to adb", async () => {
    const calls: (readonly string[])[] = [];
    const runAdb: AdbRunner = (args) => {
      calls.push(args);
      return Promise.resolve(Buffer.from(""));
    };
    const resolver = new HardwareIdentityResolver({ runAdb });
    expect(await resolver.resolveAndroid("bad serial; rm -rf /")).toBe("bad serial; rm -rf /");
    expect(calls).toHaveLength(0);
  });

  it("uses the Switch driver identity when available and caches per IP", async () => {
    let reads = 0;
    const resolver = new HardwareIdentityResolver({
      runAdb: () => Promise.resolve(Buffer.from("")),
      switchIdentity: () => {
        reads += 1;
        return Promise.resolve({ serial: "XKW10012345678" });
      },
    });
    expect(await resolver.resolveSwitch("192.168.1.42")).toBe("XKW10012345678");
    expect(await resolver.resolveSwitch("192.168.1.42")).toBe("XKW10012345678");
    expect(reads).toBe(1);
    resolver.pruneSwitch([]);
    await resolver.resolveSwitch("192.168.1.42");
    expect(reads).toBe(2);
  });

  it("falls back to the Switch IP when no driver identity is available", async () => {
    const resolver = new HardwareIdentityResolver({ runAdb: () => Promise.resolve(Buffer.from("")) });
    expect(await resolver.resolveSwitch("192.168.1.42")).toBe("192.168.1.42");
  });
});
