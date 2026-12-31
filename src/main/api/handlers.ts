import { z } from "zod";
import { ACTIONS, type RegisteredAction } from "../../shared/actions/registry.js";
import type { CameraModeInfo, CameraModeState, CameraPhotoPreview } from "../../shared/camera.js";
import type { Lens, PhotoTaken, ProSettings } from "../../shared/pro-camera.js";
import type { Device } from "../../shared/devices.js";
import type { Macro } from "../../shared/macros.js";
import type { UiTreeElement } from "../agents/hub.js";
import { AgentError, type AgentHub } from "../agents/hub.js";
import { slugNickname, type AgentSession } from "../agents/identity.js";
import { assertDeviceKindOffered, executeAction } from "../actions/execute.js";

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

function formatResponse(actionId: string, result: unknown): ApiResponse {
  switch (actionId) {
    case "camera_picture": {
      const picture = result as { readonly jpeg: Uint8Array; readonly width: number; readonly height: number };
      return {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
          "X-Screen-Width": String(picture.width),
          "X-Screen-Height": String(picture.height),
        },
        body: picture.jpeg,
      };
    }
    case "listen":
      return {
        status: 200,
        headers: { "content-type": "audio/wav" },
        body: (result as { readonly wav: Uint8Array }).wav,
      };
    case "screenshot": {
      const shot = result as {
        readonly jpeg: Uint8Array;
        readonly size: { readonly width: number; readonly height: number };
        readonly warning?: string;
      };
      const headers: Record<string, string> = {
        "content-type": "image/jpeg",
        "X-Screen-Width": String(shot.size.width),
        "X-Screen-Height": String(shot.size.height),
      };
      if (shot.warning !== undefined) headers["X-Ghosthands-Warning"] = shot.warning;
      return { status: 200, headers, body: shot.jpeg };
    }
    case "ui_tree": {
      const tree = result as {
        readonly device: Device;
        readonly size: { readonly width: number; readonly height: number };
        readonly elements: readonly UiTreeElement[];
      };
      return jsonResponse(200, {
        device: tree.device,
        width: tree.size.width,
        height: tree.size.height,
        elements: tree.elements,
      });
    }
    case "find_element":
    case "wait_for_element": {
      const found = result as {
        readonly device: Device;
        readonly size: { readonly width: number; readonly height: number };
        readonly found: boolean;
        readonly elements: readonly unknown[];
      };
      return jsonResponse(200, {
        device: found.device,
        width: found.size.width,
        height: found.size.height,
        found: found.found,
        elements: found.elements,
      });
    }
    case "close_room":
      return jsonResponse(200, { ok: true });
    case "camera_status": {
      const status = result as {
        readonly state: CameraModeState;
        readonly info?: CameraModeInfo;
        readonly lenses?: readonly Lens[];
      };
      return jsonResponse(200, {
        ...status.state,
        ...(status.info === undefined
          ? {}
          : { virtualCamera: status.info.virtualCamera, virtualMic: status.info.virtualMic }),
        ...(status.lenses === undefined ? {} : { lenses: status.lenses }),
      });
    }
    case "take_photo": {
      const data = result as {
        readonly device: Device;
        readonly files: readonly string[];
        readonly taken: readonly PhotoTaken[];
        readonly settings: ProSettings;
        readonly lenses?: readonly Lens[];
        readonly preview?: CameraPhotoPreview;
      };
      return jsonResponse(200, {
        device: data.device,
        files: data.files,
        taken: data.taken,
        settings: data.settings,
        ...(data.lenses === undefined ? {} : { lenses: data.lenses }),
        ...(data.preview === undefined
          ? {}
          : {
              preview: Buffer.from(data.preview.jpeg).toString("base64"),
              previewWidth: data.preview.width,
              previewHeight: data.preview.height,
            }),
      });
    }
    case "start_camera": {
      const started = result as { readonly device: Device; readonly state: CameraModeState };
      return jsonResponse(200, { device: started.device, camera: started.state });
    }
    case "stop_camera": {
      const stopped = result as { readonly stopped: boolean; readonly state: CameraModeState };
      return jsonResponse(200, { stopped: stopped.stopped, camera: stopped.state });
    }
    case "switch_screenshot": {
      const shot = result as {
        readonly ok: boolean;
        readonly jpeg?: Uint8Array;
        readonly size?: { readonly width: number; readonly height: number };
        readonly error?: string;
      };
      if (shot.ok !== true || shot.jpeg === undefined || shot.size === undefined) {
        return jsonResponse(500, { error: shot.error ?? "The Switch screenshot failed." });
      }
      return {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
          "X-Screen-Width": String(shot.size.width),
          "X-Screen-Height": String(shot.size.height),
        },
        body: shot.jpeg,
      };
    }
    case "read_file": {
      const file = result as
        | {
            readonly device: Device;
            readonly path: string;
            readonly kind: "text";
            readonly text: string;
            readonly size: number;
          }
        | {
            readonly device: Device;
            readonly path: string;
            readonly kind: "image";
            readonly mimeType: string;
            readonly data: Uint8Array;
            readonly size: number;
          };
      if (file.kind === "text") {
        return jsonResponse(200, {
          device: file.device,
          path: file.path,
          kind: "text",
          text: file.text,
          size: file.size,
        });
      }
      return jsonResponse(200, {
        device: file.device,
        path: file.path,
        kind: "image",
        mimeType: file.mimeType,
        data: Buffer.from(file.data).toString("base64"),
        size: file.size,
      });
    }
    case "export_macro": {
      const macro = (result as { macro: Macro }).macro;
      return {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${macro.id}.json"`,
        },
        body: `${JSON.stringify(macro, null, 2)}\n`,
      };
    }
    case "set_nickname":
    case "set_cursor":
    case "list_devices":
    case "device_health":
    case "open_room":
    case "list_rooms":
    case "screen_state":
    case "list_packages":
    case "tap":
    case "tap_element":
    case "long_press":
    case "swipe":
    case "scroll":
    case "type_text":
    case "clear_text":
    case "key":
    case "launch_app":
    case "open_uri":
    case "open_settings":
    case "install_apk":
    case "clear_app_data":
    case "logcat":
    case "get_clipboard":
    case "set_clipboard":
    case "list_macros":
    case "run_macro":
    case "save_macro":
    case "update_macro":
    case "delete_macro":
    case "import_macro":
    case "start_screen":
    case "stop_screen":
    case "set_screen_quality":
    case "broadcast_input":
    case "list_named_tokens":
    case "create_named_token":
    case "revoke_named_token":
    case "regenerate_token":
    case "get_token":
    case "revoke_permission":
    case "wifi_pair":
    case "wifi_connect":
    case "fastboot_identify":
    case "fastboot_reboot":
    case "emulator_info":
    case "emulator_create":
    case "rescue_list_folders":
    case "rescue_choose_folder":
    case "rescue_pull_folder":
    case "speech_info":
    case "speak":
    case "rehearsal_record":
    case "rehearsal_run":
    case "rehearsal_export":
    case "rescue_progress":
      return jsonResponse(200, result);
    default:
      return jsonResponse(200, result);
  }
}

interface RouteDefinition extends ApiRoute {
  readonly run: (deps: ApiDeps, request: ApiRequest) => Promise<ApiResponse> | ApiResponse;
}

function routeFor(action: RegisteredAction): RouteDefinition {
  return {
    method: action.http.method,
    path: action.http.path,
    run: async (deps, request) => {
      const agent = deps.agentFor(request.caller);
      const rawInput = action.http.method === "GET" ? queryRecord(request.query) : (request.body ?? {});
      const input = parse(action.input, rawInput, action.http.method === "GET" ? "query" : "body");
      assertDeviceKindOffered(input);
      const result = await executeAction({ hub: deps.hub, agent }, action.id, input);
      return formatResponse(action.id, result);
    },
  };
}

const ROUTES: readonly RouteDefinition[] = ACTIONS.map(routeFor);

/** Every route the script API implements, for docs and OpenAPI tests. */
export const API_ROUTES: readonly ApiRoute[] = ROUTES.map(({ method, path }) => ({ method, path }));

/** Maps a request failure to its JSON error response. */
export function apiErrorResponse(error: unknown): ApiResponse {
  if (error instanceof RequestError) {
    return jsonResponse(error.status, { error: error.message }, error.headers);
  }
  if (error instanceof AgentError) {
    if (/paused (?:all agents|you)|limited .* to chosen phones|disconnected in Ghosthands|hasn't answered the permission prompt|did not allow|held by user|needs_user|needs a click/i.test(error.message)) {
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
