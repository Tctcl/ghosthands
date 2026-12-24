import { describe, expect, it } from "vitest";
import { agentUses } from "./agentUse";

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
    ).toEqual([{ agentName: "player", serial: "A", what: "front camera and microphone", canStop: true }]);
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
