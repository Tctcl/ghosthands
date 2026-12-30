import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import { ACTIONS } from "../../shared/actions/registry.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { executeAction } from "./execute.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\nSERIAL2  device model:Pixel_6\n";

function setup() {
  const events: AgentsEvent[] = [];
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    return Buffer.from("");
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, "allow");
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  hub.setAgentPhones(agent.nickname, ["SERIAL1"]);
  return { hub, agent, events };
}

const SWITCH_INPUTS: Readonly<Record<string, Record<string, unknown>>> = {
  switch_probe: { ip: "192.168.1.50" },
  switch_screenshot: { ip: "192.168.1.50" },
  switch_input: { ip: "192.168.1.50", kind: "tap", x: 1, y: 1 },
  switch_release_check: { ip: "192.168.1.50" },
  switch_list_files: { ip: "192.168.1.50", path: "/switch" },
  switch_copy_from_switch: { ip: "192.168.1.50", remote_path: "/a", local_path: "a" },
  switch_copy_to_switch: { ip: "192.168.1.50", local_path: "a", remote_path: "/a" },
  switch_backup_saves: { ip: "192.168.1.50" },
  switch_restore_saves: { ip: "192.168.1.50" },
  switch_install_homebrew: { ip: "192.168.1.50", local_path: "a.nro" },
  switch_pull_album: { ip: "192.168.1.50" },
  switch_network_install: { ip: "192.168.1.50" },
  switch_hbmenu_fix: { ip: "192.168.1.50" },
  switch_open_hbmenu: { ip: "192.168.1.50" },
};

/** Minimal valid input with a serial-like input for every registry action that takes one. */
const SERIAL_ACTIONS: Readonly<Record<string, Record<string, unknown>>> = {
  device_health: { serial: "SERIAL2" },
  open_room: { serial: "SERIAL2", package: "com.example.app" },
  screenshot: { serial: "SERIAL2" },
  screen_state: { serial: "SERIAL2" },
  ui_tree: { serial: "SERIAL2" },
  find_element: { serial: "SERIAL2", text: "OK" },
  wait_for_element: { serial: "SERIAL2", text: "OK", timeout_ms: 100 },
  wait_for_change: { serial: "SERIAL2", timeout_ms: 500 },
  wait_for_idle: { serial: "SERIAL2", quiet_ms: 200, timeout_ms: 500 },
  ask_user: { serial: "SERIAL2", question: "Hi" },
  list_packages: { serial: "SERIAL2" },
  tap: { serial: "SERIAL2", x: 10, y: 10 },
  tap_element: { serial: "SERIAL2", index: 1 },
  long_press: { serial: "SERIAL2", x: 10, y: 10 },
  swipe: { serial: "SERIAL2", x1: 10, y1: 10, x2: 20, y2: 20 },
  scroll: { serial: "SERIAL2", direction: "down", amount: "small" },
  type_text: { serial: "SERIAL2", text: "hi" },
  clear_text: { serial: "SERIAL2" },
  key: { serial: "SERIAL2", key: "back" },
  launch_app: { serial: "SERIAL2", package: "com.example.app" },
  open_uri: { serial: "SERIAL2", uri: "https://example.com" },
  open_settings: { serial: "SERIAL2", page: "SETTINGS" },
  install_apk: { serial: "SERIAL2", path: "C:\\app.apk" },
  clear_app_data: { serial: "SERIAL2", package: "com.example.app" },
  logcat: { serial: "SERIAL2" },
  get_clipboard: { serial: "SERIAL2" },
  set_clipboard: { serial: "SERIAL2", text: "hi" },
  list_notifications: { serial: "SERIAL2" },
  list_files: { serial: "SERIAL2" },
  read_file: { serial: "SERIAL2", path: "/sdcard/a.txt" },
  copy_file_to_pc: { serial: "SERIAL2", path: "/sdcard/a.txt" },
  copy_file_to_phone: { serial: "SERIAL2", text: "hi", name: "a.txt" },
  wait_for_notification: { serial: "SERIAL2", timeout_ms: 1000 },
  start_camera: { serial: "SERIAL2" },
  stop_camera: { serial: "SERIAL2" },
  camera_status: { serial: "SERIAL2" },
  camera_picture: { serial: "SERIAL2" },
  camera_lenses: { serial: "SERIAL2" },
  set_camera: { serial: "SERIAL2", iso: 100 },
  take_photo: { serial: "SERIAL2" },
  record_camera: { serial: "SERIAL2", action: "start" },
  listen: { serial: "SERIAL2" },
  transcribe: { serial: "SERIAL2" },
  read_text: { serial: "SERIAL2" },
  play_game: { serial: "SERIAL2", moves: [{ control: "Jump" }] },
  audio_status: { serial: "SERIAL2" },
  audio_route: { serial: "SERIAL2" },
  start_phone_mic: { serial: "SERIAL2" },
  stop_phone_mic: { serial: "SERIAL2" },
  start_phone_speaker: { serial: "SERIAL2" },
  stop_phone_speaker: { serial: "SERIAL2" },
  run_macro: { serial: "SERIAL2", name: "m" },
  start_screen: { serial: "SERIAL2" },
  list_displays: { serial: "SERIAL2" },
  start_virtual_display: { serial: "SERIAL2" },
  unlock: { serial: "SERIAL2" },
  stop_screen: { serial: "SERIAL2" },
  set_screen_quality: { serial: "SERIAL2", quality: "grid" },
  set_orientation: { serial: "SERIAL2", orientation: "portrait" },
  broadcast_input: {
    targets: [{ serial: "SERIAL2" }],
    input: { kind: "tap", point: { x: 0.5, y: 0.5 } },
  },
  fastboot_identify: { serial: "SERIAL2" },
  fastboot_reboot: { serial: "SERIAL2" },
  rescue_list_folders: { serial: "SERIAL2" },
  rescue_pull_folder: { serial: "SERIAL2", folder: "DCIM" },
  rehearsal_run: { serial: "SERIAL2", name: "m" },
  connect_switch_wifi: { serial: "SERIAL2" },
  doctor_list: { kind: "android", serial: "SERIAL2" },
  doctor_check: { kind: "android", serial: "SERIAL2", check_id: "battery" },
  doctor_fix: { kind: "android", serial: "SERIAL2", fix_id: "fix" },
  ...SWITCH_INPUTS,
};

describe("per-agent phone limits across every registry action", () => {
  it("fails every action with a serial input on a blocked phone before any permission prompt", async () => {
    const actionIds = new Set(ACTIONS.map((action) => action.id));
    const cases = Object.entries(SERIAL_ACTIONS).filter(([id]) => actionIds.has(id));
    // Keep the map honest: every action in it must exist in the registry, except gated Switch actions.
    const enabledIds = Object.keys(SERIAL_ACTIONS).filter((id) => !(id in SWITCH_INPUTS));
    expect(enabledIds.filter((id) => !actionIds.has(id))).toEqual([]);
    const regular = cases.filter(([id]) => id !== "broadcast_input");
    const broadcast = cases.filter(([id]) => id === "broadcast_input");
    expect(broadcast).toHaveLength(1);
    expect(regular.length).toBeGreaterThan(40);

    for (const [id, input] of regular) {
      const fixture = setup();
      await expect(executeAction({ hub: fixture.hub, agent: fixture.agent }, id, input)).rejects.toThrow(
        /limited claude-code to chosen phones/,
      );
      expect(fixture.events.some((event) => event.kind === "permission")).toBe(false);
    }
    for (const [id, input] of broadcast) {
      const fixture = setup();
      const outcome = await executeAction({ hub: fixture.hub, agent: fixture.agent }, id, input);
      const result = outcome as { readonly results: readonly { readonly ok: boolean; readonly error?: string }[] };
      expect(result.results[0]?.ok).toBe(false);
      expect(result.results[0]?.error).toContain("limited claude-code to chosen phones");
      expect(fixture.events.some((event) => event.kind === "permission")).toBe(false);
    }
  });

  it("filters list_devices for the limited agent while other agents still see every phone", async () => {
    const fixture = setup();
    const other = fixture.hub.openSession(createSession("session-2"), "codex");
    const limited = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_devices", {});
    const all = await executeAction({ hub: fixture.hub, agent: other }, "list_devices", {});
    const limitedSerials = (limited as { readonly devices: readonly { readonly serial: string }[] }).devices.map(
      (device) => device.serial,
    );
    const allSerials = (all as { readonly devices: readonly { readonly serial: string }[] }).devices.map(
      (device) => device.serial,
    );
    expect(limitedSerials).toEqual(["SERIAL1"]);
    expect(allSerials).toEqual(["SERIAL1", "SERIAL2"]);
  });

  it("blocks closing a room on a phone the agent is not allowed to use", async () => {
    const fixture = setup();
    fixture.hub.setAgentPhones(fixture.agent.nickname, ["SERIAL1"]);
    const room = await fixture.hub.openRoom(fixture.agent, "SERIAL1", "com.example.app");
    fixture.hub.setAgentPhones(fixture.agent.nickname, ["SERIAL2"]);
    await expect(fixture.hub.closeRoom(fixture.agent, room.id)).rejects.toThrow(
      /limited claude-code to chosen phones/,
    );
  });
});
