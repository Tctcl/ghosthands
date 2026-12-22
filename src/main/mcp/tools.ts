import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ACTIONS } from "../../shared/actions/registry.js";
import type {
  CameraModeInfo,
  CameraModeState,
} from "../../shared/camera.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import type { DeviceHealth } from "../../shared/health.js";
import type { Macro } from "../../shared/macros.js";
import type {
  ChooseFolderResult,
  EmulatorCreateResult,
  EmulatorInfo,
  FastbootIdentifyResult,
  FastbootRebootResult,
  PullFolderResult,
  RehearsalExportResult,
  RehearsalRunResult,
  RescueActionResult,
  RescueProgress,
  SdcardListResult,
  SpeechInfo,
} from "../../shared/rescue.js";
import type { Room } from "../../shared/rooms.js";
import type { BroadcastOutcome } from "../../shared/screen.js";
import type { NamedTokenInfo, NamedTokenResult } from "../../shared/agents.js";
import { orientationLabel, type DeviceOrientation } from "../../shared/orientation.js";
import { executeAction } from "../actions/execute.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import {
  describeFoundElement,
  describeSelector,
  pathBasename,
  type ElementSelector,
  type FoundElement,
} from "../qa.js";
import { formatScreenState, type ScreenState } from "../screen-state.js";

export const SERVER_VERSION = "0.0.0"; // x-release-please-version

function text(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }] };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function run(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work();
  } catch (error) {
    return { content: [{ type: "text", text: errorText(error) }], isError: true };
  }
}

function selectorOf(args: {
  readonly text?: string | undefined;
  readonly resource_id?: string | undefined;
  readonly content_description?: string | undefined;
  readonly class?: string | undefined;
}): ElementSelector {
  return {
    ...(args.text === undefined ? {} : { text: args.text }),
    ...(args.resource_id === undefined ? {} : { resourceId: args.resource_id }),
    ...(args.content_description === undefined ? {} : { description: args.content_description }),
    ...(args.class === undefined ? {} : { className: args.class }),
  };
}

function foundElementsText(elements: readonly FoundElement[]): string {
  return elements.map((element, index) => `${index + 1}. ${describeFoundElement(element)}`).join("\n");
}

function inputRecord(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function inputString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  return typeof value === "string" ? value : undefined;
}

function inputDisplay(input: Record<string, unknown>): string | undefined {
  return inputString(input, "display") ?? inputString(input, "room");
}

function selectorFromInput(input: Record<string, unknown>): ElementSelector {
  const textValue = inputString(input, "text");
  const resourceId = inputString(input, "resource_id");
  const description = inputString(input, "content_description");
  const className = inputString(input, "class");
  return selectorOf({
    ...(textValue === undefined ? {} : { text: textValue }),
    ...(resourceId === undefined ? {} : { resource_id: resourceId }),
    ...(description === undefined ? {} : { content_description: description }),
    ...(className === undefined ? {} : { class: className }),
  });
}

function appendTree(message: string, tree: string | undefined): string {
  return tree === undefined ? message : `${message}\n\n${tree}`;
}

function describeCameraBackend(label: string, availability: { available: boolean; backend: string; reason?: string }): string {
  return `${label}: ${availability.available ? `available (${availability.backend})` : `unavailable (${availability.reason ?? availability.backend})`}.`;
}

async function formatCameraStatus(result: { state: CameraModeState; info?: CameraModeInfo }): Promise<string> {
  const state = result.state;
  if (!state.running) return "Camera mode is not running.";
  const what =
    state.audioOnly === true
      ? state.mic
        ? "audio-only microphone"
        : "audio-only phone audio"
      : `${state.cameraFacing ?? "back"} camera${state.mic ? " with microphone" : state.phoneSpeaker ? " with phone audio" : ""}`;
  const lines = [`Camera mode is running on ${state.serial ?? "the phone"}: ${what}.`];
  if (state.startedBy !== undefined) lines.push(`Started by ${state.startedBy}.`);
  if (result.info !== undefined) {
    lines.push(describeCameraBackend("Virtual camera", result.info.virtualCamera));
    lines.push(describeCameraBackend("Virtual mic", result.info.virtualMic));
  }
  return lines.join("\n");
}

async function formatResult(
  actionId: string,
  result: unknown,
  input: Record<string, unknown>,
  agent: AgentSession,
  hub: AgentHub,
): Promise<CallToolResult> {
  switch (actionId) {
    case "set_nickname":
      return text(`Your nickname is now ${(result as { nickname: string }).nickname}.`);
    case "list_devices": {
      const devices = (result as { devices: readonly Device[] }).devices;
      if (devices.length === 0) return text("No devices are connected.");
      return text(devices.map((d) => `${d.serial}: ${displayName(d)}, ${isReady(d) ? "ready" : d.state}`).join("\n"));
    }
    case "device_health": {
      const devices = (result as { devices: readonly DeviceHealth[] }).devices;
      if (devices.length === 0) return text("No devices are connected.");
      return text(
        devices
          .map((d) => {
            const battery = d.battery.level === undefined ? "battery unknown" : `battery ${d.battery.level}%`;
            const temp =
              d.battery.temperatureCelsius === undefined ? "" : `, ${d.battery.temperatureCelsius} °C`;
            const error = d.lastError === undefined ? "" : `, last error: ${d.lastError}`;
            return `${d.serial}: ${d.connected ? "connected" : "offline"}, ${d.transport}, ${battery}${temp}${error}`;
          })
          .join("\n"),
      );
    }
    case "open_room": {
      const room = (result as { room: Room }).room;
      if (room.fallback) {
        return text(
          `${room.message ?? `Virtual displays aren't supported here, so ${room.app} opened on the main screen instead.`} ` +
            `Use display: "${room.id}" with the other tools to act on it.`,
        );
      }
      return text(`Opened room ${room.id} for ${room.app}. Use display: "${room.id}" with the other tools to act in it.`);
    }
    case "list_rooms": {
      const rooms = (result as { rooms: readonly Room[] }).rooms;
      if (rooms.length === 0) return text("No rooms are open. Open one with open_room.");
      return text(
        rooms
          .map((room) =>
            room.fallback
              ? `${room.id}: ${room.app} on ${room.serial} (main screen fallback: ${room.message ?? "virtual displays aren't supported"})`
              : `${room.id}: ${room.app} on ${room.serial} (virtual display)`,
          )
          .join("\n"),
      );
    }
    case "close_room":
      return text(`Closed room ${(result as { room: Room }).room.id}.`);
    case "screenshot": {
      const shot = result as {
        readonly device: Device;
        readonly jpeg: Uint8Array;
        readonly size: { readonly width: number; readonly height: number };
        readonly warning?: string;
      };
      const summary = `Screen of ${displayName(shot.device)} (${shot.device.serial}), ${shot.size.width}x${shot.size.height} pixels.`;
      return {
        content: [
          { type: "image", data: Buffer.from(shot.jpeg).toString("base64"), mimeType: "image/jpeg" },
          { type: "text", text: shot.warning === undefined ? summary : `${summary} ${shot.warning}` },
        ],
      };
    }
    case "screen_state":
      return text(formatScreenState(result as ScreenState));
    case "ui_tree": {
      const tree = result as {
        readonly device: Device;
        readonly text: string;
        readonly size: { readonly width: number; readonly height: number };
      };
      return text(`Elements on ${displayName(tree.device)} (${tree.size.width}x${tree.size.height}):\n${tree.text}`);
    }
    case "find_element": {
      const found = result as {
        readonly device: Device;
        readonly size: { readonly width: number; readonly height: number };
        readonly found: boolean;
        readonly elements: readonly FoundElement[];
      };
      const selector = selectorFromInput(input);
      if (!found.found) {
        return text(`No element matching ${describeSelector(selector)} was found on ${displayName(found.device)}.`);
      }
      return text(
        `Found ${found.elements.length} element${found.elements.length === 1 ? "" : "s"} on ${displayName(found.device)} (${found.size.width}x${found.size.height}):\n${foundElementsText(found.elements)}`,
      );
    }
    case "wait_for_element": {
      const found = result as {
        readonly device: Device;
        readonly size: { readonly width: number; readonly height: number };
        readonly found: boolean;
        readonly elements: readonly FoundElement[];
      };
      const selector = selectorFromInput(input);
      const timeoutMs = typeof input["timeout_ms"] === "number" ? input["timeout_ms"] : 5000;
      if (!found.found) {
        return text(
          `No element matching ${describeSelector(selector)} appeared on ${displayName(found.device)} within ${timeoutMs} ms.`,
        );
      }
      return text(
        `Found an element on ${displayName(found.device)} (${found.size.width}x${found.size.height}):\n${foundElementsText(found.elements)}`,
      );
    }
    case "list_packages": {
      const resultData = result as { readonly packages: readonly string[] };
      return text(resultData.packages.length === 0 ? "No packages found." : resultData.packages.join("\n"));
    }
    case "tap": {
      const device = (result as { device: Device }).device;
      const tree = (result as { ui_tree?: string }).ui_tree;
      return text(appendTree(`Tapped (${String(input["x"])}, ${String(input["y"])}) on ${displayName(device)}.`, tree));
    }
    case "tap_element": {
      const device = (result as { device: Device }).device;
      const tree = (result as { ui_tree?: string }).ui_tree;
      const index = input["index"];
      const message =
        typeof index === "number"
          ? `Tapped element ${index} on ${displayName(device)}.`
          : `Tapped the element matching ${describeSelector(selectorFromInput(input))} on ${displayName(device)}.`;
      return text(appendTree(message, tree));
    }
    case "long_press": {
      const device = (result as { device: Device }).device;
      return text(`Long-pressed (${String(input["x"])}, ${String(input["y"])}) on ${displayName(device)}.`);
    }
    case "swipe":
      return text(appendTree(`Swiped on ${displayName((result as { device: Device }).device)}.`, (result as { ui_tree?: string }).ui_tree));
    case "scroll": {
      const device = (result as { device: Device }).device;
      const message = `Scrolled ${String(input["direction"])} (${String(input["amount"])}) on ${displayName(device)}.`;
      return text(appendTree(message, (result as { ui_tree?: string }).ui_tree));
    }
    case "type_text": {
      const device = (result as { device: Device }).device;
      const typed = typeof input["text"] === "string" ? [...input["text"]].length : 0;
      return text(appendTree(`Typed ${typed} characters on ${displayName(device)}.`, (result as { ui_tree?: string }).ui_tree));
    }
    case "clear_text":
      return text(`Cleared the focused field on ${displayName((result as { device: Device }).device)}.`);
    case "key": {
      const device = (result as { device: Device }).device;
      return text(
        appendTree(`Pressed ${String(input["key"])} on ${displayName(device)}.`, (result as { ui_tree?: string }).ui_tree),
      );
    }
    case "launch_app": {
      const device = (result as { device: Device }).device;
      return text(
        appendTree(
          `Asked ${displayName(device)} to open ${String(input["package"])}.`,
          (result as { ui_tree?: string }).ui_tree,
        ),
      );
    }
    case "open_uri": {
      const device = (result as { device: Device }).device;
      return text(`Asked ${displayName(device)} to open ${String(input["uri"])}.`);
    }
    case "open_settings": {
      const device = (result as { device: Device }).device;
      return text(`Asked ${displayName(device)} to open settings page ${String(input["page"])}.`);
    }
    case "install_apk": {
      const device = (result as { device: Device }).device;
      const path = typeof input["path"] === "string" ? input["path"] : "";
      return text(`Installed ${pathBasename(path)} on ${displayName(device)}.`);
    }
    case "clear_app_data": {
      const device = (result as { device: Device }).device;
      return text(`Cleared the data of ${String(input["package"])} on ${displayName(device)}.`);
    }
    case "logcat": {
      const logs = result as { readonly device: Device; readonly lines: readonly string[] };
      if (logs.lines.length === 0) return text(`No log lines returned from ${displayName(logs.device)}.`);
      return text(logs.lines.join("\n"));
    }
    case "get_clipboard": {
      const clip = result as { readonly device: Device; readonly text: string };
      if (clip.text === "") return text(`The clipboard of ${displayName(clip.device)} is empty.`);
      return text(`The clipboard of ${displayName(clip.device)} contains:\n${clip.text}`);
    }
    case "set_clipboard":
      return text(`Updated the clipboard of ${displayName((result as { device: Device }).device)}.`);
    case "camera_status":
      return text(await formatCameraStatus(result as { state: CameraModeState; info?: CameraModeInfo }));
    case "start_camera": {
      const started = result as { readonly device: Device; readonly state: CameraModeState };
      const what =
        started.state.audioOnly === true
          ? started.state.mic
            ? "audio-only mode with the microphone"
            : "audio-only mode with phone audio"
          : `${started.state.cameraFacing ?? "back"} camera${started.state.mic ? " and microphone" : started.state.phoneSpeaker ? " and phone audio" : ""}`;
      return text(
        `Started ${what} on ${displayName(started.device)} (${started.device.serial}). The user sees a live badge for ${agent.nickname}.`,
      );
    }
    case "stop_camera": {
      const stopped = result as { readonly stopped: boolean; readonly state: CameraModeState };
      if (!stopped.stopped) return text("Camera mode was not running.");
      const where = stopped.state.serial ?? inputString(input, "serial") ?? "the phone";
      return text(`Stopped camera mode on ${where}.`);
    }
    case "list_macros": {
      const macros = (result as { macros: readonly Macro[] }).macros;
      if (macros.length === 0) return text("No macros are saved. Save one with save_macro.");
      return text(
        macros
          .map(
            (macro) =>
              `${macro.name} (id ${macro.id}, made by ${macro.createdBy}, ${macro.steps.length} step${macro.steps.length === 1 ? "" : "s"}: ${macro.steps.map((step) => step.kind).join(", ")})`,
          )
          .join("\n"),
      );
    }
    case "run_macro": {
      const runResult = result as {
        readonly macroName: string;
        readonly completed: boolean;
        readonly stepsRun: number;
        readonly totalSteps: number;
        readonly serial?: string;
        readonly failedStep?: { readonly index: number; readonly kind: string; readonly error: string };
      };
      if (runResult.completed) {
        return text(
          `Ran macro "${runResult.macroName}" on ${runResult.serial ?? "the device"} (${runResult.stepsRun} of ${runResult.totalSteps} steps).`,
        );
      }
      const failed = runResult.failedStep;
      const where = failed === undefined ? "an unknown step" : `step ${failed.index} (${failed.kind})`;
      const reason = failed?.error ?? "unknown error";
      const message = `Macro "${runResult.macroName}" stopped at ${where}: ${reason} (${runResult.stepsRun} of ${runResult.totalSteps} steps ran).`;
      if (runResult.serial !== undefined) {
        try {
          const shot = await hub.screenshot(agent, runResult.serial, inputDisplay(input));
          return {
            content: [
              { type: "text", text: message },
              { type: "image", data: Buffer.from(shot.jpeg).toString("base64"), mimeType: "image/jpeg" },
            ],
          };
        } catch {
          // The screenshot is only a hint; the failure message still stands.
        }
      }
      return text(message);
    }
    case "save_macro": {
      const macro = (result as { macro: Macro }).macro;
      return text(
        `Saved macro "${macro.name}" (id ${macro.id}) made by ${macro.createdBy} with ${macro.steps.length} step${macro.steps.length === 1 ? "" : "s"}. Run it with run_macro.`,
      );
    }
    case "update_macro": {
      const macro = (result as { macro: Macro }).macro;
      return text(`Updated macro "${macro.name}" (id ${macro.id}).`);
    }
    case "delete_macro":
      return text("Deleted the macro.");
    case "export_macro":
      return text(JSON.stringify((result as { macro: Macro }).macro, null, 2));
    case "import_macro": {
      const macro = (result as { macro: Macro }).macro;
      return text(`Imported macro "${macro.name}" (id ${macro.id}).`);
    }
    case "start_screen":
      return text(`Opened the screen of ${displayName((result as { device: Device }).device)}.`);
    case "stop_screen":
      return text(`Closed the screen of ${inputString(input, "serial") ?? "the device"}.`);
    case "set_screen_quality":
      return text(`Changed the screen quality to ${inputString(input, "quality") ?? "full"}.`);
    case "set_orientation": {
      const device = (result as { readonly device: Device }).device;
      const orientation = (result as { readonly orientation: DeviceOrientation }).orientation;
      return text(`Set the orientation of ${displayName(device)} to ${orientationLabel(orientation).toLowerCase()}.`);
    }
    case "broadcast_input": {
      const outcome = result as BroadcastOutcome;
      const failures = outcome.results.filter((item) => !item.ok);
      const okCount = outcome.results.length - failures.length;
      const lines = [`Input reached ${okCount} of ${outcome.results.length} screen${outcome.results.length === 1 ? "" : "s"}.`];
      for (const failure of failures) lines.push(`${failure.serial}: ${failure.error ?? "It failed."}`);
      return text(lines.join("\n"));
    }
    case "list_named_tokens": {
      const tokens = (result as { tokens: readonly NamedTokenInfo[] }).tokens;
      if (tokens.length === 0) return text("No named tokens are saved.");
      return text(tokens.map((token) => `${token.name} (id ${token.id}, colour ${token.slot}, created ${token.created})`).join("\n"));
    }
    case "create_named_token": {
      const created = result as NamedTokenResult;
      return text(created.ok ? `Created named token ${created.token.name}.` : created.error);
    }
    case "revoke_named_token":
      return text("Revoked the named token.");
    case "regenerate_token":
      return text("Regenerated the shared token.");
    case "get_token":
      return text((result as { token: string }).token);
    case "revoke_permission":
      return text((result as { ok: boolean }).ok ? "Revoked the saved permission." : "No saved permission had that id.");
    case "wifi_pair":
    case "wifi_connect":
    case "fastboot_reboot":
    case "speak": {
      const outcome = result as RescueActionResult | FastbootRebootResult;
      return text(outcome.ok ? outcome.message : outcome.error);
    }
    case "fastboot_identify": {
      const identified = result as FastbootIdentifyResult;
      if (!identified.ok) return text(identified.error);
      const info = identified.info;
      return text(
        `Identified ${info.model} (${info.serial}, codename ${info.product === "" ? "unknown" : info.product}).`,
      );
    }
    case "emulator_info": {
      const info = result as EmulatorInfo;
      if (!info.sdkFound) return text("No Android SDK was found. Install Android Studio, or set ANDROID_HOME to your SDK folder.");
      const lines = [`Recommended API level: ${info.recommendedApi}.`];
      if (info.recommendedImage !== undefined) {
        lines.push(`Installed image: Android ${info.recommendedImage.apiLevel} ${info.recommendedImage.tag} (${info.recommendedImage.abi}).`);
      } else if (info.missingImageCommand !== undefined) {
        lines.push(`The matching image is not installed. Run: ${info.missingImageCommand}`);
      }
      return text(lines.join("\n"));
    }
    case "emulator_create": {
      const created = result as EmulatorCreateResult;
      return text(
        created.ok ? created.message : `${created.error}${created.sdkmanagerCommand === undefined ? "" : ` ${created.sdkmanagerCommand}`}`,
      );
    }
    case "rescue_list_folders": {
      const listed = result as SdcardListResult;
      if (!listed.ok) return text(listed.error);
      if (listed.folders.length === 0) return text("No folders were found under /sdcard.");
      return text(listed.folders.map((folder) => `${folder.path}: ${folder.label}`).join("\n"));
    }
    case "rescue_choose_folder": {
      const chosen = result as ChooseFolderResult;
      return text(chosen.ok ? `Chose ${chosen.path}.` : chosen.error);
    }
    case "rescue_pull_folder": {
      const pulled = result as PullFolderResult;
      return text(pulled.ok ? pulled.message : pulled.error);
    }
    case "speech_info": {
      const info = result as SpeechInfo;
      return text(info.available ? `PC speech is available (${info.backend}).` : (info.reason ?? "PC speech is not available."));
    }
    case "rehearsal_record": {
      const macro = (result as { macro: Macro }).macro;
      return text(`Saved rehearsal macro "${macro.name}" (id ${macro.id}) with ${macro.steps.length} step${macro.steps.length === 1 ? "" : "s"}.`);
    }
    case "rehearsal_run": {
      const runResult = result as RehearsalRunResult;
      if (runResult.completed) {
        return text(
          `Ran rehearsal "${runResult.macroName}" on ${runResult.serial ?? "the device"} (${runResult.stepsRun} of ${runResult.totalSteps} steps) and recorded it.`,
        );
      }
      const failed = runResult.failedStep;
      const where = failed === undefined ? "an unknown step" : `step ${failed.index} (${failed.kind})`;
      return text(
        `Rehearsal "${runResult.macroName}" stopped at ${where}: ${failed?.error ?? "unknown error"} (${runResult.stepsRun} of ${runResult.totalSteps} steps ran) and recorded it.`,
      );
    }
    case "rehearsal_export":
      return text((result as RehearsalExportResult).markdown);
    case "rescue_progress":
      return text(JSON.stringify(result as RescueProgress, null, 2));
    default:
      return text(JSON.stringify(result));
  }
}

/** The MCP server one agent session sees. Every tool call goes through the hub, which checks pause, hold, permissions and draws the cursor. */
export function buildMcpServer(agent: AgentSession, hub: AgentHub): McpServer {
  const server = new McpServer(
    { name: "ghosthands", version: SERVER_VERSION },
    {
      instructions:
        "Ghosthands lets you see and use Android devices. The user watches everything you do on screen and may pause you or take over a device. " +
        "Start with list_devices, then screenshot or ui_tree, then act. " +
        "ui_tree numbers the elements on screen; tap_element taps one by its number. " +
        "Rooms are virtual displays for one agent: open_room starts an app in one, list_rooms shows them, close_room closes one. " +
        "Every action tool accepts an optional display set to the room id to act in that room instead of the main screen. " +
        "Macros replay saved sequences of steps: list_macros, then run_macro instead of repeating every tap. " +
        "find_element and wait_for_element find UI elements by text, resource id, content description or class, with bounds; " +
        "tap_element can tap an element by number or by those fields. " +
        "install_apk, clear_app_data and logcat help with QA; logcat returns a bounded snapshot, never a stream. " +
        "Clipboard tools read and set the phone's clipboard only, behind a separate permission. " +
        "Rescue tools pair over Wi-Fi, identify a phone in fastboot, create an emulator twin, rehearse and export steps, and copy files to a folder the user picked; pairing and copies need a click from the user every time. " +
        "Use set_nickname to choose the name the user sees for you. " +
        "The first time you look at or control a device, the user is asked to allow it; the call waits for the answer. " +
        "Coordinates are pixels of the latest screenshot (the same numbers ui_tree shows), with (0, 0) at the top left.",
    },
  );

  for (const action of ACTIONS) {
    server.registerTool(
      action.id,
      {
        title: action.title,
        description: action.description,
        inputSchema: action.input,
        ...(action.readOnly === true ? { annotations: { readOnlyHint: true } } : {}),
      },
      (args: unknown) =>
        run(async () => {
          const input = inputRecord(args);
          const result = await executeAction({ hub, agent }, action.id, args);
          return formatResult(action.id, result, input, agent, hub);
        }),
    );
  }

  return server;
}
