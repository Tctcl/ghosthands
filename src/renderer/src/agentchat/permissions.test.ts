import { describe, expect, it } from "vitest";
import type { AcpPermissionRequest } from "../../../shared/acp.js";
import {
  permissionActions,
  permissionDetailText,
  permissionHeadline,
  permissionMeta,
} from "./permissions";

function request(
  overrides: Partial<AcpPermissionRequest> = {},
  options: { readonly omitCwd?: boolean } = {},
): AcpPermissionRequest {
  return {
    requestId: "r1",
    sessionId: "s1",
    agentId: "opencode",
    agentName: "OpenCode",
    tokenName: "opencode",
    slot: 1,
    toolCallId: "call",
    title: "Run a command",
    kind: "execute",
    detail: "npm test",
    ...(options.omitCwd === true ? {} : { cwd: "C:\\Projects\\ghosthands project" }),
    options: [
      { optionId: "always", name: "Always allow", kind: "allow_always" },
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "never", name: "Never", kind: "reject_always" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
    bypassesGhosthands: false,
    ...overrides,
  };
}

describe("agent permission prompts", () => {
  it("picks allow_once and reject_once, ignoring allow_always", () => {
    const actions = permissionActions(request());
    expect(actions.allowOnce?.optionId).toBe("allow");
    expect(actions.deny?.optionId).toBe("deny");
    const onlyAllowAlways = request({
      options: [
        { optionId: "always", name: "Always allow", kind: "allow_always" },
      ],
    });
    expect(permissionActions(onlyAllowAlways)).toEqual({ allowOnce: undefined, deny: undefined });
  });

  it("writes the normal headline, meta and command detail", () => {
    expect(permissionHeadline(request())).toBe("OpenCode wants to run a terminal command on this PC.");
    expect(permissionMeta(request())).toBe("TERMINAL · ghosthands project");
    expect(permissionDetailText(request())).toBe("$ npm test");
    expect(permissionHeadline(request({ kind: "edit", detail: "/tmp/a.ts" }))).toBe("OpenCode wants to edit a file on this PC.");
    expect(permissionDetailText(request({ kind: "edit", detail: "/tmp/a.ts" }))).toBe("/tmp/a.ts");
    expect(permissionMeta(request({}, { omitCwd: true }))).toBe("TERMINAL · THIS PC");
  });

  it("writes the red adb-guard warning with the device name, serial or a device", () => {
    const guarded = request({
      detail: "adb -s emulator-5554 shell input tap 10 20",
      bypassesGhosthands: true,
      guard: { tools: ["adb"], serials: ["emulator-5554"], deviceName: "Pixel 7 Pro" },
    });
    expect(permissionHeadline(guarded)).toBe(
      "This would control Pixel 7 Pro without showing it. Use the Ghosthands tools instead.",
    );
    expect(permissionMeta(guarded)).toBe("TERMINAL · THIS PC");
    expect(permissionDetailText(guarded)).toBe("$ adb -s emulator-5554 shell input tap 10 20");

    const serialOnly = request({
      bypassesGhosthands: true,
      guard: { tools: ["fastboot"], serials: ["R58M"] },
    });
    expect(permissionHeadline(serialOnly)).toBe(
      "This would control R58M without showing it. Use the Ghosthands tools instead.",
    );

    const noDevice = request({ bypassesGhosthands: true, guard: { tools: ["scrcpy"], serials: [] } });
    expect(permissionHeadline(noDevice)).toBe(
      "This would control a device without showing it. Use the Ghosthands tools instead.",
    );
  });
});
