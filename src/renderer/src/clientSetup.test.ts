import { describe, expect, it } from "vitest";
import type { ClientInfo } from "../../shared/api.js";
import { clientRowState, confirmActionLabel, formatClientResult } from "./clientSetup.js";

function client(partial: Partial<ClientInfo>): ClientInfo {
  return {
    id: "cursor",
    name: "Cursor",
    detected: true,
    supported: true,
    configPath: "/home/ada/.cursor/mcp.json",
    configured: false,
    upToDate: false,
    ...partial,
  };
}

describe("client setup row state", () => {
  it("offers Set up when Ghosthands is not in the config yet", () => {
    const state = clientRowState(client({ detected: true, configured: false }));
    expect(state.primaryAction).toBe("setup");
    expect(state.primaryLabel).toBe("Set up");
    expect(state.configuredLabel).toBe("Not configured");
    expect(state.detectedLabel).toBe("Detected");
    expect(state.canRemove).toBe(false);
    expect(state.path).toBe("/home/ada/.cursor/mcp.json");
  });

  it("offers Update and Remove when an older entry is present", () => {
    const state = clientRowState(client({ configured: true, upToDate: false }));
    expect(state.primaryAction).toBe("update");
    expect(state.primaryLabel).toBe("Update");
    expect(state.configuredLabel).toBe("Needs update");
    expect(state.canRemove).toBe(true);
  });

  it("shows Configured when the entry matches the current endpoint and token", () => {
    const state = clientRowState(client({ configured: true, upToDate: true }));
    expect(state.configuredLabel).toBe("Configured");
    expect(state.canRemove).toBe(true);
  });

  it("keeps Set up available for a client that is not detected", () => {
    const state = clientRowState(client({ detected: false, configured: false }));
    expect(state.detectedLabel).toBe("Not detected");
    expect(state.primaryLabel).toBe("Set up");
  });
});

describe("client preview helpers", () => {
  it("labels the confirm button for setup and removal", () => {
    expect(confirmActionLabel("setup", true)).toBe("Write changes");
    expect(confirmActionLabel("setup", false)).toBe("Write anyway");
    expect(confirmActionLabel("remove", true)).toBe("Remove from config");
  });

  it("finishes result messages with a full stop", () => {
    expect(formatClientResult(true, "Created config")).toBe("Created config.");
    expect(formatClientResult(false, "Could not write.")).toBe("Could not write.");
    expect(formatClientResult(false, "")).toMatch(/could not/i);
  });
});
