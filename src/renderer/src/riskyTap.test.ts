import { describe, expect, it } from "vitest";
import type { PermissionPrompt } from "../../shared/agents.js";
import { permissionChoices } from "./permissionChoices";
import { dialogCopy, riskyTapCopy } from "./riskyTap";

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

  it("shows what a page asks and what the agent would enter", () => {
    const { tap: _tap, ...other } = { ...prompt, site: "shop.example" };
    const asked = dialogCopy({ ...other, dialog: { kind: "confirm", message: "Pay now?", risk: "buy" } });
    expect(asked).toEqual({ title: "codex wants to answer OK", body: 'The page asks "Pay now?" on shop.example. It looks like OK spends money. Your answer counts for this one dialog.' });
    expect(dialogCopy({ ...other, dialog: { kind: "prompt", message: "Your name?", text: "Ada" } })?.title).toBe('codex wants to enter "Ada"');
    expect(dialogCopy(prompt)).toBeUndefined();
  });

  it("asks about a click in an app on the computer", () => {
    const click: PermissionPrompt = {
      ...prompt,
      deviceName: "this computer",
      desktopApp: "C:\\Program Files\\Notes\\notes.exe",
      tap: { kind: "buy", label: "Buy now", app: "", high: false },
    };
    expect(riskyTapCopy(click, {})).toEqual({
      title: 'codex wants to click "Buy now"',
      body: "This looks like a button that spends money in notes.exe. Your answer counts for this one click.",
    });
    expect(permissionChoices(click).map((choice) => choice.label)).toEqual(["Allow this click", "Deny"]);
  });

  it("leaves other questions alone", () => {
    const { tap: _tap, ...other } = prompt;
    expect(riskyTapCopy(other, {})).toBeUndefined();
  });
});
