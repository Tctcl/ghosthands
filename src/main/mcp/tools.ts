import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { macroStepSchema } from "../../shared/macros.js";
import { AGENT_KEY_NAMES, SCROLL_AMOUNTS, SCROLL_DIRECTIONS } from "../agents/gestures.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import {
  describeFoundElement,
  describeSelector,
  hasSelector,
  pathBasename,
  type ElementSelector,
  type FoundElement,
} from "../qa.js";
import { formatScreenState } from "../screen-state.js";
import { settingsPageSchema, uriSchema } from "../validate.js";

export const SERVER_VERSION = "0.0.0"; // x-release-please-version

const serial = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,200}$/)
  .optional()
  .describe("Device serial from list_devices. Leave out when one device is connected.");
const roomId = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/)
  .optional()
  .describe("Room id from open_room, or main for the phone's own screen. Leave out for the main screen.");
const displayFields = {
  display: roomId,
  room: roomId.describe("Alias for display."),
};
const coordinate = z.number().int().min(0).max(16384);
const thenUiTree = z
  .boolean()
  .optional()
  .describe("Wait 400 ms after the action, then append a fresh ui_tree list to the result.");
const packageName = z
  .string()
  .regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.android.chrome");
const selectorFields = {
  text: z.string().min(1).max(500).optional().describe("Element text to match exactly."),
  resource_id: z.string().min(1).max(500).optional().describe("Android resource id, such as com.example:id/login or login."),
  content_description: z.string().min(1).max(500).optional().describe("Content description to match exactly."),
  class: z.string().min(1).max(200).optional().describe("Android class, such as android.widget.Button or Button."),
};
const logcatTag = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/, "a tag of letters, digits, dots, colons, underscores or hyphens");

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

const COORDINATES =
  "Coordinates are pixels of the latest screenshot (the same numbers ui_tree shows), with (0, 0) at the top left.";

function text(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }] };
}

function displayOf(args: { readonly display?: string | undefined; readonly room?: string | undefined }): string | undefined {
  return args.display ?? args.room;
}

async function appendSettledTree(
  hub: AgentHub,
  agent: AgentSession,
  device: Device,
  settle: boolean | undefined,
  message: string,
  display?: string,
): Promise<string> {
  if (settle !== true) return message;
  const tree = await hub.settleUiTree(agent, device, display);
  return `${message}\n\n${tree}`;
}

async function run(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work();
  } catch (error) {
    return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
  }
}

/** The MCP server one agent session sees. Every tool call goes through the hub, which checks pause and permissions and draws the cursor. */
export function buildMcpServer(agent: AgentSession, hub: AgentHub): McpServer {
  const server = new McpServer(
    { name: "ghosthands", version: SERVER_VERSION },
    {
      instructions:
        "Ghosthands lets you see and use Android devices. The user watches everything you do on screen and may pause you. " +
        "Start with list_devices, then screenshot or ui_tree, then act. " +
        "ui_tree numbers the elements on screen; tap_element taps one by its number. " +
        "Rooms are virtual displays for one agent: open_room starts an app in one, list_rooms shows them, close_room closes one. " +
        "Every action tool accepts an optional display set to the room id to act in that room instead of the main screen. " +
        "Macros replay saved sequences of steps: list_macros, then run_macro instead of repeating every tap. " +
        "find_element and wait_for_element find UI elements by text, resource id, content description or class, with bounds; " +
        "tap_element can tap an element by number or by those fields. " +
        "install_apk, clear_app_data and logcat help with QA; logcat returns a bounded snapshot, never a stream. " +
        "Clipboard tools read and set the phone's clipboard only, behind a separate permission. " +
        "Use set_nickname to choose the name the user sees for you. " +
        "The first time you look at or control a device, the user is asked to allow it; the call waits for the answer. " +
        COORDINATES,
    },
  );

  server.registerTool(
    "set_nickname",
    {
      title: "Set your nickname",
      description: "Changes the name Ghosthands shows for this session in the window, activity list and permission prompts.",
      inputSchema: { nickname: z.string().min(1).max(64).describe("A name such as claude-code.") },
    },
    (args) =>
      run(async () => {
        const renamed = hub.setNickname(agent, args.nickname);
        return text(`Your nickname is now ${renamed.nickname}.`);
      }),
  );

  server.registerTool(
    "list_devices",
    {
      title: "List devices",
      description: "Lists the Android devices Ghosthands can reach: serial, model and state (device = ready).",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const devices = await hub.listDevices();
        if (devices.length === 0) return text("No devices are connected.");
        return text(
          devices.map((d) => `${d.serial}: ${displayName(d)}, ${isReady(d) ? "ready" : d.state}`).join("\n"),
        );
      }),
  );

  server.registerTool(
    "open_room",
    {
      title: "Open a room",
      description:
        "Opens a room: a scrcpy virtual display with an app launched into it, watched in the window. " +
        "Returns the room id; pass it as display to the other tools to act in that room. " +
        "When the device or app doesn't support virtual displays, the app opens on the main screen instead and says so.",
      inputSchema: {
        serial,
        device: serial.describe("Alias for serial."),
        package: packageName.optional().describe("App package name to open in the room, such as com.android.chrome."),
        app: packageName.optional().describe("Alias for package."),
        width: z.number().int().min(200).max(4096).optional().describe("Virtual display width in pixels. Defaults to 1080."),
        height: z.number().int().min(200).max(4096).optional().describe("Virtual display height in pixels. Defaults to 1920."),
        dpi: z.number().int().min(72).max(1000).optional().describe("Virtual display density. Defaults to 320."),
      },
    },
    (args) =>
      run(async () => {
        const app = args.package ?? args.app;
        if (app === undefined) {
          throw new Error("Pass package (or app) with an app package name such as com.android.chrome.");
        }
        const room = await hub.openRoom(agent, args.serial ?? args.device, app, {
          ...(args.width === undefined ? {} : { width: args.width }),
          ...(args.height === undefined ? {} : { height: args.height }),
          ...(args.dpi === undefined ? {} : { dpi: args.dpi }),
        });
        if (room.fallback) {
          return text(
            `${room.message ?? `Virtual displays aren't supported here, so ${room.app} opened on the main screen instead.`} ` +
              `Use display: "${room.id}" with the other tools to act on it.`,
          );
        }
        return text(
          `Opened room ${room.id} for ${room.app}. Use display: "${room.id}" with the other tools to act in it.`,
        );
      }),
  );

  server.registerTool(
    "list_rooms",
    {
      title: "List rooms",
      description: "Lists the open rooms with their room id, app, device and whether they fell back to the main screen.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const rooms = hub.listRooms();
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
      }),
  );

  server.registerTool(
    "close_room",
    {
      title: "Close a room",
      description: "Closes an open room by id and stops its virtual display session.",
      inputSchema: { ...displayFields, room: roomId.describe("Room id from open_room or list_rooms.") },
    },
    (args) =>
      run(async () => {
        const id = args.room ?? args.display;
        if (id === undefined) throw new Error("Pass room with a room id from list_rooms.");
        const closed = await hub.closeRoom(agent, id);
        return text(`Closed room ${closed.id}.`);
      }),
  );

  server.registerTool(
    "screenshot",
    {
      title: "Take a screenshot",
      description: `Captures the device's screen as a JPEG. ${COORDINATES} Opens the screen in Ghosthands if it isn't open.`,
      inputSchema: { serial, ...displayFields },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const shot = await hub.screenshot(agent, args.serial, displayOf(args));
        const summary = `Screen of ${displayName(shot.device)} (${shot.device.serial}), ${shot.size.width}x${shot.size.height} pixels.`;
        return {
          content: [
            { type: "image", data: Buffer.from(shot.jpeg).toString("base64"), mimeType: "image/jpeg" },
            {
              type: "text",
              text: shot.warning === undefined ? summary : `${summary} ${shot.warning}`,
            },
          ],
        };
      }),
  );

  server.registerTool(
    "screen_state",
    {
      title: "Read the screen state",
      description:
        "Reports the foreground app and activity, keyboard visibility, wakefulness, lock screen, orientation and whether the app blocks screenshots.",
      inputSchema: { serial, ...displayFields },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const state = await hub.screenState(agent, args.serial, displayOf(args));
        return text(formatScreenState(state));
      }),
  );

  server.registerTool(
    "ui_tree",
    {
      title: "Read the screen's elements",
      description:
        `Lists the elements on screen with their text, id and centre point, from Android's accessibility tree. ` +
        `Cheaper than a screenshot and exact for tapping buttons and fields. ${COORDINATES}`,
      inputSchema: { serial, ...displayFields },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const tree = await hub.uiTree(agent, args.serial, displayOf(args));
        return text(`Elements on ${displayName(tree.device)} (${tree.size.width}x${tree.size.height}):\n${tree.text}`);
      }),
  );

  server.registerTool(
    "find_element",
    {
      title: "Find a UI element",
      description:
        "Finds elements on screen by text, resource id, content description or class. " +
        "Returns each match with its bounds and centre in screenshot pixels. Needs only view permission.",
      inputSchema: { serial, ...displayFields, ...selectorFields },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const selector = selectorOf(args);
        if (!hasSelector(selector)) {
          throw new Error("Give at least one of text, resource_id, content_description or class.");
        }
        const result = await hub.findElements(agent, args.serial, selector, displayOf(args));
        if (!result.found) {
          return text(`No element matching ${describeSelector(selector)} was found on ${displayName(result.device)}.`);
        }
        return text(
          `Found ${result.elements.length} element${result.elements.length === 1 ? "" : "s"} on ${displayName(result.device)} (${result.size.width}x${result.size.height}):\n${foundElementsText(result.elements)}`,
        );
      }),
  );

  server.registerTool(
    "wait_for_element",
    {
      title: "Wait for a UI element",
      description:
        "Waits until an element matching text, resource id, content description or class appears, up to timeout_ms (default 5000 ms). " +
        "Returns the match with bounds and centre, or says it did not appear. Needs only view permission.",
      inputSchema: {
        serial,
        ...displayFields,
        ...selectorFields,
        timeout_ms: z.number().int().min(100).max(30_000).optional().describe("How long to wait in milliseconds. Defaults to 5000."),
        timeout: z.number().int().min(100).max(30_000).optional().describe("Alias for timeout_ms."),
      },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const selector = selectorOf(args);
        if (!hasSelector(selector)) {
          throw new Error("Give at least one of text, resource_id, content_description or class.");
        }
        const timeoutMs = args.timeout_ms ?? args.timeout ?? 5000;
        const result = await hub.waitForElement(agent, args.serial, selector, timeoutMs, displayOf(args));
        if (!result.found) {
          return text(
            `No element matching ${describeSelector(selector)} appeared on ${displayName(result.device)} within ${timeoutMs} ms.`,
          );
        }
        return text(
          `Found an element on ${displayName(result.device)} (${result.size.width}x${result.size.height}):\n${foundElementsText(result.elements)}`,
        );
      }),
  );

  server.registerTool(
    "list_packages",
    {
      title: "List installed apps",
      description: "Lists the package names of installed apps, for launch_app.",
      inputSchema: {
        serial,
        ...displayFields,
        third_party_only: z.boolean().default(true).describe("Only apps the user installed."),
      },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const result = await hub.listPackages(agent, args.serial, args.third_party_only, displayOf(args));
        return text(result.packages.length === 0 ? "No packages found." : result.packages.join("\n"));
      }),
  );

  server.registerTool(
    "tap",
    {
      title: "Tap",
      description: `Taps once at a point. ${COORDINATES}`,
      inputSchema: { serial, x: coordinate, y: coordinate, then_ui_tree: thenUiTree, ...displayFields },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const device = await hub.tap(agent, args.serial, { x: args.x, y: args.y }, display);
        const message = `Tapped (${args.x}, ${args.y}) on ${displayName(device)}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "tap_element",
    {
      title: "Tap an element",
      description:
        "Taps the centre of element N from this agent's latest ui_tree call for the device, " +
        "or of the first element matching text, resource_id, content_description or class. " +
        "Call ui_tree first when using an element number; numbers change when the screen changes.",
      inputSchema: {
        serial,
        ...displayFields,
        index: z.number().int().min(1).optional().describe("Element number from the latest ui_tree list."),
        ...selectorFields,
        then_ui_tree: thenUiTree,
      },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const selector = selectorOf(args);
        let device: Device;
        let message: string;
        if (args.index !== undefined) {
          device = await hub.tapElement(agent, args.serial, args.index, display);
          message = `Tapped element ${args.index} on ${displayName(device)}.`;
        } else if (hasSelector(selector)) {
          device = await hub.tapElementBySelector(agent, args.serial, selector, display);
          message = `Tapped the element matching ${describeSelector(selector)} on ${displayName(device)}.`;
        } else {
          throw new Error("Pass index from the latest ui_tree, or text, resource_id, content_description or class.");
        }
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "long_press",
    {
      title: "Long press",
      description: `Presses and holds at a point. ${COORDINATES}`,
      inputSchema: {
        serial,
        ...displayFields,
        x: coordinate,
        y: coordinate,
        duration_ms: z.number().int().min(100).max(10_000).default(600),
      },
    },
    (args) =>
      run(async () => {
        const device = await hub.longPress(
          agent,
          args.serial,
          { x: args.x, y: args.y },
          args.duration_ms,
          displayOf(args),
        );
        return text(`Long-pressed (${args.x}, ${args.y}) on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "swipe",
    {
      title: "Swipe",
      description:
        `Swipes in a straight line. To scroll a list down, swipe from low to high on the screen. ` +
        `A slow swipe (1000 ms or more) drags. ${COORDINATES}`,
      inputSchema: {
        serial,
        ...displayFields,
        x1: coordinate,
        y1: coordinate,
        x2: coordinate,
        y2: coordinate,
        duration_ms: z.number().int().min(50).max(10_000).default(300),
        then_ui_tree: thenUiTree,
      },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const device = await hub.swipe(
          agent,
          args.serial,
          { x: args.x1, y: args.y1 },
          { x: args.x2, y: args.y2 },
          args.duration_ms,
          display,
        );
        const message = `Swiped on ${displayName(device)}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "scroll",
    {
      title: "Scroll",
      description:
        "Scrolls the screen. direction is the way the content moves: down shows what is below, so the finger swipes up. " +
        "small moves 25% of the screen and page moves 60%. x and y optionally set where the swipe starts; the default is the screen centre. " +
        COORDINATES,
      inputSchema: {
        serial,
        ...displayFields,
        direction: z.enum(SCROLL_DIRECTIONS).describe("The way the content moves."),
        amount: z.enum(SCROLL_AMOUNTS).describe("small scrolls 25% of the screen, page scrolls 60%."),
        x: coordinate.optional().describe("Optional start x. Give both x and y, or neither."),
        y: coordinate.optional().describe("Optional start y. Give both x and y, or neither."),
        then_ui_tree: thenUiTree,
      },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const at = args.x !== undefined && args.y !== undefined ? { x: args.x, y: args.y } : undefined;
        const device = await hub.scroll(agent, args.serial, args.direction, args.amount, at, display);
        const message = `Scrolled ${args.direction} (${args.amount}) on ${displayName(device)}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "type_text",
    {
      title: "Type text",
      description: "Types text into the focused field. Tap the field first. Use key with 'enter' to submit.",
      inputSchema: { serial, ...displayFields, text: z.string().min(1).max(2000), then_ui_tree: thenUiTree },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const device = await hub.typeText(agent, args.serial, args.text, display);
        const message = `Typed ${[...args.text].length} characters on ${displayName(device)}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "clear_text",
    {
      title: "Clear text",
      description: "Clears the focused text field by selecting all (Ctrl+A) and deleting it. Tap the field first.",
      inputSchema: { serial, ...displayFields },
    },
    (args) =>
      run(async () => {
        const device = await hub.clearText(agent, args.serial, displayOf(args));
        return text(`Cleared the focused field on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "key",
    {
      title: "Press a key",
      description: "Presses an Android key: back, home, recents (the app switcher), enter, backspace and others.",
      inputSchema: { serial, ...displayFields, key: z.enum(AGENT_KEY_NAMES), then_ui_tree: thenUiTree },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const device = await hub.key(agent, args.serial, args.key, display);
        const message = `Pressed ${args.key} on ${displayName(device)}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "launch_app",
    {
      title: "Open an app",
      description: "Opens an app by package name (see list_packages). Take a screenshot afterwards to see it.",
      inputSchema: {
        serial,
        ...displayFields,
        package: packageName,
        then_ui_tree: thenUiTree,
      },
    },
    (args) =>
      run(async () => {
        const display = displayOf(args);
        const device = await hub.launchApp(agent, args.serial, args.package, display);
        const message = `Asked ${displayName(device)} to open ${args.package}.`;
        return text(await appendSettledTree(hub, agent, device, args.then_ui_tree, message, display));
      }),
  );

  server.registerTool(
    "open_uri",
    {
      title: "Open a link",
      description: "Opens a deep link or web URL on the device with Android's VIEW intent.",
      inputSchema: { serial, ...displayFields, uri: uriSchema },
    },
    (args) =>
      run(async () => {
        const device = await hub.openUri(agent, args.serial, args.uri, displayOf(args));
        return text(`Asked ${displayName(device)} to open ${args.uri}.`);
      }),
  );

  server.registerTool(
    "open_settings",
    {
      title: "Open a settings page",
      description: "Opens one of Android's common Settings pages.",
      inputSchema: { serial, ...displayFields, page: settingsPageSchema },
    },
    (args) =>
      run(async () => {
        const device = await hub.openSettings(agent, args.serial, args.page, displayOf(args));
        return text(`Asked ${displayName(device)} to open settings page ${args.page}.`);
      }),
  );

  server.registerTool(
    "install_apk",
    {
      title: "Install an APK",
      description:
        "Installs an APK file from a full path on this PC with adb install -r. Needs control permission and is logged.",
      inputSchema: {
        serial,
        path: z.string().min(1).max(4096).describe("Full path to an .apk file on this PC, such as C:\\Users\\you\\Downloads\\app.apk."),
      },
    },
    (args) =>
      run(async () => {
        const device = await hub.installApk(agent, args.serial, args.path);
        return text(`Installed ${pathBasename(args.path)} on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "clear_app_data",
    {
      title: "Clear app data",
      description:
        "Clears an app's data with Android's pm clear. Needs control permission and is logged in the activity list.",
      inputSchema: { serial, package: packageName.describe("App package name, such as com.example.app.") },
    },
    (args) =>
      run(async () => {
        const device = await hub.clearAppData(agent, args.serial, args.package);
        return text(`Cleared the data of ${args.package} on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "logcat",
    {
      title: "Read logcat",
      description:
        "Returns the last N logcat lines once (never streams forever). Optionally filter by tag or by running app package. Needs view permission.",
      inputSchema: {
        serial,
        ...displayFields,
        lines: z.number().int().min(1).max(5000).default(200).describe("How many of the latest lines to return. Defaults to 200."),
        tag: logcatTag.optional().describe("Only show logs with this tag."),
        package: packageName.optional().describe("Only show logs from this running app's processes."),
      },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const result = await hub.logcat(
          agent,
          args.serial,
          {
            lines: args.lines,
            ...(args.tag === undefined ? {} : { tag: args.tag }),
            ...(args.package === undefined ? {} : { package: args.package }),
          },
          displayOf(args),
        );
        if (result.lines.length === 0) return text(`No log lines returned from ${displayName(result.device)}.`);
        return text(result.lines.join("\n"));
      }),
  );

  server.registerTool(
    "get_clipboard",
    {
      title: "Read the phone's clipboard",
      description: "Reads the phone's own clipboard through the open screen. Needs the separate clipboard permission; the PC clipboard is never read.",
      inputSchema: { serial, ...displayFields },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const result = await hub.getClipboard(agent, args.serial, displayOf(args));
        if (result.text === "") return text(`The clipboard of ${displayName(result.device)} is empty.`);
        return text(`The clipboard of ${displayName(result.device)} contains:\n${result.text}`);
      }),
  );

  server.registerTool(
    "set_clipboard",
    {
      title: "Set the phone's clipboard",
      description: "Puts text on the phone's clipboard without pasting it. Needs the separate clipboard permission; the PC clipboard is never touched.",
      inputSchema: {
        serial,
        ...displayFields,
        text: z.string().max(100_000).describe("Text to place on the phone's clipboard."),
      },
    },
    (args) =>
      run(async () => {
        const device = await hub.setClipboard(agent, args.serial, args.text, displayOf(args));
        return text(`Updated the clipboard of ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "camera_status",
    {
      title: "Check camera mode",
      description:
        "Reports whether the phone camera or audio-only mode is running, which phone and caller started it, and which virtual camera and microphone backends are available. Changes nothing.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const status = await hub.cameraStatus();
        const state = status.state;
        if (!state.running) return text("Camera mode is not running.");
        const what =
          state.audioOnly === true
            ? state.mic
              ? "audio-only microphone"
              : "audio-only phone audio"
            : `${state.cameraFacing ?? "back"} camera${state.mic ? " with microphone" : state.phoneSpeaker ? " with phone audio" : ""}`;
        const lines = [`Camera mode is running on ${state.serial ?? "the phone"}: ${what}.`];
        if (state.startedBy !== undefined) lines.push(`Started by ${state.startedBy}.`);
        if (status.info !== undefined) {
          const describe = (label: string, availability: { available: boolean; backend: string; reason?: string }) =>
            `${label}: ${availability.available ? `available (${availability.backend})` : `unavailable (${availability.reason ?? availability.backend})`}.`;
          lines.push(describe("Virtual camera", status.info.virtualCamera));
          lines.push(describe("Virtual mic", status.info.virtualMic));
        }
        return text(lines.join("\n"));
      }),
  );

  server.registerTool(
    "start_camera",
    {
      title: "Start camera mode",
      description:
        "Starts the phone camera, or audio-only mode to use the phone as a microphone or send phone audio to the PC without starting the camera. " +
        "Needs camera permission (or microphone/device audio permission for audio-only mode) and asks the user first. " +
        "The user sees a live badge naming you while it runs; stop_camera ends it.",
      inputSchema: {
        serial,
        camera: z.enum(["front", "back"]).optional().describe("Camera to stream. Defaults to back."),
        audio_only: z
          .boolean()
          .optional()
          .describe("Use the phone as a microphone or phone audio source without starting the camera."),
        audio_source: z
          .enum(["mic", "output", "none"])
          .optional()
          .describe("mic is the phone microphone, output is phone audio (apps and media), none is no audio. Defaults to mic in audio-only mode, otherwise none."),
        width: z.number().int().min(160).max(7680).optional().describe("Video width in pixels. Defaults to 1280."),
        height: z.number().int().min(120).max(4320).optional().describe("Video height in pixels. Defaults to 720."),
        fps: z.number().int().min(1).max(120).optional().describe("Camera frame rate. Defaults to 30."),
        sample_rate: z
          .union([z.literal(48_000), z.literal(44_100), z.literal(32_000), z.literal(16_000)])
          .optional()
          .describe("Audio sample rate in Hz. Defaults to 48000."),
        channels: z.union([z.literal(1), z.literal(2)]).optional().describe("Audio channels: 1 for mono, 2 for stereo. Defaults to 2."),
        buffer_ms: z
          .union([z.literal(40), z.literal(80), z.literal(160)])
          .optional()
          .describe("Audio buffer in milliseconds. Smaller is lower latency, larger drops out less. Defaults to 80."),
      },
    },
    (args) =>
      run(async () => {
        const result = await hub.startCamera(agent, args.serial, {
          ...(args.camera === undefined ? {} : { camera: args.camera }),
          ...(args.audio_only === undefined ? {} : { audioOnly: args.audio_only }),
          ...(args.audio_source === undefined ? {} : { audioSource: args.audio_source }),
          ...(args.width === undefined ? {} : { width: args.width }),
          ...(args.height === undefined ? {} : { height: args.height }),
          ...(args.fps === undefined ? {} : { fps: args.fps }),
          ...(args.sample_rate === undefined ? {} : { audioSampleRate: args.sample_rate }),
          ...(args.channels === undefined ? {} : { audioChannels: args.channels }),
          ...(args.buffer_ms === undefined ? {} : { audioBufferMs: args.buffer_ms }),
        });
        const what =
          result.state.audioOnly === true
            ? result.state.mic
              ? "audio-only mode with the microphone"
              : "audio-only mode with phone audio"
            : `${result.state.cameraFacing ?? "back"} camera${result.state.mic ? " and microphone" : result.state.phoneSpeaker ? " and phone audio" : ""}`;
        return text(`Started ${what} on ${displayName(result.device)} (${result.device.serial}). The user sees a live badge for ${agent.nickname}.`);
      }),
  );

  server.registerTool(
    "stop_camera",
    {
      title: "Stop camera mode",
      description: "Stops the running phone camera or audio-only session. Needs camera permission and is logged.",
      inputSchema: { serial },
    },
    (args) =>
      run(async () => {
        const result = await hub.stopCamera(agent, args.serial);
        if (!result.stopped) return text("Camera mode was not running.");
        const where = result.state.serial ?? args.serial ?? "the phone";
        return text(`Stopped camera mode on ${where}.`);
      }),
  );

  server.registerTool(
    "list_macros",
    {
      title: "List macros",
      description: "Lists the saved macros (name, id, who made each one and its steps). Run one with run_macro.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const macros = hub.listMacros();
        if (macros.length === 0) return text("No macros are saved. Save one with save_macro.");
        return text(
          macros
            .map(
              (macro) =>
                `${macro.name} (id ${macro.id}, made by ${macro.createdBy}, ${macro.steps.length} step${macro.steps.length === 1 ? "" : "s"}: ${macro.steps.map((step) => step.kind).join(", ")})`,
            )
            .join("\n"),
        );
      }),
  );

  server.registerTool(
    "run_macro",
    {
      title: "Run a macro",
      description:
        "Runs a saved macro by name or id on a device. The macro uses the display lock, your control permission and its own cursor. Returns which steps ran, and on failure the step that stopped it with a screenshot.",
      inputSchema: {
        name: z.string().trim().min(1).max(100).describe("Macro name or id from list_macros."),
        serial,
        ...displayFields,
        params: z
          .record(z.string(), z.string())
          .optional()
          .describe("Values for {{name}} placeholders in type steps."),
      },
    },
    (args) =>
      run(async () => {
        const result = await hub.runMacro(agent, args.serial, args.name, args.params ?? {}, displayOf(args));
        if (result.completed) {
          return text(
            `Ran macro "${result.macroName}" on ${result.serial ?? "the device"} (${result.stepsRun} of ${result.totalSteps} steps).`,
          );
        }
        const failed = result.failedStep;
        const where = failed === undefined ? "an unknown step" : `step ${failed.index} (${failed.kind})`;
        const reason = failed?.error ?? "unknown error";
        const message = `Macro "${result.macroName}" stopped at ${where}: ${reason} (${result.stepsRun} of ${result.totalSteps} steps ran).`;
        if (result.serial !== undefined) {
          try {
            const shot = await hub.screenshot(agent, result.serial, displayOf(args));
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
      }),
  );

  server.registerTool(
    "save_macro",
    {
      title: "Save a macro",
      description:
        "Saves a new macro made by you. It is marked with your name and can be run right away with run_macro. " +
        "Steps target UI elements by resourceId, text, desc or className. A target step fails when its selector doesn't match unless allowPositionFallback is true. " +
        "Steps may set retries and timeoutMs; wait_for_element and assert check the UI tree.",
      inputSchema: {
        name: z.string().trim().min(1).max(100).describe("A short name for the macro."),
        steps: z.array(macroStepSchema).min(1).max(200).describe("The steps to replay in order."),
      },
    },
    (args) =>
      run(async () => {
        const macro = hub.saveMacro(agent.nickname, args.name, args.steps);
        return text(
          `Saved macro "${macro.name}" (id ${macro.id}) made by ${macro.createdBy} with ${macro.steps.length} step${macro.steps.length === 1 ? "" : "s"}. Run it with run_macro.`,
        );
      }),
  );

  return server;
}
