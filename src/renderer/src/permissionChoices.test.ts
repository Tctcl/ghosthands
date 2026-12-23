import { describe, expect, it } from "vitest";
import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { permissionChoices } from "./permissionChoices";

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
      { answer: "deny", label: "Deny", primary: false },
    ]);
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
});
