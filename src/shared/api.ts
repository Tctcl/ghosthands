import type { AgentsEvent, AgentsState, CaptureResult } from "./agents.js";
import type { Device } from "./devices.js";
import type {
  Macro,
  MacroDeleteResult,
  MacroResult,
  MacroRunOutcome,
  MacroStep,
  MacroTarget,
  NormalizedPoint,
} from "./macros.js";
import type { ScreenEvent, ScreenInput } from "./screen.js";

/** Result of asking the main process for devices. adb problems come back as data, not as thrown errors. */
export type DeviceListResult =
  | { readonly ok: true; readonly devices: readonly Device[] }
  | { readonly ok: false; readonly error: string };

/** Whether Ghosthands can download platform-tools itself, and whether Google's terms were accepted. */
export interface AdbSetupInfo {
  readonly supported: boolean;
  readonly termsAccepted: boolean;
  readonly installed: boolean;
}

/** What happened when Ghosthands tried to download platform-tools. */
export type AdbDownloadResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/** An MCP client Ghosthands can detect and configure. */
export interface ClientInfo {
  readonly id: string;
  readonly name: string;
  readonly detected: boolean;
  readonly supported: boolean;
  readonly reason?: string;
}

/** What happened when Ghosthands edited one client's config. */
export interface ConfigureClientResult {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

/** What the preload script exposes to the renderer as `window.ghosthands`. */
export interface CreateMacroInput {
  readonly name: string;
  readonly steps: readonly MacroStep[];
}

export interface UpdateMacroInput {
  readonly id: string;
  readonly name?: string;
  readonly steps?: readonly MacroStep[];
}

export interface GhosthandsApi {
  listDevices(): Promise<DeviceListResult>;
  /** Checks whether the one-click adb download is available and whether Google's terms were accepted. */
  adbSetupInfo(): Promise<AdbSetupInfo>;
  /** Downloads Google's platform-tools into the app's data folder. acceptTerms records acceptance of Google's terms. */
  downloadAdb(acceptTerms: boolean): Promise<AdbDownloadResult>;
  /** Starts streaming a device's main screen. Progress and video arrive as screen events. */
  startScreen(serial: string): Promise<void>;
  stopScreen(serial: string): Promise<void>;
  sendInput(serial: string, input: ScreenInput): void;
  /** Subscribes to screen events of every device; returns the unsubscribe function. */
  onScreenEvent(listener: (event: ScreenEvent) => void): () => void;

  agentsState(): Promise<AgentsState>;
  /** The single MCP token. Only the app's own window gets it. */
  agentsToken(): Promise<string | undefined>;
  regenerateToken(): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  answerPermission(id: string, allow: boolean): void;
  sendCapture(result: CaptureResult): void;
  /** Copies text (the MCP URL or token) to the PC clipboard. */
  copyText(text: string): Promise<void>;
  /** Lists the MCP clients Ghosthands knows and whether each is installed. */
  listClients(): Promise<ClientInfo[]>;
  /** Adds Ghosthands to the chosen MCP clients' config files. */
  configureClients(ids: readonly string[]): Promise<ConfigureClientResult[]>;
  onAgentsEvent(listener: (event: AgentsEvent) => void): () => void;

  listMacros(): Promise<Macro[]>;
  createMacro(input: CreateMacroInput): Promise<MacroResult>;
  updateMacro(input: UpdateMacroInput): Promise<MacroResult>;
  deleteMacro(id: string): Promise<MacroDeleteResult>;
  runMacro(serial: string, macroId: string): Promise<MacroRunOutcome>;
  /** The UI element under a recorded point on the user's screen, for the recorder. */
  macroTargetAt(serial: string, point: NormalizedPoint): Promise<MacroTarget | undefined>;
}

export const IPC = {
  listDevices: "devices:list",
  adbSetup: "adb:setup",
  adbDownload: "adb:download",
  startScreen: "screen:start",
  stopScreen: "screen:stop",
  screenInput: "screen:input",
  screenEvent: "screen:event",
  agentsState: "agents:state",
  agentsToken: "agents:token",
  regenerateToken: "agents:regenerate",
  setPaused: "agents:pause",
  answerPermission: "agents:permission",
  captureResult: "agents:capture",
  copyText: "agents:copy",
  agentsEvent: "agents:event",
  clientsList: "clients:list",
  clientsConfigure: "clients:configure",
  macrosList: "macros:list",
  macrosCreate: "macros:create",
  macrosUpdate: "macros:update",
  macrosDelete: "macros:delete",
  macrosRun: "macros:run",
  macrosTargetAt: "macros:target-at",
} as const;
