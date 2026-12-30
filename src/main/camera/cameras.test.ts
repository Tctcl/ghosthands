import { describe, expect, it } from "vitest";
import { parseCameraList } from "./cameras.js";

describe("parseCameraList", () => {
  it("reads camera ids and facings from dumpsys media.camera", () => {
    const output = `== Camera Service information ==
  Number of camera devices: 3
  Camera 0 information:
    Camera ID: 0
    Resource cost: 100
    Facing: BACK
  Camera 1 information:
    Camera ID: 1
    Facing: FRONT
  Camera 2 information:
    Camera ID: 2
    Facing: EXTERNAL
`;
    expect(parseCameraList(output)).toEqual([
      { id: "0", facing: "back", label: "Camera 0 (back)" },
      { id: "1", facing: "front", label: "Camera 1 (front)" },
      { id: "2", label: "Camera 2 (external)" },
    ]);
  });

  it("accepts numeric facing values and blocks without a facing", () => {
    const output = `Camera ID: 4
Facing: 1
Camera 0 information:
  Camera ID: 0
`;
    expect(parseCameraList(output)).toEqual([
      { id: "0", label: "Camera 0" },
      { id: "4", facing: "front", label: "Camera 4 (front)" },
    ]);
  });

  it("returns an empty list when the dump has no cameras", () => {
    expect(parseCameraList("")).toEqual([]);
    expect(parseCameraList("== Camera Service information ==\n  Number of camera devices: 0\n")).toEqual([]);
  });

  it("reads the Camera HAL device blocks of Android 17", () => {
    const output = `== Camera Service information ==
== Camera HAL device device@1.1/internal/0 (v1.4) static information: ==
  Device version: 1.1
  Facing: Back
== Camera HAL device device@1.1/internal/1 (v1.4) static information: ==
  Facing: Front
== Camera HAL device device@1.1/external/2 (v1.4) static information: ==
  Facing: External
`;
    expect(parseCameraList(output)).toEqual([
      { id: "0", facing: "back", label: "Camera 0 (back)" },
      { id: "1", facing: "front", label: "Camera 1 (front)" },
      { id: "2", label: "Camera 2 (external)" },
    ]);
  });
});
