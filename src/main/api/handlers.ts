import { z } from "zod";
import type { Device } from "../../shared/devices.js";
import { macroIdSchema, macroNameSchema, macroSchema, macroStepSchema } from "../../shared/macros.js";
import type { ScreenState } from "../screen-state.js";
import { AGENT_KEY_NAMES, SCROLL_AMOUNTS, SCROLL_DIRECTIONS } from "../agents/gestures.js";
import { AgentError, type AgentHub, type UiTreeElement } from "../agents/hub.js";
import { slugNickname, type AgentSession } from "../agents/identity.js";
import { hasSelector, type ElementSelector } from "../qa.js";
import { settingsPageSchema, serialSchema, uriSchema } from "../validate.js";

/** Request header that names the script acting as an agent. */
export const CALLER_HEADER = "x-ghosthands-agent";
export const DEFAULT_CALLER = "script";

export interface ApiDeps {
  readonly hub: AgentHub;
  readonly agentFor: (caller: string) => AgentSession;
}

export interface ApiRequest {
  readonly method: string;
  readonly pathname: string;
  readonly query: URLSearchParams;
  readonly caller: string;
  /** The parsed JSON body, or undefined when the request had no body. */
  readonly body: unknown;
}

export interface ApiResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array;
}

export interface ApiRoute {
  readonly method: "GET" | "POST";
  readonly path: string;
}

/** A bad API request whose message can be sent back to the caller. */
export class RequestError extends Error {
  override name = "RequestError";

  constructor(
    readonly status: number,
    message: string,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
  }
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): ApiResponse {
  return {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
    body: JSON.stringify(body),
  };
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("; ");
}

function parse<S extends z.ZodType>(schema: S, input: unknown, what: string): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new RequestError(400, `Invalid ${what}: ${formatIssues(result.error)}`);
  return result.data;
}

function queryRecord(query: URLSearchParams): Record<string, string> {
  const record: Record<string, string> = {};
  for (const [key, value] of query.entries()) record[key] = value;
  return record;
}

/**
 * Normalises the X-Ghosthands-Agent header with the nickname slug rules. An absent or
 * empty header means "script".
 */
export function callerName(raw: string | readonly string[] | undefined): string {
  const value = typeof raw === "string" ? raw : raw?.[0];
  if (value === undefined || value.trim() === "") return DEFAULT_CALLER;
  const slug = slugNickname(value);
  // slugNickname falls back to "agent" for input with no letters or digits.
  return slug === "agent" && !/agent/i.test(value) ? DEFAULT_CALLER : slug;
}

const serial = serialSchema.optional();
const display = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/, "not a room or display id")
  .optional();
const displayFields = { display, room: display };
const coordinate = z.number().int().min(0).max(16384);
const thenUiTree = z.boolean().optional();
const packageName = z.string().regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.android.chrome");
const selectorFields = {
  text: z.string().min(1).max(500).optional(),
  resource_id: z.string().min(1).max(500).optional(),
  content_description: z.string().min(1).max(500).optional(),
  class: z.string().min(1).max(200).optional(),
};
const selectorRefine = {
  message: "give at least one of text, resource_id, content_description or class",
  path: ["text"],
};

function targetDisplay(value: { readonly display?: string | undefined; readonly room?: string | undefined }): string | undefined {
  return value.display ?? value.room;
}

function selectorOf(value: {
  readonly text?: string | undefined;
  readonly resource_id?: string | undefined;
  readonly content_description?: string | undefined;
  readonly class?: string | undefined;
}): ElementSelector {
  return {
    ...(value.text === undefined ? {} : { text: value.text }),
    ...(value.resource_id === undefined ? {} : { resourceId: value.resource_id }),
    ...(value.content_description === undefined ? {} : { description: value.content_description }),
    ...(value.class === undefined ? {} : { className: value.class }),
  };
}

const serialQuerySchema = z.object({ serial, ...displayFields }).strict();
const healthQuerySchema = z.object({ serial }).strict();
const devicesQuerySchema = z.object({}).strict();
const packagesQuerySchema = z
  .object({
    serial,
    ...displayFields,
    third_party_only: z.enum(["true", "false"]).optional(),
  })
  .strict();

const openRoomBodySchema = z
  .object({
    serial,
    device: serial,
    package: packageName.optional(),
    app: packageName.optional(),
    width: z.number().int().min(200).max(4096).optional(),
    height: z.number().int().min(200).max(4096).optional(),
    dpi: z.number().int().min(72).max(1000).optional(),
  })
  .strict()
  .refine((value) => (value.package ?? value.app) !== undefined, {
    message: "give package (or app) with an app package name",
    path: ["package"],
  });

const closeRoomBodySchema = z
  .object({ room: display, display })
  .strict()
  .refine((value) => (value.room ?? value.display) !== undefined, {
    message: "give a room id from /rooms",
    path: ["room"],
  });

const tapBodySchema = z
  .object({
    serial,
    ...displayFields,
    x: coordinate,
    y: coordinate,
    then_ui_tree: thenUiTree,
  })
  .strict();

const tapElementBodySchema = z
  .object({
    serial,
    ...displayFields,
    index: z.number().int().min(1).optional(),
    ...selectorFields,
    then_ui_tree: thenUiTree,
  })
  .strict()
  .refine((value) => value.index !== undefined || hasSelector(selectorOf(value)), selectorRefine);

const findElementQuerySchema = z
  .object({
    serial,
    ...displayFields,
    ...selectorFields,
  })
  .strict()
  .refine((value) => hasSelector(selectorOf(value)), selectorRefine);

const waitForElementBodySchema = z
  .object({
    serial,
    ...displayFields,
    ...selectorFields,
    timeout_ms: z.number().int().min(100).max(30_000).optional(),
    timeout: z.number().int().min(100).max(30_000).optional(),
  })
  .strict()
  .refine((value) => hasSelector(selectorOf(value)), selectorRefine);

const installApkBodySchema = z
  .object({
    serial,
    path: z.string().min(1).max(4096),
  })
  .strict();

const clearAppDataBodySchema = z
  .object({
    serial,
    package: packageName,
  })
  .strict();

const logcatQuerySchema = z
  .object({
    serial,
    ...displayFields,
    lines: z.coerce.number().int().min(1).max(5000).default(200),
    tag: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,64}$/, "a tag of letters, digits, dots, colons, underscores or hyphens")
      .optional(),
    package: packageName.optional(),
  })
  .strict();

const setClipboardBodySchema = z
  .object({
    serial,
    ...displayFields,
    text: z.string().max(100_000),
  })
  .strict();

const longPressBodySchema = z
  .object({
    serial,
    ...displayFields,
    x: coordinate,
    y: coordinate,
    duration_ms: z.number().int().min(100).max(10_000).default(600),
  })
  .strict();

const swipeBodySchema = z
  .object({
    serial,
    ...displayFields,
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    duration_ms: z.number().int().min(50).max(10_000).default(300),
    then_ui_tree: thenUiTree,
  })
  .strict();

const scrollBodySchema = z
  .object({
    serial,
    ...displayFields,
    direction: z.enum(SCROLL_DIRECTIONS),
    amount: z.enum(SCROLL_AMOUNTS),
    x: coordinate.optional(),
    y: coordinate.optional(),
    then_ui_tree: thenUiTree,
  })
  .strict()
  .refine((value) => (value.x === undefined) === (value.y === undefined), {
    message: "give both x and y, or neither",
    path: ["x"],
  });

const typeTextBodySchema = z
  .object({
    serial,
    ...displayFields,
    text: z.string().min(1).max(2000),
    then_ui_tree: thenUiTree,
  })
  .strict();

const clearTextBodySchema = z.object({ serial, ...displayFields }).strict();

const keyBodySchema = z
  .object({
    serial,
    ...displayFields,
    key: z.enum(AGENT_KEY_NAMES),
    then_ui_tree: thenUiTree,
  })
  .strict();

const launchAppBodySchema = z
  .object({
    serial,
    ...displayFields,
    package: packageName,
    then_ui_tree: thenUiTree,
  })
  .strict();

const openUriBodySchema = z
  .object({
    serial,
    ...displayFields,
    uri: uriSchema,
  })
  .strict();

const openSettingsBodySchema = z
  .object({
    serial,
    ...displayFields,
    page: settingsPageSchema,
  })
  .strict();

const macrosQuerySchema = z.object({}).strict();

const exportMacroQuerySchema = z
  .object({
    name: macroNameSchema.optional(),
    id: macroIdSchema.optional(),
  })
  .strict()
  .refine((query) => query.name !== undefined || query.id !== undefined, {
    message: "give a macro name or id",
    path: ["name"],
  });

const runMacroBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    serial,
    ...displayFields,
    params: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const saveMacroBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    steps: z.array(macroStepSchema).min(1).max(200),
  })
  .strict();

const startCameraBodySchema = z
  .object({
    serial,
    camera: z.enum(["front", "back"]).optional(),
    audio_only: z.boolean().optional(),
    audio_source: z.enum(["mic", "output", "none"]).optional(),
    width: z.number().int().min(160).max(7680).optional(),
    height: z.number().int().min(120).max(4320).optional(),
    fps: z.number().int().min(1).max(120).optional(),
    sample_rate: z.union([z.literal(48_000), z.literal(44_100), z.literal(32_000), z.literal(16_000)]).optional(),
    channels: z.union([z.literal(1), z.literal(2)]).optional(),
    buffer_ms: z.union([z.literal(40), z.literal(80), z.literal(160)]).optional(),
  })
  .strict();

const stopCameraBodySchema = z.object({ serial }).strict();

interface ActionResult {
  readonly device: Device;
  readonly ui_tree?: string;
}

async function actionResult(
  deps: ApiDeps,
  agent: AgentSession,
  device: Device,
  settle: boolean | undefined,
  roomDisplay?: string,
): Promise<ActionResult> {
  if (settle !== true) return { device };
  return { device, ui_tree: await deps.hub.settleUiTree(agent, device, roomDisplay) };
}

interface RouteDefinition extends ApiRoute {
  readonly run: (deps: ApiDeps, request: ApiRequest) => Promise<ApiResponse> | ApiResponse;
}

const ROUTES: readonly RouteDefinition[] = [
  {
    method: "GET",
    path: "/api/v1/devices",
    run: async (deps, request) => {
      parse(devicesQuerySchema, queryRecord(request.query), "query");
      deps.agentFor(request.caller);
      const devices = await deps.hub.listDevices();
      return jsonResponse(200, { devices });
    },
  },
  {
    method: "GET",
    path: "/api/v1/health",
    run: async (deps, request) => {
      const query = parse(healthQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const devices = await deps.hub.deviceHealth(agent, query.serial);
      return jsonResponse(200, { devices });
    },
  },
  {
    method: "GET",
    path: "/api/v1/rooms",
    run: (_deps, request) => {
      parse(devicesQuerySchema, queryRecord(request.query), "query");
      return jsonResponse(200, { rooms: _deps.hub.listRooms() });
    },
  },
  {
    method: "POST",
    path: "/api/v1/open-room",
    run: async (deps, request) => {
      const body = parse(openRoomBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const app = body.package ?? body.app;
      if (app === undefined) throw new RequestError(400, "Invalid body: give package (or app).");
      const room = await deps.hub.openRoom(agent, body.serial ?? body.device, app, {
        ...(body.width === undefined ? {} : { width: body.width }),
        ...(body.height === undefined ? {} : { height: body.height }),
        ...(body.dpi === undefined ? {} : { dpi: body.dpi }),
      });
      return jsonResponse(200, { room });
    },
  },
  {
    method: "POST",
    path: "/api/v1/close-room",
    run: async (deps, request) => {
      const body = parse(closeRoomBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const roomId = body.room ?? body.display;
      if (roomId === undefined) throw new RequestError(400, "Invalid body: give a room id.");
      await deps.hub.closeRoom(agent, roomId);
      return jsonResponse(200, { ok: true });
    },
  },
  {
    method: "GET",
    path: "/api/v1/screenshot",
    run: async (deps, request) => {
      const query = parse(serialQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const shot = await deps.hub.screenshot(agent, query.serial, targetDisplay(query));
      const headers: Record<string, string> = {
        "content-type": "image/jpeg",
        "X-Screen-Width": String(shot.size.width),
        "X-Screen-Height": String(shot.size.height),
      };
      if (shot.warning !== undefined) headers["X-Ghosthands-Warning"] = shot.warning;
      return { status: 200, headers, body: shot.jpeg };
    },
  },
  {
    method: "GET",
    path: "/api/v1/ui-tree",
    run: async (deps, request) => {
      const query = parse(serialQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const tree: { device: Device; size: { width: number; height: number }; elements: readonly UiTreeElement[] } =
        await deps.hub.uiTreeElements(agent, query.serial, targetDisplay(query));
      return jsonResponse(200, {
        device: tree.device,
        width: tree.size.width,
        height: tree.size.height,
        elements: tree.elements,
      });
    },
  },
  {
    method: "GET",
    path: "/api/v1/find-element",
    run: async (deps, request) => {
      const query = parse(findElementQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.findElements(
        agent,
        query.serial,
        selectorOf(query),
        targetDisplay(query),
      );
      return jsonResponse(200, {
        device: result.device,
        width: result.size.width,
        height: result.size.height,
        found: result.found,
        elements: result.elements,
      });
    },
  },
  {
    method: "POST",
    path: "/api/v1/wait-for-element",
    run: async (deps, request) => {
      const body = parse(waitForElementBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.waitForElement(
        agent,
        body.serial,
        selectorOf(body),
        body.timeout_ms ?? body.timeout ?? 5000,
        targetDisplay(body),
      );
      return jsonResponse(200, {
        device: result.device,
        width: result.size.width,
        height: result.size.height,
        found: result.found,
        elements: result.elements,
      });
    },
  },
  {
    method: "GET",
    path: "/api/v1/screen-state",
    run: async (deps, request) => {
      const query = parse(serialQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const state: ScreenState = await deps.hub.screenState(agent, query.serial, targetDisplay(query));
      return jsonResponse(200, state);
    },
  },
  {
    method: "GET",
    path: "/api/v1/packages",
    run: async (deps, request) => {
      const query = parse(packagesQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const thirdPartyOnly = query.third_party_only === undefined ? true : query.third_party_only === "true";
      const result = await deps.hub.listPackages(agent, query.serial, thirdPartyOnly, targetDisplay(query));
      return jsonResponse(200, { device: result.device, packages: result.packages });
    },
  },
  {
    method: "POST",
    path: "/api/v1/tap",
    run: async (deps, request) => {
      const body = parse(tapBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.tap(agent, body.serial, { x: body.x, y: body.y }, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/tap-element",
    run: async (deps, request) => {
      const body = parse(tapElementBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device =
        body.index !== undefined
          ? await deps.hub.tapElement(agent, body.serial, body.index, targetDisplay(body))
          : await deps.hub.tapElementBySelector(agent, body.serial, selectorOf(body), targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/long-press",
    run: async (deps, request) => {
      const body = parse(longPressBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.longPress(
        agent,
        body.serial,
        { x: body.x, y: body.y },
        body.duration_ms,
        targetDisplay(body),
      );
      return jsonResponse(200, await actionResult(deps, agent, device, undefined));
    },
  },
  {
    method: "POST",
    path: "/api/v1/swipe",
    run: async (deps, request) => {
      const body = parse(swipeBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.swipe(
        agent,
        body.serial,
        { x: body.x1, y: body.y1 },
        { x: body.x2, y: body.y2 },
        body.duration_ms,
        targetDisplay(body),
      );
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/scroll",
    run: async (deps, request) => {
      const body = parse(scrollBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const at = body.x !== undefined && body.y !== undefined ? { x: body.x, y: body.y } : undefined;
      const device = await deps.hub.scroll(agent, body.serial, body.direction, body.amount, at, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/type-text",
    run: async (deps, request) => {
      const body = parse(typeTextBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.typeText(agent, body.serial, body.text, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/clear-text",
    run: async (deps, request) => {
      const body = parse(clearTextBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.clearText(agent, body.serial, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, undefined));
    },
  },
  {
    method: "POST",
    path: "/api/v1/key",
    run: async (deps, request) => {
      const body = parse(keyBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.key(agent, body.serial, body.key, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/launch-app",
    run: async (deps, request) => {
      const body = parse(launchAppBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.launchApp(agent, body.serial, body.package, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, body.then_ui_tree, targetDisplay(body)));
    },
  },
  {
    method: "POST",
    path: "/api/v1/open-uri",
    run: async (deps, request) => {
      const body = parse(openUriBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.openUri(agent, body.serial, body.uri, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, undefined));
    },
  },
  {
    method: "POST",
    path: "/api/v1/open-settings",
    run: async (deps, request) => {
      const body = parse(openSettingsBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.openSettings(agent, body.serial, body.page, targetDisplay(body));
      return jsonResponse(200, await actionResult(deps, agent, device, undefined));
    },
  },
  {
    method: "POST",
    path: "/api/v1/install-apk",
    run: async (deps, request) => {
      const body = parse(installApkBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.installApk(agent, body.serial, body.path);
      return jsonResponse(200, { device });
    },
  },
  {
    method: "POST",
    path: "/api/v1/clear-app-data",
    run: async (deps, request) => {
      const body = parse(clearAppDataBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.clearAppData(agent, body.serial, body.package);
      return jsonResponse(200, { device });
    },
  },
  {
    method: "GET",
    path: "/api/v1/logcat",
    run: async (deps, request) => {
      const query = parse(logcatQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.logcat(
        agent,
        query.serial,
        {
          lines: query.lines,
          ...(query.tag === undefined ? {} : { tag: query.tag }),
          ...(query.package === undefined ? {} : { package: query.package }),
        },
        targetDisplay(query),
      );
      return jsonResponse(200, { device: result.device, lines: result.lines });
    },
  },
  {
    method: "GET",
    path: "/api/v1/clipboard",
    run: async (deps, request) => {
      const query = parse(serialQuerySchema, queryRecord(request.query), "query");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.getClipboard(agent, query.serial, targetDisplay(query));
      return jsonResponse(200, { device: result.device, text: result.text });
    },
  },
  {
    method: "POST",
    path: "/api/v1/clipboard",
    run: async (deps, request) => {
      const body = parse(setClipboardBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const device = await deps.hub.setClipboard(agent, body.serial, body.text, targetDisplay(body));
      return jsonResponse(200, { device });
    },
  },
  {
    method: "GET",
    path: "/api/v1/camera-status",
    run: async (deps, request) => {
      parse(devicesQuerySchema, queryRecord(request.query), "query");
      deps.agentFor(request.caller);
      const status = await deps.hub.cameraStatus();
      return jsonResponse(200, {
        ...status.state,
        ...(status.info === undefined
          ? {}
          : { virtualCamera: status.info.virtualCamera, virtualMic: status.info.virtualMic }),
      });
    },
  },
  {
    method: "POST",
    path: "/api/v1/start-camera",
    run: async (deps, request) => {
      const body = parse(startCameraBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.startCamera(agent, body.serial, {
        ...(body.camera === undefined ? {} : { camera: body.camera }),
        ...(body.audio_only === undefined ? {} : { audioOnly: body.audio_only }),
        ...(body.audio_source === undefined ? {} : { audioSource: body.audio_source }),
        ...(body.width === undefined ? {} : { width: body.width }),
        ...(body.height === undefined ? {} : { height: body.height }),
        ...(body.fps === undefined ? {} : { fps: body.fps }),
        ...(body.sample_rate === undefined ? {} : { audioSampleRate: body.sample_rate }),
        ...(body.channels === undefined ? {} : { audioChannels: body.channels }),
        ...(body.buffer_ms === undefined ? {} : { audioBufferMs: body.buffer_ms }),
      });
      return jsonResponse(200, { device: result.device, camera: result.state });
    },
  },
  {
    method: "POST",
    path: "/api/v1/stop-camera",
    run: async (deps, request) => {
      const body = parse(stopCameraBodySchema, request.body ?? {}, "body");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.stopCamera(agent, body.serial);
      return jsonResponse(200, { stopped: result.stopped, camera: result.state });
    },
  },
  {
    method: "GET",
    path: "/api/v1/macros",
    run: (deps, request) => {
      parse(macrosQuerySchema, queryRecord(request.query), "query");
      deps.agentFor(request.caller);
      return jsonResponse(200, { macros: deps.hub.listMacros() });
    },
  },
  {
    method: "POST",
    path: "/api/v1/run-macro",
    run: async (deps, request) => {
      const body = parse(runMacroBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const result = await deps.hub.runMacro(agent, body.serial, body.name, body.params ?? {}, targetDisplay(body));
      return jsonResponse(200, result);
    },
  },
  {
    method: "POST",
    path: "/api/v1/save-macro",
    run: (deps, request) => {
      const body = parse(saveMacroBodySchema, request.body, "body");
      const agent = deps.agentFor(request.caller);
      const macro = deps.hub.saveMacro(agent.nickname, body.name, body.steps);
      return jsonResponse(200, { macro });
    },
  },
  {
    method: "GET",
    path: "/api/v1/export-macro",
    run: (deps, request) => {
      const query = parse(exportMacroQuerySchema, queryRecord(request.query), "query");
      deps.agentFor(request.caller);
      const reference = query.id ?? query.name;
      if (reference === undefined) throw new RequestError(400, "Invalid query: give a macro name or id.");
      const macro = deps.hub.exportMacro(reference);
      return {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${macro.id}.json"`,
        },
        body: `${JSON.stringify(macro, null, 2)}\n`,
      };
    },
  },
  {
    method: "POST",
    path: "/api/v1/import-macro",
    run: (deps, request) => {
      const body = parse(macroSchema, request.body, "macro");
      deps.agentFor(request.caller);
      const macro = deps.hub.importMacro(body);
      return jsonResponse(200, { macro });
    },
  },
];

/** Every route the script API implements, for docs and OpenAPI tests. */
export const API_ROUTES: readonly ApiRoute[] = ROUTES.map(({ method, path }) => ({ method, path }));

/** Maps a request failure to its JSON error response. */
export function apiErrorResponse(error: unknown): ApiResponse {
  if (error instanceof RequestError) {
    return jsonResponse(error.status, { error: error.message }, error.headers);
  }
  if (error instanceof AgentError) {
    if (/paused all agents|hasn't answered the permission prompt|did not allow/i.test(error.message)) {
      return jsonResponse(409, { error: error.message });
    }
    return jsonResponse(500, { error: error.message });
  }
  return jsonResponse(500, { error: error instanceof Error ? error.message : String(error) });
}

export async function handleApiRequest(deps: ApiDeps, request: ApiRequest): Promise<ApiResponse> {
  const method = request.method.toUpperCase();
  const matching = ROUTES.filter((candidate) => candidate.path === request.pathname);
  if (matching.length === 0) {
    return jsonResponse(404, { error: "Not found. The script API is under /api/v1/." });
  }
  const route = matching.find((candidate) => candidate.method === method);
  if (route === undefined) {
    const allow = [...new Set(matching.map((candidate) => candidate.method))].join(", ");
    return jsonResponse(405, { error: `Method not allowed. Use ${allow} ${request.pathname}.` }, { Allow: allow });
  }
  try {
    return await route.run(deps, request);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
