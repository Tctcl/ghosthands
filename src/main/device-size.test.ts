import { describe, expect, it } from "vitest";
import { deviceSizeFrom, parseRotation, parseScreenSize, rotateSize } from "./device-size.js";

const inputDump = (orientation: number) => `INPUT MANAGER STATE (NORMAL):
  Interactive: true
  Input Reader State:
    Device 0: touchscreen
      Viewport INTERNAL: displayId=0, orientation=${orientation}, logicalFrame=[0, 0, 1080, 2400]
  Input Dispatcher State:
    DispatchEnabled: true
    SurfaceOrientation: ${orientation}
    FocusedApplication: name='com.example', dispatchingTimeout=5000ms
`;

describe("parseScreenSize", () => {
  it("reads the physical size", () => {
    expect(parseScreenSize("Physical size: 1080x2400\n")).toEqual({ width: 1080, height: 2400 });
  });

  it("prefers an override size when present", () => {
    const output = "Physical size: 1440x3200\r\nOverride size: 1080x2400\r\n";
    expect(parseScreenSize(output)).toEqual({ width: 1080, height: 2400 });
  });

  it("ignores unrelated output and rejects malformed sizes", () => {
    expect(parseScreenSize("error: no devices/emulators found\n")).toBeUndefined();
    expect(parseScreenSize("Physical size: 0x2400\n")).toBeUndefined();
  });
});

describe("parseRotation", () => {
  it("reads the surface orientation", () => {
    expect(parseRotation(inputDump(0))).toBe(0);
    expect(parseRotation(inputDump(1))).toBe(1);
    expect(parseRotation(inputDump(2))).toBe(2);
    expect(parseRotation(inputDump(3))).toBe(3);
  });

  it("reads the built-in screen's viewport when Android no longer prints SurfaceOrientation", () => {
    const viewport = (display: number, orientation: number) =>
      `      Viewport INTERNAL: displayId=${display}, uniqueId=local:46, port=0, orientation=${orientation}, densityDpi=420 xDpi=386.3, logicalFrame=[0, 0, 2340, 1080]`;
    expect(parseRotation(viewport(0, 1))).toBe(1);
    expect(parseRotation([viewport(3, 1), viewport(0, 0)].join("\n"))).toBe(0);
  });

  it("returns undefined when the orientation is missing or out of range", () => {
    expect(parseRotation("Input Dispatcher State:\n  SurfaceOrientation: 4\n")).toBeUndefined();
    expect(parseRotation("Input Dispatcher State:\n  DispatchEnabled: true\n")).toBeUndefined();
  });
});

describe("rotateSize", () => {
  it("swaps width and height for landscape rotations only", () => {
    const size = { width: 1080, height: 2400 };
    expect(rotateSize(size, 0)).toEqual({ width: 1080, height: 2400 });
    expect(rotateSize(size, 1)).toEqual({ width: 2400, height: 1080 });
    expect(rotateSize(size, 2)).toEqual({ width: 1080, height: 2400 });
    expect(rotateSize(size, 3)).toEqual({ width: 2400, height: 1080 });
    expect(rotateSize(size, undefined)).toEqual({ width: 1080, height: 2400 });
  });
});

describe("deviceSizeFrom", () => {
  it("combines the screen size with the current rotation", () => {
    expect(deviceSizeFrom("Physical size: 1080x2400\n", inputDump(1))).toEqual({ width: 2400, height: 1080 });
    expect(deviceSizeFrom("Physical size: 1440x3200\nOverride size: 1080x2400\n", inputDump(0))).toEqual({
      width: 1080,
      height: 2400,
    });
  });

  it("returns undefined when the size cannot be read", () => {
    expect(deviceSizeFrom("", inputDump(0))).toBeUndefined();
  });
});
