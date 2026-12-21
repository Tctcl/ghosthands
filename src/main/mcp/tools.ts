import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { displayName, isReady } from "../../shared/devices.js";
import { AGENT_KEY_NAMES } from "../agents/gestures.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";

export const SERVER_VERSION = "0.0.0"; // x-release-please-version

const serial = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,200}$/)
  .optional()
  .describe("Device serial from list_devices. Leave out when one device is connected.");
const coordinate = z.number().int().min(0).max(16384);

const COORDINATES =
  "Coordinates are pixels of the latest screenshot (the same numbers ui_tree shows), with (0, 0) at the top left.";

function text(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }] };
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
    "screenshot",
    {
      title: "Take a screenshot",
      description: `Captures the device's screen as a JPEG. ${COORDINATES} Opens the screen in Ghosthands if it isn't open.`,
      inputSchema: { serial },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const shot = await hub.screenshot(agent, args.serial);
        return {
          content: [
            { type: "image", data: Buffer.from(shot.jpeg).toString("base64"), mimeType: "image/jpeg" },
            {
              type: "text",
              text: `Screen of ${displayName(shot.device)} (${shot.device.serial}), ${shot.size.width}x${shot.size.height} pixels.`,
            },
          ],
        };
      }),
  );

  server.registerTool(
    "ui_tree",
    {
      title: "Read the screen's elements",
      description:
        `Lists the elements on screen with their text, id and centre point, from Android's accessibility tree. ` +
        `Cheaper than a screenshot and exact for tapping buttons and fields. ${COORDINATES}`,
      inputSchema: { serial },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const tree = await hub.uiTree(agent, args.serial);
        return text(`Elements on ${displayName(tree.device)} (${tree.size.width}x${tree.size.height}):\n${tree.text}`);
      }),
  );

  server.registerTool(
    "list_packages",
    {
      title: "List installed apps",
      description: "Lists the package names of installed apps, for launch_app.",
      inputSchema: { serial, third_party_only: z.boolean().default(true).describe("Only apps the user installed.") },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const result = await hub.listPackages(agent, args.serial, args.third_party_only);
        return text(result.packages.length === 0 ? "No packages found." : result.packages.join("\n"));
      }),
  );

  server.registerTool(
    "tap",
    {
      title: "Tap",
      description: `Taps once at a point. ${COORDINATES}`,
      inputSchema: { serial, x: coordinate, y: coordinate },
    },
    (args) =>
      run(async () => {
        const device = await hub.tap(agent, args.serial, { x: args.x, y: args.y });
        return text(`Tapped (${args.x}, ${args.y}) on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "long_press",
    {
      title: "Long press",
      description: `Presses and holds at a point. ${COORDINATES}`,
      inputSchema: { serial, x: coordinate, y: coordinate, duration_ms: z.number().int().min(100).max(10_000).default(600) },
    },
    (args) =>
      run(async () => {
        const device = await hub.longPress(agent, args.serial, { x: args.x, y: args.y }, args.duration_ms);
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
        x1: coordinate,
        y1: coordinate,
        x2: coordinate,
        y2: coordinate,
        duration_ms: z.number().int().min(50).max(10_000).default(300),
      },
    },
    (args) =>
      run(async () => {
        const device = await hub.swipe(agent, args.serial, { x: args.x1, y: args.y1 }, { x: args.x2, y: args.y2 }, args.duration_ms);
        return text(`Swiped on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "type_text",
    {
      title: "Type text",
      description: "Types text into the focused field. Tap the field first. Use key with 'enter' to submit.",
      inputSchema: { serial, text: z.string().min(1).max(2000) },
    },
    (args) =>
      run(async () => {
        const device = await hub.typeText(agent, args.serial, args.text);
        return text(`Typed ${[...args.text].length} characters on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "clear_text",
    {
      title: "Clear text",
      description: "Clears the focused text field by selecting all (Ctrl+A) and deleting it. Tap the field first.",
      inputSchema: { serial },
    },
    (args) =>
      run(async () => {
        const device = await hub.clearText(agent, args.serial);
        return text(`Cleared the focused field on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "key",
    {
      title: "Press a key",
      description: "Presses an Android key: back, home, recents (the app switcher), enter, backspace and others.",
      inputSchema: { serial, key: z.enum(AGENT_KEY_NAMES) },
    },
    (args) =>
      run(async () => {
        const device = await hub.key(agent, args.serial, args.key);
        return text(`Pressed ${args.key} on ${displayName(device)}.`);
      }),
  );

  server.registerTool(
    "launch_app",
    {
      title: "Open an app",
      description: "Opens an app by package name (see list_packages). Take a screenshot afterwards to see it.",
      inputSchema: { serial, package: z.string().regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.android.chrome") },
    },
    (args) =>
      run(async () => {
        const device = await hub.launchApp(agent, args.serial, args.package);
        return text(`Asked ${displayName(device)} to open ${args.package}.`);
      }),
  );

  return server;
}
