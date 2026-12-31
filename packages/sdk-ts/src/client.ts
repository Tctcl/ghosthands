import { GhosthandsError } from "./errors.js";
import type {
  ActionResult,
  AskUserRequest,
  AskUserResponse,
  BroadcastInputRequest,
  BroadcastOutcome,
  CameraStatusResponse,
  ClearAppDataRequest,
  ClearTextRequest,
  ClipboardResponse,
  CloseRoomRequest,
  CopyFileResponse,
  CopyFileToPcRequest,
  CopyFileToPhoneRequest,
  DeleteMacroRequest,
  DevicesResponse,
  EmulatorCreateRequest,
  EmulatorInfoQuery,
  FastbootIdentifyRequest,
  FastbootRebootRequest,
  FindElementQuery,
  FindElementResponse,
  ImportMacroResponse,
  InstallApkRequest,
  JsonObject,
  KeyRequest,
  LaunchAppRequest,
  ListFilesQuery,
  ListFilesResponse,
  LogcatQuery,
  LogcatResponse,
  LongPressRequest,
  Macro,
  MacroReferenceQuery,
  MacroRunResult,
  MacrosResponse,
  NamedTokenResult,
  OpenRoomRequest,
  OpenRoomResponse,
  OpenSettingsRequest,
  OpenUriRequest,
  PackagesQuery,
  PackagesResponse,
  PhoneActRequest,
  PhoneActResponse,
  PullFolderRequest,
  ReadFileQuery,
  ReadFileResponse,
  RehearsalRunRequest,
  RoomsResponse,
  RunMacroRequest,
  SaveMacroRequest,
  SaveMacroResponse,
  ScreenQualityRequest,
  Screenshot,
  ScreenState,
  ScrollRequest,
  SerialQuery,
  SetClipboardRequest,
  SetOrientationRequest,
  SetOrientationResponse,
  ListDisplaysQuery,
  ListNotificationsQuery,
  ListNotificationsResponse,
  CameraPictureQuery,
  GameProfilesResponse,
  ListenRequest,
  ReadTextRequest,
  ReadTextResponse,
  ScreenshotQuery,
  TranscribeRequest,
  TranscribeResponse,
  PlayGameRequest,
  GoToRequest,
  GoToResponse,
  AchieveRequest,
  AchieveResponse,
  AdapterReading,
  DoActionsRequest,
  DoActionsResponse,
  ListAdaptersQuery,
  ListAdaptersResponse,
  ReadStateQuery,
  ReadKnowledgeQuery,
  ReadKnowledgeResponse,
  SaveAdapterRequest,
  SaveAdapterResponse,
  SaveHelperRequest,
  SaveHelperResponse,
  SaveKnowledgeRequest,
  SaveKnowledgeResponse,
  SetRulesRequest,
  SetRulesResponse,
  RulesReplayRequest,
  RulesReplayResponse,
  TeachAdapterRequest,
  TeachAdapterResponse,
  WaitStateRequest,
  WaitStateResponse,
  PlayGameResponse,
  StartCameraRequest,
  StartCameraResponse,
  StartScreenRequest,
  StartVirtualDisplayRequest,
  StopCameraResponse,
  StopScreenRequest,
  SwipeRequest,
  TapElementRequest,
  TapRequest,
  TokenResponse,
  TypeTextRequest,
  UiTreeResponse,
  UnlockRequest,
  UpdateMacroRequest,
  WaitForChangeRequest,
  WaitForChangeResponse,
  WaitForElementRequest,
  WaitForIdleRequest,
  WaitForIdleResponse,
  WaitForNotificationRequest,
  WaitForNotificationResponse,
  WifiConnectRequest,
  WifiPairRequest,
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
      if (lower.includes("held by user")) {
        return new GhosthandsError(
          `The user is using this device. Wait a moment, then try again.${suffix}`,
          { code: "held_by_user", status, detail },
        );
      }
      if (lower.includes("needs_user") || lower.includes("needs a click")) {
        return new GhosthandsError(
          `This action needs a click from the user in Ghosthands. Ask the user to approve it, then try again.${suffix}`,
          { code: "needs_user", status, detail },
        );
      }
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

  deviceHealth(options: SerialQuery = {}): Promise<{ readonly devices: readonly JsonObject[] }> {
    return this.getJson("/api/v1/health", { serial: options.serial });
  }

  setNickname(nickname: string): Promise<{ readonly nickname: string }> {
    return this.postJson("/api/v1/nickname", { nickname });
  }

  /** Styles this connection's cursor. Leave out what should stay. */
  setCursor(options: {
    readonly color?: "mint" | "amber" | "pink" | "sky" | "violet" | "lime";
    readonly hat?: "none" | "crown" | "party" | "bow" | "flower" | "halo" | "top_hat";
    readonly face?: "normal" | "happy" | "sleepy" | "wink" | "love" | "cool";
  }): Promise<{ readonly color: string; readonly hat: string; readonly face: string }> {
    return this.postJson("/api/v1/cursor", options);
  }

  openRoom(request: OpenRoomRequest): Promise<OpenRoomResponse> {
    return this.postJson<OpenRoomResponse>("/api/v1/open-room", request);
  }

  listRooms(): Promise<RoomsResponse> {
    return this.getJson<RoomsResponse>("/api/v1/rooms");
  }

  closeRoom(request: CloseRoomRequest): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/close-room", request);
  }

  cameraStatus(options: SerialQuery = {}): Promise<CameraStatusResponse> {
    return this.getJson<CameraStatusResponse>("/api/v1/camera-status", { serial: options.serial });
  }

  startCamera(request: StartCameraRequest = {}): Promise<StartCameraResponse> {
    return this.postJson<StartCameraResponse>("/api/v1/start-camera", request);
  }

  /** Lists the phone camera's lenses with their ranges. */
  cameraLenses(options: SerialQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/camera/lenses", { serial: options.serial });
  }

  /** Changes manual camera settings on the running camera. */
  setCamera(request: JsonObject): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/camera/change", request);
  }

  /** Takes full size photos and returns their paths, values and a preview. */
  takePhoto(request: JsonObject): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/camera/photo", request);
  }

  /** Starts or stops recording the running camera. */
  recordCamera(request: JsonObject): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/camera/record", request);
  }

  /** One JPEG from a camera that is running. */
  async cameraPicture(options: CameraPictureQuery = {}): Promise<Screenshot> {
    const response = await this.send("GET", "/api/v1/camera-picture", {
      query: queryString({ serial: options.serial, camera: options.camera }),
      accept: "image/jpeg",
    });
    await this.check(response);
    return {
      data: new Uint8Array(await response.arrayBuffer()),
      width: intHeader(response, "X-Screen-Width"),
      height: intHeader(response, "X-Screen-Height"),
    };
  }

  /** A WAV file with a few seconds of the phone's microphone or sound. */
  async listen(request: ListenRequest = {}): Promise<Uint8Array> {
    const response = await this.send("POST", "/api/v1/listen", { query: "", body: request, accept: "audio/wav" });
    await this.check(response);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** The words in a few seconds of the phone's microphone or sound, written down on this PC. */
  transcribe(request: TranscribeRequest = {}): Promise<TranscribeResponse> {
    return this.postJson<TranscribeResponse>("/api/v1/transcribe", request);
  }

  /** All text in the picture of the screen, with the place of each line. */
  readText(request: ReadTextRequest = {}): Promise<ReadTextResponse> {
    return this.postJson<ReadTextResponse>("/api/v1/read-text", request);
  }

  listGameProfiles(): Promise<GameProfilesResponse> {
    return this.getJson<GameProfilesResponse>("/api/v1/game-profiles");
  }

  /** Walks to a screen an agent has been to before. */
  goTo(request: GoToRequest): Promise<GoToResponse> {
    return this.postJson<GoToResponse>("/api/v1/go-to", request);
  }

  /** Reaches a goal by replaying a way learned before, or starts learning one. */
  achieve(request: AchieveRequest): Promise<AchieveResponse> {
    return this.postJson<AchieveResponse>("/api/v1/achieve", request);
  }

  /** The apps Ghosthands can read by itself. */
  listAdapters(options: ListAdaptersQuery = {}): Promise<ListAdaptersResponse> {
    return this.getJson<ListAdaptersResponse>(
      "/api/v1/adapters",
      { package: options.package, guide: options.guide },
    );
  }

  saveAdapter(request: SaveAdapterRequest): Promise<SaveAdapterResponse> {
    return this.postJson<SaveAdapterResponse>("/api/v1/save-adapter", request);
  }

  /** Saves a helper for one scope: an app, website or desktop program. It only runs after the user allowed exactly this code (or YOLO allows helpers for that agent). */
  saveHelper(request: SaveHelperRequest): Promise<SaveHelperResponse> {
    return this.postJson<SaveHelperResponse>("/api/v1/save-helper", request);
  }

  /** What is known about the app, website or program in front, a package, a scope or a browser or app id, or everything that fits a search. */
  readKnowledge(options: ReadKnowledgeQuery = {}): Promise<ReadKnowledgeResponse> {
    return this.getJson<ReadKnowledgeResponse>(
      "/api/v1/knowledge",
      {
        serial: options.serial,
        display: options.display,
        package: options.package,
        scope: options.scope,
        browser: options.browser,
        app: options.app,
        search: options.search,
      },
    );
  }

  saveKnowledge(request: SaveKnowledgeRequest): Promise<SaveKnowledgeResponse> {
    return this.postJson<SaveKnowledgeResponse>("/api/v1/save-knowledge", request);
  }

  teachAdapter(request: TeachAdapterRequest): Promise<TeachAdapterResponse> {
    return this.postJson<TeachAdapterResponse>("/api/v1/teach-adapter", request);
  }

  /** What the app in front shows right now, read by its adapter. */
  readState(options: ReadStateQuery = {}): Promise<AdapterReading> {
    return this.getJson<AdapterReading>(
      "/api/v1/state",
      { serial: options.serial, display: options.display, seconds: options.seconds },
    );
  }

  /** Waits until a condition such as "elixir >= 7" is true. */
  waitState(request: WaitStateRequest): Promise<WaitStateResponse> {
    return this.postJson<WaitStateResponse>("/api/v1/wait-state", request);
  }

  doActions(request: DoActionsRequest): Promise<DoActionsResponse> {
    return this.postJson<DoActionsResponse>("/api/v1/do-actions", request);
  }

  setRules(request: SetRulesRequest): Promise<SetRulesResponse> {
    return this.postJson<SetRulesResponse>("/api/v1/set-rules", request);
  }

  rulesReplay(request: RulesReplayRequest = {}): Promise<RulesReplayResponse> {
    return this.postJson<RulesReplayResponse>("/api/v1/rules-replay", request);
  }

  playGame(request: PlayGameRequest): Promise<PlayGameResponse> {
    return this.postJson<PlayGameResponse>("/api/v1/play-game", request);
  }

  stopCamera(request: SerialQuery = {}): Promise<StopCameraResponse> {
    return this.postJson<StopCameraResponse>("/api/v1/stop-camera", request);
  }

  audioSetupPlan(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/audio/setup-plan");
  }

  audioStatus(options: SerialQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/audio/status", { serial: options.serial });
  }

  audioRoute(options: SerialQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/audio/route", { serial: options.serial });
  }

  startPhoneMic(request: SerialQuery = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/audio/phone-mic/start", request);
  }

  stopPhoneMic(request: SerialQuery = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/audio/phone-mic/stop", request);
  }

  startPhoneSpeaker(request: SerialQuery = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/audio/phone-speaker/start", request);
  }

  stopPhoneSpeaker(request: SerialQuery = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/audio/phone-speaker/stop", request);
  }

  updateMacro(request: UpdateMacroRequest): Promise<SaveMacroResponse> {
    return this.postJson<SaveMacroResponse>("/api/v1/update-macro", request);
  }

  deleteMacro(request: DeleteMacroRequest): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/delete-macro", request);
  }

  startScreen(request: StartScreenRequest): Promise<ActionResult> {
    return this.postJson<ActionResult>("/api/v1/start-screen", request);
  }

  listDisplays(options: ListDisplaysQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/displays", { serial: options.serial });
  }

  startVirtualDisplay(request: StartVirtualDisplayRequest = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/virtual-displays", request);
  }

  unlock(request: UnlockRequest = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/unlock", request);
  }

  stopScreen(request: StopScreenRequest): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/stop-screen", request);
  }

  setScreenQuality(request: ScreenQualityRequest): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/screen-quality", request);
  }

  broadcastInput(request: BroadcastInputRequest): Promise<BroadcastOutcome> {
    return this.postJson<BroadcastOutcome>("/api/v1/broadcast-input", request);
  }

  setOrientation(request: SetOrientationRequest): Promise<SetOrientationResponse> {
    return this.postJson<SetOrientationResponse>("/api/v1/orientation", request);
  }

  listNamedTokens(): Promise<{ readonly tokens: readonly JsonObject[] }> {
    return this.getJson("/api/v1/named-tokens");
  }

  createNamedToken(name: string): Promise<NamedTokenResult> {
    return this.postJson<NamedTokenResult>("/api/v1/named-tokens", { name });
  }

  revokeNamedToken(id: string): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/named-tokens/revoke", { id });
  }

  regenerateToken(): Promise<{ readonly ok: true }> {
    return this.postJson("/api/v1/token/regenerate", {});
  }

  getToken(): Promise<TokenResponse> {
    return this.getJson<TokenResponse>("/api/v1/token");
  }

  revokePermission(id: string): Promise<{ readonly ok: boolean }> {
    return this.postJson("/api/v1/permissions/revoke", { id });
  }

  wifiPair(request: WifiPairRequest): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/wifi-pair", request);
  }

  wifiConnect(request: WifiConnectRequest): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/wifi-connect", request);
  }

  fastbootIdentify(request: FastbootIdentifyRequest = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/fastboot-identify", request);
  }

  fastbootReboot(request: FastbootRebootRequest): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/fastboot-reboot", request);
  }

  emulatorInfo(query: EmulatorInfoQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/rescue/emulator-info", { product: query.product });
  }

  emulatorCreate(request: EmulatorCreateRequest = {}): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/emulator-create", request);
  }

  rescueListFolders(serial: string): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/rescue/folders", { serial });
  }

  rescueChooseFolder(): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/choose-folder", {});
  }

  rescuePullFolder(request: PullFolderRequest): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/pull-folder", request);
  }

  speechInfo(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/rescue/speech-info");
  }

  speak(text: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/speak", { text });
  }

  rehearsalRecord(request: SaveMacroRequest): Promise<SaveMacroResponse> {
    return this.postJson<SaveMacroResponse>("/api/v1/rescue/rehearsal/record", request);
  }

  rehearsalRun(request: RehearsalRunRequest): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/rescue/rehearsal/run", request);
  }

  rehearsalExport(query: MacroReferenceQuery = {}): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/rescue/rehearsal/export", { name: query.name, id: query.id });
  }

  rescueProgress(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/rescue/progress");
  }

  connectAdbInfo(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/connect/adb-info");
  }

  connectUsbDevices(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/connect/usb-devices");
  }

  connectMdnsServices(): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/connect/mdns-services");
  }

  connectQrPair(request: { readonly name: string; readonly password: string }): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/connect/qr-pair", request);
  }

  connectSwitchWifi(serial: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/connect/switch-wifi", { serial });
  }

  connectManual(address: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/connect/manual", { address });
  }

  listWifiDevices(): Promise<JsonObject[]> {
    return this.getJson<JsonObject[]>("/api/v1/wifi-devices");
  }

  setWifiDeviceEnabled(address: string, enabled: boolean): Promise<JsonObject[]> {
    return this.postJson<JsonObject[]>("/api/v1/wifi-devices/enabled", { address, enabled });
  }

  forgetWifiDevice(address: string): Promise<JsonObject[]> {
    return this.postJson<JsonObject[]>("/api/v1/wifi-devices/forget", { address });
  }

  switchProbe(ip: string): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/switch/probe", { ip });
  }

  switchScreenshot(ip: string): Promise<Response> {
    return this.send("GET", "/api/v1/switch/screenshot", {
      query: queryString({ ip }),
      accept: "image/jpeg",
    });
  }

  switchInput(action: JsonObject): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/input", action);
  }

  switchReleaseCheck(ip?: string): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/switch/releases", { ip });
  }

  switchChooseFolder(): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/choose-folder", {});
  }

  switchSdInstall(project: "atmosphere" | "hekate"): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/sd-install", { project });
  }

  switchListFiles(ip: string, path: string): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/switch/files", { ip, path });
  }

  switchCopyFromSwitch(ip: string, remotePath: string, localPath: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/copy-from", {
      ip,
      remote_path: remotePath,
      local_path: localPath,
    });
  }

  switchCopyToSwitch(ip: string, localPath: string, remotePath: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/copy-to", {
      ip,
      local_path: localPath,
      remote_path: remotePath,
    });
  }

  switchBackupSaves(ip: string, remoteFolder?: string, localFolder?: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/backup-saves", {
      ip,
      ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
    });
  }

  switchRestoreSaves(ip: string, localFolder?: string, remoteFolder?: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/restore-saves", {
      ip,
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
      ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
    });
  }

  switchInstallHomebrew(ip: string, localPath: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/install-homebrew", {
      ip,
      local_path: localPath,
    });
  }

  switchPullAlbum(ip: string, localFolder?: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/pull-album", {
      ip,
      ...(localFolder === undefined ? {} : { local_folder: localFolder }),
    });
  }

  switchChooseInstallFiles(): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/choose-install-files", {});
  }

  switchNetworkInstall(ip: string, localPaths?: readonly string[]): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/network-install", {
      ip,
      ...(localPaths === undefined ? {} : { local_paths: [...localPaths] }),
    });
  }

  switchHbmenuFix(ip?: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/hbmenu-fix", ip === undefined ? {} : { ip });
  }

  switchOpenHbmenu(ip: string): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/switch/open-hbmenu", { ip });
  }

  doctorList(target: { readonly kind: "android" | "switch"; readonly serial?: string | undefined; readonly ip?: string | undefined }): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/doctor", {
      kind: target.kind,
      serial: target.serial,
      ip: target.ip,
    });
  }

  doctorCheck(request: {
    readonly kind: "android" | "switch";
    readonly serial?: string | undefined;
    readonly ip?: string | undefined;
    readonly check_id: string;
  }): Promise<JsonObject> {
    return this.getJson<JsonObject>("/api/v1/doctor/check", {
      kind: request.kind,
      serial: request.serial,
      ip: request.ip,
      check_id: request.check_id,
    });
  }

  doctorFix(request: {
    readonly kind: "android" | "switch";
    readonly serial?: string | undefined;
    readonly ip?: string | undefined;
    readonly fix_id: string;
  }): Promise<JsonObject> {
    return this.postJson<JsonObject>("/api/v1/doctor/fix", request);
  }

  async screenshot(options: ScreenshotQuery = {}): Promise<Screenshot> {
    const response = await this.send("GET", "/api/v1/screenshot", {
      query: queryString({ serial: options.serial, area: options.area?.join(",") }),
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

  phoneAct(request: PhoneActRequest): Promise<PhoneActResponse> {
    return this.postJson<PhoneActResponse>("/api/v1/phone-act", request);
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

  waitForChange(request: WaitForChangeRequest = {}): Promise<WaitForChangeResponse> {
    return this.postJson<WaitForChangeResponse>("/api/v1/wait-for-change", request);
  }

  waitForIdle(request: WaitForIdleRequest = {}): Promise<WaitForIdleResponse> {
    return this.postJson<WaitForIdleResponse>("/api/v1/wait-for-idle", request);
  }

  askUser(request: AskUserRequest): Promise<AskUserResponse> {
    return this.postJson<AskUserResponse>("/api/v1/ask-user", request);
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

  listNotifications(options: ListNotificationsQuery = {}): Promise<ListNotificationsResponse> {
    return this.getJson<ListNotificationsResponse>("/api/v1/notifications", {
      serial: options.serial,
      package: options.package,
      limit: options.limit,
    });
  }

  waitForNotification(request: WaitForNotificationRequest = {}): Promise<WaitForNotificationResponse> {
    return this.postJson<WaitForNotificationResponse>("/api/v1/wait-for-notification", request);
  }

  listFiles(options: ListFilesQuery = {}): Promise<ListFilesResponse> {
    return this.getJson<ListFilesResponse>("/api/v1/files", {
      serial: options.serial,
      path: options.path,
    });
  }

  readFile(options: ReadFileQuery): Promise<ReadFileResponse> {
    return this.getJson<ReadFileResponse>("/api/v1/read-file", {
      serial: options.serial,
      path: options.path,
    });
  }

  copyFileToPc(request: CopyFileToPcRequest): Promise<CopyFileResponse> {
    return this.postJson<CopyFileResponse>("/api/v1/copy-file-to-pc", request);
  }

  copyFileToPhone(request: CopyFileToPhoneRequest): Promise<CopyFileResponse> {
    return this.postJson<CopyFileResponse>("/api/v1/copy-file-to-phone", request);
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
