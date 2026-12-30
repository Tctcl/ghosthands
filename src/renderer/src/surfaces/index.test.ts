import { describe, expect, it } from "vitest";
import {
  cameraScreenRef,
  displayScreenRef,
  dualCameraScreenRef,
  switchScreenRef,
  type ScreenRefKind,
} from "../canvas/screens";
import { SURFACES, missingSurface, surfaceFor } from "./index";

const raw = import.meta.glob<string>("../canvas/Canvas.tsx", { query: "?raw", import: "default", eager: true });
const canvasSource = raw["../canvas/Canvas.tsx"] ?? "";
const panelFrameRaw = import.meta.glob<string>("../canvas/PanelFrame.tsx", { query: "?raw", import: "default", eager: true });
const panelFrameSource = panelFrameRaw["../canvas/PanelFrame.tsx"] ?? "";
const contractRaw = import.meta.glob<string>("./contract.ts", { query: "?raw", import: "default", eager: true });
const contractSource = contractRaw["./contract.ts"] ?? "";

const REQUIRED_KINDS = [
  "display",
  "virtual",
  "front-cam",
  "back-cam",
  "dual-front-cam",
  "dual-back-cam",
  "switch",
] as const satisfies readonly ScreenRefKind[];

const SESSION_KINDS = ["browser", "own-browser", "app"] as const satisfies readonly ScreenRefKind[];

describe("the surface registry", () => {
  it("has a surface for every kind except browser, own-browser and app", () => {
    for (const kind of REQUIRED_KINDS) {
      expect(SURFACES.some((surface) => surface.kinds.includes(kind)), `${kind} has a surface`).toBe(true);
    }
    for (const kind of SESSION_KINDS) {
      expect(SURFACES.some((surface) => surface.kinds.includes(kind)), `${kind} has no surface yet`).toBe(false);
    }
  });

  it("finds a surface by screen reference", () => {
    expect(surfaceFor(displayScreenRef("PIXEL", "main", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(displayScreenRef("PIXEL", "virtual-1", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(cameraScreenRef("PIXEL", "front", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(cameraScreenRef("PIXEL", "back", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(dualCameraScreenRef("PIXEL", "front", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(dualCameraScreenRef("PIXEL", "back", "Pixel 7 Pro"))).toBeDefined();
    expect(surfaceFor(switchScreenRef("192.168.1.50"))).toBeDefined();
  });

  it("leaves room for the browser and app surfaces", () => {
    expect(missingSurface.kinds).toEqual([]);
    expect(missingSurface.saved).toBe(false);
  });

  it("keeps the contract free of device names", () => {
    expect(contractSource).not.toMatch(/\b(phone|phones|camera|cameras|switch|switches|android)\b/i);
  });
});

describe("the panel frame", () => {
  const comparison = /screen\s*\.\s*kind\s*(?:===|!==|==|!=)/;

  it("does not compare screen kinds in PanelFrame or Canvas", () => {
    expect(panelFrameSource).not.toMatch(comparison);
    expect(panelFrameSource).not.toContain("screen.kind");
    expect(canvasSource).not.toMatch(comparison);
  });

  it("does not import a device surface into PanelFrame", () => {
    expect(panelFrameSource).not.toMatch(/from\s+["'][^"']*\/(?:phone|camera|switch)(?:\/[^"']*)?["']/);
  });
});
