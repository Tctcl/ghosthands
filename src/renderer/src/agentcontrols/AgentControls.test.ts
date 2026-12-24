import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentsState } from "../../../shared/agents.js";
import { ConnectedAgentsSection } from "../AgentSections";

const state: AgentsState = {
  port: 47110,
  listening: true,
  error: undefined,
  paused: false,
  connected: [
    { nickname: "claude-code-2", slot: 2, verified: true, paused: true, phones: ["SERIAL1"] },
  ],
  tokenStored: "plain",
  namedTokens: [],
  permissions: [],
  readOnlyPhones: [],
  agentControls: [
    { nickname: "claude-code", paused: true, phones: ["SERIAL1"] },
    { nickname: "nightly-check", paused: false, phones: ["SERIAL2"] },
  ],
  agentPermissions: [
    {
      agentName: "claude-code-2",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "control",
      scope: "session",
    },
    {
      agentName: "claude-code-2",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "view",
      scope: "always",
      id: "11111111-1111-4111-8111-111111111111",
    },
    {
      agentName: "claude-code-2",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "front_camera",
      scope: "denied",
    },
  ],
  rooms: [],
  questions: [],
};

describe("ConnectedAgentsSection controls", () => {
  it("shows Pause / Resume, paused state, phones, permissions with Remove and Disconnect", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectedAgentsSection, { state, activity: [], now: Date.parse("2026-12-23T10:00:00Z") }),
    );
    expect(html).toContain("claude-code-2");
    expect(html).toContain("Paused");
    expect(html).toContain("Resume");
    expect(html).toContain("All phones");
    expect(html).toContain("Chosen phones");
    expect(html).toContain("SERIAL1");
    expect(html).toContain("Until I quit");
    expect(html).toContain("Always");
    expect(html).toContain("Denied");
    expect(html).toContain("Remove");
    expect(html).toContain("Disconnect");
    expect(html).toContain("It can connect again with the same token.");
  });

  it("lists paused or limited agents that are not connected now so they can be undone", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectedAgentsSection, {
        state: { ...state, connected: [] },
        activity: [],
        now: Date.parse("2026-12-23T10:00:00Z"),
      }),
    );
    expect(html).toContain("Paused or limited agents not connected");
    expect(html).toContain("claude-code");
    expect(html).toContain("nightly-check");
    expect(html).toContain("Resume");
    expect(html).toContain("All phones");
  });
});
