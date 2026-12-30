import { describe, expect, it } from "vitest";
import type { CameraFacing } from "../../../shared/camera.js";
import { agentUses, cameraPanelSteps } from "./agentUse";

const base = { running: true, mic: false, phoneSpeaker: false };

describe("agentUses", () => {
  it("names what an agent started, and leaves the user's own cameras out", () => {
    expect(
      agentUses(
        [
          { ...base, serial: "A", startedBy: "player", cameraFacing: "front", mic: true },
          { ...base, serial: "B", cameraFacing: "back" },
          { ...base, running: false, serial: "C", startedBy: "player" },
        ],
        [],
      ),
    ).toEqual([{ agentName: "player", serial: "A", what: "front camera and microphone", canStop: true, camera: "front" }]);
  });

  it("shows listening in on the user's session, but not twice for the agent's own", () => {
    const listening = [
      { agentName: "player", serial: "A", source: "mic" as const },
      { agentName: "player", serial: "B", source: "output" as const },
    ];
    expect(
      agentUses(
        [
          { ...base, serial: "A", startedBy: "player", audioOnly: true, mic: true },
          { ...base, serial: "B", phoneSpeaker: true },
        ],
        listening,
      ),
    ).toEqual([
      { agentName: "player", serial: "A", what: "microphone", canStop: true },
      { agentName: "player", serial: "B", what: "phone sound", canStop: false },
    ]);
  });
});

describe("cameraPanelSteps", () => {
  const use = (camera?: CameraFacing) => [{ agentName: "player", serial: "A", what: "camera", canStop: true, camera }];
  const panel = (kind: string) => [{ id: "p1", screen: { deviceKey: "A", kind } }];
  const running = (facing: CameraFacing) => new Map([["A", facing]]);

  it("opens a panel for a camera an agent starts, but not for sound alone", () => {
    expect(cameraPanelSteps(use("back"), new Map(), panel("phone"))).toEqual([{ kind: "add", serial: "A", facing: "back" }]);
    expect(cameraPanelSteps(use(), new Map(), [])).toEqual([]);
  });

  it("uses a panel that is there, and leaves a closed one closed", () => {
    expect(cameraPanelSteps(use("back"), new Map(), panel("back-cam"))).toEqual([]);
    expect(cameraPanelSteps(use("back"), running("back"), [])).toEqual([]);
    expect(cameraPanelSteps(use("front"), running("back"), [])).toEqual([]);
  });

  it("turns the open panel when the camera changes sides", () => {
    expect(cameraPanelSteps(use("front"), running("back"), panel("back-cam"))).toEqual([
      { kind: "turn", panelId: "p1", serial: "A", facing: "front" },
    ]);
  });
});
