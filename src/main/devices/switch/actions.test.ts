import { describe, expect, it, vi } from "vitest";
import { actionById } from "../../../shared/actions/registry.js";
import type { AgentsEvent } from "../../../shared/agents.js";
import type { SwitchCapabilities } from "../../../shared/switch.js";
import type { AdbRunner } from "../../adb.js";
import { executeAction } from "../../actions/execute.js";
import { AgentHub, type ScreenControl, type SwitchControl } from "../../agents/hub.js";
import { createSession } from "../../agents/identity.js";

const CAPABILITIES: SwitchCapabilities = {
  ip: "192.168.1.50",
  probe: { sysBotbaseVersion: "2.4.0" },
  actions: [{ id: "screenshot", label: "Take screenshots", available: true }],
  warning: "Playing online on a modified Switch can get your console banned.",
};

function setup(options: { answerClicks?: boolean } = {}) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const installs: string[] = [];
  const runAdb = vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n"));
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const consoleControl: SwitchControl = {
    probe: async () => CAPABILITIES,
    screenshot: async () => ({ ok: false, error: "not used" }),
    input: async () => ({ ok: true, message: "ok" }),
    releaseCheck: async () => ({
      checkedAt: "2026-12-22T00:00:00.000Z",
      installed: {},
      updates: { atmosphere: "unknown", hekate: "unknown" },
      errors: [],
      warning: "warning",
    }),
    chooseFolder: async () => ({ ok: true, path: "/tmp/sd" }),
    installSd: async (project) => {
      installs.push(project);
      return { ok: true, version: "1.8.0", files: [], message: `Installed ${project}.` };
    },
    listFiles: async () => ({ ok: true, path: "/", entries: [] }),
    copyFromSwitch: async () => ({ ok: true, files: 1, bytes: 1, message: "copied" }),
    copyToSwitch: async () => ({ ok: true, files: 1, bytes: 1, message: "copied" }),
    backupSaves: async () => ({ ok: true, files: 1, bytes: 1, message: "backed up" }),
    restoreSaves: async () => ({ ok: true, files: 1, bytes: 1, message: "restored" }),
    installHomebrew: async () => ({ ok: true, files: 1, bytes: 1, message: "installed" }),
    pullAlbum: async () => ({ ok: true, files: 1, bytes: 1, message: "copied" }),
    chooseInstallFiles: async () => ({ ok: true, files: [] }),
    networkInstall: async () => ({ ok: true, files: 0, bytes: 0, message: "served" }),
    installSigpatches: async () => ({ ok: true, files: [], skipped: 0, metadata: {}, message: "installed" }),
    doctorChecks: async () => [
      {
        id: "switch_sys_botbase",
        title: "sys-botbase reachable",
        status: "ok",
        explanation: "ok",
      },
    ],
    doctorRunCheck: async () => ({
      id: "switch_sys_botbase",
      title: "sys-botbase reachable",
      status: "ok",
      explanation: "ok",
    }),
    doctorFix: async () => ({ ok: true, message: "fixed" }),
    openHomebrewMenu: async () => ({ ok: true, message: "opened" }),
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        if (event.prompt.needsUserClick === true) {
          if (options.answerClicks !== false) hub.answerPermission(event.prompt.id, true);
        } else {
          hub.answerPermission(event.prompt.id, true);
        }
      }
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    console: consoleControl,
    userClickWaitMs: 20,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, log, installs };
}

describe("Switch actions and permissions", () => {
  it("marks writing actions as needing a user click every time", () => {
    const writeIds = [
      "switch_choose_folder",
      "switch_sd_install",
      "switch_copy_from_switch",
      "switch_copy_to_switch",
      "switch_backup_saves",
      "switch_restore_saves",
      "switch_install_homebrew",
      "switch_pull_album",
    ];
    for (const id of writeIds) {
      const action = actionById(id);
      expect(action?.needsUserClick).toBe(true);
      expect(action?.permission).toBe("rescue");
    }
    expect(actionById("switch_probe")?.readOnly).toBe(true);
    expect(actionById("switch_screenshot")?.readOnly).toBe(true);
    expect(actionById("switch_list_files")?.needsUserClick).toBe(false);
  });

  it("runs probe and asks for a click on every atmosphere install", async () => {
    const fixture = setup();
    const probed = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "switch_probe", {
      ip: "192.168.1.50",
    });
    expect(probed).toEqual(CAPABILITIES);

    const first = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "switch_sd_install", {
      project: "atmosphere",
    });
    const second = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "switch_sd_install", {
      project: "atmosphere",
    });
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: true });
    expect(fixture.installs).toEqual(["atmosphere", "atmosphere"]);
    const clicks = fixture.events.filter(
      (event) => event.kind === "permission" && event.prompt.needsUserClick === true,
    );
    expect(clicks).toHaveLength(2);
    expect(clicks[0]?.kind === "permission" ? clicks[0].prompt.requestTitle : "").toBe(
      "Install Atmosphere or Hekate on the SD folder",
    );
    expect(fixture.log.some((line) => line.includes("switch_probe"))).toBe(true);
  });

  it("returns needs_user when the click is not given", async () => {
    const fixture = setup({ answerClicks: false });
    await expect(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "switch_sd_install", { project: "hekate" }),
    ).rejects.toThrow(/needs_user/);
    expect(fixture.installs).toEqual([]);
  });

  it("marks new Switch writes and doctor fixes as needing a click", () => {
    for (const id of [
      "switch_choose_install_files",
      "switch_network_install",
      "switch_install_sigpatches",
      "switch_hbmenu_fix",
      "doctor_fix",
    ]) {
      expect(actionById(id)?.needsUserClick).toBe(true);
      expect(actionById(id)?.permission).toBe("rescue");
    }
    expect(actionById("switch_open_hbmenu")?.permission).toBe("control");
    expect(actionById("doctor_list")?.readOnly).toBe(true);
    expect(actionById("doctor_check")?.readOnly).toBe(true);
  });

  it("lists doctor checks, runs one and asks for a click before a fix", async () => {
    const fixture = setup();
    const listed = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "doctor_list", {
      kind: "switch",
      ip: "192.168.1.50",
    });
    expect(listed).toMatchObject({ checks: [{ id: "switch_sys_botbase", status: "ok" }] });
    const one = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "doctor_check", {
      kind: "switch",
      ip: "192.168.1.50",
      check_id: "switch_sys_botbase",
    });
    expect(one).toMatchObject({ check: { id: "switch_sys_botbase", status: "ok" } });
    const fixed = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "doctor_fix", {
      kind: "switch",
      ip: "192.168.1.50",
      fix_id: "switch_hbmenu_fix",
    });
    expect(fixed).toMatchObject({ ok: true, message: "fixed" });
    const clicks = fixture.events.filter(
      (event) => event.kind === "permission" && event.prompt.needsUserClick === true,
    );
    expect(clicks).toHaveLength(1);
  });
});
