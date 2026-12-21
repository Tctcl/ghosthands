import { describe, expect, it } from "vitest";
import { encodeQr, qrSvgPath } from "./qr.js";

describe("encodeQr", () => {
  it("encodes a Wi-Fi ADB payload as a square QR matrix with finder patterns", () => {
    const qr = encodeQr("WIFI:T:ADB;S:gh-a1b2c3d4;P:k7m2p9qx4t;;");
    expect(qr.version).toBe(3);
    expect(qr.size).toBe(29);
    expect(qr.modules.length).toBe(29);
    expect(qr.modules.every((row) => row.length === 29)).toBe(true);
    // Top-left finder pattern: 7x7 dark ring with a 3x3 dark centre.
    expect(qr.modules[0]?.[0]).toBe(true);
    expect(qr.modules[0]?.[6]).toBe(true);
    expect(qr.modules[1]?.[1]).toBe(false);
    expect(qr.modules[2]?.[2]).toBe(true);
    expect(qr.modules[3]?.[3]).toBe(true);
    expect(qr.modules[5]?.[5]).toBe(false);
    expect(qr.modules[7]?.[0]).toBe(false);
    // Top-right and bottom-left finders.
    expect(qr.modules[0]?.[qr.size - 1]).toBe(true);
    expect(qr.modules[qr.size - 1]?.[0]).toBe(true);
    // Timing pattern and fixed dark module.
    expect(qr.modules[6]?.[8]).toBe(true);
    expect(qr.modules[6]?.[9]).toBe(false);
    expect(qr.modules[qr.size - 8]?.[8]).toBe(true);
    // Alignment pattern centre for version 3 is at 22,22.
    expect(qr.modules[22]?.[22]).toBe(true);
  });

  it("grows the version when the payload is longer and is deterministic", () => {
    const short = encodeQr("hello");
    const long = encodeQr("WIFI:T:ADB;S:gh-0123456789abcdef;P:0123456789abcdefghijklmnop;;");
    expect(short.version).toBe(1);
    expect(short.size).toBe(21);
    expect(long.version).toBeGreaterThan(short.version);
    expect(encodeQr("hello").modules).toEqual(short.modules);
  });

  it("throws when the payload does not fit version 10", () => {
    expect(() => encodeQr("x".repeat(300))).toThrow("The QR code payload is too long.");
  });

  it("renders dark modules as an SVG path with a quiet zone", () => {
    const qr = encodeQr("hello");
    const path = qrSvgPath(qr);
    expect(path.startsWith("M4 4h1v1h-1z")).toBe(true);
    const darkCount = qr.modules.flat().filter(Boolean).length;
    expect(path.split("M").length - 1).toBe(darkCount);
  });
});
