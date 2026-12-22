import { describe, expect, it } from "vitest";
import { parsePhysicalDisplays } from "./displays.js";

const BUILT_IN = `
DISPLAY MANAGER (dumpsys display)
  mOnlyCodecDefaultEnabled=false
  Display 0:
    mDisplayId=0
    mLayerStack=0
    mHasContent=true
    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, displayGroupId 0, FLAG_SECURE, FLAG_SUPPORTS_PROTECTED_BUFFERS, real 1080 x 2400, largest app 1080 x 2400, smallest app 1080 x 2400, app VSYNC 60.000004 fps, min refresh 60.0 Hz, max refresh 60.0 Hz, mode 1, defaultMode 1, isHdr=false, rotation 0, density 420 (508.149 x 508.149) dpi, layerStack 0, colorMode 0, screenRoundingMode 1, supportedColorModes [0], hasArrSupport=false, frameRateCategoryRate=60.0, supportedModes [{id=1, width=1080, height=2400, fps=60.000004, alternativeRefreshRates=[], supportedHdrTypes=[]}]}
    mDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, displayGroupId 0, FLAG_SECURE, real 1080 x 2400, density 420, rotation 0}
    mDisplayDeviceInfo=DisplayDeviceInfo{"Built-in Screen": uniqueId="local:4619827259835644672", 1080 x 2400, modeId 1, defaultModeId 1, supportedModes [{id=1, width=1080, height=2400, fps=60.000004}], colorMode 0, density 420, xDpi 508.149, yDpi 508.149, state ON}
  Display 1:
    mDisplayId=1
    mBaseDisplayInfo=DisplayInfo{"HDMI Screen", displayId 1, displayGroupId 0, FLAG_PRESENTATION, real 1920 x 1080, largest app 1920 x 1080, rotation 1, density 213 (213.0 x 213.0) dpi}
    mDisplayDeviceInfo=DisplayDeviceInfo{"HDMI Screen": uniqueId="local:2", 1920 x 1080, density 213, state ON}
`;

describe("parsePhysicalDisplays", () => {
  it("reads the main and external displays with size and density", () => {
    expect(parsePhysicalDisplays(BUILT_IN)).toEqual([
      { id: 0, name: "Built-in Screen", width: 1080, height: 2400, dpi: 420, rotation: 0 },
      { id: 1, name: "HDMI Screen", width: 1920, height: 1080, dpi: 213, rotation: 1 },
    ]);
  });

  it("falls back to DisplayDeviceInfo blocks when no DisplayInfo is printed", () => {
    const output = `
  Display 0:
    mDisplayId=0
    mDisplayDeviceInfo=DisplayDeviceInfo{"Built-in Screen": uniqueId="local:1", 720 x 1600, density 280, state ON}
  Display 2:
    mDisplayId=2
    mDisplayDeviceInfo=DisplayDeviceInfo{"External Screen": uniqueId="local:2", 1280 x 720, density 160, state ON}
`;
    expect(parsePhysicalDisplays(output)).toEqual([
      { id: 0, name: "Built-in Screen", width: 720, height: 1600, dpi: 280 },
      { id: 2, name: "External Screen", width: 1280, height: 720, dpi: 160 },
    ]);
  });

  it("merges duplicate DisplayInfo blocks for one display without losing fields", () => {
    const output = `
  mBaseDisplayInfo=DisplayInfo{"Foldable", displayId 0, real 904 x 2112, density 380}
  mDisplayInfo=DisplayInfo{"Foldable", displayId 0, rotation 0}
`;
    expect(parsePhysicalDisplays(output)).toEqual([
      { id: 0, name: "Foldable", width: 904, height: 2112, dpi: 380, rotation: 0 },
    ]);
  });

  it("reads a device with only an overlay display", () => {
    const output = `DisplayInfo{"Overlay #1", displayId 5, displayGroupId 0, real 720 x 1280, density 320}`;
    expect(parsePhysicalDisplays(output)).toEqual([
      { id: 5, name: "Overlay #1", width: 720, height: 1280, dpi: 320 },
    ]);
  });

  it("returns an empty list for empty, error or unrelated output", () => {
    expect(parsePhysicalDisplays("")).toEqual([]);
    expect(parsePhysicalDisplays("\n\n")).toEqual([]);
    expect(parsePhysicalDisplays("error: no devices/emulators found")).toEqual([]);
    expect(parsePhysicalDisplays("Display 0:\n  mDisplayId=0\n  mState=ON\n")).toEqual([]);
    expect(parsePhysicalDisplays('DisplayInfo{"Broken", displayId')).toEqual([]);
  });
});
