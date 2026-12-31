import { describe, expect, it } from "vitest";
import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { lightHint, permissionChoices } from "./permissionChoices";

function prompt(overrides: Partial<PermissionPrompt> = {}): PermissionPrompt {
  return {
    id: "prompt-1",
    agentName: "opencode",
    slot: 1,
    serial: "SERIAL1",
    deviceName: "Pixel 7 Pro",
    capability: "view",
    ...overrides,
  };
}

describe("permission choices", () => {
  it("offers allow until quit, always on this phone, and deny for regular prompts", () => {
    expect(permissionChoices(prompt())).toEqual([
      { answer: "allow", label: "Allow until I quit", primary: true },
      { answer: "always", label: "Always allow on this phone", primary: false },
      { answer: "yolo_light", label: "Only ask before risky steps", primary: false },
      { answer: "deny", label: "Deny", primary: false },
    ]);
  });

  it("says whose questions stop, and doesn't offer it for tokens and rescue tools", () => {
    expect(lightHint(prompt())).toContain("every agent with the shared token");
    expect(lightHint(prompt({ verified: true }))).toContain("sets opencode to YOLO light");
    expect(permissionChoices(prompt({ capability: "rescue" })).map((choice) => choice.answer)).toEqual(["allow", "always", "deny"]);
  });

  it("never offers always for prompts that need a click every time", () => {
    const choices = permissionChoices(
      prompt({
        capability: "rescue",
        needsUserClick: true,
        requestTitle: "Pair a phone",
      }),
    );
    expect(choices).toEqual([
      { answer: "allow", label: "Allow this time", primary: true },
      { answer: "deny", label: "Deny", primary: false },
    ]);
    expect(choices.some((choice: { readonly answer: PermissionAnswer }) => choice.answer === "always")).toBe(false);
  });

  it("says this app, or the open apps for the desktop at all, for desktop prompts", () => {
    expect(permissionChoices(prompt({ desktopApp: "C:\\Program Files\\Notes\\notes.exe" }))[1]).toEqual({
      answer: "always",
      label: "Always allow for this app",
      primary: false,
    });
    expect(permissionChoices(prompt({ desktopApp: "", capability: "view" }))[1]).toEqual({
      answer: "always",
      label: "Always allow seeing the open apps",
      primary: false,
    });
    expect(permissionChoices(prompt({ desktopApp: "", capability: "control" }))[1]).toEqual({
      answer: "always",
      label: "Always allow controlling the open apps",
      primary: false,
    });
  });

  it("offers a click, not a tap, for a risky click in a desktop app", () => {
    const click = prompt({
      desktopApp: "C:\\Program Files\\Shop\\shop.exe",
      needsUserClick: true,
      tap: { kind: "buy", label: "Buy now", app: "", high: false },
    });
    expect(permissionChoices(click).map((choice) => choice.label)).toEqual(["Allow this click", "Deny"]);
  });

  it("keeps phone and browser choices as they were", () => {
    const phone = prompt({
      needsUserClick: true,
      tap: { kind: "buy", label: "Buy now", app: "com.shop", high: false },
    });
    expect(permissionChoices(phone).map((choice) => choice.label)).toEqual(["Allow this tap", "Deny"]);
    expect(permissionChoices(prompt())[1]?.label).toBe("Always allow on this phone");
    const site = prompt({ site: "shop.example" });
    expect(permissionChoices(site)[1]?.label).toBe("Always allow on this site");
    const browsers = prompt({ site: "" });
    expect(permissionChoices(browsers)[1]?.label).toBe("Always allow browsers");
    const browserClick = prompt({
      site: "shop.example",
      needsUserClick: true,
      tap: { kind: "buy", label: "Buy now", app: "", high: false },
    });
    expect(permissionChoices(browserClick).map((choice) => choice.label)).toEqual(["Allow this click", "Deny"]);
  });
});
