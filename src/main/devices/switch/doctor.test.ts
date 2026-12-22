import { describe, expect, it } from "vitest";
import type { SwitchCapabilities, SwitchUpdateCheck } from "../../../shared/switch.js";
import { SWITCH_HOMEBREW_FIX_ID } from "../../../shared/switch.js";
import { buildSwitchDoctorChecks } from "./doctor.js";

const CAPABILITIES: SwitchCapabilities = {
  ip: "192.168.1.50",
  probe: { sysBotbaseVersion: "2.4.0", sysDvrModes: ["tcp-bridge"], ftpd: true, atmosphereVersion: "1.7.1" },
  actions: [],
  warning: "warning",
};

const UPDATE: SwitchUpdateCheck = {
  checkedAt: "2026-12-22T00:00:00.000Z",
  atmosphere: {
    project: "atmosphere",
    repository: "Atmosphere-NX/Atmosphere",
    version: "1.8.0",
    tag: "1.8.0",
    archive: { name: "atmosphere-1.8.0.zip", size: 1, url: "https://github.com/x" },
  },
  installed: { atmosphereVersion: "1.7.1" },
  updates: { atmosphere: "available", hekate: "unknown" },
  errors: [],
  warning: "warning",
  patchWarning: "Newer Atmosphere versions need matching sigpatches.",
};

describe("Switch doctor checks", () => {
  it("reports healthy checks and the sigpatch warning for an available update", () => {
    const checks = buildSwitchDoctorChecks({
      capabilities: CAPABILITIES,
      update: UPDATE,
      folderChosen: true,
      hbmenuPresent: true,
      overrideConfig: "[hbl_config]\noverride_any_app_key=R\n",
    });
    expect(checks.map((check) => [check.id, check.status])).toEqual([
      ["switch_sys_botbase", "ok"],
      ["switch_sysdvr", "ok"],
      ["switch_ftpd", "ok"],
      ["switch_hbmenu", "ok"],
      ["switch_takeover_key", "ok"],
      ["switch_atmosphere_current", "warn"],
    ]);
    expect(checks.find((check) => check.id === "switch_atmosphere_current")?.explanation).toContain(
      "Newer Atmosphere versions need matching sigpatches.",
    );
    expect(checks.find((check) => check.id === "switch_hbmenu")?.explanation).toContain("full-memory");
  });

  it("offers the homebrew fix when files or the takeover key are missing", () => {
    const checks = buildSwitchDoctorChecks({
      capabilities: { ...CAPABILITIES, probe: { atmosphereVersion: "1.7.1" } },
      folderChosen: true,
      hbmenuPresent: false,
      overrideConfig: "[hbl_config]\noverride_key=!R\n",
    });
    expect(checks.find((check) => check.id === "switch_sys_botbase")?.status).toBe("fail");
    expect(checks.find((check) => check.id === "switch_sysdvr")?.status).toBe("warn");
    expect(checks.find((check) => check.id === "switch_hbmenu")).toMatchObject({
      status: "fail",
      fixActionId: SWITCH_HOMEBREW_FIX_ID,
    });
    expect(checks.find((check) => check.id === "switch_takeover_key")).toMatchObject({
      status: "fail",
      fixActionId: SWITCH_HOMEBREW_FIX_ID,
    });
    expect(checks.find((check) => check.id === "switch_atmosphere_current")?.status).toBe("warn");
  });

  it("asks for the SD folder before checking hbmenu files", () => {
    const checks = buildSwitchDoctorChecks({
      capabilities: CAPABILITIES,
      update: { ...UPDATE, updates: { atmosphere: "current", hekate: "unknown" } },
      folderChosen: false,
      hbmenuPresent: false,
    });
    expect(checks.find((check) => check.id === "switch_hbmenu")?.status).toBe("fail");
    expect(checks.find((check) => check.id === "switch_hbmenu")?.explanation).toContain("Choose the Switch SD card folder");
    expect(checks.find((check) => check.id === "switch_atmosphere_current")?.status).toBe("ok");
  });
});
