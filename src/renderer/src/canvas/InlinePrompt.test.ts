import { describe, expect, it } from "vitest";
import type { PermissionPrompt } from "../../../shared/agents.js";
import { promptTitle } from "./InlinePrompt";

function prompt(overrides: Partial<PermissionPrompt> = {}): PermissionPrompt {
  return {
    id: "prompt-1",
    agentName: "codex",
    slot: 1,
    serial: "SERIAL1",
    deviceName: "Pixel 8",
    capability: "control",
    ...overrides,
  };
}

describe("the inline prompt title", () => {
  it("says click for a risky click in a desktop app", () => {
    expect(
      promptTitle(
        prompt({
          desktopApp: "C:\\Program Files\\Shop\\shop.exe",
          needsUserClick: true,
          tap: { kind: "buy", label: "Buy now", app: "", high: false },
        }),
      ),
    ).toBe('codex wants to click "Buy now".');
  });

  it("names the computer or the app for desktop prompts", () => {
    expect(promptTitle(prompt({ desktopApp: "", capability: "view" }))).toBe("codex wants to see apps on this computer.");
    expect(promptTitle(prompt({ desktopApp: "C:\\Program Files\\Notes\\notes.exe", capability: "control" }))).toBe(
      "codex wants to control notes.exe.",
    );
  });

  it("keeps phone and browser words as they were", () => {
    expect(
      promptTitle(prompt({ tap: { kind: "buy", label: "Buy now", app: "com.shop", high: false } })),
    ).toBe('codex wants to tap "Buy now".');
    expect(
      promptTitle(
        prompt({
          site: "shop.example",
          tap: { kind: "buy", label: "Buy now", app: "", high: false },
        }),
      ),
    ).toBe('codex wants to tap "Buy now".');
  });
});
