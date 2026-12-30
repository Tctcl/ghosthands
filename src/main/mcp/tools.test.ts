import { describe, expect, it } from "vitest";
import { instructionsText, saveHelperText } from "./tools.js";

describe("the MCP instructions", () => {
  it("teach an agent that knows nothing the way from open to helpers and fast rules", () => {
    const said = instructionsText(true);
    for (const part of ["several steps", "names", "browser_open", "browser_read", "save_helper", "fast rules", "rules_replay"]) {
      expect(said).toContain(part);
    }
    expect(instructionsText(false)).not.toContain("browser_read");
  });
});

describe("save_helper's answer", () => {
  it("names the tools that fit the scope", () => {
    expect(saveHelperText({ name: "Reader", allowed: true, scope: "android:com.example.app", yolo: false })).toContain("Use read_state and do_actions.");
    expect(saveHelperText({ name: "Reader", allowed: true, scope: "web:example.com", yolo: false })).toContain("Use browser_state and browser_do.");
    expect(saveHelperText({ name: "Reader", allowed: true, scope: "desktop:notes.exe", yolo: false })).toContain("Use desktop_state and desktop_do.");
  });

  it("says when the user's YOLO setting allowed the version", () => {
    const said = saveHelperText({ name: "Reader", allowed: true, scope: "web:example.com", yolo: true });
    expect(said).toBe("Allowed by the user's YOLO setting: Reader. Use browser_state and browser_do.");
    expect(said).not.toContain("The user already allowed");
  });

  it("asks the user to allow a version that doesn't run yet", () => {
    const said = saveHelperText({ name: "Reader", allowed: false, scope: "web:example.com", yolo: false });
    expect(said).toContain("Saved Reader.");
    expect(said).toContain("Settings, Apps");
    expect(said).not.toContain("browser_state");
  });
});
