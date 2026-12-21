import { GhosthandsError } from "./errors.js";
import type {
  ActionResult,
  ClearAppDataRequest,
  ClearTextRequest,
  ClipboardResponse,
  DevicesResponse,
  FindElementQuery,
  FindElementResponse,
  ImportMacroResponse,
  InstallApkRequest,
  KeyRequest,
  LaunchAppRequest,
  LogcatQuery,
  LogcatResponse,
  LongPressRequest,
  Macro,
  MacroReferenceQuery,
  MacroRunResult,
  MacrosResponse,
  OpenSettingsRequest,
  OpenUriRequest,
  PackagesQuery,
  PackagesResponse,
  RunMacroRequest,
  SaveMacroRequest,
  SaveMacroResponse,
  Screenshot,
  ScreenState,
  ScrollRequest,
  SerialQuery,
  SetClipboardRequest,
  SwipeRequest,
  TapElementRequest,
  TapRequest,
  TypeTextRequest,
  UiTreeResponse,
  WaitForElementRequest,
} from "./types.js";

/** Default address of the Ghosthands script API. Set GHOSTHANDS_MCP_PORT in Ghosthands to change the port. */
export const DEFAULT_BASE_URL = "http://127.0.0.1:47110";

/** The fetch shape the client calls. Inject a fake in tests, or use the global fetch. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface GhosthandsOptions {
  /** Token from the Agents card in Ghosthands. Defaults to GHOSTHANDS_TOKEN. */
  readonly token?: string;
  /** Caller name sent in X-Ghosthands-Agent. Defaults to "script" on the server. */
  readonly agent?: string;
  /** Ghosthands server root, without /api/v1. Defaults to http://127.0.0.1:47110. */
  readonly baseUrl?: string;
  /** Fetch implementation. Defaults to globalThis.fetch. */
  readonly fetch?: FetchLike;
}

type QueryValue = string | number | boolean | undefined;

function tokenFromEnv(): string | undefined {
  if (typeof process === "undefined") return undefined;
  return process.env["GHOSTHANDS_TOKEN"];
}

function queryString(entries: Readonly<Record<string, QueryValue>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

function detailSuffix(detail: string): string {
  return detail === "" ? "" : ` (${detail})`;
}

async function readErrorDetail(response: Response): Promise<string> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return response.statusText;
  }
  if (text.trim() === "") return response.statusText;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && "error" in parsed && typeof parsed.error === "string") {
      return parsed.error;
    }
  } catch {
    // Not JSON. Use the raw text as the detail.
  }
  return text.trim();
}

function errorForStatus(status: number, detail: string): GhosthandsError {
  const suffix = detailSuffix(detail);
  const lower = detail.toLowerCase();
  switch (status) {
    case 400:
      return new GhosthandsError(
        `Ghosthands rejected the request: ${detail || "bad input"}.`,
        { code: "bad_request", status, detail },
      );
    case 401:
      return new GhosthandsError(
        `Ghosthands rejected the token. Copy the token from the Agents card, or set GHOSTHANDS_TOKEN.${suffix}`,
        { code: "unauthorized", status, detail },
      );
    case 403:
      return new GhosthandsError(
        `Ghosthands refused the request. Use the local address on 127.0.0.1 or localhost and send no Origin header.${suffix}`,
        { code: "forbidden", status, detail },
      );
    case 404:
      return new GhosthandsError(`Ghosthands does not have that endpoint.${suffix}`, {
        code: "not_found",
        status,
        detail,
      });
    case 405:
      return new GhosthandsError(`Ghosthands does not allow that method.${suffix}`, {
        code: "method_not_allowed",
        status,
        detail,
      });
    case 409:
      if (lower.includes("paused")) {
        return new GhosthandsError(
          `Ghosthands is paused. Resume agents in the app or press Ctrl+Alt+P, then try again.${suffix}`,
          { code: "paused", status, detail },
        );
      }
      if (lower.includes("permission prompt") || lower.includes("hasn't answered") || lower.includes("not answered")) {
        return new GhosthandsError(
          `Ghosthands is waiting for someone to answer the permission prompt in the app. Answer it, then try again.${suffix}`,
          { code: "permission_pending", status, detail },
        );
      }
      if (lower.includes("did not allow") || lower.includes("denied")) {
        return new GhosthandsError(`The user denied permission for this script in Ghosthands.${suffix}`, {
          code: "denied",
          status,
          detail,
        });
      }
      return new GhosthandsError(`Ghosthands refused the call.${suffix}`, { code: "conflict", status, detail });
    case 500:
      return new GhosthandsError(
        `Ghosthands could not complete the call: ${detail || "server error"}.`,
        { code: "server_error", status, detail },
      );
    default:
      return new GhosthandsError(`Ghosthands returned HTTP ${status}.${suffix}`, {
        code: "http_error",
        status,
        detail,
      });
  }
}

function intHeader(response: Response, name: string): number {
  const raw = response.headers.get(name);
  const value = raw === null ? Number.NaN : Number(raw);
  if (!Number.isInteger(value)) {
    throw new GhosthandsError(`Ghosthands returned a screenshot without the ${name} header.`, {
      code: "invalid_response",
      status: response.status,
    });
  }
  return value;
}

/** Typed client for the Ghosthands script API. One token covers every method. */
export class Ghosthands {
  private readonly token: string;
  private readonly agent: string;
  private readonly baseUrl: string;
  private readonly injectedFetch: FetchLike | undefined;

  constructor(options: GhosthandsOptions = {}) {
    const rawToken = options.token ?? tokenFromEnv();
    const token = rawToken?.trim();
    if (token === undefined || token === "") {
      throw new GhosthandsError(
        "No token. Pass token or set GHOSTHANDS_TOKEN to the token from the Agents card in Ghosthands.",
        { code: "missing_token" },
      );
    }
    this.token = token;
    this.agent = options.agent?.trim() || "script";
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.injectedFetch = options.fetch;
  }

  listDevices(): Promise<DevicesResponse> {
    return this.getJson<DevicesResponse>("/api/v1/devices");
  }

  async screenshot(options: SerialQuery = {}): Promise<Screenshot> {
    const response = await this.send("GET", "/api/v1/screenshot", {
      query: queryString({ serial: options.serial }),
      accept: "image/jpeg",
    });
    await this.check(response);
    const data = new Uint8Array(await response.arrayBuffer());
    const width = intHeader(response, "X-Screen-Width");
    const height = intHeader(response, "X-Screen-Height");
    const warning = response.headers.get("X-Ghosthands-Warning");
    if (warning === null) return { data, width, height };
    return { data, width, height, warning };
  }

  uiTree(options: SerialQuery = {}): Promise<UiTreeResponse> {
    return this.getJson<UiTreeResponse>("/api/v1/ui-tree", { serial: options.serial });
  }

  screenState(options: SerialQuery = {}): Promise<ScreenState> {
    return this.getJson<ScreenState>("/api/v1/screen-state", { serial: options.serial });
  }

  listPackages(options: PackagesQuery = {}): Promise<PackagesResponse> {
    return this.getJson<PackagesResponse>("/api/v1/packages", {
      serial: options.serial,
      third_party_only: options.third_party_only,
    });
  }

  tap(request: TapRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/tap", request);
  }

  tapElement(request: TapElementRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/tap-element", request);
  }

  longPress(request: LongPressRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/long-press", request);
  }

  swipe(request: SwipeRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/swipe", request);
  }

  scroll(request: ScrollRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/scroll", request);
  }

  typeText(request: TypeTextRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/type-text", request);
  }

  clearText(request: ClearTextRequest = {}): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/clear-text", request);
  }

  key(request: KeyRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/key", request);
  }

  launchApp(request: LaunchAppRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/launch-app", request);
  }

  openUri(request: OpenUriRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/open-uri", request);
  }

  openSettings(request: OpenSettingsRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/open-settings", request);
  }

  findElement(options: FindElementQuery = {}): Promise<FindElementResponse> {
    return this.getJson<FindElementResponse>("/api/v1/find-element", {
      serial: options.serial,
      display: options.display,
      room: options.room,
      text: options.text,
      resource_id: options.resource_id,
      content_description: options.content_description,
      class: options.class,
    });
  }

  waitForElement(request: WaitForElementRequest): Promise<FindElementResponse> {
    return this.postJson<FindElementResponse>("/api/v1/wait-for-element", request);
  }

  installApk(request: InstallApkRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/install-apk", request);
  }

  clearAppData(request: ClearAppDataRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/clear-app-data", request);
  }

  logcat(options: LogcatQuery = {}): Promise<LogcatResponse> {
    return this.getJson<LogcatResponse>("/api/v1/logcat", {
      serial: options.serial,
      display: options.display,
      room: options.room,
      lines: options.lines,
      tag: options.tag,
      package: options.package,
    });
  }

  getClipboard(options: SerialQuery = {}): Promise<ClipboardResponse> {
    return this.getJson<ClipboardResponse>("/api/v1/clipboard", { serial: options.serial });
  }

  setClipboard(request: SetClipboardRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/clipboard", request);
  }

  listMacros(): Promise<MacrosResponse> {
    return this.getJson<MacrosResponse>("/api/v1/macros");
  }

  runMacro(request: RunMacroRequest): Promise<MacroRunResult> {
    return this.postJson<MacroRunResult>("/api/v1/run-macro", request);
  }

  saveMacro(request: SaveMacroRequest): Promise<SaveMacroResponse> {
    return this.postJson<SaveMacroResponse>("/api/v1/save-macro", request);
  }

  exportMacro(query: MacroReferenceQuery = {}): Promise<Macro> {
    return this.getJson<Macro>("/api/v1/export-macro", { name: query.name, id: query.id });
  }

  importMacro(macro: Macro): Promise<ImportMacroResponse> {
    return this.postJson<ImportMacroResponse>("/api/v1/import-macro", macro);
  }

  private async getJson<T>(path: string, query: Readonly<Record<string, QueryValue>> = {}): Promise<T> {
    const response = await this.send("GET", path, { query: queryString(query), accept: "application/json" });
    return this.parseJson<T>(response);
  }

  private async postJson<T>(path: string, body: unknown): Promise<T> {
    const response = await this.send("POST", path, { query: "", body, accept: "application/json" });
    return this.parseJson<T>(response);
  }

  private async send(
    method: "GET" | "POST",
    path: string,
    options: { readonly query: string; readonly body?: unknown; readonly accept: string },
  ): Promise<Response> {
    const fetchImpl = this.injectedFetch ?? (typeof globalThis.fetch === "function" ? globalThis.fetch : undefined);
    if (fetchImpl === undefined) {
      throw new GhosthandsError("This runtime has no fetch. Use Node 18 or later, or pass a fetch option.", {
        code: "no_fetch",
      });
    }
    const headers = new Headers();
    headers.set("Authorization", `Bearer ${this.token}`);
    headers.set("X-Ghosthands-Agent", this.agent);
    headers.set("Accept", options.accept);
    const init: RequestInit = { method, headers };
    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(options.body);
    }
    const url = `${this.baseUrl}${path}${options.query}`;
    try {
      return await fetchImpl(url, init);
    } catch (error) {
      throw new GhosthandsError(`Ghosthands is not running at ${this.baseUrl}. Start Ghosthands, then try again.`, {
        code: "unreachable",
        cause: error,
      });
    }
  }

  private async check(response: Response): Promise<void> {
    if (response.status >= 200 && response.status < 300) return;
    const detail = await readErrorDetail(response);
    throw errorForStatus(response.status, detail);
  }

  private async parseJson<T>(response: Response): Promise<T> {
    await this.check(response);
    const text = await response.text();
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      throw new GhosthandsError(
        "Ghosthands returned a response that is not JSON. Check that baseUrl points to the Ghosthands app.",
        { code: "invalid_response", status: response.status, cause: error },
      );
    }
  }
}
