import { describe, expect, it } from "vitest";
import type { PermissionPrompt } from "../../shared/agents.js";
import { permissionChoices } from "./permissionChoices";
import { riskyTapCopy } from "./riskyTap";

const prompt: PermissionPrompt = {
  id: "p1",
  agentName: "codex",
  slot: 1,
  serial: "S",
  deviceName: "Pixel 8",
  capability: "control",
  needsUserClick: true,
  requestTitle: 'tap "Buy now"',
  tap: { kind: "buy", label: "Buy now", app: "com.shop", high: false },
};

describe("the question before a risky tap", () => {
  it("names the button, the app and the phone", () => {
    const copy = riskyTapCopy(prompt, { "com.shop": "Shop" });
    expect(copy?.title).toBe('codex wants to tap "Buy now"');
    expect(copy?.body).toContain("spends money in Shop on Pixel 8");
  });

  it("offers no answer that is remembered", () => {
    expect(permissionChoices(prompt).map((choice) => choice.label)).toEqual(["Allow this tap", "Deny"]);
  });

  it("leaves other questions alone", () => {
    const { tap: _tap, ...other } = prompt;
    expect(riskyTapCopy(other, {})).toBeUndefined();
  });
});
