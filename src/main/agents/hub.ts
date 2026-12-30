import {
  colorOfSlot,
  CURSOR_COLORS,
  DEFAULT_CURSOR_LOOK,
  slotOfColor,
  type CursorColor,
  type CursorFace,
  type CursorHat,
  type CursorLook,
} from "../../shared/cursors.js";
import type { GivenPhones } from "./given-phones.js";
import type { ListedElement } from "./listed.js";
import {
  AndroidDriver,
  type AndroidCursorEvent,
  type AndroidHooks,
  type AndroidScreen,
  type AndroidSession,
  type AndroidTree,
  type AndroidWayHooks,
} from "../drivers/android/driver.js";
import type { AndroidUiSnapshot } from "../drivers/android/deps.js";
import type { UiTreeElement } from "../drivers/android/nodes.js";
import { randomUUID } from "node:crypto";
import type {
  ActivityEntry,
  AgentListening,
  AgentPermission,
  AgentsEvent,
  AgentsState,
  CaptureResult,
  NamedTokenInfo,
  NamedTokenResult,
  PermissionAnswer,
  PermissionPrompt,
  RemoveAgentPermissionRequest,
  TokenStorage,
} from "../../shared/agents.js";
import type {
  AudioSetupPlan,
  AudioStateEvent,
  AudioStatus,
  PhoneAudioRoute,
  PhoneMicState,
  PhoneSpeakerState,
} from "../../shared/audio.js";
import type { DialogQuestion } from "../../shared/browsers.js";
import type { ControlMode, ControlState, DeviceControl } from "../../shared/control.js";
import { describeGameMoves, planGameMoves, type GameMove, type GamePlan } from "../../shared/game-play.js";
import type { GameControlKind, GameProfile } from "../../shared/games.js";
import {
  DEFAULT_CAMERA_SETTINGS,
  type AudioBufferSize,
  type CameraFacing,
  type AudioChannels,
  type AudioSampleRate,
  type CameraModeInfo,
  type CameraModeState,
  type CameraPhotoOutcome,
  type CameraProState,
  type CameraSettings,
} from "../../shared/camera.js";
import {
  proChangeSchema,
  type Lens,
  type Measured,
  type PhotoRequest,
  type ProChange,
  type ProSettings,
} from "../../shared/pro-camera.js";
import {
  agentLens,
  capabilityForFacing,
  friendlyToProChange,
  lensFacing,
  parseSize,
  type AgentLens,
  type FriendlyCameraSettings,
} from "../../shared/actions/camera.js";
import {
  displayName,
  isReady,
  type Device,
  type DoctorCheck,
  type DoctorFixOutcome,
  type DoctorTarget,
} from "../../shared/devices.js";
import { orientationLabel, type DeviceOrientation } from "../../shared/orientation.js";
import type {
  ConnectActionOutcome,
  ConnectAdbInfo,
  MdnsServicesResult,
  QrPairInput,
  QrPairResult,
  UsbDetectResult,
} from "../../shared/connect.js";
import type { WifiDevice } from "../../shared/wifi.js";
import type {
  SwitchActionResult,
  SwitchCapabilities,
  SwitchChooseFilesResult,
  SwitchChooseFolderResult,
  SwitchFileListResult,
  SwitchInputAction,
  SwitchNetworkInstallResult,
  SwitchProject,
  SwitchScreenshotResult,
  SwitchSdInstallResult,
  SwitchTransferResult,
  SwitchUpdateCheck,
} from "../../shared/switch.js";
import { SWITCH_HOMEBREW_FIX_ID } from "../../shared/switch.js";
import { inside, mapPoint, shotSize, type Point, type Size } from "../../shared/geometry.js";
import { LEVEL_LABELS, type AgentPolicy, type RiskyKind } from "../../shared/levels.js";
import type { DeviceHealth } from "../../shared/health.js";
import { listDevices, type AdbRunner } from "../adb.js";
import { DeviceHealthMonitor } from "../health.js";
import { parsePhysicalDisplays, type PhysicalDisplay } from "../../shared/displays.js";
import {
  MAIN_DISPLAY,
  AndroidKey,
  buildScreenInfos,
  physicalDisplayIdFor,
  screenDisplayKind,
  screenId,
  screenKey,
  type BroadcastInput,
  type BroadcastOutcome,
  type BroadcastTarget,
  type ScreenInfo,
  type ScreenInput,
} from "../../shared/screen.js";
import type { UnlockOutcome } from "../../shared/device-pins.js";
import type { PinReader } from "../device-pins.js";
import { roomEffectiveDisplay, type Room } from "../../shared/rooms.js";
import { quoteForDeviceShell } from "../devices/android-files.js";
import { fileBaseName } from "../../shared/files.js";
import { deviceSizeFrom } from "../device-size.js";
import {
  MACRO_KEY_CODES,
  MACRO_SCHEMA_VERSION,
  macroKeyFromCode,
  macroSchema,
  normalizedToPoint,
  type BulkMacroResult,
  type BulkMacroTarget,
  type Macro,
  type MacroBulkOutcome,
  type MacroDeviceChoice,
  type MacroDeviceSlot,
  type MacroDraft,
  type MacroKey,
  type MacroParams,
  type MacroRunResult,
  type MacroStep,
  type MacroTarget,
  type NormalizedPoint,
} from "../../shared/macros.js";
import {
  keyStepLabel,
  macroToHtml,
  macroToMarkdown,
  type ChooseFolderResult,
  type EmulatorCreateResult,
  type EmulatorInfo,
  type FastbootIdentifyResult,
  type FastbootRebootResult,
  type PullFolderResult,
  type RehearsalExportResult,
  type RehearsalRunResult,
  type RescueActionResult,
  type RescueProgress,
  type SdcardListResult,
  type SpeechInfo,
  type WifiConnectInput,
  type WifiPairInput,
} from "../../shared/rescue.js";
import { ControlManager } from "../control.js";
import { AndroidDoctor } from "../devices/android-doctor.js";
import { runMacroBulk } from "../macros/bulk.js";
import { OrientationManager } from "../orientation.js";
import type { ScreenStartOptions } from "../screens.js";
import type { ActiveScreen } from "../screens.js";
import {
  parseFocusedWindowSecure,
  parseForegroundApp,
  parseKeyguardShowing,
  parseKeyboardShown,
  parseOrientation,
  parseWakefulness as parseScreenWakefulness,
  type ScreenState,
} from "../screen-state.js";
import { targetAt } from "../macros/match.js";
import { MacroRunner, macroTreeIsUsersOwn, snapshotMacroTree, type MacroLibrary } from "../macros/runner.js";
import type { MacroRuns } from "../macros/runs.js";
import { macroMaker, withChangedBy } from "../macros/maker.js";
import type { MacroStore } from "../macros/store.js";
import { MacroStepError, type MacroActor, type MacroDevice, type MacroElement } from "../macros/device.js";
import { phoneActKey, runPhoneAct, type PhoneActDone, type PhoneActStepResult } from "../macros/phone-act.js";
import {
  asMacroStepError,
  createPhoneDevice,
  type PhoneMacroBridge,
  type PhoneMacroScreen,
} from "../macros/phone-device.js";
import type { AppNames } from "../../shared/app-names.js";
import type { PhoneActAction } from "../../shared/actions/schemas.js";
import { normalizedFromPoint, type MacroTrail, type TrailDevice } from "../macros/trail.js";
import { nodeName, nodeRole } from "../drivers/android/nodes.js";
import type { Recognition } from "../recognition/service.js";
import type { ScreenLine, Transcript } from "../../shared/recognition.js";
import { clipPeak, encodeClip, isSilent, louder, soundBytes } from "../media/sound.js";
import type { Crop } from "../../shared/adapters/readers.js";
import type { AdapterRule } from "../../shared/adapters/schema.js";
import type { AdapterMoveResult, AdapterReading, AdapterReplayResult, AdapterSummary, MapSummary, RunningRules } from "../../shared/adapters/state.js";
import { AdapterService, type AdapterHands, type AdapterMove, type TeachRequest } from "../adapters/service.js";
import type { AdapterStore } from "../adapters/store.js";
import type { Area } from "../../shared/adapters/schema.js";
import type { LookArea } from "../adapters/watcher.js";
import type { DriverHelper, DriverHelperHost } from "../helpers/driver-helper.js";
import type { HelperStore } from "../helpers/helper-store.js";
import type { HelperRoom } from "../helpers/locked-room.js";
import type { Helper } from "../helpers/written-helper.js";
import { formatScope, parseScope, scopeFromDriver, scopeLabel, scopeOf, type Scope } from "../../shared/scope.js";
import { helperSourceScope } from "../../shared/written-helpers.js";
import { briefText, pageTitle, searchPages, type KnowledgeEntry, type KnowledgePage, type KnowledgeScope, type KnowledgeType, type NewEntry } from "../../shared/knowledge.js";
import type { KnowledgeStore } from "../knowledge/store.js";
import { CHESS_MOVE, HelperManager, type HelperFiles } from "../helpers/manager.js";
import {
  MapRecorder,
  findTarget,
  frontPackage,
  placesFor,
  printOf,
  recognise,
  route,
  toDevicePoint,
  type MapStore,
  type MapWay,
} from "../adapters/maps.js";
import {
  HANDS_BACK_REASON,
  MAX_REPLAY_STEPS,
  WaysRecorder,
  checkedStateOf,
  doneHolds,
  enterIsRisky,
  findWayTarget,
  focusedEditField,
  type FocusedField,
  goalKey,
  holdsDraft,
  hasLineBreak,
  isRiskyNode,
  screenSignature,
  type DoneWhen,
  type Way,
  type WayField,
  type WayStep,
  type WayTarget,
  type WaysStore,
} from "../adapters/ways.js";
import type { Recording, RecordingState } from "../../shared/flows/recording.js";
import { tapText, WayRecording } from "../flows/way-recording.js";
import type { ScreenRead, ScreenReader, SettleOptions } from "../reader/screen-reader.js";
import { deviceSizeOf, extractDumpXml, parseUiDump, silentWebPage, type UiNode } from "../ui-tree.js";
import { uriSchema, type SettingsPage } from "../validate.js";
import {
  buildLogcatArgs,
  describeSelector,
  hasSelector,
  parseInstallOutput,
  parseLogcatLines,
  parsePidofOutput,
  parsePmClearOutput,
  pathBasename,
  validateApkPath,
  type ElementSelector,
  type FoundElement,
} from "../qa.js";
import type { UsageHubEvent } from "../usage/hub-event.js";
import { PermissionStore } from "./permission-store.js";
import { AgentControlStore, agentControlCandidates, agentControlTarget } from "./agent-controls.js";
import type { ReadOnlyPhones } from "./read-only.js";
import { linePath, type AgentKey, type ScrollAmount, type ScrollDirection } from "./gestures.js";
import { connectedAgents, nextSlot, slugNickname, uniqueNickname, type AgentSession } from "./identity.js";
import { AgentLevels } from "./levels.js";
import { riskyFocus, riskyTapAt, type RiskyTap } from "./risky.js";
import { PermissionBroker, type Answer, type Capability, type CheckResult, type PermissionRequest } from "./permissions.js";
import { waitForScreen } from "./screen-wait.js";
import { waitForPage } from "./page-wait.js";
import { SIGNATURE_LENGTH } from "../../shared/screen-signature.js";
import {
  QuestionBoard,
  QuestionError,
  type AskQuestionRequest,
  type QuestionAgent,
} from "./questions.js";
import type { AskUserResult, QuestionReply } from "../../shared/questions.js";
import type { EvidenceStore } from "./evidence.js";
import type { PhoneNotification } from "../../shared/notifications.js";
import {
  PhoneNotificationError,
  readPhoneNotificationSnapshots,
  readPhoneNotifications,
  waitForPhoneNotification,
} from "./phone-notifications.js";
import {
  DEFAULT_PHONE_DOWNLOAD_PATH,
  DEFAULT_PHONE_PATH,
  PhoneFiles,
  assertPlainPcFileName,
  type CopyFileResult,
  type CopyFileToPhoneRequest,
  type ListFilesResult,
  type ReadFileResult,
} from "./phone-files.js";

/** File tools that leave the phone unchanged. */
const READ_ONLY_FILE_TOOLS: ReadonlySet<string> = new Set(["list_files", "read_file", "copy_file_to_pc"]);

/** Below this, a recording is silent. */
const SILENT_PEAK = 0.005;
/** How much of a copy has to arrive before it counts as refused by the app. */
const COPY_TRY_SECONDS = 0.8;
/** Icons are often taken for a letter. Those are far less certain than real text. */
const MIN_LINE_CERTAINTY = 0.5;
/** About a full phone screen, and within what the window may send back. */
const MAX_READ_PIXELS = 2_500_000;

export interface KnowledgeAnswer {
  readonly guide?: string | undefined;
  readonly package?: string;
  readonly scope?: string;
  readonly pages: readonly KnowledgePage[];
  readonly found?: readonly { readonly page: string; readonly entry: KnowledgeEntry }[];
}

export interface SaveKnowledgeRequest {
  readonly type: KnowledgeType;
  readonly text: string;
  readonly about: KnowledgeScope;
  readonly name?: string | undefined;
  readonly package?: string | undefined;
  readonly scope?: string | undefined;
  readonly browser?: string | undefined;
  readonly app?: string | undefined;
  readonly source?: string | undefined;
  readonly replaces?: string | undefined;
}

export interface ListenOptions {
  readonly source?: "mic" | "output";
  readonly seconds?: number;
}

export interface SoundClip {
  readonly device: Device;
  readonly source: "mic" | "output";
  readonly wav: Uint8Array;
  readonly seconds: number;
  readonly peak: number;
}

/** An error whose message is meant for the agent. */
export class AgentError extends Error {
  override name = "AgentError";
}

/** Android opens these on the main screen only, so saying they opened in a room would be wrong. */
function assertMainScreen(display: string, what: string): void {
  if (display === MAIN_DISPLAY) return;
  throw new AgentError(`${what} can only open on the main screen. Leave out display and room, or open the app in the room with launch_app.`);
}

/** An address from phone_act's open, with a lowercase scheme. Undefined when it is an app name or package. */
function phoneOpenAddress(what: string): string | undefined {
  const text = what.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    return text.replace(/^([A-Za-z][A-Za-z0-9+.-]*):/, (_whole, scheme: string) => `${scheme.toLowerCase()}:`);
  }
  if (/^www\./i.test(text)) return `https://${text}`;
  return undefined;
}

function phoneActOpenTarget(action: Extract<PhoneActAction, { do: "open" }>): string | undefined {
  return action.what ?? action.app ?? action.address;
}

/** Why a phone_act step can't be recorded as part of a remembered way, or undefined when it can. */
function phoneActWayProblem(action: PhoneActAction): string | undefined {
  switch (action.do) {
    case "click":
      if (action.how === "long") return "It long-pressed an element, which a remembered way can't replay.";
      if (action.how === "double") return "It double-tapped an element, which a remembered way can't replay.";
      return undefined;
    case "fill":
      return "It filled a text field, which a remembered way can't replay.";
    case "type":
      return undefined;
    case "scroll":
      return "It scrolled the screen, which a remembered way can't replay.";
    case "press": {
      const key = phoneActKey(action.key);
      return key === "back" || key === "enter" ? undefined : "It pressed a key that a remembered way can't replay.";
    }
    case "open": {
      const value = phoneActOpenTarget(action);
      return value !== undefined && phoneOpenAddress(value) !== undefined
        ? "It opened a link, which a remembered way can't replay."
        : undefined;
    }
    case "wait_for":
      return "It waited for text, which a remembered way can't replay.";
  }
}

function phoneActElementWords(element: MacroElement | undefined): string {
  if (element === undefined) return "the screen";
  const role = element.role.trim();
  const name = element.name.trim();
  if (name !== "") return role === "" ? JSON.stringify(name) : `the ${role} ${JSON.stringify(name)}`;
  return role === "" ? "the screen" : `the ${role}`;
}

function phoneActStepWords(
  action: PhoneActAction,
  outcome: PhoneActStepResult["outcome"],
  done: PhoneActDone | undefined,
): string {
  const characters = (text: string): number => [...text].length;
  switch (action.do) {
    case "click":
      if (outcome !== "done") return "tapping failed";
      return `tapped ${phoneActElementWords(done?.element)}`;
    case "fill": {
      const count = characters(action.text);
      if (outcome !== "done") return `typing failed after ${count} characters`;
      return `typed ${count} characters in ${phoneActElementWords(done?.element)}`;
    }
    case "type": {
      const count = characters(action.text);
      return outcome === "done" ? `typed ${count} characters` : `typing failed after ${count} characters`;
    }
    case "press": {
      const key = phoneActKey(action.key);
      return outcome === "done" ? `pressed ${key}` : `pressing ${key} failed`;
    }
    case "scroll":
      return outcome === "done" ? `scrolled ${action.direction} a page` : "scrolling failed";
    case "open": {
      const value = phoneActOpenTarget(action) ?? "an app";
      return outcome === "done" ? `opened ${value}` : "opening failed";
    }
    case "wait_for":
      return outcome === "done" ? "waited for text" : "waiting for text failed";
  }
}

/** Joins what was done, naming buttons tapped one after another only by their names. */
function joinStepWords(phrases: readonly string[]): string {
  const tapped = "tapped the button ";
  return phrases
    .map((phrase, index) => (phrase.startsWith(tapped) && phrases[index - 1]?.startsWith(tapped) === true ? phrase.slice(tapped.length) : phrase))
    .join(", ");
}

/** One useful element of the latest ui_tree, with its centre in screenshot coordinates. */
export type { UiTreeElement };

/** The parts of ScreenManager the hub uses. */
export interface ScreenControl {
  isRunning(serial: string, display?: string): boolean;
  /** False when no window draws this screen, even if its stream runs. */
  isShown?(serial: string, display: string): boolean;
  size(serial: string, display?: string): Size | undefined;
  /** Android's own number for a display, 0 for the phone's screen. */
  androidDisplayId?(serial: string, display: string): number | undefined;
  waitRunning(serial: string, timeoutMs: number, display?: string): Promise<void>;
  input(serial: string, input: ScreenInput, display?: string): void;
  startApp(serial: string, name: string, display?: string): void;
  /** Asks scrcpy for a lower max_size and max_fps while the screen is shown as a grid tile. */
  setQuality?(serial: string, display: string, quality: "full" | "grid"): void;
  /** Turns a sleeping device's screen on before an agent acts on it. */
  wake?(serial: string, display?: string): void;
  /** Puts text on the device clipboard and pastes it where the cursor is. */
  pasteText(serial: string, text: string, display?: string): void;
  /** Reads the phone's own clipboard through scrcpy, for an agent or script with clipboard permission. */
  getClipboard?(serial: string, display?: string): Promise<string>;
  /** Sets the phone's own clipboard through scrcpy, without touching the PC clipboard. */
  setClipboard?(serial: string, text: string, display?: string): void;
  /** Starts a session in main. Optional: rooms and fallback use it when ScreenManager is available. */
  start?(serial: string, display?: string, options?: ScreenStartOptions): void;
  /** Stops one display's session without stopping the device's other screens. */
  stop?(serial: string, display?: string): void;
  /** True when the screen was started to keep the phone's own panel off. */
  isKeepingScreenOff?(serial: string, display?: string): boolean;
  /** Every wanted or open screen session, for list_displays. */
  active?(serial?: string): readonly ActiveScreen[];
}

/** The camera and audio mode as the hub drives it for agents and scripts. */
export interface CameraControl {
  /** One phone's session. Without a serial, any running one. */
  state(serial?: string): CameraModeState;
  /** Whether this camera is sending video, also when front and back run at once. */
  isLive?(serial: string, facing: CameraFacing): boolean;
  /** One picture from a camera that is running. */
  picture?(serial: string, facing: CameraFacing): Promise<{ readonly jpeg: Uint8Array; readonly width: number; readonly height: number }>;
  /** Passes on raw sound (48 kHz, 16-bit, stereo) from running sessions until the returned function is called. */
  onSound?(listener: (serial: string, pcm: Uint8Array) => void): () => void;
  info?(): Promise<CameraModeInfo>;
  /** With toPc false, nothing goes to the PC's virtual camera and microphone. */
  start(settings: CameraSettings, startedBy?: string, options?: { readonly toPc?: boolean }): Promise<void>;
  stop(serial?: string): void;
  lenses?(serial: string): Promise<readonly Lens[]>;
  retainLenses?(serials: readonly string[]): void;
  change?(serial: string, change: ProChange): Promise<ProSettings>;
  photo?(serial: string, request: PhotoRequest, previewMaxSide?: number): Promise<CameraPhotoOutcome>;
  recordStart?(serial: string): Promise<{ readonly folder?: string | undefined }>;
  recordStop?(serial: string): Promise<{ readonly files: readonly string[] }>;
}

export interface CameraStartOptions extends FriendlyCameraSettings {
  readonly camera?: "front" | "back" | undefined;
  readonly audioOnly?: boolean | undefined;
  readonly audioSource?: "mic" | "output" | "none" | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly audioSampleRate?: AudioSampleRate | undefined;
  readonly audioChannels?: AudioChannels | undefined;
  readonly audioBufferMs?: AudioBufferSize | undefined;
}

/** Fingers of game controls, apart from the user's own (0 to 9). */
const GAME_POINTER_BASE = 20;

/** One app's game controls as agents see them, without key bindings and positions. */
export interface GameProfileSummary {
  readonly name: string;
  readonly package: string;
  readonly orientation?: string;
  readonly controls: readonly { readonly id: string; readonly label: string; readonly kind: GameControlKind }[];
}

export interface PhoneActResult {
  readonly device: Device;
  readonly steps: readonly PhoneActStepResult[];
  readonly notRun: number;
  readonly ui_tree: string;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly UiTreeElement[];
}

export interface CameraStatusResult {
  readonly state: CameraModeState;
  readonly info?: CameraModeInfo | undefined;
  readonly lenses?: readonly Lens[] | undefined;
}

const NEW_MEASUREMENT_LIMIT_MS = 1_000;
const NEW_MEASUREMENT_STEP_MS = 50;

export interface CameraLensesAnswer {
  readonly device: Device;
  readonly lenses: readonly AgentLens[];
}

export interface CameraChangeAnswer {
  readonly device: Device;
  readonly settings: ProSettings;
  readonly lenses: readonly Lens[];
  readonly measured?: Measured | undefined;
}

export interface CameraPhotoAnswer extends CameraPhotoOutcome {
  readonly device: Device;
  readonly lenses: readonly Lens[];
}

export interface CameraRecordAnswer {
  readonly device: Device;
  readonly action: "start" | "stop";
  readonly folder?: string | undefined;
  readonly files?: readonly string[] | undefined;
}

/** Phone mic, Phone speaker and route detection as the hub drives them for agents and scripts. */
export interface PhoneAudioControl {
  plan(): Promise<AudioSetupPlan>;
  route(serial: string): Promise<PhoneAudioRoute>;
  state(): AudioStateEvent;
  startPhoneMic(serial: string, startedBy?: string): Promise<PhoneMicState>;
  stopPhoneMic(): Promise<PhoneMicState>;
  startPhoneSpeaker(serial: string, startedBy?: string): Promise<PhoneSpeakerState>;
  stopPhoneSpeaker(): Promise<PhoneSpeakerState>;
}

export type AudioStatusResult = AudioStatus & { readonly device: Device };

export const DEFAULT_ROOM_WIDTH = 1080;
export const DEFAULT_ROOM_HEIGHT = 1920;
export const DEFAULT_ROOM_DPI = 320;
/** Android 10 (API 29) is the first version where scrcpy can inject input into a virtual display. */
export const MIN_VIRTUAL_DISPLAY_API = 29;
const PACKAGE_NAME = /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/;

export interface OpenRoomOptions {
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly keepScreenOff?: boolean;
}

export interface StartVirtualDisplayOptions {
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly app?: string;
  readonly keepScreenOff?: boolean;
}

export interface DisplaysData {
  readonly device: Device;
  readonly displays: readonly PhysicalDisplay[];
  readonly screens: readonly ScreenInfo[];
}

export interface HubDeps {
  readonly screens: ScreenControl;
  readonly runAdb: AdbRunner;
  /** Reads the elements on screen in milliseconds. Without it, uiautomator is used. */
  readonly reader?: Pick<ScreenReader, "read" | "stop"> & Partial<Pick<ScreenReader, "running">> | undefined;
  readonly port: number;
  /** How the single MCP token is stored at rest. */
  readonly tokenStored?: () => TokenStorage;
  /** Sends an event to the window. */
  readonly send: (event: AgentsEvent) => void;
  /** Appends one line to the action log file. */
  readonly appendLog: (line: string) => void;
  readonly screenshotMaxSide: number;
  readonly screenStartTimeoutMs?: number;
  readonly captureTimeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => Date;
  /** Saved macros, stored as one JSON file per macro. */
  readonly macros?: MacroStore;
  /** The game controls the user placed for each app. */
  readonly games?: { list(): GameProfile[]; get(packageName: string): GameProfile | undefined } | undefined;
  /** App adapters, one JSON file per app. */
  readonly adapters?: AdapterStore | undefined;
  /** Maps of normal apps, drawn while agents work. */
  readonly maps?: MapStore | undefined;
  /** Remembered ways that reach a goal, learned once and replayed. */
  readonly ways?: WaysStore | undefined;
  /** What built-in helpers remember, such as how an app draws its chess pieces. */
  readonly helperFiles?: HelperFiles | undefined;
  /** Helpers agents wrote, and the locked-down place they run in. */
  readonly writtenHelpers?: { readonly store: HelperStore; readonly room: HelperRoom } | undefined;
  /** Notes, research and lessons about apps, websites, programs and phones. */
  readonly knowledge?: KnowledgeStore | undefined;
  /** The website of a browser an agent has open, with the same permission checks as looking. */
  readonly browserScope?: ((agent: AgentSession, id: string) => Promise<string | undefined>) | undefined;
  /** The program of a desktop app an agent is using, with the same permission checks as looking. */
  readonly desktopScope?: ((agent: AgentSession, id: string) => Promise<string | undefined>) | undefined;
  /** Reads text from the picture and writes down speech, on this PC. */
  readonly recognition?: Pick<Recognition, "lines" | "line" | "prepareSpeech" | "transcribe"> | undefined;
  /** Persistent "always allow" grants, stored in the app data folder. */
  readonly permissionStore?: PermissionStore;
  /** Per-agent pause and phone controls kept across reconnects and restarts. */
  readonly agentControls?: AgentControlStore;
  /** How much the agents of each token may do without a question. */
  readonly levels?: AgentLevels;
  /** Phones the user gave to one agent. */
  readonly givenPhones?: GivenPhones;
  /** Phones the user locked, so agents and scripts can look but not touch. */
  readonly readOnly?: Pick<ReadOnlyPhones, "has" | "set" | "serials"> | undefined;
  /** Ends the agent's transport when the user disconnects it from the window. */
  readonly endSession?: (session: AgentSession) => void;
  /** Named script tokens shown in Settings, Agents and permissions. */
  readonly namedTokens?: () => readonly NamedTokenInfo[];
  /** Checks an APK on the PC before adb installs it. */
  readonly apkStat?: (path: string) => { readonly isFile: boolean; readonly size: number } | undefined;
  /** Speaks a voice step on the PC, when speech is available. */
  readonly speak?: (text: string) => Promise<void>;
  /** Camera and audio mode, for camera_status, start_camera and stop_camera. */
  readonly camera?: CameraControl | undefined;
  /** Phone mic, Phone speaker and Bluetooth audio route. */
  readonly phoneAudio?: PhoneAudioControl | undefined;
  /** Per-device control state. Defaults to a fresh manager using now. */
  readonly control?: ControlManager;
  /** Admin operations behind the token actions. */
  readonly admin?: AdminControl | undefined;
  /** Rescue operations behind the rescue actions. */
  readonly rescue?: RescueControl | undefined;
  /** Nintendo Switch operations behind the switch actions. */
  readonly console?: SwitchControl | undefined;
  /** How long a needs-user action waits for a click before returning needs_user. */
  readonly userClickWaitMs?: number;
  /** Saved lock screen PINs, read only by the main-process unlock flow. */
  readonly pins?: PinReader | undefined;
  /** In-memory screenshots for the timeline viewer, when the setting is on. */
  readonly evidence?: EvidenceStore | undefined;
  /** Takes the recording of a repeated way. Gives nothing back while the user has recording switched off. */
  readonly recordRuns?: (() => ((recording: Recording) => void) | undefined) | undefined;
  /** The user's Downloads folder; agents can only use the Ghosthands folder inside it. */
  readonly downloadsDir?: string | undefined;
  /** How often a running file copy checks that the phone is still connected. */
  readonly phoneFilePollMs?: number | undefined;
  /** Usage sharing: an action finished, a permission was answered, pause changed, or an agent connected. */
  readonly usage?: ((event: UsageHubEvent) => void) | undefined;
  /** App names by package, so a phone can open an app by its visible name. */
  readonly appNames?: { names(): AppNames; want(packages: readonly string[], serials: readonly string[]): Promise<void> } | undefined;
  /** Called when the global pause changes, so running macros can stop. */
  readonly onPausedChanged?: ((paused: boolean) => void) | undefined;
}

/** Token and permission administration behind the admin actions. */
export interface AdminControl {
  token(): string;
  regenerateToken(): void;
  listNamedTokens(): readonly NamedTokenInfo[];
  createNamedToken(name: string): NamedTokenResult;
  revokeNamedToken(id: string): void;
}

/** PC-side rescue operations behind the rescue actions. */
export interface RescueControl {
  fastbootIdentify(serial?: string): Promise<FastbootIdentifyResult>;
  fastbootReboot(serial: string): Promise<FastbootRebootResult>;
  emulatorInfo(product?: string): EmulatorInfo;
  emulatorCreate(product?: string): Promise<EmulatorCreateResult>;
  listFolders(serial: string): Promise<SdcardListResult>;
  chooseFolder(): Promise<ChooseFolderResult>;
  pullFolder(serial: string, folder: string): Promise<PullFolderResult>;
  speechInfo(): SpeechInfo;
  speak(text: string): Promise<RescueActionResult>;
  wifiPair(input: WifiPairInput): Promise<RescueActionResult>;
  wifiConnect(input: WifiConnectInput): Promise<RescueActionResult>;
  progress(): RescueProgress;
  recordRehearsal(result: MacroRunResult): void;
  connectAdbInfo?(): Promise<ConnectAdbInfo>;
  detectUsbDevices?(): Promise<UsbDetectResult>;
  listMdnsServices?(): Promise<MdnsServicesResult>;
  pairWithQr?(input: QrPairInput): Promise<QrPairResult>;
  switchWiredToWifi?(serial: string): Promise<ConnectActionOutcome>;
  connectManual?(address: string): Promise<ConnectActionOutcome>;
  listWifiDevices?(): WifiDevice[];
  setWifiDeviceEnabled?(address: string, enabled: boolean): WifiDevice[];
  forgetWifiDevice?(address: string): WifiDevice[];
}

/** Nintendo Switch operations behind the switch actions (PC side and console side). */
export interface SwitchControl {
  probe(host: string): Promise<SwitchCapabilities>;
  screenshot(host: string): Promise<SwitchScreenshotResult>;
  input(host: string, action: SwitchInputAction): Promise<SwitchActionResult>;
  releaseCheck(host?: string): Promise<SwitchUpdateCheck>;
  chooseFolder(): Promise<SwitchChooseFolderResult>;
  installSd(project: SwitchProject): Promise<SwitchSdInstallResult>;
  listFiles(host: string, remotePath: string): Promise<SwitchFileListResult>;
  copyFromSwitch(host: string, remotePath: string, localRelative: string): Promise<SwitchTransferResult>;
  copyToSwitch(host: string, localRelative: string, remotePath: string): Promise<SwitchTransferResult>;
  backupSaves(host: string, remoteFolder?: string, localFolder?: string): Promise<SwitchTransferResult>;
  restoreSaves(host: string, localFolder?: string, remoteFolder?: string): Promise<SwitchTransferResult>;
  installHomebrew(host: string, localRelative: string): Promise<SwitchTransferResult>;
  pullAlbum(host: string, localFolder?: string): Promise<SwitchTransferResult>;
  chooseInstallFiles(): Promise<SwitchChooseFilesResult>;
  networkInstall(host: string, localPaths?: readonly string[]): Promise<SwitchNetworkInstallResult>;
  doctorChecks(host: string): Promise<readonly DoctorCheck[]>;
  doctorRunCheck(host: string, checkId: string): Promise<DoctorCheck>;
  doctorFix(host: string, fixId: string): Promise<DoctorFixOutcome>;
  openHomebrewMenu(host: string): Promise<SwitchActionResult>;
}

export interface LogcatOptions {
  readonly lines: number;
  readonly tag?: string;
  readonly package?: string;
}

export interface ElementSearchResult {
  readonly device: Device;
  readonly size: Size;
  readonly found: boolean;
  readonly elements: readonly FoundElement[];
}

export interface AchieveRequest {
  readonly goal: string;
  readonly package?: string | undefined;
  readonly doneWhen: DoneWhen;
  readonly values?: Readonly<Record<string, string>> | undefined;
}

export interface AchieveResult {
  readonly device: Device;
  readonly state: "done" | "do_it" | "stuck";
  readonly steps: number;
  readonly learned: boolean;
  readonly reason?: string;
  readonly text: string;
}

const PAUSED_ALL_MESSAGE = "The user paused all agents in Ghosthands. Wait until they resume.";
const PAUSED_AGENT_MESSAGE = "The user paused you in Ghosthands. Wait until they resume.";
/**
 * Stands for a phone's serial where permissions are kept: "browser", or "browser:" and the website. A saved session
 * has its own, such as "browser@work:shop.example", so a yes for an empty browser never counts where someone is signed in.
 */
const DESKTOP_SERIAL = "desktop";
const browserSerial = (site: string | undefined, session: string | undefined): string =>
  `browser${session === undefined ? "" : `@${session}`}${site === undefined ? "" : `:${site}`}`;
function browserOfSerial(serial: string): { readonly site: string; readonly session?: string } | undefined {
  const parts = /^browser(?:@([a-z0-9-]+))?(?::(.*))?$/.exec(serial);
  if (parts === null) return undefined;
  return { site: parts[2] ?? "", ...(parts[1] === undefined ? {} : { session: parts[1] }) };
}
const SESSION_ENDED_MESSAGE = "This agent was disconnected in Ghosthands. Connect again to continue.";

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WAKE_CACHE_MS = 2_000;

/** Reads mWakefulness from `adb shell dumpsys power` output. */
export function parseWakefulness(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*mWakefulness\s*=\s*([A-Za-z]+)\s*$/.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/** True when `dumpsys power` reports a state other than Awake. */
export function isAsleepFromPowerDump(output: string): boolean {
  const wakefulness = parseWakefulness(output);
  return wakefulness !== undefined && wakefulness !== "Awake";
}

const SETTLE_MS = 400;
/** How long an empty screen is looked at again after an action. */
const EMPTY_MS = 2_500;
/** A remembered tree older than this may be from before the user changed the screen. */
const TREE_FRESH_MS = 2_000;
const WAIT_FOR_ELEMENT_POLL_MS = 100;
/** Screen waits ask adb about the device this often; a closed screen is noticed at every poll. */
/** How long the window gets to draw a screen that an agent needs. */
const SHOWN_WAIT_MS = 5000;
const SHOWN_CHECK_MS = 50;
/** How often go_to looks again at a screen it doesn't know before it gives up. */
const WALK_LOOKS = 6;
const WAIT_DEVICE_CHECK_MS = 2_000;

/** By session, because several sessions of one named agent share the nickname. */
function elementKey(sessionId: string, serial: string, display: string = MAIN_DISPLAY): string {
  return `${sessionId}\u0000${serial}\u0000${display}`;
}

function capabilityLabel(capability: Capability): string {
  switch (capability) {
    case "view":
      return "the screen";
    case "control":
      return "the screen";
    case "front_camera":
      return "the front camera";
    case "back_camera":
      return "the back camera";
    case "mic":
      return "the microphone";
    case "device_audio":
      return "the device audio";
    case "clipboard":
      return "the clipboard";
    case "notifications":
      return "the notifications";
    case "files":
      return "the phone's files";
    case "rescue":
      return "rescue tools";
    case "admin":
      return "the admin tools";
  }
}

function pointText(x: unknown, y: unknown): string {
  return `(${String(x)}, ${String(y)})`;
}

function percentText(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Plain-words summary of a broadcast input action. Typed text is never included. */
function broadcastSummary(input: BroadcastInput): string {
  switch (input.kind) {
    case "tap":
      return `broadcast tap at ${percentText(input.point.x)}, ${percentText(input.point.y)}`;
    case "swipe":
      return `broadcast swipe from ${percentText(input.from.x)}, ${percentText(input.from.y)} to ${percentText(input.to.x)}, ${percentText(input.to.y)}`;
    case "scroll":
      return `broadcast scroll at ${percentText(input.point.x)}, ${percentText(input.point.y)}`;
    case "key":
      return `broadcast key ${input.keycode}`;
    case "text":
    case "hidText": {
      const length = [...input.text].length;
      return `broadcast typed ${length} character${length === 1 ? "" : "s"}`;
    }
    case "hidKey":
      return `broadcast key ${keyStepLabel(input.key, input.modifiers)}`;
  }
}

/** Plain-words summary for an ask_user result. Secret answers are never recorded. */
function askUserSummary(result: AskUserResult, secret: boolean): string {
  switch (result.status) {
    case "pending":
      return "waiting for an answer";
    case "declined":
      return "declined";
    case "answered":
      return secret ? "answered (hidden)" : "answered";
  }
}

/** Plain-words summary of a tool call for the activity list and log. Typed text is never included. */
/**
 * Named actions in plain words, such as "played Nf3" or 'used "press" 7 times in com.example.app'. Only the
 * names: a parameter can be text to type, and that never goes into the list or the log. Chess moves are safe.
 */
export function describeMoves(moves: readonly { readonly do: string }[], packageName?: string): string {
  if (moves.length > 0 && moves.every((move) => CHESS_MOVE.test(move.do))) {
    return `played ${moves.map((move) => move.do.replace(/^play /, "").replace(/ anyway$/, "")).join(", ")}`;
  }
  const times = new Map<string, number>();
  for (const move of moves) {
    const name = move.do.trim().split(/[\s(]/)[0] ?? "";
    times.set(name, (times.get(name) ?? 0) + 1);
  }
  const used = [...times].map(([name, count]) => (count === 1 ? `"${name}"` : `"${name}" ${count} times`)).join(", ");
  return `used ${used}${packageName === undefined ? "" : ` in ${packageName}`}`;
}

export function summarize(tool: string, args: Readonly<Record<string, unknown>>): string {
  switch (tool) {
    case "screenshot":
      return "took a screenshot";
    case "screen_state":
      return "read the screen state";
    case "ui_tree":
      return "read the screen's elements";
    case "find_element":
      return "searched for an element";
    case "wait_for_element":
      return "waited for an element";
    case "wait_for_change":
      return "waited for the screen to change";
    case "wait_for_idle":
      return "waited for the screen to be still";
    case "ask_user":
      return "asked the user a question";
    case "list_packages":
      return "listed installed apps";
    case "tap":
      return `tapped at ${pointText(args["x"], args["y"])}`;
    case "tap_element":
      return typeof args["index"] === "number" ? `tapped element ${String(args["index"])}` : "tapped an element";
    case "phone_act":
      return `did ${String(args["actions"] ?? 0)} actions in one call`;
    case "install_apk":
      return `installed ${String(args["apk"] ?? "an APK")}`;
    case "clear_app_data":
      return `cleared the data of ${String(args["package"])}`;
    case "logcat":
      return `read the last ${String(args["lines"])} log lines`;
    case "get_clipboard":
      return "read the phone's clipboard";
    case "set_clipboard":
      return "changed the phone's clipboard";
    case "list_notifications":
      return "read the phone's notifications";
    case "wait_for_notification":
      return "waited for a notification";
    case "list_files":
      return `listed files in ${String(args["path"] ?? DEFAULT_PHONE_PATH)}`;
    case "read_file":
      return `read ${fileBaseName(String(args["path"] ?? "a file"))} from the phone`;
    case "copy_file_to_pc":
      return `copied ${fileBaseName(String(args["path"] ?? "a file"))} from the phone to the PC`;
    case "copy_file_to_phone": {
      const name =
        typeof args["file"] === "string"
          ? args["file"]
          : typeof args["name"] === "string"
            ? args["name"]
            : "a file";
      const target = typeof args["path"] === "string" ? ` in ${args["path"]}` : "";
      return `copied ${name} to the phone${target}`;
    }
    case "long_press":
      return `long-pressed at ${pointText(args["x"], args["y"])}`;
    case "swipe":
      return `swiped from ${pointText(args["x1"], args["y1"])} to ${pointText(args["x2"], args["y2"])}`;
    case "scroll": {
      const amount = args["amount"] === "page" ? "a page" : "a little";
      return `scrolled ${String(args["direction"])} ${amount}`;
    }
    case "type_text": {
      const text = args["text"];
      const length = typeof text === "string" ? [...text].length : 0;
      return `typed ${length} character${length === 1 ? "" : "s"}`;
    }
    case "clear_text":
      return "cleared the focused field";
    case "key":
      return `pressed ${String(args["key"])}`;
    case "launch_app":
      return `opened ${String(args["package"])}`;
    case "open_uri":
      return `opened ${String(args["uri"])}`;
    case "open_settings":
      return `opened settings page ${String(args["page"])}`;
    case "run_macro":
      return `ran macro ${String(args["macro"])}`;
    case "open_room":
      return args["fallback"] === true
        ? `opened ${String(args["app"])} on the main screen (virtual display fallback)`
        : `opened ${String(args["app"])} in a room`;
    case "close_room":
      return `closed room ${String(args["room"])}`;
    case "camera_status":
      return "checked camera mode";
    case "start_camera": {
      if (args["audio_only"] === true) {
        return args["audio_source"] === "output"
          ? "started audio-only mode with phone audio"
          : "started audio-only mode with the microphone";
      }
      return `started the ${String(args["camera"] ?? "back")} camera`;
    }
    case "stop_camera":
      return "stopped camera mode";
    case "camera_picture":
      return "took a camera picture";
    case "camera_lenses":
      return "listed camera lenses";
    case "set_camera":
      return "changed camera settings";
    case "take_photo":
      return `took ${String(args["count"] ?? 1)} camera photo${args["count"] === 1 ? "" : "s"}`;
    case "record_camera":
      return args["action"] === "stop" ? "stopped recording the camera" : "started recording the camera";
    case "listen":
      return `listened to ${args["source"] === "output" ? "the phone's sound" : "the microphone"} for ${String(args["seconds"])} seconds`;
    case "transcribe":
      return `listened to ${args["source"] === "output" ? "the phone's sound" : "the microphone"} for ${String(args["seconds"])} seconds and wrote down the words`;
    case "read_text":
      return args["part"] === true ? "read the text in a part of the screen" : "read the text on the screen";
    case "go_to":
      return `walked to ${String(args["destination"])}`;
    case "achieve":
      return "tried to reach the goal";
    case "teach_adapter":
      return `taught the adapter for ${String(args["package"])}: ${String(args["set"])}`;
    case "read_state":
      return "read the app's state";
    case "read_knowledge":
      return args["search"] === true ? "searched what is known" : "read what is known about the app";
    case "save_helper":
      return `wrote a helper for ${String(args["package"])}`;
    case "save_knowledge":
      return `saved a ${String(args["type"])} about ${String(args["about"])}`;
    case "wait_state":
      return `waited for ${String(args["condition"])}`;
    case "do_actions":
      return String(args["moves"]);
    case "set_rules":
      return args["on"] === true ? "turned rules on" : "turned rules off";
    case "rules_replay":
      return "replayed rules on recent history";
    case "play_game":
      return `used game controls: ${String(args["moves"])}`;
    case "audio_setup_plan":
      return "checked the audio setup";
    case "audio_status":
      return "read phone audio status";
    case "audio_route":
      return "read the phone audio route";
    case "start_phone_mic":
      return "started Phone mic";
    case "stop_phone_mic":
      return "stopped Phone mic";
    case "start_phone_speaker":
      return "started Phone speaker";
    case "stop_phone_speaker":
      return "stopped Phone speaker";
    case "start_screen":
      return "opened a screen";
    case "stop_screen":
      return "closed a screen";
    case "set_screen_quality":
      return "changed the screen quality";
    case "list_displays":
      return "listed displays";
    case "start_virtual_display":
      return "started a virtual display";
    case "unlock":
      return "Unlocked with saved PIN";
    case "set_orientation":
      return `set the phone orientation to ${String(args["orientation"] ?? "auto")}`;
    case "fastboot_identify":
      return "identified the phone in fastboot";
    case "fastboot_reboot":
      return "rebooted the phone out of fastboot";
    case "emulator_info":
      return "checked the emulator twin setup";
    case "emulator_create":
      return "created and started the emulator twin";
    case "rescue_list_folders":
      return "listed folders on /sdcard";
    case "rescue_choose_folder":
      return "chose a PC folder for copied files";
    case "rescue_pull_folder":
      return `copied /sdcard/${String(args["folder"] ?? "a folder")}`;
    case "speech_info":
      return "checked PC speech";
    case "speak":
      return "spoke a voice step";
    case "wifi_pair":
      return "paired a phone over Wi-Fi";
    case "wifi_connect":
      return "connected to a phone over Wi-Fi";
    case "rehearsal_record":
      return `recorded rehearsal ${String(args["name"] ?? "")}`;
    case "rehearsal_export":
      return `exported rehearsal steps for ${String(args["name"] ?? args["id"] ?? "")}`;
    case "rescue_progress":
      return "read rescue progress";
    case "list_named_tokens":
      return "listed named tokens";
    case "create_named_token":
      return `created named token ${String(args["name"] ?? "")}`;
    case "revoke_named_token":
      return "revoked a named token";
    case "regenerate_token":
      return "regenerated the shared token";
    case "get_token":
      return "read the shared token";
    case "revoke_permission":
      return "revoked a saved permission";
    case "switch_probe":
      return "checked what this Switch can do";
    case "switch_screenshot":
      return "took a Switch screenshot";
    case "switch_input":
      return `sent Switch ${String(args["kind"] ?? "input")}`;
    case "switch_release_check":
      return "checked Atmosphere and Hekate releases";
    case "switch_choose_folder":
      return "chose a Switch PC folder";
    case "switch_sd_install":
      return `installed Switch ${String(args["project"] ?? "firmware")} files`;
    case "switch_list_files":
      return `listed Switch files at ${String(args["path"] ?? "/")}`;
    case "switch_copy_from_switch":
      return `copied ${String(args["remote_path"] ?? "a Switch file")} from the Switch`;
    case "switch_copy_to_switch":
      return `copied ${String(args["local_path"] ?? "a file")} to the Switch`;
    case "switch_backup_saves":
      return "backed up Switch saves";
    case "switch_restore_saves":
      return "restored Switch saves";
    case "switch_install_homebrew":
      return "installed Switch homebrew";
    case "switch_pull_album":
      return "copied Switch album media";
    case "switch_choose_install_files":
      return "chose Switch install files";
    case "switch_network_install":
      return "served Switch install files over the local network";
    case "switch_hbmenu_fix":
      return "fixed Switch homebrew menu files";
    case "switch_open_hbmenu":
      return "opened the Switch homebrew menu";
    case "doctor_list":
      return "ran the device doctor";
    case "doctor_check":
      return `ran doctor check ${String(args["check_id"] ?? "")}`;
    case "doctor_fix":
      return `applied doctor fix ${String(args["fix_id"] ?? "")}`;
    default:
      return tool;
  }
}

/** Runs async work one at a time, in call order. A failed run still releases the next. */
export class AsyncMutex {
  private locked = false;
  private readonly waiters: (() => void)[] = [];

  run<T>(work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = (): void => {
        Promise.resolve()
          .then(work)
          .then(
            (value) => {
              resolve(value);
              this.release();
            },
            (error: unknown) => {
              reject(error);
              this.release();
            },
          );
      };
      if (this.locked) {
        this.waiters.push(start);
      } else {
        this.locked = true;
        start();
      }
    });
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next === undefined) this.locked = false;
    else next();
  }
}

/** The elements on a screen, and its size in the same pixels. */
interface ScreenNow {
  readonly nodes: readonly UiNode[];
  readonly size: Size;
}

interface PendingPrompt {
  readonly resolve: (answer: Answer) => void;
  readonly request: PermissionRequest;
  readonly deviceName: string;
}

/** What a question is about: something on the user's list, something off it, or something no level lets through. */
type AskedStep = RiskyKind | "other" | "always";

/** Lets an agent in on another device, or hands the user a window to choose in. An agent can't do either for itself at any level. */
const ALWAYS_CLICK: ReadonlySet<string> = new Set([
  "wifi_pair",
  "connect_qr_pair",
  "connect_switch_wifi",
  "rescue_choose_folder",
  "switch_choose_folder",
  "switch_choose_install_files",
]);
const ADDS_DEVICES: ReadonlySet<string> = new Set(["wifi_connect", "connect_manual"]);
/** These replace what is on a device. */
const OVERWRITES: ReadonlySet<string> = new Set([
  "switch_sd_install",
  "switch_copy_to_switch",
  "switch_restore_saves",
  "switch_install_homebrew",
  "switch_network_install",
  "switch_hbmenu_fix",
  "doctor_fix",
]);

function stepOf(actionId: string, capability: Capability): AskedStep {
  if (capability === "admin" || ALWAYS_CLICK.has(actionId)) return "always";
  return OVERWRITES.has(actionId) ? "erase" : "other";
}

const USER: AgentSession = { id: "user", nickname: "you", slot: 1 };

/** One click the agent needs. It stays open when the agent stops waiting, so a late answer still counts. */
interface PendingConfirmation {
  readonly id: string;
  /** The same request asked again joins the open question instead of adding another. */
  readonly key: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly step: AskedStep;
  answer?: { readonly allow: boolean; readonly at: number };
  wake: (() => void) | undefined;
}

const WEB_PAGE_WAKES_MS = 500;
const WEB_PAGE_AGAIN_MS = 30_000;

/** How long a click counts for an agent that wasn't waiting any more. */
const LATE_CLICK_MS = 120_000;

/** "skipped" when nobody answered and the agent should go on without this step. */
type ClickAnswer = CheckResult | "skipped";

function skippedMessage(what: string): string {
  return `Nobody answered, so this step was skipped: ${what}. Don't look for another way to do it. Go on with the rest and say at the end what is missing.`;
}

function isScript(agent: AgentSession): boolean {
  return agent.id.startsWith("script:") || agent.id.startsWith("named:");
}

/** Tools that tell the map what they do themselves. Every other one makes the last tap's result unclear. */
/** Input that can get lost halfway when the connection to the phone drops. */
const INPUT_TOOLS: ReadonlySet<string> = new Set(["tap", "tap_element", "long_press", "swipe", "scroll", "type_text", "clear_text", "key"]);

/** Repeating blindly could send a message or buy something twice. */
function lostScreen(device: Device): AgentError {
  return new AgentError(
    `The connection to the screen of ${displayName(device)} dropped during this, so it may or may not have worked. Look at the screen with ui_tree before you do it again.`,
  );
}

const MAPPED_TOOLS: ReadonlySet<string> = new Set(["tap", "tap_element", "key", "go_to"]);
const MAX_WALK = 12;

interface ScreenNodes {
  readonly nodes: readonly UiNode[];
  readonly size: Size | undefined;
  readonly events: number | undefined;
}

type ReplayStepOutcome =
  | { readonly kind: "ok"; readonly before: string; readonly current: ScreenNodes }
  | { readonly kind: "stuck"; readonly current: ScreenNodes; readonly reason: string; readonly handsBack?: boolean };

type ReplayStartOutcome =
  | { readonly kind: "ok"; readonly current: ScreenNodes }
  | { readonly kind: "done"; readonly current: ScreenNodes }
  | { readonly kind: "stuck"; readonly current: ScreenNodes; readonly reason: string };

/** What a list shows, to notice when scrolling reached its end. */
function screenTexts(nodes: readonly UiNode[]): string {
  return nodes.map((node) => `${node.text}|${node.bounds.top}`).join("\n");
}

interface PendingSignatureCapture {
  readonly resolve: (result: CaptureResult) => void;
  readonly agentName: string | undefined;
}

interface PhoneTrailTarget {
  readonly target?: MacroTarget;
  readonly packageName: string;
}

/** The keyboard on the phone. Its keys would spell out what the user types. */
const PHONE_KEYBOARD = /inputmethod|keyboard|honeyboard|swiftkey/i;
const KEYBOARD_NOTE = "Typing on the phone's own keyboard was left out. Use your computer's keyboard while recording.";

/** The same field, whatever is in it by now. */
const sameField = (a: FocusedField | undefined, b: FocusedField | undefined): boolean =>
  a !== undefined && b !== undefined && a.password === b.password && fieldKey(a) === fieldKey(b);
const fieldKey = ({ node }: FocusedField): string =>
  node.resourceId !== "" ? `${node.packageName} ${node.resourceId}` : `${node.packageName} ${node.description} ${node.bounds.left} ${node.bounds.right}`;

function phoneTargetAt(nodes: readonly UiNode[], size: Size, point: NormalizedPoint): PhoneTrailTarget | undefined {
  const x = point.x * size.width;
  const y = point.y * size.height;
  const containing = nodes.filter((node) => {
    if (!node.visibleToUser) return false;
    const { left, top, right, bottom } = node.bounds;
    return right > left && bottom > top && x >= left && x < right && y >= top && y < bottom;
  });
  if (containing.length === 0) return undefined;
  const clickable = containing.filter((node) => node.clickable);
  const pool = clickable.length > 0 ? clickable : containing;
  const area = (node: UiNode): number => Math.max(0, node.bounds.right - node.bounds.left) * Math.max(0, node.bounds.bottom - node.bounds.top);
  const node = [...pool].toSorted((a, b) => area(a) - area(b))[0];
  if (node === undefined) return undefined;
  const role = nodeRole(node);
  const name = nodeName(node);
  const target: MacroTarget | undefined =
    role === "" && name === ""
      ? undefined
      : { ...(role === "" ? {} : { role }), ...(name === "" ? {} : { name }) };
  return { ...(target === undefined ? {} : { target }), packageName: node.packageName };
}

function phoneScopeOf(nodes: readonly UiNode[] | undefined): string | undefined {
  return nodes?.find((node) => node.visibleToUser && node.packageName !== "")?.packageName;
}

/** Only a phone can be meant by these, whatever the agent used before. */
const NAMES_A_PHONE: ReadonlySet<string> = new Set(["launch_app", "unlock", "wake"]);

export class AgentHub {
  private paused = false;
  private listening = false;
  private error: string | undefined;
  private readonly prompts = new Map<string, PendingPrompt>();
  /** When a silent web page of an app last got a second look. */
  private readonly webPagesWoken = new Map<string, number>();
  private readonly confirmations = new Map<string, PendingConfirmation>();
  private readonly captures = new Map<string, (result: CaptureResult) => void>();
  private readonly signatureCaptures = new Map<string, PendingSignatureCapture>();
  private readonly questions: QuestionBoard;
  private readonly permissions: PermissionBroker;
  private readonly permissionStore: PermissionStore;
  private readonly agentControls: AgentControlStore;
  private readonly levels: AgentLevels;
  private readonly phoneFiles: PhoneFiles;
  /** Running file actions by agent session id, so pause and disconnect stop their copies. */
  private readonly fileTransfers = new Map<string, Set<AbortController>>();
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;
  private readonly control: ControlManager;
  private readonly userClickWaitMs: number;
  private readonly health: DeviceHealthMonitor;
  /** Live MCP sessions by session id. */
  private readonly soundUses = new Set<AgentListening>();
  /** Per macro session, whether risky taps can go ahead without asking. */
  private readonly macroRiskAllowed = new WeakMap<AgentSession, boolean>();
  private readonly sessions = new Map<string, AgentSession>();
  /** Scopes each agent session already got a brief for, through a browser or desktop program. */
  private readonly briefed = new Map<string, Set<string>>();
  private browserScope: ((agent: AgentSession, id: string) => Promise<string | undefined>) | undefined;
  private desktopScope: ((agent: AgentSession, id: string) => Promise<string | undefined>) | undefined;
  /** Device names by serial, for prompts and the activity list. */
  private readonly names = new Map<string, string>();
  /** The browser or program an agent used last, until it uses a phone. */
  private readonly lastOther = new WeakMap<AgentSession, { readonly name: string; readonly tool: "browser_act" | "desktop_act" }>();
  /** One action lock per device and display, so touches within a screen never interleave. */
  private readonly deviceLocks = new Map<string, AsyncMutex>();
  /** Last wakefulness check by serial, kept briefly so control actions stay cheap. */
  private readonly wakeCache = new Map<string, { readonly asleep: boolean; readonly at: number }>();
  /** Elements from each agent's latest ui_tree call, keyed by nickname, serial and display. */
  private readonly uiElements = new Map<string, readonly ListedElement[]>();
  /** The newest tree read on each screen, keyed by serial and display, so a wait knows the page before an action. */
  private readonly lastTrees = new Map<
    string,
    { readonly nodes: readonly UiNode[]; readonly at: number; readonly events: number | undefined }
  >();
  /** Open rooms by room id. A fallback room's effective display is the main screen. */
  private readonly rooms = new Map<string, Room>();
  /** Virtual displays started as extra screens, keyed by Ghosthands display id. */
  private readonly virtualDisplays = new Map<string, ScreenInfo>();
  private readonly adapters: AdapterService | undefined;
  private readonly helpers: HelperManager;
  private usageTimer: ReturnType<typeof setTimeout> | undefined;
  /** The maker of each phone. It never changes, so it is asked once. */
  private readonly makers = new Map<string, string>();
  private readonly mapRecorder: MapRecorder | undefined;
  private readonly wayRecorder: WaysRecorder | undefined;
  private macroTrail: MacroTrail | undefined;
  private macroRuns: MacroRuns | undefined;
  private readonly phoneGestures = new Map<string, { start: Point; last: Point; startedAt: number; moved: boolean; screen: Promise<ScreenNow | undefined> }>();
  /** Text the user typed on a phone that waits for the next look at its screen. */
  private readonly phoneTexts = new Map<string, { text: string }>();
  /** How often the user used each phone, so their own macro notices when they take over. */
  private readonly userInputs = new Map<string, number>();
  private readonly phoneTrailQueues = new Map<string, Promise<void>>();
  /** Each agent's last screenshot of a screen, by nickname, serial and display. */
  private readonly lastShots = new Map<string, string>();
  /** Rules acting on their own, by serial and display. */
  private readonly rules = new Map<string, { readonly info: RunningRules; readonly agent: AgentSession; readonly stop: () => void }>();
  /** Listeners that hear when a new frame arrives, by serial and display. */
  private readonly screenFrameListeners = new Map<string, Set<(at: number) => void>>();
  private readonly orientations: OrientationManager;
  private readonly androidDoctor: AndroidDoctor;
  private readonly androidDriver: AndroidDriver;
  /** One Android driver session for each phone and display. */
  private readonly androidSessions = new Map<string, AndroidSession>();
  private nextRoomNumber = 1;
  private nextVirtualDisplayNumber = 1;

  constructor(private readonly deps: HubDeps) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? (() => new Date());
    this.browserScope = deps.browserScope;
    this.desktopScope = deps.desktopScope;
    this.control = deps.control ?? new ControlManager(() => undefined, () => this.now().getTime());
    this.userClickWaitMs = deps.userClickWaitMs ?? 50_000;
    this.mapRecorder = deps.maps === undefined ? undefined : new MapRecorder(deps.maps, () => this.now().getTime());
    this.wayRecorder = deps.ways === undefined ? undefined : new WaysRecorder(deps.ways, () => this.now().getTime());
    this.adapters =
      deps.adapters === undefined
        ? undefined
        : new AdapterService({
            store: deps.adapters,
            now: () => this.now().getTime(),
            sleep: this.sleep,
            // Other displays have their own app in front, which the phone reports no simple way to read.
            foreground: async (serial, display) =>
              display === MAIN_DISPLAY ? parseForegroundApp(await this.dumpSystem(serial, "window"))?.app : undefined,
            look: (serial, display, areas, still) => this.look(serial, display, areas, still),
            size: (serial, display) => this.sizeOf(serial, display),
            text: async (crop) => this.recognition().line(crop),
            elements: async (serial, display) => {
              const read = display === MAIN_DISPLAY ? await this.readScreen(serial) : undefined;
              return read?.size === undefined ? undefined : { nodes: read.nodes, size: read.size };
            },
            frames: (serial, display, listener) => this.subscribeScreenFrame(serial, display, listener),
            show: (watch) => this.deps.send({ kind: "watch", watch }),
          });
    this.helpers = new HelperManager(deps.helperFiles, (cards) => this.deps.send({ kind: "helpers", cards, waiting: this.helpersWaiting() }), deps.writtenHelpers);
    this.health = new DeviceHealthMonitor(deps.runAdb);
    this.orientations = new OrientationManager(deps.runAdb);
    const rescue = deps.rescue;
    const switchToWifi = rescue?.switchWiredToWifi?.bind(rescue);
    this.androidDoctor = new AndroidDoctor(deps.runAdb, switchToWifi === undefined ? {} : { switchToWifi });
    this.permissionStore =
      deps.permissionStore ??
      new PermissionStore(
        {
          read: () => undefined,
          write: () => undefined,
        },
        this.now,
      );
    this.agentControls =
      deps.agentControls ??
      new AgentControlStore({
        read: () => undefined,
        write: () => undefined,
      });
    this.levels = deps.levels ?? new AgentLevels({ read: () => undefined, write: () => undefined });
    this.permissions = new PermissionBroker(
      (request) => {
        const session = this.findByNickname(request.agentId);
        return new Promise<Answer>((resolve) => {
          const id = randomUUID();
          const deviceName =
            request.serial === "pc" ? "this PC" : (this.names.get(request.serial) ?? request.serial);
          this.prompts.set(id, { resolve, request, deviceName });
          this.deps.send({
            kind: "permission",
            prompt: {
              id,
              agentName: request.agentId,
              slot: session?.slot ?? 1,
              ...(session?.verified === true ? { verified: true } : {}),
              serial: request.serial,
              deviceName,
              capability: request.capability,
              ...browserOfSerial(request.serial),
              ...(request.serial === DESKTOP_SERIAL || request.serial.startsWith(`${DESKTOP_SERIAL}:`) ? { desktopApp: request.serial.slice(DESKTOP_SERIAL.length + 1) } : {}),
            },
          });
        });
      },
      undefined,
      (request) =>
        this.permissionStore.allows(request.agentId, request.serial, request.capability) ||
        ((request.capability === "view" || request.capability === "control") && this.ownsPhone(this.findByNickname(request.agentId), request.serial)),
    );
    this.questions = new QuestionBoard({
      show: (question) => this.deps.send({ kind: "question", question }),
      hide: (id) => this.deps.send({ kind: "questionDone", id }),
    });
    this.phoneFiles = new PhoneFiles({
      runAdb: deps.runAdb,
      ...(deps.downloadsDir === undefined ? {} : { downloadsDir: deps.downloadsDir }),
      ...(deps.phoneFilePollMs === undefined ? {} : { pollMs: deps.phoneFilePollMs }),
    });
    this.androidDriver = new AndroidDriver({
      listDevices: () => this.listDevices(),
      readUiTree: (serial, display) => this.readUiTreeForDriver(serial, display),
      screenSize: (serial, display) => this.sizeOf(serial, display),
      sendInput: (serial, display, input) => this.sendInput(serial, display, input),
      pasteText: (serial, display, text) => this.pasteTextOn(serial, display, text),
      takePicture: (serial, display, size) => this.capture(serial, display, size),
      sleep: (ms) => this.sleep(ms),
      now: () => this.now(),
      wake: (serial, display) => this.wakeIfAsleep(serial, display),
      isShown: (serial, display) => this.deps.screens.isShown?.(serial, display) !== false,
      pictureSize: (serial, display) => {
        const video = this.sizeOf(serial, display);
        return video === undefined ? undefined : shotSize(video, this.deps.screenshotMaxSide);
      },
    });
  }

  private androidSession(serial: string, display: string): AndroidSession {
    const key = `${serial}\u0000${display}`;
    const existing = this.androidSessions.get(key);
    if (existing !== undefined && existing.connected()) return existing;
    if (existing !== undefined) {
      this.androidSessions.delete(key);
      void existing.close();
    }
    const session = this.androidDriver.openSession(serial, display);
    this.androidSessions.set(key, session);
    return session;
  }

  private closeAndroidSession(serial: string, display: string): void {
    const key = `${serial}\u0000${display}`;
    const session = this.androidSessions.get(key);
    if (session === undefined) return;
    this.androidSessions.delete(key);
    void session.close();
  }

  private closeAndroidSessions(serial?: string): void {
    for (const [key, session] of Array.from(this.androidSessions.entries())) {
      if (serial !== undefined) {
        const cut = key.indexOf("\u0000");
        if ((cut === -1 ? key : key.slice(0, cut)) !== serial) continue;
      }
      this.androidSessions.delete(key);
      void session.close();
    }
  }

  /** Ends the hub with the app, closing all driver sessions and lifting every finger they hold. */
  close(): void {
    this.closeAndroidSessions();
  }

  private async readUiTreeForDriver(serial: string, display: string): Promise<AndroidUiSnapshot> {
    const size = await this.ensureShotSize(serial, display);
    const read = await this.readScreen(serial, undefined, display);
    if (read === undefined) {
      throw new AgentError("uiautomator couldn't read the screen (it fails while animations run). Try again, or use a screenshot.");
    }
    if (read.size === undefined) throw new AgentError("The UI tree was empty. Use a screenshot instead.");
    return { size, deviceSize: read.size, nodes: read.nodes };
  }

  // ---- State shown in the window ----

  state(): AgentsState {
    return {
      port: this.deps.port,
      listening: this.listening,
      error: this.error,
      paused: this.paused,
      connected: connectedAgents(this.sessions.values()).map((agent) => {
        const control = this.agentControls.effective(agent.nickname);
        const { level } = this.levels.policy(agent.verified === true ? agent.nickname : null);
        return {
          ...agent,
          ...(level === "ask" ? {} : { level }),
          ...(control.paused ? { paused: true } : {}),
          ...(control.phones === null ? {} : { phones: [...control.phones] }),
        };
      }),
      tokenStored: this.deps.tokenStored?.() ?? "plain",
      namedTokens: this.deps.namedTokens?.() ?? [],
      runningRules: [...this.rules.values()].map((entry) => entry.info),
      helpers: this.helpers.cards(),
      helpersWaiting: this.helpersWaiting(),
      permissions: this.permissionStore.list(),
      agentControls: this.agentControls.list(),
      levels: this.levels.state(),
      givenPhones: this.deps.givenPhones?.list() ?? [],
      readOnlyPhones: this.deps.readOnly?.serials() ?? [],
      soundUses: [...this.soundUses],
      agentPermissions: this.listAgentPermissions(),
      rooms: this.listRooms(),
      questions: this.questions.list(),
    };
  }

  private listAgentPermissions(): AgentPermission[] {
    const entries: AgentPermission[] = [];
    for (const entry of this.permissions.list()) {
      const deviceName = entry.serial === "pc" ? "this PC" : (this.names.get(entry.serial) ?? entry.serial);
      entries.push({
        agentName: entry.agentId,
        serial: entry.serial,
        deviceName,
        capability: entry.capability,
        scope: entry.answer === "deny" ? "denied" : "session",
      });
    }
    for (const grant of this.permissionStore.list()) {
      entries.push({
        agentName: grant.agentName,
        serial: grant.serial,
        deviceName: grant.deviceName,
        capability: grant.capability,
        scope: "always",
        id: grant.id,
      });
    }
    return entries;
  }

  /** Pushes a fresh state event after named tokens or permissions change. */
  /** Adds to what an agent has used. The window hears about it at most once a second. */
  countUsage(agent: AgentSession, tokens: number, calls: number): void {
    agent.usage = { calls: (agent.usage?.calls ?? 0) + calls, tokens: (agent.usage?.tokens ?? 0) + tokens };
    if (this.usageTimer !== undefined) return;
    this.usageTimer = setTimeout(() => {
      this.usageTimer = undefined;
      this.pushState();
    }, 1000);
    this.usageTimer.unref();
  }

  notifyState(): void {
    this.pushState();
  }

  setListening(listening: boolean, error?: string): void {
    this.listening = listening;
    this.error = error;
    this.pushState();
  }

  setPaused(paused: boolean): void {
    this.deps.usage?.({ kind: "pause", paused });
    this.paused = paused;
    if (paused) {
      for (const [id, entry] of Array.from(this.signatureCaptures.entries())) {
        this.signatureCaptures.delete(id);
        entry.resolve({ id, ok: false, error: PAUSED_ALL_MESSAGE });
      }
    }
    if (paused) this.endRules();
    if (paused) this.helpers.stop("Stopped, because agents are paused.");
    if (paused) this.questions.pauseWaiting();
    if (paused) {
      this.abortFileTransfers(
        undefined,
        new AgentError("The user paused all agents in Ghosthands. Wait until they resume."),
      );
    }
    this.deps.onPausedChanged?.(paused);
    this.pushState();
  }

  /** Stops running file actions for one agent, or for every agent, with the given error. */
  private abortFileTransfers(agentId: string | undefined, error: AgentError): void {
    for (const [id, controllers] of this.fileTransfers) {
      if (agentId !== undefined && id !== agentId) continue;
      for (const controller of controllers) {
        if (!controller.signal.aborted) controller.abort(error);
      }
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** True while the global pause or this agent's own pause is on. The global pause wins. */
  private pauseMessage(agent: AgentSession): string | undefined {
    if (this.paused) return PAUSED_ALL_MESSAGE;
    if (agent.id === "user") return undefined;
    if (this.agentControls.isPaused(agent.nickname)) return PAUSED_AGENT_MESSAGE;
    return undefined;
  }

  private assertNotPaused(agent: AgentSession): void {
    if (agent.ended === true) throw new AgentError(SESSION_ENDED_MESSAGE);
    const message = this.pauseMessage(agent);
    if (message !== undefined) throw new AgentError(message);
  }

  /** Used by the shared action executor so every paused agent call fails before routing. */
  assertAgentCanAct(agent: AgentSession): void {
    this.assertNotPaused(agent);
  }

  private phoneAllowed(agent: AgentSession, serial: string): boolean {
    if (agent.id === "user") return true;
    if (this.ownsPhone(agent, serial)) return true;
    // Someone else's phone, or an agent that has its own and stays on it.
    if (this.deps.givenPhones?.ownerOf(serial) !== undefined || this.hasOwnPhone(agent)) return false;
    return this.agentControls.allowsPhone(agent.nickname, serial);
  }

  /** Only a named token proves who an agent is. Any other agent could pick the same name. */
  private ownsPhone(agent: AgentSession | undefined, serial: string): boolean {
    return agent?.verified === true && this.deps.givenPhones?.ownerOf(serial) === agent.nickname;
  }

  private hasOwnPhone(agent: AgentSession): boolean {
    return agent.verified === true && this.deps.givenPhones?.hasPhone(agent.nickname) === true;
  }

  /** Gives a phone to a named agent, or takes it back with null. The agent stops there at its next step. */
  givePhone(serial: string, agent: string | null): void {
    if (agent !== null && !this.tokenNames().includes(agent)) return;
    this.deps.givenPhones?.give(serial, agent);
    this.pushState();
  }

  /** Takes back every phone of an agent the user removes. */
  takePhones(agent: string): void {
    this.deps.givenPhones?.takeAll(slugNickname(agent));
    this.adapters?.forgetMoments();
    this.pushState();
  }

  private tokenNames(): string[] {
    return (this.deps.namedTokens?.() ?? []).map((token) => token.name);
  }

  /** Throws a clear error before any permission prompt when the phone is not chosen for this agent. */
  assertAgentPhoneAllowed(agent: AgentSession, serial: string): void {
    if (serial === "pc" || this.phoneAllowed(agent, serial)) return;
    const name = this.names.get(serial);
    const target = name === undefined ? serial : `${name} (${serial})`;
    if (this.hasOwnPhone(agent)) {
      throw new AgentError(`The user gave ${agent.nickname} a phone of its own, so it can't use ${target}. Leave out the serial to use your own phone.`);
    }
    const owner = this.deps.givenPhones?.ownerOf(serial);
    if (owner !== undefined) {
      throw new AgentError(`${target} belongs to ${owner}. Use another phone, or ask the user to take it back in Ghosthands.`);
    }
    throw new AgentError(
      `The user limited ${agent.nickname} to chosen phones, so it can't use ${target}. Ask the user to allow it in Ghosthands.`,
    );
  }

  /** Locks or unlocks a phone. A running gesture or macro stops at its next step. */
  setPhoneReadOnly(serial: string, readOnly: boolean): void {
    this.deps.readOnly?.set(serial, readOnly);
    if (readOnly) this.adapters?.forgetMoments(serial);
    this.pushState();
  }

  /** On a read-only phone agents and scripts can see the screen and read notifications and files, and nothing else. */
  private assertPhoneWritable(agent: AgentSession, device: Device, capability: Capability, tool?: string): void {
    if (agent.id === "user" || device.serial === "pc") return;
    const looks =
      capability === "view" ||
      capability === "notifications" ||
      (capability === "files" && tool !== undefined && READ_ONLY_FILE_TOOLS.has(tool));
    if (looks || this.deps.readOnly?.has(device.serial) !== true) return;
    throw new AgentError(
      `${displayName(device)} is read-only: agents can look, but not touch. Ask the user to turn that off in Ghosthands, in the control menu at the top.`,
    );
  }

  private controlTarget(nickname: string): string {
    const named = new Set(this.tokenNames());
    const stored = this.agentControls.list();
    if (named.has(nickname) || stored.some((control) => control.nickname === nickname)) return nickname;
    const known = new Set<string>();
    for (const session of this.sessions.values()) known.add(session.nickname);
    for (const control of stored) known.add(control.nickname);
    for (const candidate of agentControlCandidates(nickname)) {
      if (candidate !== nickname && known.has(candidate)) return candidate;
    }
    return agentControlCandidates(nickname)[0] ?? agentControlTarget(nickname, known);
  }

  /** Pauses or resumes one agent, stopping its running waits and question waits right away. */
  setAgentPaused(nickname: string, paused: boolean): void {
    const target = this.controlTarget(nickname);
    this.agentControls.setPaused(target, paused);
    if (paused) {
      for (const session of this.sessions.values()) {
        if (session.id !== "user" && this.agentControls.isPaused(session.nickname)) this.cancelAgentWaits(session);
      }
    }
    this.pushState();
  }

  /** Limits one agent to chosen phones, or null for all phones. */
  setAgentPhones(nickname: string, phones: readonly string[] | null): void {
    const target = this.controlTarget(nickname);
    this.agentControls.setPhones(target, phones);
    this.adapters?.forgetMoments();
    this.pushState();
  }

  /** Only a named token has a level of its own. Every other agent has the shared token's. */
  private policyOf(agent: AgentSession): AgentPolicy {
    return this.levels.policy(agent.verified === true ? agent.nickname : null);
  }

  /** Whether agents in YOLO may save helpers that run without a separate OK. Turning it off puts those helpers back to waiting. */
  setHelpersInYolo(on: boolean): void {
    if (this.levels.state().helpersInYolo === on) return;
    this.levels.setHelpersInYolo(on);
    if (!on) {
      const released = this.deps.writtenHelpers?.store.releaseYolo() ?? [];
      for (const scope of released) this.helpers.restart(scope);
      if (released.length > 0) this.helpersChanged();
    }
    this.record(USER, this.pcDevice(), "set_helpers_yolo", on ? "allowed helpers from agents in YOLO" : "put helpers allowed by YOLO back to waiting", true);
    this.pushState();
  }

  /** Sets how much the agents of a token may do, or of the shared token with null. Open questions it answers close. */
  setAgentPolicy(name: string | null, policy: AgentPolicy): void {
    if (name !== null && !this.tokenNames().includes(name)) return;
    const before = this.levels.policy(name).level;
    this.levels.set(name, policy);
    if (before !== policy.level) {
      this.record(USER, this.pcDevice(), "set_level", `set ${name ?? "agents with the shared token"} to ${LEVEL_LABELS[policy.level]}`, true);
    }
    for (const [id, entry] of Array.from(this.prompts.entries())) {
      // A rescue question can be about connecting another device.
      if (entry.request.capability === "admin" || entry.request.capability === "rescue") continue;
      const askers = [...this.sessions.values()].filter((session) => session.nickname === entry.request.agentId);
      if (askers.length === 0 || askers.some((session) => this.policyOf(session).level === "ask")) continue;
      this.prompts.delete(id);
      // The level answers from now on, so nothing is remembered for when it goes back to Ask.
      this.permissions.forget(entry.request);
      this.deps.send({ kind: "permissionDone", id });
      entry.resolve("allow");
    }
    for (const entry of Array.from(this.confirmations.values())) {
      const session = this.sessions.get(entry.agentId);
      if (session !== undefined && !this.asksBefore(session, entry.step)) this.answerPermission(entry.id, "allow");
    }
    this.pushState();
  }

  private asksBefore(agent: AgentSession, step: AskedStep): boolean {
    if (step === "always") return true;
    const { level, unasked } = this.policyOf(agent);
    if (level === "yolo") return false;
    return step === "other" ? level === "ask" : !unasked.includes(step);
  }

  /** The user's answer to a use of a device or website, or the level's. */
  private async mayUse(agent: AgentSession, serial: string, capability: Capability, tool?: string): Promise<CheckResult> {
    const adds = capability === "admin" || (tool !== undefined && ADDS_DEVICES.has(tool));
    if (!adds && this.policyOf(agent).level !== "ask") return "allow";
    return this.permissions.check({ agentId: agent.nickname, serial, capability });
  }

  /** Removes one session, denied or always permission answer so the next call asks again. */
  removeAgentPermission(request: RemoveAgentPermissionRequest): boolean {
    if (request.scope === "always") {
      if (request.id !== undefined) return this.revokePermission(request.id);
      const grant = this.permissionStore
        .list()
        .find(
          (entry) =>
            entry.agentName === request.agentName &&
            entry.serial === request.serial &&
            entry.capability === request.capability,
        );
      return grant === undefined ? false : this.revokePermission(grant.id);
    }
    this.permissions.forget({ agentId: request.agentName, serial: request.serial, capability: request.capability });
    this.adapters?.forgetMoments(request.serial);
    this.pushState();
    return true;
  }

  private cancelAgentWaits(agent: AgentSession): void {
    const message = this.paused ? PAUSED_ALL_MESSAGE : PAUSED_AGENT_MESSAGE;
    for (const [id, entry] of Array.from(this.signatureCaptures.entries())) {
      if (entry.agentName !== agent.nickname) continue;
      this.signatureCaptures.delete(id);
      entry.resolve({ id, ok: false, error: message });
    }
    this.endRules(agent.id);
    this.helpers.stop("Stopped, because this agent is paused.", agent.id);
    this.questions.pauseAgent(agent.id, message);
    this.abortFileTransfers(agent.id, new AgentError(message));
  }

  /** Ends the agent's sessions, open requests and questions, and forgets its session permissions. */
  disconnectAgent(nickname: string): void {
    const targets = [...this.sessions.values()].filter((session) => session.nickname === nickname);
    for (const session of targets) {
      this.sessions.delete(session.id);
      this.briefed.delete(session.id);
      session.ended = true;
      this.endRules(session.id);
      this.helpers.remove(session.id);
      this.abortFileTransfers(session.id, new AgentError(SESSION_ENDED_MESSAGE));
      for (const [id, entry] of Array.from(this.prompts.entries())) {
        if (entry.request.agentId !== nickname) continue;
        this.prompts.delete(id);
        this.deps.usage?.({ kind: "permission", answer: "unanswered", capability: entry.request.capability });
        entry.resolve("deny");
        this.deps.send({ kind: "permissionDone", id });
      }
      for (const [id, entry] of Array.from(this.confirmations.entries())) {
        if (entry.agentName !== nickname) continue;
        this.dropConfirmation(id);
      }
      this.questions.removeAgent(session.id);
      this.permissions.forgetAgent(session.nickname);
      for (const [id, entry] of Array.from(this.signatureCaptures.entries())) {
        if (entry.agentName !== nickname) continue;
        this.signatureCaptures.delete(id);
        entry.resolve({ id, ok: false, error: SESSION_ENDED_MESSAGE });
      }
      for (const key of Array.from(this.uiElements.keys())) {
        if (key.startsWith(`${session.id}\u0000`)) this.uiElements.delete(key);
      }
      this.deps.endSession?.(session);
    }
    this.permissions.forgetAgent(nickname);
    this.adapters?.forgetMoments();
    this.pushState();
  }

  /** True while the session is still registered in the hub. */
  hasSession(id: string): boolean {
    return this.sessions.has(id);
  }

  /** Gives the hub the browser and desktop services, so a browser or app id can name its website or program. */
  setDeviceScopes(devices: {
    readonly browsers?: { helperScope(agent: AgentSession, id: string): Promise<string | undefined> };
    readonly desktops?: { helperScope(agent: AgentSession, id: string): Promise<string | undefined> };
  }): void {
    const browsers = devices.browsers;
    if (browsers !== undefined) this.browserScope = (agent, id) => browsers.helperScope(agent, id);
    const desktops = devices.desktops;
    if (desktops !== undefined) this.desktopScope = (agent, id) => desktops.helperScope(agent, id);
  }

  /** Changes who may control a device and returns the new state. */
  setControlMode(serial: string, mode: ControlMode): ControlState {
    const state = this.control.setModeFor(serial, mode);
    this.deps.send({ kind: "control", state });
    return state;
  }

  /** Reads the control state for one device. */
  controlState(serial: string): DeviceControl {
    return this.control.device(serial);
  }

  /** Records user input on a device, holding agents for two seconds after the last input. */
  noteUserInput(serial: string): ControlState {
    this.userInputs.set(serial, (this.userInputs.get(serial) ?? 0) + 1);
    this.wayRecorder?.userActed(serial);
    this.stopRulesForSerial(serial);
    const state = this.control.noteUserInput(serial);
    this.deps.send({ kind: "control", state });
    return state;
  }

  /** Connects the in-memory macro trail after the services exist. */
  setMacroTrail(trail: MacroTrail | undefined): void {
    this.macroTrail = trail;
  }

  /** A screen for the recorder. Outside a recording it never starts a reader on the phone for this. */
  private async screenForTrail(serial: string, display: string): Promise<ScreenNow | undefined> {
    if (this.macroTrail?.isRecording() === true) return this.screenNow(serial, display).catch(() => undefined);
    if (this.deps.reader?.running?.(serial) !== true) return undefined;
    return this.quickScreen(serial, display).catch(() => undefined);
  }

  /** Waits until everything the user did on phones so far is in the recording. */
  async settleUserInput(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 3_000);
    });
    await Promise.race([Promise.all(this.phoneTrailQueues.values()), late]);
    clearTimeout(timer);
  }

  /**
   * Letters typed while the screen is being read are one piece. The field is read before and after it, and the text is
   * only kept when both agree: the focus may have moved to a password on its own.
   */
  private recordUserText(serial: string, display: string, text: string): void {
    const trail = this.macroTrail;
    if (trail === undefined) return;
    const queueKey = screenKey(serial, display);
    const waiting = this.phoneTexts.get(queueKey);
    if (waiting !== undefined) {
      waiting.text += text;
      return;
    }
    const piece = { text };
    this.phoneTexts.set(queueKey, piece);
    this.enqueuePhoneTrail(queueKey, async () => {
      const field = async (): Promise<FocusedField | undefined> => focusedEditField((await this.screenForTrail(serial, display))?.nodes ?? []);
      const before = await field();
      if (this.phoneTexts.get(queueKey) === piece) this.phoneTexts.delete(queueKey);
      const after = trail.isRecording() ? await field() : before;
      const known = sameField(before, after);
      trail.pushUserText({
        device: this.phoneDevice(serial, display, before?.node.packageName),
        text: piece.text,
        known,
        ...(known && before !== undefined ? { field: nodeName(before.node), ...(before.password ? { secret: true } : {}) } : {}),
      });
    });
  }

  /**
   * Called directly by the window's own input handlers for the user's phone input, never for agents,
   * games or mirrored input. Reads the focused field fresh so a password is never kept by mistake.
   */
  recordUserScreenInput(serial: string, input: ScreenInput, display: string = MAIN_DISPLAY): void {
    if (this.macroTrail === undefined || serial === "pc") return;
    const trail = this.macroTrail;
    const device = this.phoneDevice(serial, display);
    const queueKey = screenKey(serial, display);
    if (input.kind === "text" || input.kind === "hidText") {
      this.recordUserText(serial, display, input.text);
      return;
    }
    // Whatever comes now ends the text before it.
    this.phoneTexts.delete(queueKey);
    if (input.kind === "touch") {
      if (input.pointerId !== undefined && input.pointerId !== 0) return;
      if (input.action === "down") {
        const screen = this.screenForTrail(serial, display);
        this.phoneGestures.set(queueKey, {
          start: { x: input.x, y: input.y },
          last: { x: input.x, y: input.y },
          startedAt: this.now().getTime(),
          moved: false,
          screen,
        });
        return;
      }
      const gesture = this.phoneGestures.get(queueKey);
      if (gesture === undefined) return;
      const point = { x: input.x, y: input.y };
      if (input.action === "move") {
        gesture.last = point;
        if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 24) gesture.moved = true;
        return;
      }
      this.phoneGestures.delete(queueKey);
      const durationMs = Math.max(50, Math.min(10_000, Math.round(this.now().getTime() - gesture.startedAt)));
      const moved = gesture.moved || Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 24;
      this.enqueuePhoneTrail(queueKey, async () => {
        const screen = await gesture.screen;
        const video = this.sizeOf(serial, display);
        const size = video ?? screen?.size;
        if (size === undefined) return;
        if (!moved) {
          const position = normalizedFromPoint(point, size);
          const found = screen === undefined ? undefined : phoneTargetAt(screen.nodes, screen.size, position);
          const typing = found === undefined && focusedEditField(screen?.nodes ?? [])?.password === true;
          if (typing || PHONE_KEYBOARD.test(found?.packageName ?? "")) {
            trail.leaveOut(device, KEYBOARD_NOTE);
            return;
          }
          trail.record({ type: "tap", device: { ...device, scope: found?.packageName }, source: "user", position, ...(found?.target === undefined ? {} : { target: found.target }) });
        } else {
          const from = normalizedFromPoint(gesture.start, size);
          const to = normalizedFromPoint(point, size);
          const found = screen === undefined ? undefined : phoneTargetAt(screen.nodes, screen.size, from);
          trail.record({ type: "swipe", device: { ...device, scope: found?.packageName }, source: "user", from, to, durationMs, ...(found?.target === undefined ? {} : { target: found.target }) });
        }
      });
      return;
    }
    if (input.kind === "scroll") {
      const horizontal = Math.abs(input.dx) > Math.abs(input.dy);
      const distance = horizontal ? input.dx : input.dy;
      if (distance === 0) return;
      const direction = horizontal ? (distance < 0 ? "right" : "left") : distance < 0 ? "down" : "up";
      const amount = Math.min(20, Math.max(0.1, Math.round((Math.abs(distance) / 16) * 10) / 10));
      this.enqueuePhoneTrail(queueKey, () => void trail.record({ type: "scroll", device, source: "user", direction, amount }));
      return;
    }
    if (input.kind === "key") {
      const key = macroKeyFromCode(input.keycode);
      if (key === undefined) return;
      this.enqueuePhoneTrail(queueKey, async () => {
        if ((key === "backspace" || key === "delete") && trail.hasPendingText(device)) {
          trail.removeUserTextChar(device);
        } else {
          trail.record({ type: "press", device, source: "user", key });
        }
      });
      return;
    }
    if (input.kind === "hidKey") {
      const modifiers = input.modifiers;
      this.enqueuePhoneTrail(queueKey, async () => {
        if (modifiers !== undefined && Object.values(modifiers).some((on) => on === true)) {
          trail.record({ type: "key", device, source: "user", key: input.key, modifiers });
        } else {
          trail.record({ type: "press", device, source: "user", key: input.key });
        }
      });
    }
  }

  private enqueuePhoneTrail(key: string, work: () => void | Promise<void>): void {
    const before = this.phoneTrailQueues.get(key) ?? Promise.resolve();
    this.phoneTrailQueues.set(key, before.then(work).catch(() => undefined));
  }

  private phoneDevice(serial: string, display: string, scope?: string): TrailDevice {
    return {
      kind: "phone",
      id: serial,
      ...(display === MAIN_DISPLAY ? {} : { display }),
      ...(scope === undefined ? {} : { scope }),
    };
  }

  private phoneTrailTargetAt(serial: string, display: string, point: NormalizedPoint): PhoneTrailTarget | undefined {
    const cached = this.lastTrees.get(screenKey(serial, display));
    if (cached === undefined) return undefined;
    const size = deviceSizeOf(cached.nodes);
    return size === undefined ? undefined : phoneTargetAt(cached.nodes, size, point);
  }

  /** The control manager, for the window's input IPC and tests. */
  controlManager(): ControlManager {
    return this.control;
  }

  /**
   * Throws a clear held-by-user error when agents must wait to control this device. The user
   * session is exempt from user-only and user-input holds because the hold is for agents.
   */
  private assertControlAvailable(agent: AgentSession, device: Device): void {
    if (agent.id === "user") return;
    this.assertPhoneWritable(agent, device, "control");
    const reason = this.control.heldReason(device.serial);
    if (reason === undefined) return;
    if (reason === "user-only") {
      throw new AgentError(
        `${displayName(device)} is in user-only control mode and is held by user. Ask the user to release it, then try again.`,
      );
    }
    throw new AgentError(
      `${displayName(device)} is held by user while the user is using it. Wait a moment, then try again.`,
    );
  }

  /** Registers a new MCP session under its default nickname and colour slot. */
  openSession(session: AgentSession, clientName?: string): AgentSession {
    if (this.sessions.has(session.id)) return session;
    this.deps.usage?.({ kind: "agent-connected", clientName });
    const others = [...this.sessions.values()];
    if (session.verified === true && session.nameLocked === true) {
      session.nickname = slugNickname(session.nickname);
      this.sessions.set(session.id, session);
      this.pushState();
      return session;
    }
    session.nickname = uniqueNickname(
      slugNickname(clientName),
      // The names of named agents are theirs, even while they are away.
      [...others.map((s) => s.nickname), ...this.tokenNames()],
    );
    session.slot = nextSlot(others.map((s) => s.slot));
    this.sessions.set(session.id, session);
    this.pushState();
    return session;
  }

  /** Renames a session, suffixing the name when another live session already uses it. */
  setNickname(session: AgentSession, nickname: string): AgentSession {
    const current = this.sessions.get(session.id);
    if (current === undefined) throw new AgentError("This session is no longer connected. Reconnect to Ghosthands.");
    if (current.nameLocked === true) {
      throw new AgentError("This token's name is set in Ghosthands under Settings, Agents and permissions, so it can't be changed. Create another named token to use a different name.");
    }
    if (this.agentControls.hasLimits(current.nickname)) {
      throw new AgentError("The user limited this agent in Ghosthands, so its name can't be changed. Ask the user to remove the limit first.");
    }
    const others = [...this.sessions.values()].filter((s) => s.id !== current.id);
    const next = uniqueNickname(
      slugNickname(nickname),
      [...others.map((s) => s.nickname), ...this.tokenNames()],
    );
    if (next === current.nickname) return current;
    this.permissions.forgetAgent(current.nickname);
    current.nickname = next;
    current.slot = nextSlot(others.map((s) => s.slot));
    this.pushState();
    return current;
  }

  /** Gives an agent's cursor its own colour, hat and face. The name label and outline always stay. */
  setCursor(
    session: AgentSession,
    wanted: { readonly color?: CursorColor; readonly hat?: CursorHat; readonly face?: CursorFace },
  ): CursorLook & { readonly color: CursorColor } {
    const current = this.sessions.get(session.id);
    if (current === undefined) throw new AgentError("Only a connected agent has a cursor to style. Connect over MCP first.");
    if (wanted.color !== undefined && slotOfColor(wanted.color) !== current.slot) {
      const slot = slotOfColor(wanted.color);
      if (current.nameLocked === true) {
        throw new AgentError("This token's colour is set in Ghosthands, so it can't be changed. You can still pick a hat and a face.");
      }
      if ([...this.sessions.values()].some((other) => other.id !== current.id && other.slot === slot)) {
        const free = CURSOR_COLORS.filter((color) => ![...this.sessions.values()].some((other) => other.slot === slotOfColor(color)));
        throw new AgentError(`Another agent uses ${wanted.color}. Free colours: ${free.length === 0 ? "none" : free.join(", ")}.`);
      }
      current.slot = slot;
    }
    const look = current.look ?? DEFAULT_CURSOR_LOOK;
    current.look = { hat: wanted.hat ?? look.hat, face: wanted.face ?? look.face };
    this.pushState();
    return { color: colorOfSlot(current.slot), ...current.look };
  }

  closeSession(session: AgentSession): void {
    const current = this.sessions.get(session.id);
    if (current === undefined) return;
    this.sessions.delete(session.id);
    this.briefed.delete(current.id);
    this.endRules(current.id);
    this.helpers.remove(current.id);
    // Another session of the same named agent keeps what the user allowed.
    if (this.findByNickname(current.nickname) === undefined) this.permissions.forgetAgent(current.nickname);
    this.questions.removeAgent(current.id);
    for (const [id, entry] of Array.from(this.confirmations.entries())) if (entry.agentId === current.id) this.dropConfirmation(id);
    this.abortFileTransfers(
      current.id,
      new AgentError("The agent disconnected before the file copy finished."),
    );
    for (const key of Array.from(this.uiElements.keys())) {
      if (key.startsWith(`${current.id}\u0000`)) this.uiElements.delete(key);
    }
    this.adapters?.forgetMoments();
    this.pushState();
  }

  private findByNickname(nickname: string): AgentSession | undefined {
    for (const session of this.sessions.values()) if (session.nickname === nickname) return session;
    return undefined;
  }

  answerPermission(id: string, answer: boolean | PermissionAnswer): void {
    const confirmation = this.confirmations.get(id);
    if (confirmation !== undefined) {
      if (confirmation.answer !== undefined) return;
      confirmation.answer = { allow: typeof answer === "boolean" ? answer : answer !== "deny", at: this.now().getTime() };
      this.deps.send({ kind: "permissionDone", id });
      confirmation.wake?.();
      return;
    }
    const entry = this.prompts.get(id);
    this.prompts.delete(id);
    if (entry === undefined) return;
    // Another window may show the same question.
    this.deps.send({ kind: "permissionDone", id });
    const decision: PermissionAnswer =
      typeof answer === "boolean" ? (answer ? "allow" : "deny") : answer;
    this.deps.usage?.({
      kind: "permission",
      answer: decision === "deny" ? "denied" : "allowed",
      capability: entry.request.capability,
    });
    if (decision === "yolo_light") {
      const askers = [...this.sessions.values()].filter((session) => session.nickname === entry.request.agentId);
      const names = new Set(askers.map((session) => (session.verified === true ? session.nickname : null)));
      const [name] = names;
      // A yes counts for this question alone when it isn't clear whose token it is about.
      if (names.size === 1 && name !== undefined) this.setAgentPolicy(name, { ...this.levels.policy(name), level: "yolo_light" });
    }
    if (decision === "always") {
      this.permissionStore.grant(
        entry.request.agentId,
        entry.request.serial,
        entry.deviceName,
        entry.request.capability,
      );
      // The persistent grant replaces the session answer, so the window shows one "always" row.
      this.permissions.forget({
        agentId: entry.request.agentId,
        serial: entry.request.serial,
        capability: entry.request.capability,
      });
      this.pushState();
      entry.resolve("allow");
      return;
    }
    entry.resolve(decision === "deny" ? "deny" : "allow");
  }

  /** Applies the user's answer or decline to an open ask_user question. */
  answerQuestion(id: string, reply: QuestionReply): boolean {
    return this.questions.answer(id, reply);
  }

  /**
   * Asks the user a question and waits up to timeoutMs for the answer. A timeout returns
   * "pending" and keeps the question open; the agent continues with the same question_id.
   */
  async askUser(agent: AgentSession, request: AskQuestionRequest): Promise<AskUserResult> {
    this.assertNotPaused(agent);
    let deviceName: string | undefined;
    if (request.serial !== undefined) {
      this.assertAgentPhoneAllowed(agent, request.serial);
      if (!this.names.has(request.serial)) {
        try {
          await this.listDevices();
        } catch {
          // The question still works; the serial stands in for a device name adb could not read.
        }
      }
      deviceName = this.names.get(request.serial) ?? request.serial;
    }
    const device = this.pcDevice(request.serial);
    const questionAgent: QuestionAgent = {
      id: agent.id,
      nickname: agent.nickname,
      slot: agent.slot,
      ...(agent.verified === true ? { verified: true } : {}),
    };
    try {
      const outcome = await this.questions.ask(questionAgent, {
        ...request,
        ...(deviceName === undefined ? {} : { deviceName }),
      });
      this.record(agent, device, "ask_user", askUserSummary(outcome.result, outcome.secret), true);
      return outcome.result;
    } catch (error) {
      this.record(agent, device, "ask_user", "asked the user a question", false);
      if (error instanceof QuestionError) throw new AgentError(error.message);
      throw error;
    }
  }

  /** Removes a persistent "always allow" grant. The next call asks again. */
  revokePermission(id: string): boolean {
    const grant = this.permissionStore.revoke(id);
    if (grant === undefined) return false;
    this.permissions.forget({
      agentId: grant.agentName,
      serial: grant.serial,
      capability: grant.capability,
    });
    this.adapters?.forgetMoments(grant.serial);
    this.pushState();
    return true;
  }

  /** Removes a revoked named token's sessions, remembered permissions and UI state. */
  revokeNamedToken(name: string): void {
    const normalized = slugNickname(name);
    const currentSessions = Array.from(this.sessions.values());
    for (const session of currentSessions) {
      if (session.verified === true && session.nickname === normalized) {
        this.sessions.delete(session.id);
        for (const key of Array.from(this.uiElements.keys())) if (key.startsWith(`${session.id}\u0000`)) this.uiElements.delete(key);
        this.questions.removeAgent(session.id);
        this.abortFileTransfers(
          session.id,
          new AgentError("The agent disconnected before the file copy finished."),
        );
      }
    }
    this.permissions.forgetAgent(normalized);
    this.permissionStore.revokeAgent(normalized);
    this.levels.remove(normalized);
    this.adapters?.forgetMoments();
    this.pushState();
  }

  captureResult(result: CaptureResult): void {
    const resolve = this.captures.get(result.id);
    this.captures.delete(result.id);
    resolve?.(result);
  }

  signatureResult(result: CaptureResult): void {
    const entry = this.signatureCaptures.get(result.id);
    this.signatureCaptures.delete(result.id);
    entry?.resolve(result);
  }

  /**
   * Checks a camera or audio capability before an agent starts camera mode. Agents never
   * start the phone camera or microphone without the user's answer for that device.
   */
  async requireCameraAccess(
    agent: AgentSession,
    serial: string | undefined,
    capability: Capability,
    force = false,
  ): Promise<Device> {
    this.assertNotPaused(agent);
    const device = await this.resolveDevice(serial, agent);
    if (agent.id === "user" && !force) return device;
    this.assertPhoneWritable(agent, device, capability);
    const answer = await this.mayUse(agent, device.serial, capability);
    if (answer === "pending") {
      throw new AgentError("The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then try again.");
    }
    if (answer === "deny") {
      throw new AgentError(`The user did not allow ${agent.nickname} to use ${capabilityLabel(capability)} of ${displayName(device)}.`);
    }
    return device;
  }

  /** Reports the camera and audio mode state and backend availability, without changing anything. */
  async cameraStatus(serial?: string, agent?: AgentSession): Promise<CameraStatusResult> {
    if (agent !== undefined) {
      this.assertNotPaused(agent);
      if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    }
    const camera = this.deps.camera;
    if (camera === undefined) {
      return { state: { running: false, mic: false, phoneSpeaker: false } };
    }
    const state = camera.state(serial);
    const target = serial ?? state.serial;
    let lenses: readonly Lens[] | undefined;
    if (target !== undefined && camera.lenses !== undefined) {
      try {
        lenses = await camera.lenses(target);
      } catch {
        lenses = undefined;
      }
    }
    const info = camera.info === undefined ? undefined : await camera.info().catch(() => undefined);
    return {
      state,
      ...(info === undefined ? {} : { info }),
      ...(lenses === undefined ? {} : { lenses }),
    };
  }

  /**
   * Starts the phone camera or audio-only mode for an agent or script. Every capability in
   * use asks the user first (camera facing, microphone or phone audio), and the live badge
   * shows the caller's name.
   */
  async startCamera(
    agent: AgentSession,
    serial: string | undefined,
    options: CameraStartOptions = {},
    skipAccess = false,
  ): Promise<{ readonly device: Device; readonly state: CameraModeState }> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera === undefined) {
      throw new AgentError("Camera mode isn't available in this Ghosthands build.");
    }
    const audioOnly = options.audioOnly === true;
    const audioSource = options.audioSource ?? (audioOnly ? "mic" : "none");
    if (audioOnly && audioSource === "none") {
      throw new AgentError("An audio-only session needs audio_source mic or output.");
    }
    const facing = options.camera ?? "back";
    const device = await this.resolveDevice(serial, agent);
    const proRequested = !audioOnly;
    let change: ProChange | undefined;
    let effectiveFacing = facing;
    if (proRequested) {
      let lenses: readonly Lens[] = [];
      let lensListError: string | undefined;
      if (camera.lenses !== undefined) {
        try {
          lenses = await camera.lenses(device.serial);
        } catch (error) {
          lensListError = error instanceof Error ? error.message : String(error);
        }
      } else {
        lensListError = "This Ghosthands build has no lens list.";
      }
      const {
        camera: _camera,
        audioOnly: _audioOnly,
        audioSource: _audioSource,
        width: _width,
        height: _height,
        audioSampleRate: _sampleRate,
        audioChannels: _channels,
        audioBufferMs: _bufferMs,
        ...friendly
      } = options;
      if (lensListError !== undefined) {
        if (friendly.lens !== undefined && !/^\d{1,4}(?::\d{1,4})?$/.test(friendly.lens.trim())) {
          throw new AgentError(`Could not read the phone's lenses: ${lensListError}`);
        }
        const withoutLens = { ...friendly };
        delete withoutLens.lens;
        try {
          change = friendlyToProChange(withoutLens, { lenses: [] });
          if (friendly.lens !== undefined) change = proChangeSchema.parse({ ...change, lens: friendly.lens.trim() });
        } catch (error) {
          throw new AgentError(error instanceof Error ? error.message : String(error));
        }
      } else {
        try {
          change = friendlyToProChange(friendly, { lenses, facing });
          if (change.lens !== undefined) effectiveFacing = lensFacing(lenses, change.lens, facing);
        } catch (error) {
          throw new AgentError(error instanceof Error ? error.message : String(error));
        }
      }
      if (options.size === undefined && (options.width !== undefined || options.height !== undefined)) {
        try {
          change = proChangeSchema.parse({
            ...change,
            ...(options.width === undefined ? {} : { width: options.width }),
            ...(options.height === undefined ? {} : { height: options.height }),
          });
        } catch (error) {
          throw new AgentError(error instanceof Error ? error.message : String(error));
        }
      }
    }
    const size = options.size === undefined ? undefined : parseSize(options.size);
    const width = size?.width ?? options.width ?? DEFAULT_CAMERA_SETTINGS.width;
    const height = size?.height ?? options.height ?? DEFAULT_CAMERA_SETTINGS.height;
    const settings: CameraSettings = {
      serial: device.serial,
      audioOnly,
      camera: { kind: "facing", facing: effectiveFacing },
      width,
      height,
      fps: options.fps ?? DEFAULT_CAMERA_SETTINGS.fps,
      mic: audioSource === "mic",
      phoneSpeaker: audioSource === "output",
      audioSampleRate: options.audioSampleRate ?? DEFAULT_CAMERA_SETTINGS.audioSampleRate,
      audioChannels: options.audioChannels ?? DEFAULT_CAMERA_SETTINGS.audioChannels,
      audioBufferMs: options.audioBufferMs ?? DEFAULT_CAMERA_SETTINGS.audioBufferMs,
      ...(proRequested ? { pro: change ?? {} } : {}),
    };
    let ok = false;
    try {
      if (!skipAccess) {
        if (!audioOnly) {
          const permissions = new Set<Capability>([capabilityForFacing(effectiveFacing)]);
          if (proRequested && options.camera !== undefined && options.camera !== effectiveFacing) {
            permissions.add(capabilityForFacing(options.camera));
          }
          for (const capability of permissions) {
            await this.requireCameraAccess(agent, device.serial, capability);
          }
        }
        if (audioSource === "mic") {
          await this.requireCameraAccess(agent, device.serial, "mic");
        } else if (audioSource === "output") {
          await this.requireCameraAccess(agent, device.serial, "device_audio");
        }
      }
      this.assertNotPaused(agent);
      await camera.start(settings, agent.nickname);
      ok = true;
      return { device, state: camera.state(device.serial) };
    } finally {
      this.record(
        agent,
        device,
        "start_camera",
        summarize("start_camera", {
          camera: effectiveFacing,
          audio_only: audioOnly,
          audio_source: audioSource,
          ...(options.lens === undefined ? {} : { lens: options.lens }),
        }),
        ok,
      );
    }
  }

  private proStateFor(serial: string): { readonly state: CameraModeState; readonly pro: CameraProState } {
    const camera = this.deps.camera;
    if (camera === undefined) throw new AgentError("Camera mode isn't available in this Ghosthands build.");
    const state = camera.state(serial);
    if (!state.running) throw new AgentError("Camera mode is not running on this phone. Start it with start_camera first.");
    if (state.pro === undefined || state.pro === false) {
      throw new AgentError("This phone uses the plain camera. Manual settings and full photos aren't available.");
    }
    return { state, pro: state.pro };
  }

  async cameraLenses(agent: AgentSession, serial: string | undefined): Promise<CameraLensesAnswer> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.lenses === undefined) throw new AgentError("Camera lenses aren't available in this Ghosthands build.");
    const device = await this.resolveDevice(serial, agent);
    let lenses: readonly AgentLens[] = [];
    let ok = false;
    try {
      lenses = (await camera.lenses(device.serial)).map(agentLens);
      this.assertNotPaused(agent);
      ok = true;
      return { device, lenses };
    } finally {
      this.record(agent, device, "camera_lenses", summarize("camera_lenses", {}), ok);
    }
  }

  /** The first values after a change can still be from the picture before it, so wait for the second. */
  private async waitForNewMeasurement(serial: string): Promise<void> {
    const measured = (): Measured | undefined => {
      const pro = this.deps.camera?.state(serial).pro;
      return pro === undefined || pro === false ? undefined : pro.measured;
    };
    let last = measured();
    let fresh = 0;
    for (let waited = 0; waited < NEW_MEASUREMENT_LIMIT_MS && fresh < 2; waited += NEW_MEASUREMENT_STEP_MS) {
      await this.sleep(NEW_MEASUREMENT_STEP_MS);
      const now = measured();
      if (now !== last) {
        last = now;
        fresh += 1;
      }
    }
  }

  async setCamera(
    agent: AgentSession,
    serial: string | undefined,
    input: FriendlyCameraSettings,
  ): Promise<CameraChangeAnswer> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.change === undefined) throw new AgentError("Camera settings aren't available in this Ghosthands build.");
    const device = await this.resolveDevice(serial, agent);
    const { state, pro } = this.proStateFor(device.serial);
    let change: ProChange;
    let targetFacing: CameraFacing;
    try {
      change = friendlyToProChange(input, {
        lenses: pro.lenses,
        currentLens: pro.settings.lens,
        facing: state.cameraFacing ?? "back",
      });
      targetFacing = lensFacing(pro.lenses, change.lens ?? pro.settings.lens, state.cameraFacing ?? "back");
    } catch (error) {
      throw new AgentError(error instanceof Error ? error.message : String(error));
    }
    let ok = false;
    try {
      await this.requireCameraAccess(agent, device.serial, capabilityForFacing(targetFacing));
      this.assertNotPaused(agent);
      const settings = await camera.change(device.serial, change);
      await this.waitForNewMeasurement(device.serial);
      const after = camera.state(device.serial);
      const current = after.pro !== undefined && after.pro !== false ? after.pro : pro;
      ok = true;
      return {
        device,
        settings,
        lenses: current.lenses,
        ...(current.measured === undefined ? {} : { measured: current.measured }),
      };
    } finally {
      this.record(
        agent,
        device,
        "set_camera",
        summarize("set_camera", { ...input }),
        ok,
      );
    }
  }

  async takePhoto(
    agent: AgentSession,
    serial: string | undefined,
    request: PhotoRequest,
    previewMaxSide?: number,
    skipAccess = false,
  ): Promise<CameraPhotoAnswer> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.photo === undefined) throw new AgentError("Camera photos aren't available in this Ghosthands build.");
    const device = await this.resolveDevice(serial ?? camera.state().serial, agent);
    const { state, pro } = this.proStateFor(device.serial);
    const facing = lensFacing(pro.lenses, pro.settings.lens, state.cameraFacing ?? "back");
    let outcome: CameraPhotoOutcome | undefined;
    try {
      if (!skipAccess) await this.requireCameraAccess(agent, device.serial, capabilityForFacing(facing));
      this.assertNotPaused(agent);
      outcome = await camera.photo(device.serial, request, previewMaxSide);
      this.assertNotPaused(agent);
      return { device, ...outcome, lenses: pro.lenses };
    } finally {
      this.record(
        agent,
        device,
        "take_photo",
        summarize("take_photo", {
          format: request.format,
          count: request.count,
          ...(request.bracket === undefined ? {} : { bracket: request.bracket }),
        }),
        outcome !== undefined,
        MAIN_DISPLAY,
        outcome?.preview?.jpeg,
      );
    }
  }

  async recordCamera(agent: AgentSession, serial: string | undefined, action: "start" | "stop"): Promise<CameraRecordAnswer> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.recordStart === undefined || camera.recordStop === undefined) {
      throw new AgentError("Camera recording isn't available in this Ghosthands build.");
    }
    const device = await this.resolveDevice(serial ?? camera.state().serial, agent);
    if (action === "start") {
      const { state, pro } = this.proStateFor(device.serial);
      const facing = lensFacing(pro.lenses, pro.settings.lens, state.cameraFacing ?? "back");
      let ok = false;
      try {
        await this.requireCameraAccess(agent, device.serial, capabilityForFacing(facing));
        this.assertNotPaused(agent);
        const started = await camera.recordStart(device.serial);
        ok = true;
        return { device, action, ...(started.folder === undefined ? {} : { folder: started.folder }) };
      } finally {
        this.record(agent, device, "record_camera", summarize("record_camera", { action }), ok);
      }
    }
    const state = camera.state(device.serial);
    const pro = state.pro !== undefined && state.pro !== false ? state.pro : undefined;
    const facing = pro === undefined ? state.cameraFacing ?? "back" : lensFacing(pro.lenses, pro.settings.lens, state.cameraFacing ?? "back");
    let ok = false;
    try {
      await this.requireCameraAccess(agent, device.serial, capabilityForFacing(facing));
      this.assertNotPaused(agent);
      const stopped = await camera.recordStop(device.serial);
      ok = true;
      return { device, action, files: stopped.files };
    } finally {
      this.record(agent, device, "record_camera", summarize("record_camera", { action }), ok);
    }
  }

  /** One picture from a running camera. It never starts a camera; start_camera does that, with its own prompt. */
  async cameraPicture(
    agent: AgentSession,
    serial: string | undefined,
    wanted?: CameraFacing,
  ): Promise<{
    readonly device: Device;
    readonly facing: CameraFacing;
    readonly jpeg: Uint8Array;
    readonly width: number;
    readonly height: number;
  }> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.picture === undefined || camera.isLive === undefined) {
      throw new AgentError("Camera pictures aren't available in this Ghosthands build.");
    }
    const device = await this.resolveDevice(serial ?? camera.state().serial, agent);
    const live = (["back", "front"] as const).filter((facing) => camera.isLive?.(device.serial, facing) === true);
    const facing = wanted ?? live[0];
    if (facing === undefined || !live.includes(facing)) {
      throw new AgentError(
        `The ${facing === undefined ? "camera" : `${facing} camera`} of ${displayName(device)} is not running. Start it with start_camera first.`,
      );
    }
    let picture: Uint8Array | undefined;
    try {
      await this.requireCameraAccess(agent, device.serial, facing === "front" ? "front_camera" : "back_camera");
      this.assertNotPaused(agent);
      const taken = await camera.picture(device.serial, facing);
      this.assertNotPaused(agent);
      picture = taken.jpeg;
      return { device, facing, ...taken };
    } finally {
      this.record(agent, device, "camera_picture", summarize("camera_picture", {}), picture !== undefined, MAIN_DISPLAY, picture);
    }
  }

  /** Records a few seconds of the phone's microphone or sound, starting audio-only mode when nothing runs. */
  async listen(agent: AgentSession, serial: string | undefined, options: ListenOptions = {}): Promise<SoundClip> {
    return this.hear(agent, serial, options, "listen");
  }

  /** Listens like listen and writes down what was said, on this PC. */
  async transcribe(
    agent: AgentSession,
    serial: string | undefined,
    options: ListenOptions & { readonly language?: string } = {},
  ): Promise<Omit<SoundClip, "wav" | "peak"> & Transcript & { readonly silent: boolean }> {
    const recognition = this.recognition();
    const { wav, peak, ...clip } = await this.hear(agent, serial, options, "transcribe", () => recognition.prepareSpeech());
    // Whisper hears words even in silence.
    if (peak < SILENT_PEAK) return { ...clip, text: "", unsure: false, silent: true };
    const words = await this.plainly(() => recognition.transcribe(wav, clip.seconds, options.language));
    this.assertNotPaused(agent);
    return { ...clip, ...words, silent: false };
  }

  private recognition(): NonNullable<HubDeps["recognition"]> {
    const { recognition } = this.deps;
    if (recognition === undefined) throw new AgentError("Text and speech recognition isn't available in this Ghosthands build.");
    return recognition;
  }

  /** Passes the message of any error on to the agent. */
  private async plainly<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw error instanceof AgentError ? error : new AgentError(error instanceof Error ? error.message : String(error));
    }
  }

  /** Every line of text in the picture, or in one part of it. */
  async readText(
    agent: AgentSession,
    serial: string | undefined,
    area?: Area,
    display?: string,
  ): Promise<{ readonly device: Device; readonly lines: readonly ScreenLine[] }> {
    return this.act(
      agent,
      serial,
      "view",
      "read_text",
      { part: area !== undefined },
      async (device, activeDisplay) => {
        const shot = await this.ensureShotSize(device.serial, activeDisplay);
        const video = this.sizeOf(device.serial, activeDisplay);
        if (video === undefined) throw new AgentError("The screen is not running. Open it and try again.");
        const [left, top, across, down] = area ?? [0, 0, 1, 1];
        const scale = Math.min(1, Math.sqrt(MAX_READ_PIXELS / (video.width * across * video.height * down)));
        const width = Math.max(8, Math.floor(video.width * across * scale));
        const height = Math.max(8, Math.floor(video.height * down * scale));
        const [picture] = await this.look(device.serial, activeDisplay, [{ area: [left, top, across, down], width, height }]);
        if (picture === undefined) throw new AgentError("The window returned no picture. Try again.");
        const found = await this.plainly(() => this.recognition().lines(picture));
        this.assertNotPaused(agent);
        return {
          device,
          lines: found
            .filter((line) => line.text !== "" && line.certainty >= MIN_LINE_CERTAINTY)
            .map((line) => ({
              text: line.text,
              x: Math.round((left + ((line.left + line.width / 2) / width) * across) * shot.width),
              y: Math.round((top + ((line.top + line.height / 2) / height) * down) * shot.height),
              certainty: Math.round(line.certainty * 100) / 100,
            })),
        };
      },
      display === undefined ? undefined : { display },
    );
  }

  private async hear(
    agent: AgentSession,
    serial: string | undefined,
    options: ListenOptions,
    tool: "listen" | "transcribe",
    prepare?: () => Promise<void>,
  ): Promise<SoundClip> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera?.onSound === undefined) throw new AgentError("Listening isn't available in this Ghosthands build.");
    const device = await this.resolveDevice(serial, agent);
    const source = options.source ?? "mic";
    const seconds = options.seconds ?? 5;
    const state = camera.state(device.serial);
    const hasSound = state.running && (source === "mic" ? state.mic : state.phoneSpeaker);
    let ok = false;
    let stopListening: (() => void) | undefined;
    const use: AgentListening = { agentName: agent.nickname, serial: device.serial, source };
    let startedHere = false;
    try {
      await this.requireCameraAccess(agent, device.serial, source === "mic" ? "mic" : "device_audio");
      this.assertNotPaused(agent);
      if (prepare !== undefined) {
        await this.plainly(prepare);
        this.assertNotPaused(agent);
      }
      if (state.running && !hasSound) {
        throw new AgentError(
          `The camera of ${displayName(device)} runs without ${source === "mic" ? "its microphone" : "the phone's sound"}. Stop it, or start it again with audio_source ${source}.`,
        );
      }
      this.soundUses.add(use);
      this.pushState();
      const chunks: Uint8Array[] = [];
      const wanted = soundBytes(seconds);
      let received = 0;
      stopListening = camera.onSound((from, pcm) => {
        if (from !== device.serial || received >= wanted) return;
        chunks.push(pcm.slice(0, wanted - received));
        received += pcm.length;
      });
      if (!state.running) {
        startedHere = true;
        const start = (copySound: boolean): Promise<void> =>
          camera.start(
            {
              ...DEFAULT_CAMERA_SETTINGS,
              serial: device.serial,
              audioOnly: true,
              mic: source === "mic",
              phoneSpeaker: source === "output",
              copySound,
            },
            agent.nickname,
            { toPc: false },
          );
        if (source === "mic") await start(false);
        else {
          // A copy keeps playing for the user. Older phones can't make one, and some apps, such as Spotify, only
          // give silence. Then the sound moves to the PC for these seconds.
          const copied = await start(true).then(
            () => true,
            () => false,
          );
          for (let waited = 0; copied && camera.state(device.serial).running && received < soundBytes(COPY_TRY_SECONDS) && waited < 3000; waited += 100) {
            await this.sleep(100);
            this.assertNotPaused(agent);
            this.assertAgentPhoneAllowed(agent, device.serial);
          }
          if (!copied || isSilent(chunks)) {
            camera.stop(device.serial);
            this.assertNotPaused(agent);
            chunks.length = 0;
            received = 0;
            await start(false);
          }
        }
      }
      // Shown on the screen too, since a session the user started carries no agent name.
      this.cursor(agent, device, MAIN_DISPLAY, "key", [], seconds * 1000, source === "mic" ? "Listening to the microphone" : "Listening to the phone's sound");
      const patience = seconds * 1000 + 8000;
      const enough = (): boolean => received >= wanted;
      for (let waited = 0; !enough() && waited < patience; waited += 100) {
        await this.sleep(100);
        this.assertNotPaused(agent);
        this.assertAgentPhoneAllowed(agent, device.serial);
        if (!camera.state(device.serial).running) break;
      }
      if (received === 0) throw new AgentError("The phone sent no sound. Check that no other app is using it, then try again.");
      const clip = encodeClip(chunks);
      const wav = source === "output" ? louder(clip) : clip;
      ok = true;
      return { device, source, wav, seconds: Math.min(received, wanted) / soundBytes(1), peak: clipPeak(wav) };
    } finally {
      stopListening?.();
      if (this.soundUses.delete(use)) this.pushState();
      if (startedHere) camera.stop(device.serial);
      this.record(agent, device, tool, summarize(tool, { source, seconds }), ok);
    }
  }

  // ---- Maps of normal apps ----

  listMaps(): MapSummary[] {
    return this.deps.maps?.list() ?? [];
  }

  forgetMap(packageName: string): boolean {
    const removedMap = this.deps.maps?.delete(packageName) ?? false;
    const removedWays = this.deps.ways?.deletePackage(packageName) ?? false;
    return removedMap || removedWays;
  }

  /** Walks to a screen an agent has been to before, checking every step. */
  async goTo(
    agent: AgentSession,
    serial: string | undefined,
    destination: string,
    packageName?: string,
  ): Promise<{ readonly device: Device; readonly steps: number; readonly text: string }> {
    return this.act(agent, serial, "control", "go_to", { destination }, async (device, display) => ({
      device,
      ...(await this.walkTo(agent, device, display, destination, packageName)),
    }));
  }

  /** Reaches a goal by replaying a remembered way, or starts recording one for the agent to do once. */
  async achieve(
    agent: AgentSession,
    serial: string | undefined,
    request: AchieveRequest,
  ): Promise<AchieveResult> {
    return this.act(
      agent,
      serial,
      "control",
      "achieve",
      { goal: request.goal },
      async (device, display) => this.achieveOn(agent, device, display, request),
      {
        ok: (result) => result.state !== "stuck",
        summary: (result) =>
          result.state === "done"
            ? result.learned
              ? "reached the goal and saved the way"
              : "reached the goal"
            : result.state === "do_it"
              ? "started learning a way to the goal"
              : "handed the goal back",
      },
    );
  }

  private async achieveOn(
    agent: AgentSession,
    device: Device,
    display: string,
    request: AchieveRequest,
    options: { readonly knownOnly?: boolean } = {},
  ): Promise<AchieveResult> {
    const shot = await this.ensureShotSize(device.serial, display);
    let fresh = await this.readScreen(device.serial, undefined, display);
    // A screen can't be read while it is still moving.
    for (let tries = 0; fresh === undefined && tries < 3; tries++) {
      await this.sleep(500);
      this.assertGestureAllowed(agent, device);
      fresh = await this.readScreen(device.serial, undefined, display);
    }
    if (fresh === undefined) throw new AgentError("The screen's elements couldn't be read. Use a screenshot instead.");
    const current: ScreenNodes = { nodes: fresh.nodes, size: fresh.size, events: fresh.events };
    const ways = this.deps.ways;
    const recorder = this.wayRecorder;
    const key =
      ways === undefined
        ? undefined
        : goalKey(
            {
              goal: request.goal,
              ...(request.package === undefined ? {} : { package: request.package }),
              doneWhen: request.doneWhen,
              ...(request.values === undefined ? {} : { values: request.values }),
            },
            ways.salt,
          );
    const result = (
      state: AchieveResult["state"],
      steps: number,
      learned: boolean,
      reason: string | undefined,
    ): AchieveResult => ({
      device,
      state,
      steps,
      learned,
      ...(reason === undefined ? {} : { reason }),
      text: this.listingFor(agent, device, display, current.nodes, current.size ?? deviceSizeOf(current.nodes), shot),
    });
    if (doneHolds(current.nodes, request.package, request.doneWhen)) {
      if (recorder !== undefined && key !== undefined && recorder.has(agent.id, device.serial, key)) {
        const finished = recorder.finish(agent.id, device.serial, key, current.nodes);
        return result("done", finished.steps, finished.learned, finished.reason);
      }
      return result("done", 0, false, undefined);
    }
    const knownOnly = options.knownOnly === true;
    if (ways === undefined || key === undefined || (knownOnly && ways.get(key) === undefined)) {
      if (knownOnly) {
        throw new AgentError("Ghosthands doesn't know a way to do this yet. Let an agent do it once.");
      }
      throw new AgentError("Remembered ways aren't available in this Ghosthands build.");
    }
    if (recorder === undefined) {
      throw new AgentError("Remembered ways aren't available in this Ghosthands build.");
    }
    const remembered = ways.get(key);
    if (remembered !== undefined) {
      recorder.cancel(agent.id, device.serial);
      const save = knownOnly ? undefined : this.deps.recordRuns?.();
      const size = current.size ?? deviceSizeOf(current.nodes);
      const trace =
        save === undefined || size === undefined
          ? undefined
          : new WayRecording({ ...request, deviceName: device.model ?? "Android device", size, now: () => this.now().getTime() });
      const keep = (state: RecordingState, message?: string): void => {
        const recording = trace?.finish(state, message);
        if (recording === undefined || save === undefined) return;
        try {
          save(recording);
        } catch {
          // A recording that can't be saved must not change what the agent gets back.
        }
      };
      try {
        const replayed = await this.replayWay(
          agent,
          device,
          display,
          remembered,
          request,
          current,
          shot,
          ways.salt,
          key,
          trace,
          !knownOnly,
        );
        if (knownOnly && replayed.state !== "done") {
          this.wayRecorder?.cancel(agent.id, device.serial);
          throw new AgentError(replayed.reason ?? "Ghosthands doesn't know a way to do this yet. Let an agent do it once.");
        }
        keep(replayed.state === "done" ? "done" : replayed.reason === HANDS_BACK_REASON ? "risky" : "stuck", replayed.reason);
        return replayed;
      } catch (error) {
        keep(error instanceof AgentError ? "cancelled" : "error", error instanceof Error ? error.message : String(error));
        throw error;
      }
    }
    if (knownOnly) {
      throw new AgentError("Ghosthands doesn't know a way to do this yet. Let an agent do it once.");
    }
    recorder.begin(agent.id, device.serial, {
      goalKey: key,
      packageName: request.package ?? frontPackage(current.nodes) ?? "",
      values: request.values ?? {},
    });
    return result("do_it", 0, false, undefined);
  }

  private listingFor(
    agent: AgentSession,
    device: Device,
    display: string,
    nodes: readonly UiNode[],
    deviceSize: Size | undefined,
    shot: Size,
  ): string {
    const size = deviceSize ?? deviceSizeOf(nodes) ?? shot;
    const tree = this.androidSession(device.serial, display).formatTree(nodes, size, shot);
    this.uiElements.set(elementKey(agent.id, device.serial, display), tree.elements);
    return tree.text;
  }

  private stuckAt(
    agent: AgentSession,
    device: Device,
    display: string,
    reason: string,
    steps: number,
    current: ScreenNodes,
    shot: Size,
  ): AchieveResult {
    return {
      device,
      state: "stuck",
      steps,
      learned: false,
      reason,
      text: this.listingFor(agent, device, display, current.nodes, current.size ?? deviceSizeOf(current.nodes), shot),
    };
  }

  private replayDone(
    agent: AgentSession,
    device: Device,
    display: string,
    current: ScreenNodes,
    steps: number,
    shot: Size,
  ): AchieveResult {
    return {
      device,
      state: "done",
      steps,
      learned: false,
      text: this.listingFor(agent, device, display, current.nodes, current.size ?? deviceSizeOf(current.nodes), shot),
    };
  }

  private async replayWay(
    agent: AgentSession,
    device: Device,
    display: string,
    way: Way,
    request: AchieveRequest,
    start: ScreenNodes,
    shot: Size,
    salt: string,
    key: string,
    trace: WayRecording | undefined,
    allowLearn = true,
  ): Promise<AchieveResult> {
    let current = start;
    let steps = 0;
    let replayed = 0;
    trace?.saw(start.nodes);
    const done = (at: ScreenNodes, count: number): AchieveResult => {
      trace?.saw(at.nodes);
      return this.replayDone(agent, device, display, at, count, shot);
    };
    const stuck = (
      reason: string,
      at: ScreenNodes,
      count: number,
      handsBack = false,
      seedCount = count,
    ): AchieveResult => {
      trace?.saw(at.nodes);
      if (handsBack) return this.stuckAt(agent, device, display, reason, count, at, shot);
      if (!allowLearn) return this.stuckAt(agent, device, display, reason, count, at, shot);
      this.wayRecorder?.cancel(agent.id, device.serial);
      this.wayRecorder?.begin(agent.id, device.serial, {
        goalKey: key,
        packageName: way.package,
        values: request.values ?? {},
        steps: way.steps.slice(0, Math.min(seedCount, MAX_REPLAY_STEPS)),
      });
      return this.stuckAt(
        agent,
        device,
        display,
        `${reason} A new recording started from the steps that worked. Finish the goal, then call achieve again to save the new way and replace the old one.`,
        count,
        at,
        shot,
      );
    };
    this.wayRecorder?.otherActed(device.serial, agent.id);
    const started = await this.replayStartApp(agent, device, display, way, request, current, trace);
    if (started.kind === "done") return done(started.current, 0);
    if (started.kind === "stuck") return stuck(started.reason, started.current, 0, false, 0);
    current = await this.replayFirstPage(agent, device, display, way, started.current, salt, trace);
    if (way.handsBack && way.steps.length === 0) {
      return stuck(HANDS_BACK_REASON, current, 0, true);
    }
    for (const [index, step] of way.steps.entries()) {
      this.assertGestureAllowed(agent, device);
      trace?.saw(current.nodes);
      if (doneHolds(current.nodes, request.package, request.doneWhen)) return done(current, steps);
      if (steps >= MAX_REPLAY_STEPS) {
        return stuck(`The way has more than ${MAX_REPLAY_STEPS} steps. Do it yourself.`, current, steps, false, replayed);
      }
      if (frontPackage(current.nodes) !== way.package) {
        return stuck("Another app came to the front while replaying. Do it yourself.", current, steps, false, replayed);
      }
      this.wayRecorder?.otherActed(device.serial, agent.id);
      const outcome = await this.replayStep(agent, device, display, way.package, request, step, index, current, salt, trace);
      if (outcome.kind === "stuck") {
        return stuck(outcome.reason, outcome.current, steps, outcome.handsBack === true, replayed);
      }
      current = await this.appNodesAgain(agent, device, outcome.current);
      steps += 1;
      if (doneHolds(current.nodes, request.package, request.doneWhen)) return done(current, steps);
      if (frontPackage(current.nodes) !== way.package) {
        return stuck("Another app came to the front while replaying. Do it yourself.", current, steps, false, replayed);
      }
      let changed = screenSignature(current.nodes) !== outcome.before;
      for (let tries = 0; !changed && tries < 5; tries++) {
        await this.sleep(300);
        this.assertGestureAllowed(agent, device);
        current = await this.appNodesAgain(agent, device, await this.settledScreen(device.serial, current.events));
        if (doneHolds(current.nodes, request.package, request.doneWhen)) return done(current, steps);
        if (frontPackage(current.nodes) !== way.package) {
          return stuck("Another app came to the front while replaying. Do it yourself.", current, steps, false, replayed);
        }
        changed = screenSignature(current.nodes) !== outcome.before;
      }
      if (!changed) {
        return stuck(`Step ${steps} didn't change the screen. Do it yourself.`, current, steps, false, replayed);
      }
      replayed = steps;
    }
    if (way.handsBack) return stuck(HANDS_BACK_REASON, current, steps, true);
    return stuck("The way ended without reaching the goal. Do it yourself.", current, steps, false, replayed);
  }

  private async replayStartApp(
    agent: AgentSession,
    device: Device,
    display: string,
    way: Way,
    request: AchieveRequest,
    start: ScreenNodes,
    trace: WayRecording | undefined,
  ): Promise<ReplayStartOutcome> {
    let current = start;
    if (frontPackage(current.nodes) === way.package) return { kind: "ok", current };
    this.assertGestureAllowed(agent, device);
    this.cursor(agent, device, display, "launch", [], 0, way.package);
    trace?.acts("launch", `Open ${way.package}`);
    this.startAppOn(device.serial, display, way.package);
    for (let tries = 0; tries < 8 && frontPackage(current.nodes) !== way.package; tries++) {
      await this.sleep(400);
      this.assertGestureAllowed(agent, device);
      current = await this.settledScreen(device.serial, current.events);
    }
    if (frontPackage(current.nodes) !== way.package) {
      return {
        kind: "stuck",
        current,
        reason: `The app ${way.package} didn't open. Do it yourself.`,
      };
    }
    if (doneHolds(current.nodes, request.package, request.doneWhen)) return { kind: "done", current };
    return { kind: "ok", current };
  }

  /** Between two pages there are moments with no app on the screen, only the status bar. That isn't another app. */
  private async appNodesAgain(agent: AgentSession, device: Device, read: ScreenNodes): Promise<ScreenNodes> {
    let current = read;
    for (let tries = 0; tries < 6 && frontPackage(current.nodes) === undefined; tries++) {
      await this.sleep(400);
      this.assertGestureAllowed(agent, device);
      current = await this.settledScreen(device.serial, current.events);
    }
    return current;
  }

  /** A page can fill up in parts, so an entry that isn't there yet gets a moment before anything is scrolled. */
  private async waitForTarget(
    agent: AgentSession,
    device: Device,
    read: ScreenNodes,
    target: WayTarget,
    salt: string,
    looks: number,
  ): Promise<ScreenNodes> {
    let current = read;
    const app = frontPackage(current.nodes);
    for (let tries = 0; tries < looks && findWayTarget(current.nodes, target, salt).kind === "missing"; tries++) {
      await this.sleep(400);
      this.assertGestureAllowed(agent, device);
      current = await this.appNodesAgain(agent, device, await this.settledScreen(device.serial, current.events));
      if (frontPackage(current.nodes) !== app) break;
    }
    return current;
  }

  /**
   * An app often opens on the page it was left on. Goes back until the way's first entry is there.
   * Text in a field may be a draft, so then it stays where it is.
   */
  private async replayFirstPage(
    agent: AgentSession,
    device: Device,
    display: string,
    way: Way,
    start: ScreenNodes,
    salt: string,
    trace: WayRecording | undefined,
  ): Promise<ScreenNodes> {
    const first = way.steps[0];
    let current = await this.appNodesAgain(agent, device, start);
    if (first?.kind !== "tap") return current;
    current = await this.waitForTarget(agent, device, current, first.target, salt, 3);
    for (let pages = 0; pages < 5 && findWayTarget(current.nodes, first.target, salt).kind === "missing"; pages++) {
      if (frontPackage(current.nodes) !== way.package || holdsDraft(current.nodes)) return current;
      this.assertGestureAllowed(agent, device);
      this.cursor(agent, device, display, "key", [], 0, "achieve");
      trace?.saw(current.nodes);
      trace?.acts("back", "Go back to the first page");
      await this.pressKeyOnScreen(agent, device, display, "back");
      current = await this.appNodesAgain(agent, device, await this.settledScreen(device.serial, current.events));
      if (frontPackage(current.nodes) === way.package) continue;
      // That was the first page already, so it only has to be scrolled.
      trace?.acts("launch", `Open ${way.package}`);
      this.startAppOn(device.serial, display, way.package);
      for (let tries = 0; tries < 8 && frontPackage(current.nodes) !== way.package; tries++) {
        await this.sleep(400);
        this.assertGestureAllowed(agent, device);
        current = await this.settledScreen(device.serial, current.events);
      }
      return current;
    }
    return current;
  }

  private async replayStep(
    agent: AgentSession,
    device: Device,
    display: string,
    wayPackage: string,
    request: AchieveRequest,
    step: WayStep,
    index: number,
    current: ScreenNodes,
    salt: string,
    trace: WayRecording | undefined,
  ): Promise<ReplayStepOutcome> {
    switch (step.kind) {
      case "tap":
        return this.replayTapStep(agent, device, display, wayPackage, step, index, current, salt, trace);
      case "type":
        return this.replayTypeStep(agent, device, display, wayPackage, step, index, current, request, trace);
      case "back":
        return this.replayBackStep(agent, device, display, current, trace);
      case "enter":
        return this.replayEnterStep(agent, device, display, current, trace);
    }
  }

  private async replayTapStep(
    agent: AgentSession,
    device: Device,
    display: string,
    wayPackage: string,
    step: Extract<WayStep, { kind: "tap" }>,
    index: number,
    start: ScreenNodes,
    salt: string,
    trace: WayRecording | undefined,
  ): Promise<ReplayStepOutcome> {
    let current = start;
    current = await this.waitForTarget(agent, device, current, step.target, salt, 5);
    if (frontPackage(current.nodes) !== wayPackage) {
      return { kind: "stuck", current, reason: "Another app came to the front while replaying. Do it yourself." };
    }
    let found = findWayTarget(current.nodes, step.target, salt);
    for (let page = 0; found.kind === "missing" && page < 8; page++) {
      const beforeScroll = screenSignature(current.nodes);
      const a = this.normalizedToVideo(device.serial, display, { x: 0.5, y: 0.75 });
      const b = this.normalizedToVideo(device.serial, display, { x: 0.5, y: 0.35 });
      this.cursor(agent, device, display, "swipe", [a, b], 300, "achieve");
      trace?.saw(current.nodes);
      trace?.acts("scroll", "Scroll down");
      await this.swipeOnScreen(agent, device, display, a, b, 300);
      current = await this.appNodesAgain(agent, device, await this.settledScreen(device.serial, current.events));
      if (frontPackage(current.nodes) !== wayPackage) {
        return {
          kind: "stuck",
          current,
          reason: "Another app came to the front while replaying. Do it yourself.",
        };
      }
      found = findWayTarget(current.nodes, step.target, salt);
      if (found.kind === "missing" && screenSignature(current.nodes) === beforeScroll) break;
    }
    if (found.kind === "missing") {
      return {
        kind: "stuck",
        current,
        reason: `The element for step ${index + 1} isn't on this screen. Do it yourself.`,
      };
    }
    if (found.kind === "ambiguous") {
      return {
        kind: "stuck",
        current,
        reason: `Step ${index + 1} matches more than one element on this screen. Do it yourself.`,
      };
    }
    if (isRiskyNode(current.nodes, found.node)) {
      return { kind: "stuck", current, reason: HANDS_BACK_REASON, handsBack: true };
    }
    if (step.checked !== undefined) {
      const state = checkedStateOf(current.nodes, found.node);
      if (state !== step.checked) {
        return {
          kind: "stuck",
          current,
          reason: "The switch or checkbox is in a different state than when this way was learned. Do it yourself.",
        };
      }
    }
    const deviceSize = current.size ?? deviceSizeOf(current.nodes);
    const video = this.sizeOf(device.serial, display);
    if (deviceSize === undefined || video === undefined) {
      return { kind: "stuck", current, reason: "The screen size couldn't be read. Do it yourself." };
    }
    const point = toDevicePoint(found.point, deviceSize, video);
    await this.askBeforeTap(agent, device, display, point, { nodes: current.nodes, size: deviceSize });
    this.assertGestureAllowed(agent, device);
    const before = screenSignature(current.nodes);
    this.cursor(agent, device, display, "tap", [point], 0, "achieve");
    trace?.saw(current.nodes);
    trace?.acts("tap", tapText(current.nodes, found.node), found.point);
    await this.tapOnScreen(agent, device, display, point);
    return { kind: "ok", before, current: await this.settledScreen(device.serial, current.events) };
  }

  private async replayTypeStep(
    agent: AgentSession,
    device: Device,
    display: string,
    wayPackage: string,
    step: Extract<WayStep, { kind: "type" }>,
    index: number,
    start: ScreenNodes,
    request: AchieveRequest,
    trace: WayRecording | undefined,
  ): Promise<ReplayStepOutcome> {
    const value = request.values?.[step.value];
    if (value === undefined) {
      return {
        kind: "stuck",
        current: start,
        reason: `The way types value "${step.value}", but no such value was given. Do it yourself.`,
      };
    }
    if (hasLineBreak(value)) return { kind: "stuck", current: start, reason: HANDS_BACK_REASON, handsBack: true };
    let current = start;
    let focused = focusedEditField(current.nodes);
    let attempt = 0;
    while (
      focused === undefined ||
      focused.field.id !== step.field.id ||
      focused.field.kind !== step.field.kind
    ) {
      if (attempt >= 4) {
        return {
          kind: "stuck",
          current,
          reason: `The text field for step ${index + 1} isn't focused in the app. Do it yourself.`,
        };
      }
      attempt += 1;
      await this.sleep(300);
      this.assertGestureAllowed(agent, device);
      current = await this.appNodesAgain(agent, device, await this.settledScreen(device.serial, current.events));
      if (frontPackage(current.nodes) !== wayPackage) {
        return {
          kind: "stuck",
          current,
          reason: "Another app came to the front while replaying. Do it yourself.",
        };
      }
      focused = focusedEditField(current.nodes);
    }
    if (focused.password) {
      return { kind: "stuck", current, reason: "The focused field is a password field. Do it yourself." };
    }
    this.assertGestureAllowed(agent, device);
    await this.ensureShotSize(device.serial, display);
    this.assertGestureAllowed(agent, device);
    const before = screenSignature(current.nodes);
    this.cursor(agent, device, display, "text", [], 0, `typing ${[...value].length} characters`);
    trace?.saw(current.nodes);
    trace?.acts("type", `Type the value "${step.value}"`);
    const session = this.androidSession(device.serial, display);
    await session.typeFocused(value, this.androidHooks(agent, device, display, { cursor: false }));
    return { kind: "ok", before, current: await this.settledScreen(device.serial, current.events) };
  }

  private async replayBackStep(
    agent: AgentSession,
    device: Device,
    display: string,
    current: ScreenNodes,
    trace: WayRecording | undefined,
  ): Promise<ReplayStepOutcome> {
    this.assertGestureAllowed(agent, device);
    const before = screenSignature(current.nodes);
    this.cursor(agent, device, display, "key", [], 0, "achieve");
    trace?.acts("back", "Go back");
    await this.pressKeyOnScreen(agent, device, display, "back");
    return { kind: "ok", before, current: await this.settledScreen(device.serial, current.events) };
  }

  private async replayEnterStep(
    agent: AgentSession,
    device: Device,
    display: string,
    current: ScreenNodes,
    trace: WayRecording | undefined,
  ): Promise<ReplayStepOutcome> {
    if (enterIsRisky(current.nodes)) {
      return { kind: "stuck", current, reason: HANDS_BACK_REASON, handsBack: true };
    }
    this.assertGestureAllowed(agent, device);
    const before = screenSignature(current.nodes);
    this.cursor(agent, device, display, "key", [], 0, "achieve");
    trace?.acts("enter", "Press Enter");
    await this.pressKeyOnScreen(agent, device, display, "enter");
    return { kind: "ok", before, current: await this.settledScreen(device.serial, current.events) };
  }

  private async walkTo(
    agent: AgentSession,
    device: Device,
    display: string,
    destination: string,
    packageName?: string,
  ): Promise<{ readonly steps: number; readonly text: string }> {
    const maps = this.deps.maps;
    if (maps === undefined) throw new AgentError("Maps aren't available in this Ghosthands build.");
    const size = await this.ensureShotSize(device.serial, display);
    let read = await this.settledScreen(device.serial, 0);
    if (packageName !== undefined && frontPackage(read.nodes) !== packageName) {
      this.cursor(agent, device, display, "launch", [], 0, packageName);
      this.startAppOn(device.serial, display, packageName);
      for (let tries = 0; tries < 8 && frontPackage(read.nodes) !== packageName; tries++) {
        await this.sleep(400);
        this.assertGestureAllowed(agent, device);
        read = await this.settledScreen(device.serial, read.events);
      }
    }
    const app = frontPackage(read.nodes);
    const map = app === undefined ? undefined : maps.get(app);
    const places = map === undefined ? new Set<number>() : placesFor(map, destination);
    if (map === undefined || places.size === 0) {
      throw new AgentError(
        `No agent has been to "${destination}" in ${app ?? "this app"} yet. Walk there once with ui_tree and tap_element, then go_to knows the way.`,
      );
    }
    const where = (nodes: readonly UiNode[]): number | undefined => {
      const seen = printOf(nodes, map.salt);
      return seen === undefined ? undefined : recognise(map, seen)?.id;
    };
    let steps = 0;
    let looks = 0;
    for (let at = where(read.nodes); at === undefined || !places.has(at); at = where(read.nodes)) {
      const way = at === undefined ? undefined : route(map, at, places)?.[0];
      if (way === undefined && looks < WALK_LOOKS) {
        // An app that has just opened shows an empty page first.
        looks++;
        await this.sleep(400);
        this.assertGestureAllowed(agent, device);
        read = await this.settledScreen(device.serial, read.events);
        continue;
      }
      if (way === undefined) {
        throw new AgentError(
          `There is no known way to "${destination}" from this screen, after ${steps} ${steps === 1 ? "step" : "steps"}. Open the app's first screen with launch_app and try again, or go on with ui_tree.`,
        );
      }
      if (steps >= MAX_WALK) throw new AgentError(`Stopped after ${steps} steps without reaching "${destination}". Go on with ui_tree.`);
      steps++;
      looks = 0;
      read = await this.walk(agent, device, display, read, way, map.salt, destination);
      // Slow screens arrive late. A wrong one is recognised as itself, and the loop plans anew from there.
      for (let tries = 0; tries < 5 && where(read.nodes) !== way.to && (where(read.nodes) ?? at) === at; tries++) {
        await this.sleep(300);
        read = await this.settledScreen(device.serial, read.events);
      }
      if (where(read.nodes) === at) throw new AgentError(`Step ${steps} on the way to "${destination}" had no effect. Go on with ui_tree.`);
    }
    const deviceSize = read.size ?? size;
    const tree = this.androidSession(device.serial, display).formatTree(read.nodes, deviceSize, size);
    this.uiElements.set(elementKey(agent.id, device.serial, display), tree.elements);
    return { steps, text: tree.text };
  }

  /** One step of a walk: finds the entry, scrolling down if needed, and taps it. */
  private async walk(
    agent: AgentSession,
    device: Device,
    display: string,
    from: ScreenNodes,
    way: MapWay,
    salt: string,
    destination: string,
  ): Promise<ScreenNodes> {
    const label = `go to ${destination}`;
    if (way.by === "back") {
      this.assertGestureAllowed(agent, device);
      this.cursor(agent, device, display, "key", [], 0, label);
      await this.pressKeyOnScreen(agent, device, display, "back");
      return this.settledScreen(device.serial, from.events);
    }
    let read = from;
    let point = findTarget(read.nodes, way.by, salt);
    for (let page = 0; point === undefined && page < 8; page++) {
      const before = screenTexts(read.nodes);
      const a = this.normalizedToVideo(device.serial, display, { x: 0.5, y: 0.75 });
      const b = this.normalizedToVideo(device.serial, display, { x: 0.5, y: 0.35 });
      this.cursor(agent, device, display, "swipe", [a, b], 300, label);
      await this.swipeOnScreen(agent, device, display, a, b, 300);
      read = await this.settledScreen(device.serial, read.events);
      point = findTarget(read.nodes, way.by, salt);
      if (screenTexts(read.nodes) === before) break;
    }
    const video = this.sizeOf(device.serial, display);
    if (point === undefined || video === undefined || read.size === undefined) {
      throw new AgentError(`The entry that led to "${destination}" isn't on this screen any more. Go on with ui_tree, and the new way is learned.`);
    }
    const p = toDevicePoint(point, read.size, video);
    await this.askBeforeTap(agent, device, display, p, { nodes: read.nodes, size: read.size });
    this.mapRecorder?.before(device.serial, read.nodes, point);
    this.cursor(agent, device, display, "tap", [p], 0, label);
    await this.tapOnScreen(agent, device, display, p);
    return this.settledScreen(device.serial, read.events);
  }

  /** The screen after it changed and calmed down. */
  private async settledScreen(serial: string, events: number | undefined): Promise<ScreenNodes> {
    if (events === undefined) await this.sleep(700);
    const read = await this.readScreen(
      serial,
      events === undefined || events === 0 ? undefined : { after: events, firstMs: 1200, quietMs: 200, maxMs: 2500 },
    );
    if (read === undefined) throw new AgentError("The screen's elements couldn't be read. Use a screenshot instead.");
    return read;
  }

  // ---- App adapters ----

  /** A new frame arrived for one screen, so fast rules can look on it. */
  noteScreenFrame(serial: string, display: string): void {
    const listeners = this.screenFrameListeners.get(`${serial}\u0000${display}`);
    if (listeners === undefined) return;
    const at = this.now().getTime();
    for (const listener of listeners) listener(at);
  }

  private subscribeScreenFrame(serial: string, display: string, listener: (at: number) => void): () => void {
    const key = `${serial}\u0000${display}`;
    const listeners = this.screenFrameListeners.get(key) ?? new Set<(at: number) => void>();
    this.screenFrameListeners.set(key, listeners);
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener)) return;
      if (listeners.size === 0) this.screenFrameListeners.delete(key);
    };
  }

  private adapterService(): AdapterService {
    if (this.adapters === undefined) throw new AgentError("App adapters aren't available in this Ghosthands build.");
    return this.adapters;
  }

  /** Adapter problems are things the agent can fix, so they reach it in their own words. */
  private async withAdapters<T>(work: (adapters: AdapterService) => T | Promise<T>): Promise<T> {
    const adapters = this.adapterService();
    try {
      return await work(adapters);
    } catch (error) {
      throw error instanceof AgentError ? error : new AgentError(error instanceof Error ? error.message : String(error));
    }
  }

  private helpersWaiting(): number {
    return this.deps.writtenHelpers?.store.waiting() ?? 0;
  }

  /** The written helpers and their locked room, for tools outside the phone path. */
  writtenHelperService():
    | {
        readonly store: HelperStore;
        readonly room: HelperRoom;
        open(agent: AgentSession, scope: string, browserId: string, host: DriverHelperHost): DriverHelper;
      }
    | undefined {
    const written = this.deps.writtenHelpers;
    if (written === undefined) return undefined;
    return {
      ...written,
      open: (agent, scope, browserId, host) =>
        this.helpers.openDriver(
          scope,
          { agentId: agent.id, agentName: agent.nickname, slot: agent.slot, serial: browserId, deviceName: browserId },
          host,
        ),
    };
  }

  /** The user allowed or removed a helper. Running copies of the old one end. */
  helpersChanged(packageName?: string): void {
    if (packageName !== undefined) this.helpers.restart(packageName);
    this.deps.send({ kind: "helpers", cards: this.helpers.cards(), waiting: this.helpersWaiting() });
  }

  helperSummaries(): AdapterSummary[] {
    return this.helpers.summaries();
  }

  /** Keeps a helper an agent wrote. It only runs after the user allowed exactly this version. */
  async saveHelper(
    agent: AgentSession,
    serial: string | undefined,
    helper: { readonly scope?: string | undefined; readonly package?: string | undefined; readonly [key: string]: unknown },
  ): Promise<{ readonly name: string; readonly allowed: boolean; readonly scope: string; readonly yolo: boolean }> {
    const where = helper.scope ?? helper.package ?? "";
    return this.actPc(
      agent,
      "view",
      "save_helper",
      helper.scope === undefined ? { package: helper.package } : { scope: helper.scope },
      async () => {
        const store = this.deps.writtenHelpers?.store;
        if (store === undefined) throw new AgentError("Written helpers aren't available in this copy of Ghosthands.");
        if (this.helpers.builtIn(where)) throw new AgentError("This app already has a built-in helper. Use read_state.");
        try {
          const madeBy = agent.id === "user" ? "you" : agent.nickname;
          const saved = store.propose(helper, madeBy, this.now().toISOString().slice(0, 10));
          let allowed = saved.allowed;
          if (
            !allowed &&
            agent.id !== "user" &&
            this.levels.state().helpersInYolo &&
            this.policyOf(agent).level === "yolo"
          ) {
            const choice = saved.helper.scope !== undefined
              ? { scope: saved.helper.scope, hash: saved.helper.hash }
              : { package: saved.helper.package ?? "", hash: saved.helper.hash };
            try {
              store.allowByYolo(choice, madeBy);
              allowed = true;
            } catch {
              // Another agent's waiting version, or a changed one: it stays waiting for the user.
              allowed = false;
            }
          }
          const found = helperSourceScope(saved.helper);
          const scope = found === undefined ? where : formatScope(found);
          const yolo = allowed && store.allowed(scope)?.allowedBy === "yolo";
          return { name: saved.helper.name, allowed, scope, yolo };
        } catch (error) {
          throw new AgentError(error instanceof Error ? error.message : String(error));
        }
      },
      serial === undefined ? undefined : { serial },
    );
  }

  /** The helper for the app in front, if there is one. Helpers work on the main screen only. */
  private async helperFor(agent: AgentSession, device: Device, display: string, adapters: AdapterService): Promise<Helper | undefined> {
    if (display !== MAIN_DISPLAY) return undefined;
    const front = await adapters.front(device.serial, display);
    if (front === undefined) return undefined;
    if (!this.helpers.has(front)) {
      if (this.deps.writtenHelpers?.store.waitsFor(front) === true && !adapters.list().some((adapter) => adapter.package === front)) {
        throw new AgentError("The helper for this app waits for the user's OK. Ask them to look at it in Settings, Apps.");
      }
      return undefined;
    }
    return this.helpers.open(
      front,
      { agentId: agent.id, agentName: agent.nickname, slot: agent.slot, serial: device.serial, deviceName: displayName(device) },
      {
        now: () => this.now().getTime(),
        sleep: this.sleep,
        nodes: async () => (await this.readScreen(device.serial))?.nodes,
        screen: () => this.readScreen(device.serial),
        look: (areas) => this.look(device.serial, display, areas),
        size: () => this.sizeOf(device.serial, display),
      },
    );
  }

  listAdapters(): AdapterSummary[] {
    return this.adapters?.list() ?? [];
  }

  private knowledgeStore(): KnowledgeStore {
    if (this.deps.knowledge === undefined) throw new AgentError("Knowledge isn't available in this copy of Ghosthands.");
    return this.deps.knowledge;
  }

  private async makerOf(serial: string): Promise<string | undefined> {
    const known = this.makers.get(serial);
    if (known !== undefined) return known;
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "getprop", "ro.product.manufacturer"], { timeoutMs: 3000 });
      const maker = output.toString("utf8").trim();
      if (maker === "") return undefined;
      this.makers.set(serial, maker);
      return maker;
    } catch {
      // Without the maker, everything else still applies.
      return undefined;
    }
  }

  private async frontApp(serial: string, display: string): Promise<string | undefined> {
    return display === MAIN_DISPLAY ? parseForegroundApp(await this.dumpSystem(serial, "window"))?.app : undefined;
  }

  /** A few lines for an agent that just opened an app. It never stops the app from opening. */
  async knowledgeBrief(serial: string, packageName: string): Promise<string | undefined> {
    if (this.deps.knowledge === undefined) return undefined;
    try {
      return briefText(this.deps.knowledge.for(packageName, await this.makerOf(serial)));
    } catch {
      return undefined;
    }
  }

  /** A few lines about a website or program, once per agent and session, read from memory. */
  knowledgeBriefForScope(agent: AgentSession, rawScope: string | undefined, kind: "web" | "desktop"): string | undefined {
    if (this.deps.knowledge === undefined || rawScope === undefined) return undefined;
    const scope = scopeFromDriver(rawScope, kind === "web" ? "browser" : "desktop", kind);
    if (scope === undefined || scope.kind !== kind) return undefined;
    const key = formatScope(scope);
    const seen = this.briefed.get(agent.id);
    if (seen?.has(key) === true) return undefined;
    let brief: string | undefined;
    try {
      brief = briefText(this.deps.knowledge.forScope(key));
    } catch {
      return undefined;
    }
    if (brief === undefined) return undefined;
    const next = seen ?? new Set<string>();
    next.add(key);
    this.briefed.set(agent.id, next);
    return brief;
  }

  private async knowledgeScopeFor(
    agent: AgentSession,
    request: { readonly scope?: string | undefined; readonly browser?: string | undefined; readonly app?: string | undefined },
  ): Promise<Scope | undefined> {
    const given = [request.scope, request.browser, request.app].filter((value) => value !== undefined).length;
    if (given > 1) throw new AgentError("Give only one of scope, browser or app.");
    if (request.scope !== undefined) {
      const parsed = parseScope(request.scope);
      if (parsed === undefined) throw new AgentError("That isn't a scope. Use android:com.example, web:example.com or desktop:notepad.exe.");
      return parsed;
    }
    if (request.browser !== undefined) {
      if (this.browserScope === undefined) throw new AgentError("Browsers aren't available in this copy of Ghosthands.");
      let raw: string | undefined;
      try {
        raw = await this.browserScope(agent, request.browser);
      } catch (error) {
        throw new AgentError(error instanceof Error ? error.message : String(error));
      }
      if (raw === undefined) throw new AgentError(`${request.browser} has no website open. Open one with browser_open or give scope, such as web:example.com.`);
      const parsed = scopeFromDriver(raw, "browser");
      if (parsed?.kind !== "web") throw new AgentError(`${request.browser} is not on a website that can be saved.`);
      return parsed;
    }
    if (request.app !== undefined) {
      if (this.desktopScope === undefined) throw new AgentError("Apps on this computer aren't available in this copy of Ghosthands.");
      let raw: string | undefined;
      try {
        raw = await this.desktopScope(agent, request.app);
      } catch (error) {
        throw new AgentError(error instanceof Error ? error.message : String(error));
      }
      if (raw === undefined) throw new AgentError(`${request.app} has no program name that can be saved.`);
      const parsed = scopeFromDriver(raw, "desktop");
      if (parsed?.kind !== "desktop") throw new AgentError(`${request.app} is not a program that can be saved.`);
      return parsed;
    }
    return undefined;
  }

  private knowledgeDevice(scope: Scope | undefined, request: { readonly browser?: string | undefined; readonly app?: string | undefined }): Device {
    if (request.browser !== undefined) {
      return { serial: request.browser, state: "device", model: scope === undefined ? request.browser : scopeLabel(scope) };
    }
    if (request.app !== undefined) {
      return { serial: request.app, state: "device", model: scope === undefined ? request.app : scopeLabel(scope) };
    }
    if (scope?.kind === "web") return { serial: "browser", state: "device", model: scopeLabel(scope) };
    if (scope?.kind === "desktop") return { serial: DESKTOP_SERIAL, state: "device", model: scopeLabel(scope) };
    if (scope !== undefined) return { serial: formatScope(scope), state: "device", model: scopeLabel(scope) };
    return { serial: "knowledge", state: "device", model: "knowledge" };
  }

  async readKnowledge(
    agent: AgentSession,
    serial: string | undefined,
    request: {
      readonly package?: string | undefined;
      readonly search?: string | undefined;
      readonly scope?: string | undefined;
      readonly browser?: string | undefined;
      readonly app?: string | undefined;
    },
    display?: string,
  ): Promise<KnowledgeAnswer> {
    if (request.scope !== undefined || request.browser !== undefined || request.app !== undefined) {
      this.assertNotPaused(agent);
      const store = this.knowledgeStore();
      let scope: Scope | undefined;
      let ok = false;
      const summary = summarize("read_knowledge", { search: request.search !== undefined });
      try {
        scope = await this.knowledgeScopeFor(agent, request);
        if (scope === undefined) throw new AgentError("Give a scope, a browser id or an app id.");
        const packageName = scope.kind === "android" ? { package: scope.target } : {};
        if (request.search !== undefined) {
          const found = searchPages(store.list(), request.search).map(({ page, entry }) => ({ page: pageTitle(page), entry }));
          ok = true;
          return { scope: formatScope(scope), ...packageName, pages: [], found };
        }
        const pages = store.forScope(scope).map(({ text: _text, ...page }) => page);
        ok = true;
        return { scope: formatScope(scope), ...packageName, pages };
      } catch (error) {
        if (error instanceof AgentError) throw error;
        throw new AgentError(error instanceof Error ? error.message : String(error));
      } finally {
        this.record(agent, this.knowledgeDevice(scope, request), "read_knowledge", summary, ok, display ?? MAIN_DISPLAY);
      }
    }
    return this.act(
      agent,
      serial,
      "view",
      "read_knowledge",
      { search: request.search !== undefined },
      async (device, activeDisplay) => {
        const store = this.knowledgeStore();
        if (request.search !== undefined) {
          const found = searchPages(store.list(), request.search).map(({ page, entry }) => ({ page: pageTitle(page), entry }));
          return { pages: [], found };
        }
        const packageName = request.package ?? (await this.frontApp(device.serial, activeDisplay));
        const pages = store.for(packageName, await this.makerOf(device.serial)).map(({ text: _text, ...page }) => page);
        return { ...(packageName === undefined ? {} : { package: packageName }), pages };
      },
      display === undefined ? undefined : { display },
    );
  }

  async saveKnowledge(
    agent: AgentSession,
    serial: string | undefined,
    request: SaveKnowledgeRequest,
    display?: string,
  ): Promise<{ readonly page: string; readonly id: string }> {
    const { about, type } = request;
    const scopeGiven = request.scope !== undefined || request.browser !== undefined || request.app !== undefined;
    if (!scopeGiven && about !== "web" && about !== "desktop") {
      return this.act(
        agent,
        serial,
        "view",
        "save_knowledge",
        // The text itself is on the knowledge page. The list of actions only says that something was saved.
        {
          type,
          about: {
            app: "an app",
            web: "a website",
            desktop: "a program",
            kind: "a kind of app",
            company: "a company's apps",
            maker: "a phone maker",
            everything: "every app",
          }[about],
        },
        async (device, activeDisplay) => {
          const store = this.knowledgeStore();
          const name =
            about === "app"
              ? (request.package ?? (await this.frontApp(device.serial, activeDisplay)))
              : about === "maker"
                ? (request.name ?? (await this.makerOf(device.serial)))
                : (request.name ?? "");
          if (name === undefined) throw new AgentError(about === "app" ? "Ghosthands can't tell which app is open. Give its package." : "The phone didn't say who made it. Give a name.");
          try {
            const { page, id } = store.add(
              { about, name, app: request.package },
              {
                type,
                text: request.text,
                by: agent.id === "user" ? "you" : agent.nickname,
                date: this.now().toISOString().slice(0, 10),
                source: request.source,
                replaces: request.replaces,
              },
            );
            return { page: pageTitle(page), id };
          } catch (error) {
            throw new AgentError(error instanceof Error ? error.message : String(error));
          }
        },
        display === undefined ? undefined : { display },
      );
    }
    this.assertNotPaused(agent);
    const store = this.knowledgeStore();
    const labels: Readonly<Record<KnowledgeScope, string>> = {
      app: "an app",
      web: "a website",
      desktop: "a program",
      kind: "a kind of app",
      company: "a company's apps",
      maker: "a phone maker",
      everything: "every app",
    };
    let scope: Scope | undefined;
    let ok = false;
    let summary = summarize("save_knowledge", { type, about: labels[about] });
    try {
      scope = await this.knowledgeScopeFor(agent, request);
      const entry: NewEntry = {
        type,
        text: request.text,
        by: agent.id === "user" ? "you" : agent.nickname,
        date: this.now().toISOString().slice(0, 10),
        ...(request.source === undefined ? {} : { source: request.source }),
        ...(request.replaces === undefined ? {} : { replaces: request.replaces }),
      };
      if (about === "app" || about === "web" || about === "desktop") {
        let target = scope;
        if (about !== "app" && target !== undefined && target.kind !== about) {
          throw new AgentError(about === "web" ? "That scope isn't a website." : "That scope isn't a program.");
        }
        if (target === undefined && about !== "app") {
          const named = scopeOf(about, request.name ?? "");
          if (named === undefined) {
            throw new AgentError(about === "web" ? "Give a website's host name, such as example.com." : "Give the program's file name, such as notepad.exe.");
          }
          target = named;
        }
        if (target === undefined) throw new AgentError("Give scope, a browser id or an app id.");
        const pageAbout = target.kind === "android" ? "app" : target.kind;
        summary = summarize("save_knowledge", { type, about: labels[pageAbout] });
        const { page, id } = store.add({ about: pageAbout, name: target.target }, entry);
        ok = true;
        return { page: pageTitle(page), id };
      }
      if (about === "kind" || about === "company") {
        const name = request.name ?? "";
        if (name === "") throw new AgentError("Give the name of the kind of app or the company, such as chess or supercell.");
        const { page, id } = store.add(
          {
            about,
            name,
            ...(request.package === undefined ? {} : { app: request.package }),
            ...(scope === undefined ? {} : { scope: formatScope(scope) }),
          },
          entry,
        );
        ok = true;
        return { page: pageTitle(page), id };
      }
      if (about === "maker") {
        if (scope !== undefined && scope.kind !== "android") throw new AgentError("Knowledge about a phone maker only applies to phones.");
        const name = request.name ?? "";
        if (name === "") throw new AgentError("The phone didn't say who made it. Give a name.");
        const { page, id } = store.add({ about, name }, entry);
        ok = true;
        return { page: pageTitle(page), id };
      }
      const { page, id } = store.add({ about: "everything", name: "" }, entry);
      ok = true;
      return { page: pageTitle(page), id };
    } catch (error) {
      if (error instanceof AgentError) throw error;
      throw new AgentError(error instanceof Error ? error.message : String(error));
    } finally {
      this.record(agent, this.knowledgeDevice(scope, request), "save_knowledge", summary, ok, display ?? MAIN_DISPLAY);
    }
  }

  saveAdapter(agent: AgentSession, adapter: unknown): AdapterSummary {
    this.assertNotPaused(agent);
    const adapters = this.adapterService();
    try {
      return adapters.save(adapter, agent.id === "user" ? undefined : agent.nickname);
    } catch (error) {
      throw new AgentError(error instanceof Error ? error.message : String(error));
    }
  }

  async teachAdapter(
    agent: AgentSession,
    serial: string | undefined,
    request: TeachRequest,
    display?: string,
  ): Promise<{ readonly set: string; readonly knows: readonly string[] }> {
    return this.act(
      agent,
      serial,
      "view",
      "teach_adapter",
      { package: request.package, set: request.set },
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const still = this.lastShots.get(`${agent.nickname}\u0000${device.serial}\u0000${activeDisplay}`);
        const knows = await this.withAdapters((adapters) => adapters.teach(device.serial, activeDisplay, request, still));
        return { set: request.set, knows };
      },
      display === undefined ? undefined : { display },
    );
  }

  async readState(agent: AgentSession, serial: string | undefined, seconds: number, display?: string): Promise<AdapterReading> {
    return this.act(
      agent,
      serial,
      "view",
      "read_state",
      {},
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const check = (): void => this.assertWatchAllowed(agent, device);
        return this.withAdapters(async (adapters) => {
          const helper = await this.helperFor(agent, device, activeDisplay, adapters);
          return helper === undefined ? adapters.read(device.serial, activeDisplay, seconds, check) : helper.read(check);
        });
      },
      display === undefined ? undefined : { display },
    );
  }

  async waitState(
    agent: AgentSession,
    serial: string | undefined,
    condition: string,
    timeoutMs: number,
    display?: string,
  ): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }> {
    return this.act(
      agent,
      serial,
      "view",
      "wait_state",
      { condition },
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const check = (): void => this.assertWatchAllowed(agent, device);
        return this.withAdapters(async (adapters) => {
          const helper = await this.helperFor(agent, device, activeDisplay, adapters);
          return helper === undefined
            ? adapters.wait(device.serial, activeDisplay, condition, timeoutMs, check)
            : helper.wait(condition, timeoutMs, check);
        });
      },
      display === undefined ? undefined : { display },
    );
  }

  async doActions(
    agent: AgentSession,
    serial: string | undefined,
    moves: readonly AdapterMove[],
    timeoutMs: number,
    display?: string,
  ): Promise<{ readonly device: Device; readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }> {
    return this.act(
      agent,
      serial,
      "control",
      "do_actions",
      { moves: describeMoves(moves) },
      async (device, activeDisplay) => this.doActionsOn(agent, device, activeDisplay, moves, timeoutMs),
      {
        ok: (result) => result.moves.every((move) => move.ok),
        summary: (result) => describeMoves(result.moves, result.state.package),
        locksItself: true, ...(display === undefined ? {} : { display }) },
    );
  }

  private async doActionsOn(
    agent: AgentSession,
    device: Device,
    activeDisplay: string,
    moves: readonly AdapterMove[],
    timeoutMs: number,
    alreadyLocked = false,
  ): Promise<{ readonly device: Device; readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }> {
    await this.ensureShotSize(device.serial, activeDisplay);
    const hands = this.adapterHands(agent, device, activeDisplay, alreadyLocked);
    const played = await this.withAdapters(async (adapters) => {
      const helper = await this.helperFor(agent, device, activeDisplay, adapters);
      return helper === undefined
        ? adapters.play(device.serial, activeDisplay, moves, timeoutMs, hands)
        : helper.play(moves, timeoutMs, hands);
    });
    return { device, ...played };
  }

  /** Turns rules on or off. One set of rules per screen: new ones replace the old. */
  async setRules(
    agent: AgentSession,
    serial: string | undefined,
    options: { readonly on: boolean; readonly rules?: readonly AdapterRule[] | undefined; readonly seconds: number },
    display?: string,
  ): Promise<{ readonly on: boolean; readonly rules: readonly string[]; readonly until?: string }> {
    return this.act(
      agent,
      serial,
      "control",
      "set_rules",
      { on: options.on },
      async (device, activeDisplay) => {
        const key = `${device.serial}\u0000${activeDisplay}`;
        const running = this.rules.get(key);
        if (running !== undefined && running.agent.id !== agent.id && agent.id !== "user") {
          throw new AgentError(`Rules of ${running.agent.nickname} are running on this screen. Ask the user to stop them first.`);
        }
        running?.stop();
        if (!options.on) return { on: false, rules: [] };
        await this.ensureShotSize(device.serial, activeDisplay);
        const until = this.now().getTime() + options.seconds * 1000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const started = await this.withAdapters((adapters) =>
          adapters.start(device.serial, activeDisplay, options.rules, this.adapterHands(agent, device, activeDisplay), {
            ends: () => this.now().getTime() >= until || !this.rulesAllowed(agent, device, activeDisplay),
            acted: (result) =>
              this.record(
                agent,
                device,
                "set_rules",
                `rule: ${result.do}${result.changed.length === 0 ? "" : ` (${result.changed.join(", ")})`}`,
                result.ok,
                activeDisplay,
              ),
            ended: () => {
              if (timer !== undefined) clearTimeout(timer);
              this.rules.delete(key);
              this.pushState();
            },
          }),
        );
        const info: RunningRules = {
          serial: device.serial,
          display: activeDisplay,
          agentName: agent.nickname,
          slot: agent.slot,
          name: started.adapter.name,
          until: new Date(until).toISOString(),
        };
        this.rules.set(key, { info, agent, stop: started.stop });
        timer = setTimeout(() => started.stop(), Math.max(0, until - this.now().getTime()));
        timer.unref();
        this.pushState();
        return {
          on: true,
          rules: (options.rules ?? started.adapter.rules).map((rule) => `when ${rule.when}, ${rule.do}`),
          until: info.until,
        };
      },
      { locksItself: true, ...(display === undefined ? {} : { display }) },
    );
  }

  /** Runs changed rules against a kept moment of the last five seconds, without touching the phone. */
  async rulesReplay(
    agent: AgentSession,
    serial: string | undefined,
    options: { readonly package?: string | undefined; readonly rules?: readonly AdapterRule[] | undefined; readonly moment?: number | undefined },
    display?: string,
  ): Promise<AdapterReplayResult> {
    return this.act(
      agent,
      serial,
      "view",
      "rules_replay",
      { package: options.package, moment: options.moment ?? 1 },
      async (device, activeDisplay) =>
        this.withAdapters((adapters) =>
          adapters.replay(device.serial, activeDisplay, options.package, options.rules, this.now().getTime(), options.moment ?? 1),
        ),
      display === undefined ? undefined : { display },
    );
  }

  /** Forgets kept rule moments, for one phone or all, when agents lose access. */
  forgetRuleMoments(serial?: string, display?: string): void {
    this.adapters?.forgetMoments(serial, display);
  }

  /** An adapter as text to edit or export. What it learned is only in the export. */
  adapterText(packageName: string, withLearned: boolean): string | undefined {
    return this.adapters?.text(packageName, withLearned);
  }

  /** Saves an adapter the user edited or imported. */
  saveAdapterText(text: string): AdapterSummary {
    return this.adapterService().saveText(text);
  }

  deleteAdapter(packageName: string): boolean {
    return this.adapters?.delete(packageName) ?? false;
  }

  /** Ends rules from the window, for one screen. */
  stopRules(serial: string, display: string): void {
    this.rules.get(`${serial}\u0000${display}`)?.stop();
  }

  /** Ends one agent's rules, or everyone's. */
  private endRules(agentId?: string): void {
    for (const entry of this.rules.values()) if (agentId === undefined || entry.agent.id === agentId) entry.stop();
  }

  private stopRulesForSerial(serial: string): void {
    for (const [key, entry] of this.rules) if (key.startsWith(`${serial}\u0000`)) entry.stop();
  }

  /** Pause, disconnect, a user taking over and the screen stopping end rules for good. */
  private rulesAllowed(agent: AgentSession, device: Device, display: string): boolean {
    if (this.paused || agent.ended === true) return false;
    if (this.control.heldReason(device.serial) !== undefined) return false;
    try {
      this.assertWatchAllowed(agent, device);
      this.assertPhoneWritable(agent, device, "control");
      return this.isRunning(device.serial, display);
    } catch {
      return false;
    }
  }

  private assertWatchAllowed(agent: AgentSession, device: Device): void {
    this.assertNotPaused(agent);
    this.assertAgentPhoneAllowed(agent, device.serial);
  }

  /** An adapter's touches go the same way as an agent's own: checked, one at a time, and drawn. */
  private adapterHands(agent: AgentSession, device: Device, display: string, alreadyLocked = false): AdapterHands {
    const at = ([x, y]: readonly [number, number]): Point => this.normalizedToVideo(device.serial, display, { x, y });
    return {
      check: () => this.assertGestureAllowed(agent, device),
      exclusive: (work) => (alreadyLocked ? work() : this.lockFor(device.serial, display).run(work)),
      tap: async (point, label) => {
        const p = at(point);
        this.cursor(agent, device, display, "tap", [p], 0, label);
        await this.tapOnScreen(agent, device, display, p);
      },
      hold: async (point, ms, label) => {
        const p = at(point);
        this.cursor(agent, device, display, "long_press", [p], ms, label);
        await this.longPressOn(agent, device, display, p, ms);
      },
      swipe: async (from, to, ms, label) => {
        const [a, b] = [at(from), at(to)];
        this.cursor(agent, device, display, "swipe", [a, b], ms, label);
        await this.swipeOnScreen(agent, device, display, a, b, ms);
      },
      type: async (text, label) => {
        this.assertGestureAllowed(agent, device);
        this.cursor(agent, device, display, "text", [], 0, label);
        const session = this.androidSession(device.serial, display);
        await session.typeFocused(text, this.androidHooks(agent, device, display, { cursor: false }));
      },
      key: async (key, label) => {
        this.assertGestureAllowed(agent, device);
        this.cursor(agent, device, display, "key", [], 0, label);
        const session = this.androidSession(device.serial, display);
        await session.pressKey(key, this.androidHooks(agent, device, display, { cursor: false }));
      },
      goTo: async (destination) => {
        await this.walkTo(agent, device, display, destination);
      },
    };
  }

  /** Asks the window for boxes of the live picture. */
  private async look(serial: string, display: string, areas: readonly LookArea[], still?: string): Promise<readonly Crop[]> {
    const data = await this.requestCapture((id) => ({
      kind: "look",
      id,
      serial,
      display,
      areas,
      ...(still === undefined ? {} : { still }),
    }));
    const crops: Crop[] = [];
    let offset = 0;
    for (const { width, height } of areas) {
      const length = width * height * 4;
      crops.push({ width, height, data: data.subarray(offset, offset + length) });
      offset += length;
    }
    if (offset !== data.length) throw new AgentError("The window returned a picture of the wrong size.");
    return crops;
  }

  // ---- Game controls ----

  /** The user's game controls, without positions or keys. */
  listGameProfiles(): GameProfileSummary[] {
    return (this.deps.games?.list() ?? []).map((profile) => ({
      name: profile.name,
      package: profile.package,
      ...(profile.orientation === undefined ? {} : { orientation: profile.orientation }),
      controls: profile.controls.map(({ id, label, kind }) => ({ id, label, kind })),
    }));
  }

  /** Uses game controls by label, several at once if asked. Every finger gets its own cursor. */
  async playGame(
    agent: AgentSession,
    serial: string | undefined,
    moves: readonly GameMove[],
    packageName?: string,
    display?: string,
  ): Promise<{ readonly device: Device; readonly package: string; readonly durationMs: number }> {
    return this.act(
      agent,
      serial,
      "control",
      "play_game",
      { moves: describeGameMoves(moves) },
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const played = await this.playGameOn(agent, device, activeDisplay, packageName, moves);
        return { device, ...played };
      },
      display === undefined ? undefined : { display },
    );
  }

  private async playGameOn(
    agent: AgentSession,
    device: Device,
    display: string,
    packageName: string | undefined,
    moves: readonly GameMove[],
    prefix = "",
  ): Promise<{ readonly package: string; readonly durationMs: number }> {
    // Other displays have their own app in front, which the phone reports no simple way to read.
    const open =
      display === MAIN_DISPLAY ? parseForegroundApp(await this.dumpSystem(device.serial, "window"))?.app : undefined;
    const target = packageName ?? open;
    if (target === undefined) throw new AgentError("Say which game with package. list_game_profiles shows them.");
    const profile = this.deps.games?.get(target);
    if (profile === undefined) {
      throw new AgentError(`There are no game controls for ${target}. Ask the user to add them with Game controls on the phone's screen.`);
    }
    if (open !== undefined && open !== target) {
      throw new AgentError(`${profile.name} is not in front, ${open} is. Open it with launch_app first.`);
    }
    const video = this.sizeOf(device.serial, display);
    if (video === undefined) throw new AgentError("The screen is not running. Try again once it is open.");
    let plan: GamePlan;
    try {
      plan = planGameMoves(profile, moves, video);
    } catch (error) {
      throw new AgentError(error instanceof Error ? error.message : String(error));
    }
    const held = new Map<number, Point>();
    const cursors = [...plan.cursors];
    const started = this.now().getTime();
    let elapsed = 0;
    try {
      for (const touch of plan.touches) {
        while (touch.at > elapsed) {
          // Short slices, so a pause or a user taking over lifts the fingers right away.
          const slice = Math.min(100, touch.at - elapsed);
          await this.sleep(slice);
          // Timers run late, so follow the clock when it is ahead.
          elapsed = Math.max(elapsed + slice, Math.min(touch.at, this.now().getTime() - started));
          this.assertGestureAllowed(agent, device);
        }
        this.assertGestureAllowed(agent, device);
        while (cursors[0] !== undefined && cursors[0].at <= touch.at) {
          const cursor = cursors.shift();
          if (cursor !== undefined) {
            this.cursor(agent, device, display, cursor.kind, [...cursor.points], cursor.durationMs, `${prefix}${cursor.label}`);
          }
        }
        const at = { x: touch.x, y: touch.y };
        const pointerId = GAME_POINTER_BASE + touch.finger;
        this.sendInput(device.serial, display, { kind: "touch", action: touch.action, ...at, pointerId });
        if (touch.action === "up") held.delete(pointerId);
        else held.set(pointerId, at);
      }
    } finally {
      for (const [pointerId, at] of held) this.liftTouch(device.serial, display, at, pointerId);
    }
    return { package: target, durationMs: plan.durationMs };
  }

  /** Stops the running camera or audio-only session after checking camera permission. */
  async stopCamera(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ readonly stopped: boolean; readonly state: CameraModeState }> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const camera = this.deps.camera;
    if (camera === undefined) {
      throw new AgentError("Camera mode isn't available in this Ghosthands build.");
    }
    const state = camera.state(serial);
    if (!state.running) return { stopped: false, state };
    const device = await this.resolveDevice(serial ?? state.serial, agent);
    if (state.serial !== undefined && device.serial !== state.serial) {
      throw new AgentError(`Camera mode is running on ${state.serial}, not ${device.serial}. Pass that serial to stop it.`);
    }
    let ok = false;
    try {
      const capability: Capability =
        state.audioOnly === true
          ? state.mic
            ? "mic"
            : "device_audio"
          : state.cameraFacing === "front"
            ? "front_camera"
            : "back_camera";
      await this.requireCameraAccess(agent, device.serial, capability);
      this.assertNotPaused(agent);
      camera.stop(device.serial);
      ok = true;
      return { stopped: true, state: camera.state(device.serial) };
    } finally {
      this.record(agent, device, "stop_camera", summarize("stop_camera", {}), ok);
    }
  }

  // ---- Phone mic, Phone speaker and phone audio route ----

  private requirePhoneAudio(): PhoneAudioControl {
    if (this.deps.phoneAudio === undefined) {
      throw new AgentError("Phone audio isn't available in this Ghosthands build.");
    }
    return this.deps.phoneAudio;
  }

  /** Reports the audio setup plan. Needs the audio permission because it describes the PC's audio devices. */
  async audioSetupPlan(agent: AgentSession): Promise<AudioSetupPlan> {
    const audio = this.requirePhoneAudio();
    return this.actPc(agent, "device_audio", "audio_setup_plan", {}, () => audio.plan());
  }

  /** Reports phone audio setup, Phone mic and Phone speaker state, and the current output route. */
  async audioStatus(agent: AgentSession, serial: string | undefined): Promise<AudioStatusResult> {
    const audio = this.requirePhoneAudio();
    return this.act(agent, serial, "device_audio", "audio_status", {}, async (device) => {
      const [plan, route] = await Promise.all([audio.plan(), audio.route(device.serial)]);
      const state = audio.state();
      return {
        device,
        plan,
        phoneMic: state.phoneMic,
        phoneSpeaker: state.phoneSpeaker,
        route,
      };
    });
  }

  /** Reports where the phone is playing audio, such as Pixel Buds over Bluetooth. */
  async audioRoute(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ readonly device: Device; readonly route: PhoneAudioRoute }> {
    const audio = this.requirePhoneAudio();
    return this.act(agent, serial, "device_audio", "audio_route", {}, async (device) => ({
      device,
      route: await audio.route(device.serial),
    }));
  }

  /** Starts Phone mic after checking microphone permission. */
  async startPhoneMic(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ readonly device: Device; readonly phoneMic: PhoneMicState }> {
    const audio = this.requirePhoneAudio();
    return this.act(agent, serial, "mic", "start_phone_mic", {}, async (device) => ({
      device,
      phoneMic: await audio.startPhoneMic(device.serial, agent.nickname),
    }));
  }

  /** Stops Phone mic after checking microphone permission. */
  async stopPhoneMic(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{
    readonly device?: Device;
    readonly stopped: boolean;
    readonly phoneMic: PhoneMicState;
  }> {
    const audio = this.requirePhoneAudio();
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const state = audio.state().phoneMic;
    if (!state.running) return { stopped: false, phoneMic: state };
    const target = serial ?? state.serial;
    const result = await this.act(agent, target, "mic", "stop_phone_mic", {}, async (device) => ({
      device,
      phoneMic: await audio.stopPhoneMic(),
    }));
    return { device: result.device, stopped: true, phoneMic: result.phoneMic };
  }

  /** Starts Phone speaker after checking device audio permission. */
  async startPhoneSpeaker(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ readonly device: Device; readonly phoneSpeaker: PhoneSpeakerState }> {
    const audio = this.requirePhoneAudio();
    return this.act(agent, serial, "device_audio", "start_phone_speaker", {}, async (device) => ({
      device,
      phoneSpeaker: await audio.startPhoneSpeaker(device.serial, agent.nickname),
    }));
  }

  /** Stops Phone speaker after checking device audio permission. */
  async stopPhoneSpeaker(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{
    readonly device?: Device;
    readonly stopped: boolean;
    readonly phoneSpeaker: PhoneSpeakerState;
  }> {
    const audio = this.requirePhoneAudio();
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const state = audio.state().phoneSpeaker;
    if (!state.running) return { stopped: false, phoneSpeaker: state };
    const target = serial ?? state.serial;
    const result = await this.act(agent, target, "device_audio", "stop_phone_speaker", {}, async (device) => ({
      device,
      phoneSpeaker: await audio.stopPhoneSpeaker(),
    }));
    return { device: result.device, stopped: true, phoneSpeaker: result.phoneSpeaker };
  }

  // ---- Control, user clicks, screens, rescue and admin ----

  /**
   * Asks the user for a click before a one-shot sensitive action (pairing, file copy,
   * token changes). The prompt is never remembered as always-allow.
   */
  async requireUserClick(
    agent: AgentSession,
    actionId: string,
    title: string,
    capability: Capability,
    serial?: string,
    /** What exactly is asked for, so a late click can't count for something else. */
    details = "",
  ): Promise<void> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertPhoneWritable(agent, this.pcDevice(serial), capability, actionId);
    const answer = await this.askForClick(agent, stepOf(actionId, capability), JSON.stringify([actionId, serial, details]), {
      serial: serial ?? "pc",
      deviceName: serial === undefined ? "this PC" : (this.names.get(serial) ?? serial),
      capability,
      requestTitle: title,
    });
    if (answer === "allow") return;
    if (answer === "deny") {
      throw new AgentError(`The user did not approve ${title} for ${agent.nickname}.`);
    }
    if (answer === "skipped") throw new AgentError(skippedMessage(title));
    throw new AgentError(
      `needs_user: ${title} needs a click from the user in Ghosthands (${actionId}). Ask the user to click it, then try again.`,
    );
  }

  /**
   * Shows a question that is never remembered, and waits a while for the click. The agent's level can answer
   * instead. In YOLO light the question closes when nobody answers, so the agent goes on with the rest.
   */
  private async askForClick(
    agent: AgentSession,
    step: AskedStep,
    request: string,
    prompt: Omit<PermissionPrompt, "id" | "agentName" | "slot" | "verified" | "needsUserClick">,
  ): Promise<ClickAnswer> {
    if (!this.asksBefore(agent, step)) {
      if (step !== "other") {
        const device: Device = { serial: prompt.serial, state: "device", model: prompt.deviceName };
        this.record(agent, device, "went_ahead", `went ahead without asking: ${prompt.requestTitle ?? "a step on the list"}`, true);
      }
      return "allow";
    }
    const key = `${agent.id}\u0000${request}`;
    let entry = Array.from(this.confirmations.values()).find((open) => open.key === key);
    if (entry?.answer !== undefined && this.now().getTime() - entry.answer.at > LATE_CLICK_MS) {
      this.confirmations.delete(entry.id);
      entry = undefined;
    }
    if (entry === undefined) {
      entry = { id: randomUUID(), key, agentId: agent.id, agentName: agent.nickname, step, wake: undefined };
      this.confirmations.set(entry.id, entry);
      this.deps.send({
        kind: "permission",
        prompt: {
          id: entry.id,
          agentName: agent.nickname,
          slot: agent.slot,
          ...(agent.verified === true ? { verified: true } : {}),
          ...prompt,
          needsUserClick: true,
        },
      });
    }
    const asked = entry;
    if (asked.answer === undefined) {
      await new Promise<void>((resolve) => {
        const before = asked.wake;
        const timer = setTimeout(resolve, this.userClickWaitMs);
        asked.wake = () => {
          clearTimeout(timer);
          before?.();
          resolve();
        };
      });
    }
    if (asked.answer === undefined) {
      if (step === "always" || this.policyOf(agent).level !== "yolo_light") return "pending";
      this.dropConfirmation(asked.id);
      return "skipped";
    }
    // One click is for one time, also when the same call waited twice.
    if (!this.confirmations.delete(asked.id)) return "deny";
    return asked.answer.allow ? "allow" : "deny";
  }

  // ---- Browsers that Ghosthands starts ----

  /** Asks once for browsers at all, and once for each website. */
  askForBrowser(agent: AgentSession, capability: "view" | "control", site: string | undefined, session?: string): Promise<CheckResult> {
    const serial = browserSerial(site, session);
    const where = session === undefined ? "browser" : `saved session ${session}`;
    this.names.set(serial, site === undefined ? (session === undefined ? "browsers" : where) : `${site} (${where})`);
    return this.mayUse(agent, serial, capability);
  }

  /** Asks before one press of a button that spends money or deletes something for good. */
  askForBrowserClick(agent: AgentSession, browser: string, tap: NonNullable<PermissionPrompt["tap"]>): Promise<ClickAnswer> {
    return this.askForClick(agent, tap.kind, JSON.stringify(["browser", browser, tap.kind, tap.label, tap.app]), {
      serial: browser,
      deviceName: browser,
      capability: "control",
      site: tap.app,
      requestTitle: `click ${JSON.stringify(tap.label)}`,
      tap,
    });
  }

  /** Asks before an agent says OK to a dialog of a website, or enters something in one. */
  askForBrowserDialog(agent: AgentSession, browser: string, id: string, site: string, dialog: DialogQuestion): Promise<ClickAnswer> {
    return this.askForClick(agent, dialog.risk ?? "other", JSON.stringify(["dialog", browser, id, site, dialog]), {
      serial: browser,
      deviceName: browser,
      capability: "control",
      site,
      requestTitle: "answer a dialog",
      dialog,
    });
  }

  // ---- Apps on this computer ----

  /** Asks once for the desktop at all, and once for each app, by the full path of its program. */
  askForDesktop(agent: AgentSession, capability: "view" | "control", app: string | undefined): Promise<CheckResult> {
    const serial = app === undefined ? DESKTOP_SERIAL : `${DESKTOP_SERIAL}:${app.toLowerCase()}`;
    this.names.set(serial, app === undefined ? "apps on this computer" : `${app.split(/[\\/]/).at(-1) ?? app} (this computer)`);
    return this.mayUse(agent, serial, capability);
  }

  askForDesktopClick(agent: AgentSession, app: string, { kind, label }: { readonly kind: RiskyKind; readonly label: string }): Promise<ClickAnswer> {
    return this.askForClick(agent, kind, JSON.stringify(["desktop", app, kind, label]), {
      serial: DESKTOP_SERIAL,
      deviceName: "this computer",
      capability: "control",
      desktopApp: app,
      requestTitle: `click ${JSON.stringify(label)}`,
      tap: { kind, label, app: "", high: false },
    });
  }

  /** The name shown for a serial, such as a phone's model, when it has been seen. */
  deviceDisplayName(serial: string): string | undefined {
    return this.names.get(serial);
  }

  noteDesktop(agent: AgentSession, app: string, summary: string, ok: boolean, deviceName?: string): void {
    this.lastOther.set(agent, { name: app, tool: "desktop_act" });
    this.record(agent, { serial: app, state: "device", model: deviceName ?? app }, "desktop_act", summary, ok);
  }

  /** Asks before files of this computer go to a website. Counts as posting something. */
  askForBrowserUpload(agent: AgentSession, browser: string, site: string, files: readonly string[]): Promise<ClickAnswer> {
    return this.askForClick(agent, "post", JSON.stringify(["upload", browser, site, files]), {
      serial: browser,
      deviceName: browser,
      capability: "control",
      site,
      requestTitle: `send ${files.length} ${files.length === 1 ? "file" : "files"} to ${site}`,
      files,
    });
  }

  noteBrowser(agent: AgentSession, browser: string, summary: string, ok: boolean, deviceName?: string): void {
    this.lastOther.set(agent, { name: browser, tool: "browser_act" });
    this.record(agent, { serial: browser, state: "device", model: deviceName ?? browser }, "browser_act", summary, ok);
  }

  /** Closes a question whose agent is gone. */
  private dropConfirmation(id: string): void {
    const entry = this.confirmations.get(id);
    if (entry === undefined) return;
    this.confirmations.delete(id);
    entry.answer ??= { allow: false, at: this.now().getTime() };
    this.deps.send({ kind: "permissionDone", id });
    entry.wake?.();
  }

  /**
   * Asks before a tap that does something on the user's list, such as buying or posting. After the click the
   * screen is read again, so the user's yes is only ever used for the button they were asked about.
   */
  private async askIfRisky(
    agent: AgentSession,
    device: Device,
    display: string,
    find: (screen: ScreenNow) => RiskyTap | undefined,
    screen: ScreenNow | undefined,
  ): Promise<void> {
    if (screen === undefined) return;
    if (agent.id === "user" && this.macroRiskAllowed.get(agent) !== false) return;
    const risky = find(screen);
    if (risky === undefined) return;
    if (!this.asksBefore(agent, risky.kind)) {
      this.record(agent, device, "went_ahead", `went ahead without asking: tap ${JSON.stringify(risky.label)}`, true, display);
      return;
    }
    const answer = await this.askForClick(agent, risky.kind, JSON.stringify(["tap", device.serial, display, risky.kind, risky.label, risky.app]), {
      serial: device.serial,
      deviceName: displayName(device),
      capability: "control",
      requestTitle: `tap ${JSON.stringify(risky.label)}`,
      tap: { kind: risky.kind, label: risky.label, app: risky.app, high: risky.y < screen.size.height / 2 },
    });
    const button = `${JSON.stringify(risky.label)} on ${displayName(device)}`;
    if (answer === "deny") {
      throw new AgentError(`The user said no to tapping ${button}. Nothing was tapped. Don't look for another way to do it. Ask the user how to go on.`);
    }
    if (answer === "skipped") throw new AgentError(`${skippedMessage(`tapping ${button}`)} Nothing was tapped.`);
    if (answer === "pending") {
      throw new AgentError(`needs_user: tapping ${button} needs a click from the user in Ghosthands. Nothing was tapped. Tell the user, then make the same call again.`);
    }
    this.assertGestureAllowed(agent, device);
    this.assertAgentPhoneAllowed(agent, device.serial);
    const now = await this.readScreen(device.serial, undefined, display);
    const still = now?.size === undefined ? undefined : find({ nodes: now.nodes, size: now.size });
    if (still?.kind !== risky.kind || still.label !== risky.label || still.app !== risky.app) {
      throw new AgentError(`The user allowed tapping ${button}, but the screen changed before that. Nothing was tapped. Call ui_tree and look first.`);
    }
  }

  /** The elements on screen if the fast helper can read them. Never the slow way, so a tap stays a tap. */
  private async quickScreen(serial: string, display: string): Promise<ScreenNow | undefined> {
    const androidDisplay = display === MAIN_DISPLAY ? 0 : this.deps.screens.androidDisplayId?.(serial, display);
    if (androidDisplay === undefined || this.deps.reader === undefined) return undefined;
    const read = await this.readFast(serial, undefined, androidDisplay);
    if (read === undefined) return undefined;
    const nodes = parseUiDump(read.xml);
    const size = read.size ?? deviceSizeOf(nodes);
    if (nodes.length === 0 || size === undefined) return undefined;
    if (display === MAIN_DISPLAY) this.mapRecorder?.saw(serial, nodes);
    this.rememberTree(serial, display, nodes, read.events);
    return { nodes, size };
  }

  /** A fresh screen read for recording checks, trying the fast helper first and then the slow read. */
  private async screenNow(serial: string, display: string): Promise<ScreenNow | undefined> {
    const fast = await this.quickScreen(serial, display);
    if (fast !== undefined) return fast;
    const read = await this.readScreen(serial, undefined, display);
    if (read === undefined) return undefined;
    const size = read.size ?? deviceSizeOf(read.nodes);
    return size === undefined ? undefined : { nodes: read.nodes, size };
  }

  /** Asks first when the tap at this point of the video would press a risky button. */
  private async askBeforeTap(agent: AgentSession, device: Device, display: string, at: Point, screen: ScreenNow | undefined): Promise<void> {
    const video = this.sizeOf(device.serial, display);
    if (video === undefined) return;
    await this.askIfRisky(agent, device, display, (now) => riskyTapAt(now.nodes, toDevicePoint(at, video, now.size)), screen);
  }

  private pcDevice(serial?: string): Device {
    if (serial === undefined) return { serial: "pc", state: "device", model: "this PC" };
    const name = this.names.get(serial);
    return name === undefined
      ? { serial, state: "device" }
      : { serial, state: "device", model: name };
  }

  private requireRescue(): RescueControl {
    if (this.deps.rescue === undefined) throw new AgentError("Rescue actions aren't available in this Ghosthands build.");
    return this.deps.rescue;
  }

  private requireAdmin(): AdminControl {
    if (this.deps.admin === undefined) throw new AgentError("Token actions aren't available in this Ghosthands build.");
    return this.deps.admin;
  }

  private requireSwitch(): SwitchControl {
    if (this.deps.console === undefined) throw new AgentError("Switch actions aren't available in this Ghosthands build.");
    return this.deps.console;
  }

  private async actPc<T>(
    agent: AgentSession,
    capability: Capability,
    tool: string,
    args: Readonly<Record<string, unknown>>,
    work: () => Promise<T>,
    options: {
      readonly permit?: boolean;
      readonly serial?: string;
      readonly ok?: (result: T) => boolean;
      /** False for reads the window repeats by itself, which are nobody's action. */
      readonly log?: boolean;
    } = {},
  ): Promise<T> {
    this.assertNotPaused(agent);
    if (options.serial !== undefined) this.assertAgentPhoneAllowed(agent, options.serial);
    const device = this.pcDevice(options.serial);
    let ok = false;
    try {
      if (options.permit !== false) await this.permit(agent, device, capability, tool);
      this.assertNotPaused(agent);
      if (options.serial !== undefined) this.assertAgentPhoneAllowed(agent, options.serial);
      const result = await work();
      ok = options.ok === undefined ? true : options.ok(result);
      return result;
    } finally {
      if (options.log !== false) this.record(agent, device, tool, summarize(tool, args), ok);
    }
  }

  async startScreen(
    agent: AgentSession,
    serial: string,
    display?: string,
    options: { readonly keepScreenOff?: boolean } = {},
  ): Promise<Device> {
    const startOptions: ScreenStartOptions | undefined =
      options.keepScreenOff === true ? { keepScreenOff: true } : undefined;
    return this.act(
      agent,
      serial,
      "view",
      "start_screen",
      options.keepScreenOff === true ? { keep_screen_off: true } : {},
      async (device, activeDisplay) => {
        const running = this.isVisible(device.serial, activeDisplay);
        if (!running || startOptions !== undefined) {
          if (!running) {
            const room = this.rooms.get(activeDisplay);
            this.deps.send({
              kind: "openScreen",
              serial: device.serial,
              display: activeDisplay,
              ...(room === undefined ? {} : { room }),
            });
          }
          this.deps.screens.start?.(device.serial, activeDisplay, startOptions);
          await this.waitRunningOn(device.serial, this.deps.screenStartTimeoutMs ?? 45_000, activeDisplay);
        }
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async stopScreen(agent: AgentSession, serial: string, display?: string): Promise<{ readonly ok: true }> {
    return this.act(
      agent,
      serial,
      "view",
      "stop_screen",
      {},
      async (device, activeDisplay) => {
        const virtual = this.virtualDisplays.get(activeDisplay);
        if (virtual !== undefined) {
          if (virtual.serial !== device.serial) {
            throw new AgentError(`Display ${activeDisplay} is on ${virtual.serial}, not ${device.serial}.`);
          }
          this.virtualDisplays.delete(activeDisplay);
        }
        if (activeDisplay === MAIN_DISPLAY) this.deps.screens.stop?.(device.serial);
        else this.deps.screens.stop?.(device.serial, activeDisplay);
        this.closeAndroidSession(device.serial, activeDisplay);
        this.lastTrees.delete(screenKey(device.serial, activeDisplay));
        this.deps.send({ kind: "closeScreen", serial: device.serial, display: activeDisplay });
        return { ok: true as const };
      },
      display === undefined ? undefined : { display },
    );
  }

  async setScreenQuality(
    agent: AgentSession,
    serial: string,
    display: string | undefined,
    quality: "full" | "grid",
  ): Promise<{ readonly ok: true }> {
    return this.act(
      agent,
      serial,
      "view",
      "set_screen_quality",
      { quality },
      async (device, activeDisplay) => {
        const setter = this.deps.screens.setQuality;
        if (setter === undefined) throw new AgentError("Screen quality isn't available in this Ghosthands build.");
        setter(device.serial, activeDisplay, quality);
        return { ok: true as const };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** The orientation a device is set to, for the window's rotate control. */
  orientationFor(serial: string): Promise<DeviceOrientation> {
    return this.orientations.read(serial);
  }

  async setOrientation(
    agent: AgentSession,
    serial: string | undefined,
    orientation: DeviceOrientation,
  ): Promise<{ readonly device: Device; readonly orientation: DeviceOrientation }> {
    return this.act(
      agent,
      serial,
      "control",
      "set_orientation",
      { orientation },
      async (device) => {
        await this.orientations.set(device.serial, orientation);
        return { device, orientation };
      },
    );
  }

  async setOrientationAsUser(
    serial: string,
    orientation: DeviceOrientation,
  ): Promise<{ readonly device: Device; readonly orientation: DeviceOrientation }> {
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    const device = await this.resolveDevice(serial);
    let ok = false;
    try {
      await this.orientations.set(device.serial, orientation);
      ok = true;
      return { device, orientation };
    } finally {
      this.record(user, device, "set_orientation", `rotated the phone to ${orientationLabel(orientation)}`, ok);
    }
  }

  /** Sends one input to several screens as an agent; each target checks pause, hold and control permission. */
  async broadcastInput(
    agent: AgentSession,
    targets: readonly BroadcastTarget[],
    input: BroadcastInput,
  ): Promise<BroadcastOutcome> {
    this.assertNotPaused(agent);
    const summary = broadcastSummary(input);
    const results = await Promise.all(
      targets.map(async (target) => {
        const display = target.display ?? MAIN_DISPLAY;
        let device = this.deviceForRecord(target.serial);
        let ok = false;
        let error: string | undefined;
        try {
          device = await this.resolveDevice(target.serial, agent);
          this.assertControlAvailable(agent, device);
          await this.permit(agent, device, "control", "broadcast_input");
          this.assertControlAvailable(agent, device);
          await this.lockFor(target.serial, display).run(async () => {
            this.assertNotPaused(agent);
            this.wayRecorder?.onControlInput(target.serial, agent.id, "broadcast_input");
            await this.applyBroadcastInput(target.serial, display, input, agent, device);
          });
          ok = true;
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        this.record(agent, device, "broadcast_input", summary, ok, display);
        return {
          serial: target.serial,
          display,
          ok,
          ...(error === undefined ? {} : { error }),
        };
      }),
    );
    return { results };
  }

  // ---- Rescue ----

  async fastbootIdentify(agent: AgentSession, serial?: string): Promise<FastbootIdentifyResult> {
    const rescue = this.requireRescue();
    return this.actPc(
      agent,
      "rescue",
      "fastboot_identify",
      {},
      () => rescue.fastbootIdentify(serial),
      serial === undefined ? {} : { serial },
    );
  }

  async fastbootReboot(agent: AgentSession, serial: string): Promise<FastbootRebootResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "fastboot_reboot", {}, () => rescue.fastbootReboot(serial), {
      permit: false,
      serial,
    });
  }

  async emulatorInfo(agent: AgentSession, product?: string): Promise<EmulatorInfo> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "emulator_info", {}, () => Promise.resolve(rescue.emulatorInfo(product)));
  }

  async emulatorCreate(agent: AgentSession, product?: string): Promise<EmulatorCreateResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "emulator_create", {}, () => rescue.emulatorCreate(product));
  }

  async rescueListFolders(agent: AgentSession, serial: string): Promise<SdcardListResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "rescue_list_folders", {}, () => rescue.listFolders(serial), { serial });
  }

  async rescueChooseFolder(agent: AgentSession): Promise<ChooseFolderResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "rescue_choose_folder", {}, () => rescue.chooseFolder(), {
      permit: false,
    });
  }

  async rescuePullFolder(agent: AgentSession, serial: string, folder: string): Promise<PullFolderResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "rescue_pull_folder", { folder }, () => rescue.pullFolder(serial, folder), {
      permit: false,
      serial,
    });
  }

  async speechInfo(agent: AgentSession): Promise<SpeechInfo> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "speech_info", {}, () => Promise.resolve(rescue.speechInfo()));
  }

  async speak(agent: AgentSession, text: string): Promise<RescueActionResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "speak", {}, () => rescue.speak(text));
  }

  async wifiPair(agent: AgentSession, input: WifiPairInput): Promise<RescueActionResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "wifi_pair", {}, () => rescue.wifiPair(input), { permit: false });
  }

  async wifiConnect(agent: AgentSession, input: WifiConnectInput): Promise<RescueActionResult> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "wifi_connect", {}, () => rescue.wifiConnect(input));
  }

  async connectAdbInfo(agent: AgentSession): Promise<ConnectAdbInfo> {
    const rescue = this.requireRescue();
    const run = rescue.connectAdbInfo;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_adb_info", {}, () => run.call(rescue));
  }

  async detectUsbDevices(agent: AgentSession): Promise<UsbDetectResult> {
    const rescue = this.requireRescue();
    const run = rescue.detectUsbDevices;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_usb_devices", {}, () => run.call(rescue));
  }

  async listMdnsServices(agent: AgentSession): Promise<MdnsServicesResult> {
    const rescue = this.requireRescue();
    const run = rescue.listMdnsServices;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_mdns_services", {}, () => run.call(rescue));
  }

  async pairWithQr(agent: AgentSession, input: QrPairInput): Promise<QrPairResult> {
    const rescue = this.requireRescue();
    const run = rescue.pairWithQr;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_qr_pair", {}, () => run.call(rescue, input), { permit: false });
  }

  async switchWiredToWifi(agent: AgentSession, serial: string): Promise<ConnectActionOutcome> {
    const rescue = this.requireRescue();
    const run = rescue.switchWiredToWifi;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_switch_wifi", {}, () => run.call(rescue, serial), {
      permit: false,
      serial,
    });
  }

  async connectManual(agent: AgentSession, address: string): Promise<ConnectActionOutcome> {
    const rescue = this.requireRescue();
    const run = rescue.connectManual;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "connect_manual", { address }, () => run.call(rescue, address));
  }

  async listWifiDevices(agent: AgentSession): Promise<WifiDevice[]> {
    const rescue = this.requireRescue();
    const run = rescue.listWifiDevices;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "list_wifi_devices", {}, () => Promise.resolve(run.call(rescue)));
  }

  async setWifiDeviceEnabled(agent: AgentSession, address: string, enabled: boolean): Promise<WifiDevice[]> {
    const rescue = this.requireRescue();
    const run = rescue.setWifiDeviceEnabled;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "set_wifi_device_enabled", { enabled }, () =>
      Promise.resolve(run.call(rescue, address, enabled)),
    );
  }

  async forgetWifiDevice(agent: AgentSession, address: string): Promise<WifiDevice[]> {
    const rescue = this.requireRescue();
    const run = rescue.forgetWifiDevice;
    if (run === undefined) throw new AgentError("Connect tools aren't available in this Ghosthands build.");
    return this.actPc(agent, "rescue", "forget_wifi_device", { address }, () =>
      Promise.resolve(run.call(rescue, address)),
    );
  }

  async rescueProgress(agent: AgentSession): Promise<RescueProgress> {
    const rescue = this.requireRescue();
    return this.actPc(agent, "rescue", "rescue_progress", {}, () => Promise.resolve(rescue.progress()));
  }

  rehearsalRecord(agent: AgentSession, name: string, steps: readonly MacroStep[]): Promise<Macro> {
    return this.actPc(
      agent,
      "rescue",
      "rehearsal_record",
      { name },
      () => Promise.resolve(this.saveMacro(agent.nickname, name, steps, {}, { agent: true })),
    );
  }

  async rehearsalRun(
    agent: AgentSession,
    serial: string | undefined,
    reference: string,
    params: MacroParams = {},
    display?: string,
  ): Promise<RehearsalRunResult> {
    const rescue = this.requireRescue();
    const result = await this.runMacro(agent, serial, reference, params, display);
    rescue.recordRehearsal(result);
    return { ...result, recorded: true };
  }

  async rehearsalExport(agent: AgentSession, reference: string): Promise<RehearsalExportResult> {
    return this.actPc(
      agent,
      "rescue",
      "rehearsal_export",
      { name: reference },
      () => {
        const macro = this.exportMacro(reference);
        return Promise.resolve({
          id: macro.id,
          name: macro.name,
          markdown: macroToMarkdown(macro),
          html: macroToHtml(macro),
        });
      },
    );
  }

  // ---- Nintendo Switch ----

  async switchProbe(agent: AgentSession, host: string): Promise<SwitchCapabilities> {
    const consoleControl = this.requireSwitch();
    return this.actPc(agent, "view", "switch_probe", { ip: host }, () => consoleControl.probe(host), {
      serial: host,
    });
  }

  async switchScreenshot(agent: AgentSession, host: string): Promise<SwitchScreenshotResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(agent, "view", "switch_screenshot", { ip: host }, () => consoleControl.screenshot(host), {
      serial: host,
    });
  }

  async switchInput(agent: AgentSession, host: string, action: SwitchInputAction): Promise<SwitchActionResult> {
    const consoleControl = this.requireSwitch();
    const args: Record<string, unknown> = { ip: host, kind: action.kind };
    if (action.x !== undefined) args["x"] = action.x;
    if (action.y !== undefined) args["y"] = action.y;
    if (action.button !== undefined) args["button"] = action.button;
    if (action.stick !== undefined) args["stick"] = action.stick;
    return this.actPc(agent, "control", "switch_input", args, () => consoleControl.input(host, action), {
      serial: host,
    });
  }

  async switchReleaseCheck(agent: AgentSession, host?: string): Promise<SwitchUpdateCheck> {
    const consoleControl = this.requireSwitch();
    const options = host === undefined ? {} : { serial: host };
    return this.actPc(agent, "view", "switch_release_check", {}, () => consoleControl.releaseCheck(host), options);
  }

  async switchChooseFolder(agent: AgentSession): Promise<SwitchChooseFolderResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_choose_folder",
      {},
      () => consoleControl.chooseFolder(),
      { permit: false },
    );
  }

  async switchSdInstall(agent: AgentSession, project: SwitchProject): Promise<SwitchSdInstallResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_sd_install",
      { project },
      () => consoleControl.installSd(project),
      { permit: false },
    );
  }

  async switchListFiles(agent: AgentSession, host: string, path: string): Promise<SwitchFileListResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "view",
      "switch_list_files",
      { ip: host, path },
      () => consoleControl.listFiles(host, path),
      { serial: host },
    );
  }

  async switchCopyFromSwitch(
    agent: AgentSession,
    host: string,
    remotePath: string,
    localRelative: string,
  ): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_copy_from_switch",
      { ip: host, remote_path: remotePath, local_path: localRelative },
      () => consoleControl.copyFromSwitch(host, remotePath, localRelative),
      { permit: false, serial: host },
    );
  }

  async switchCopyToSwitch(
    agent: AgentSession,
    host: string,
    localRelative: string,
    remotePath: string,
  ): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_copy_to_switch",
      { ip: host, local_path: localRelative, remote_path: remotePath },
      () => consoleControl.copyToSwitch(host, localRelative, remotePath),
      { permit: false, serial: host },
    );
  }

  async switchBackupSaves(
    agent: AgentSession,
    host: string,
    remoteFolder?: string,
    localFolder?: string,
  ): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_backup_saves",
      {
        ip: host,
        ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
        ...(localFolder === undefined ? {} : { local_folder: localFolder }),
      },
      () => consoleControl.backupSaves(host, remoteFolder, localFolder),
      { permit: false, serial: host },
    );
  }

  async switchRestoreSaves(
    agent: AgentSession,
    host: string,
    localFolder?: string,
    remoteFolder?: string,
  ): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_restore_saves",
      {
        ip: host,
        ...(localFolder === undefined ? {} : { local_folder: localFolder }),
        ...(remoteFolder === undefined ? {} : { remote_folder: remoteFolder }),
      },
      () => consoleControl.restoreSaves(host, localFolder, remoteFolder),
      { permit: false, serial: host },
    );
  }

  async switchInstallHomebrew(
    agent: AgentSession,
    host: string,
    localRelative: string,
  ): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_install_homebrew",
      { ip: host, local_path: localRelative },
      () => consoleControl.installHomebrew(host, localRelative),
      { permit: false, serial: host },
    );
  }

  async switchPullAlbum(agent: AgentSession, host: string, localFolder?: string): Promise<SwitchTransferResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_pull_album",
      { ip: host, ...(localFolder === undefined ? {} : { local_folder: localFolder }) },
      () => consoleControl.pullAlbum(host, localFolder),
      { permit: false, serial: host },
    );
  }

  async switchChooseInstallFiles(agent: AgentSession): Promise<SwitchChooseFilesResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_choose_install_files",
      {},
      () => consoleControl.chooseInstallFiles(),
      { permit: false },
    );
  }

  async switchNetworkInstall(
    agent: AgentSession,
    host: string,
    localPaths?: readonly string[],
  ): Promise<SwitchNetworkInstallResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_network_install",
      { ip: host, ...(localPaths === undefined ? {} : { local_paths: localPaths }) },
      () => consoleControl.networkInstall(host, localPaths),
      { permit: false, serial: host },
    );
  }

  async switchHbmenuFix(agent: AgentSession, host?: string): Promise<DoctorFixOutcome> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "rescue",
      "switch_hbmenu_fix",
      host === undefined ? {} : { ip: host },
      () => consoleControl.doctorFix(host ?? "", SWITCH_HOMEBREW_FIX_ID),
      {
        permit: false,
        ...(host === undefined ? {} : { serial: host }),
      },
    );
  }

  async switchOpenHbmenu(agent: AgentSession, host: string): Promise<SwitchActionResult> {
    const consoleControl = this.requireSwitch();
    return this.actPc(
      agent,
      "control",
      "switch_open_hbmenu",
      { ip: host },
      () => consoleControl.openHomebrewMenu(host),
      { serial: host },
    );
  }

  // ---- Device doctor ----

  private async resolveDoctorTarget(target: DoctorTarget, agent?: AgentSession): Promise<DoctorTarget> {
    if (target.kind === "switch") {
      if (target.id.trim() === "") throw new AgentError("Pass the Switch IP address as ip.");
      return target;
    }
    if (target.id !== "" && agent !== undefined) this.assertAgentPhoneAllowed(agent, target.id);
    const theDevices = await this.listDevices();
    const devices =
      agent === undefined ? theDevices : theDevices.filter((item) => this.phoneAllowed(agent, item.serial));
    if (target.id !== "") {
      const device = theDevices.find((item) => item.serial === target.id);
      if (device === undefined) {
        throw new AgentError(`No device ${target.id}. Call list_devices to see what is connected.`);
      }
      return { kind: "android", id: device.serial };
    }
    const ready = devices.filter(isReady);
    const [onlyReady, ...moreReady] = ready;
    if (onlyReady !== undefined) {
      if (moreReady.length > 0) {
        throw new AgentError(`Several ready devices are connected (${ready.map((item) => item.serial).join(", ")}). Pass a serial.`);
      }
      return { kind: "android", id: onlyReady.serial };
    }
    if (devices.length === 1) {
      const only = devices[0];
      if (only !== undefined) return { kind: "android", id: only.serial };
    }
    if (devices.length === 0) throw new AgentError("No Android device is connected.");
    throw new AgentError("No ready Android device is connected. Authorize USB debugging or pass a serial.");
  }

  async doctorList(
    agent: AgentSession,
    target: DoctorTarget,
  ): Promise<{ readonly checks: readonly DoctorCheck[] }> {
    const resolved = await this.resolveDoctorTarget(target, agent);
    const args =
      resolved.kind === "switch" ? { kind: resolved.kind, ip: resolved.id } : { kind: resolved.kind, serial: resolved.id };
    return this.actPc(
      agent,
      "view",
      "doctor_list",
      args,
      async () => {
        const checks =
          resolved.kind === "switch"
            ? await this.requireSwitch().doctorChecks(resolved.id)
            : await this.androidDoctor.checks(resolved);
        return { checks };
      },
      { serial: resolved.id, log: agent.id !== "user" },
    );
  }

  async doctorCheck(
    agent: AgentSession,
    target: DoctorTarget,
    checkId: string,
  ): Promise<{ readonly check: DoctorCheck }> {
    const resolved = await this.resolveDoctorTarget(target, agent);
    const args =
      resolved.kind === "switch"
        ? { kind: resolved.kind, ip: resolved.id, check_id: checkId }
        : { kind: resolved.kind, serial: resolved.id, check_id: checkId };
    return this.actPc(
      agent,
      "view",
      "doctor_check",
      args,
      async () => {
        const check =
          resolved.kind === "switch"
            ? await this.requireSwitch().doctorRunCheck(resolved.id, checkId)
            : await this.androidDoctor.runCheck(resolved, checkId);
        return { check };
      },
      { serial: resolved.id },
    );
  }

  async doctorFix(
    agent: AgentSession,
    target: DoctorTarget,
    fixId: string,
  ): Promise<DoctorFixOutcome> {
    const resolved = await this.resolveDoctorTarget(target, agent);
    const args =
      resolved.kind === "switch"
        ? { kind: resolved.kind, ip: resolved.id, fix_id: fixId }
        : { kind: resolved.kind, serial: resolved.id, fix_id: fixId };
    return this.actPc(
      agent,
      "rescue",
      "doctor_fix",
      args,
      async () =>
        resolved.kind === "switch"
          ? await this.requireSwitch().doctorFix(resolved.id, fixId)
          : await this.androidDoctor.applyFix(resolved, fixId),
      { permit: false, serial: resolved.id },
    );
  }

  // ---- Admin ----

  async adminListNamedTokens(agent: AgentSession): Promise<{ readonly tokens: readonly NamedTokenInfo[] }> {
    const admin = this.requireAdmin();
    return this.actPc(
      agent,
      "admin",
      "list_named_tokens",
      {},
      () => Promise.resolve({ tokens: admin.listNamedTokens() }),
      { permit: false },
    );
  }

  async adminCreateNamedToken(agent: AgentSession, name: string): Promise<NamedTokenResult> {
    const admin = this.requireAdmin();
    return this.actPc(agent, "admin", "create_named_token", { name }, () => Promise.resolve(admin.createNamedToken(name)), {
      permit: false,
    });
  }

  async adminRevokeNamedToken(agent: AgentSession, id: string): Promise<{ readonly ok: true }> {
    const admin = this.requireAdmin();
    return this.actPc(
      agent,
      "admin",
      "revoke_named_token",
      {},
      () => {
        admin.revokeNamedToken(id);
        return Promise.resolve({ ok: true as const });
      },
      { permit: false },
    );
  }

  async adminRegenerateToken(agent: AgentSession): Promise<{ readonly ok: true }> {
    const admin = this.requireAdmin();
    return this.actPc(
      agent,
      "admin",
      "regenerate_token",
      {},
      () => {
        admin.regenerateToken();
        return Promise.resolve({ ok: true as const });
      },
      { permit: false },
    );
  }

  async adminGetToken(agent: AgentSession): Promise<{ readonly token: string }> {
    const admin = this.requireAdmin();
    return this.actPc(agent, "admin", "get_token", {}, () => Promise.resolve({ token: admin.token() }), {
      permit: false,
    });
  }

  async adminRevokePermission(agent: AgentSession, id: string): Promise<{ readonly ok: boolean }> {
    return this.actPc(
      agent,
      "admin",
      "revoke_permission",
      {},
      () => Promise.resolve({ ok: this.revokePermission(id) }),
      { permit: false },
    );
  }

  // ---- Tools ----

  async listDevices(): Promise<Device[]> {
    const devices = await listDevices(this.deps.runAdb);
    for (const d of devices) this.names.set(d.serial, displayName(d));
    this.deps.camera?.retainLenses?.(devices.filter(isReady).map((device) => device.serial));
    const ready = new Set(devices.filter(isReady).map((device) => device.serial));
    for (const key of Array.from(this.lastTrees.keys())) {
      const cut = key.indexOf("\u0000");
      const serial = cut === -1 ? key : key.slice(0, cut);
      if (!ready.has(serial)) this.lastTrees.delete(key);
    }
    for (const serial of new Set(Array.from(this.androidSessions.keys()).map((key) => key.slice(0, key.indexOf("\u0000"))))) {
      if (!ready.has(serial)) this.closeAndroidSessions(serial);
    }
    return devices;
  }

  /** Lists devices for one agent, hiding phones the user did not choose for it. */
  async listDevicesForAgent(agent: AgentSession): Promise<Device[]> {
    this.assertNotPaused(agent);
    const devices = await this.listDevices();
    if (agent.id === "user") return devices;
    return devices.filter((device) => this.phoneAllowed(agent, device.serial));
  }

  /** Why an agent sees no phone although it isn't as simple as nothing being plugged in. */
  private whyNoPhone(agent: AgentSession, devices: readonly Device[]): string | undefined {
    if (devices.some((device) => this.phoneAllowed(agent, device.serial))) return undefined;
    if (this.hasOwnPhone(agent)) return "Your own phone isn't connected right now. Ask the user to connect it.";
    if (devices.length === 0) return undefined;
    return "Phones are connected, but none that you may use. Ask the user to let you use one in Ghosthands, under Agents and permissions.";
  }

  /** What to tell an agent whose device list is empty. */
  async emptyDeviceList(agent: AgentSession): Promise<string> {
    return this.whyNoPhone(agent, await this.listDevices()) ?? "No devices are connected.";
  }

  // ---- Health and connection checks ----

  /** Records the last error seen for a device, shown in the health view and diagnostics. */
  noteDeviceError(serial: string, message: string): void {
    this.health.noteError(serial, message);
  }

  /** Clears a device's last error after it connects or its screen runs again. */
  clearDeviceError(serial: string): void {
    this.health.clearError(serial);
  }

  /** Health for the window, without a permission prompt or action log entry. */
  async healthForUser(serial?: string): Promise<DeviceHealth[]> {
    const devices = await this.listDevices();
    const targets = serial === undefined ? devices : devices.filter((device) => device.serial === serial);
    return this.health.checkAll(targets);
  }

  /** Health for an agent or script: ready devices need view permission and the read is logged. */
  async deviceHealth(agent: AgentSession, serial?: string): Promise<DeviceHealth[]> {
    this.assertNotPaused(agent);
    if (serial !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const devices = await this.listDevices();
    const visible = agent.id === "user" ? devices : devices.filter((device) => this.phoneAllowed(agent, device.serial));
    const targets = serial === undefined ? visible : devices.filter((device) => device.serial === serial);
    if (serial !== undefined && targets.length === 0) {
      throw new AgentError(`No device ${serial}. Call list_devices to see what is connected.`);
    }
    return Promise.all(targets.map((device) => this.healthForAgent(agent, device)));
  }

  private async healthForAgent(agent: AgentSession, device: Device): Promise<DeviceHealth> {
    this.assertNotPaused(agent);
    this.assertAgentPhoneAllowed(agent, device.serial);
    if (!isReady(device)) return this.health.check(device);
    let ok = false;
    try {
      await this.permit(agent, device, "view", "health");
      this.assertNotPaused(agent);
      this.assertAgentPhoneAllowed(agent, device.serial);
      const result = await this.health.check(device);
      ok = true;
      return result;
    } finally {
      this.record(agent, device, "health", "checked the device health", ok, MAIN_DISPLAY);
    }
  }

  // ---- Broadcast input for the Grid ----

  /**
   * Sends the user's input to several selected screens at once. Each screen takes its own
   * device+display lock, maps touch positions from screen fractions to its own video size,
   * draws a cursor and writes its own action log line. A failure on one screen does not stop
   * the others.
   */
  async broadcastInputAsUser(
    targets: readonly BroadcastTarget[],
    input: BroadcastInput,
  ): Promise<BroadcastOutcome> {
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    const summary = broadcastSummary(input);
    const results = await Promise.all(
      targets.map(async (target) => {
        const display = target.display ?? MAIN_DISPLAY;
        const device = this.deviceForRecord(target.serial);
        this.noteUserInput(target.serial);
        let ok = false;
        let error: string | undefined;
        try {
          await this.lockFor(target.serial, display).run(async () => {
            await this.applyBroadcastInput(target.serial, display, input, user, device);
          });
          ok = true;
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        this.record(user, device, "broadcast_input", summary, ok, display);
        return {
          serial: target.serial,
          display,
          ok,
          ...(error === undefined ? {} : { error }),
        };
      }),
    );
    return { results };
  }

  private deviceForRecord(serial: string): Device {
    const name = this.names.get(serial);
    return name === undefined ? { serial, state: "device" } : { serial, state: "device", model: name };
  }

  private async applyBroadcastInput(
    serial: string,
    display: string,
    input: BroadcastInput,
    user: AgentSession,
    device: Device,
  ): Promise<void> {
    if (!this.isRunning(serial, display)) {
      throw new AgentError("The screen is not running. Open the screen and try again.");
    }
    const video = (): Size => {
      const size = this.sizeOf(serial, display);
      if (size === undefined) throw new AgentError("The screen is not running. Open the screen and try again.");
      return size;
    };
    switch (input.kind) {
      case "tap": {
        const p = normalizedToPoint(input.point, video());
        if (user.id !== "user") await this.askBeforeTap(user, device, display, p, await this.quickScreen(serial, display));
        this.cursor(user, device, display, "tap", [p], 0);
        let downAt: Point | undefined;
        try {
          this.sendInput(serial, display, { kind: "touch", action: "down", ...p });
          downAt = p;
          await this.sleep(50);
          this.sendInput(serial, display, { kind: "touch", action: "up", ...p });
          downAt = undefined;
        } catch (error) {
          if (downAt !== undefined) this.liftTouch(serial, display, downAt);
          throw error;
        }
        return;
      }
      case "swipe": {
        const from = normalizedToPoint(input.from, video());
        const to = normalizedToPoint(input.to, video());
        this.cursor(user, device, display, "swipe", [from, to], input.durationMs);
        const path = linePath(from, to, input.durationMs);
        let elapsed = 0;
        let last: Point | undefined;
        try {
          for (const [i, point] of path.entries()) {
            await this.sleep(point.at - elapsed);
            elapsed = point.at;
            const action = i === 0 ? "down" : i === path.length - 1 ? "up" : "move";
            this.sendInput(serial, display, {
              kind: "touch",
              action,
              x: point.x,
              y: point.y,
            });
            last = action === "up" ? undefined : { x: point.x, y: point.y };
          }
        } catch (error) {
          if (last !== undefined) this.liftTouch(serial, display, last);
          throw error;
        }
        return;
      }
      case "scroll": {
        const p = normalizedToPoint(input.point, video());
        this.cursor(user, device, display, "tap", [p], 0, "scroll");
        this.sendInput(serial, display, { kind: "scroll", ...p, dx: input.dx, dy: input.dy });
        return;
      }
      case "key":
        this.cursor(user, device, display, "key", [], 0, String(input.keycode));
        this.sendInput(serial, display, { kind: "key", keycode: input.keycode, ctrl: input.ctrl });
        return;
      case "text": {
        const length = [...input.text].length;
        this.cursor(user, device, display, "text", [], 0, `typing ${length} characters`);
        const session = this.androidSession(serial, display);
        await session.typeFocused(input.text);
        return;
      }
      case "hidKey":
        this.cursor(user, device, display, "key", [], 0, keyStepLabel(input.key, input.modifiers));
        this.sendInput(serial, display, {
          kind: "hidKey",
          key: input.key,
          ...(input.modifiers === undefined ? {} : { modifiers: input.modifiers }),
        });
        return;
      case "hidText": {
        const length = [...input.text].length;
        this.cursor(user, device, display, "text", [], 0, `typing ${length} characters`);
        this.sendInput(serial, display, { kind: "hidText", text: input.text });
        return;
      }
    }
  }

  // ---- Displays, virtual displays and unlock ----

  private nextVirtualDisplayId(): string {
    let id: string;
    do {
      id = `virtual-${this.nextVirtualDisplayNumber}`;
      this.nextVirtualDisplayNumber += 1;
    } while (this.rooms.has(id) || this.virtualDisplays.has(id));
    return id;
  }

  /** Reads physical displays from dumpsys and combines them with active virtual and room screens. */
  private async collectDisplays(device: Device): Promise<{ displays: PhysicalDisplay[]; screens: ScreenInfo[] }> {
    let displays: PhysicalDisplay[] = [];
    try {
      const output = await this.deps.runAdb(["-s", device.serial, "shell", "dumpsys", "display"], { timeoutMs: 4000 });
      displays = parsePhysicalDisplays(output.toString("utf8"));
    } catch {
      displays = [];
    }
    const extras: ScreenInfo[] = [];
    for (const active of this.deps.screens.active?.(device.serial) ?? []) {
      const kind = active.virtualDisplay !== undefined ? "virtual" : screenDisplayKind(active.display);
      const stored = this.virtualDisplays.get(active.display);
      const label =
        stored?.label ??
        (kind === "virtual"
          ? `Virtual display ${active.display.replace(/^virtual-/, "")}`
          : kind === "room"
            ? `Room ${active.display}`
            : active.display === MAIN_DISPLAY
              ? "Main screen"
              : `Display ${active.display.replace(/^display-/, "")}`);
      const androidDisplayId = active.androidDisplayId ?? physicalDisplayIdFor(active.display);
      extras.push({
        id: screenId(device.serial, active.display),
        serial: device.serial,
        display: active.display,
        kind,
        label,
        ...(androidDisplayId === undefined ? {} : { androidDisplayId }),
        ...(active.virtualDisplay === undefined
          ? {}
          : { width: active.virtualDisplay.width, height: active.virtualDisplay.height, dpi: active.virtualDisplay.dpi }),
        running: active.running,
        ...(active.keepScreenOff === undefined ? {} : { keepScreenOff: active.keepScreenOff }),
      });
    }
    for (const room of this.rooms.values()) {
      if (room.serial !== device.serial || room.fallback) continue;
      extras.push({
        id: screenId(device.serial, room.display),
        serial: device.serial,
        display: room.display,
        kind: "room",
        label: `Room ${room.display}`,
        ...(room.width === undefined ? {} : { width: room.width }),
        ...(room.height === undefined ? {} : { height: room.height }),
        ...(room.dpi === undefined ? {} : { dpi: room.dpi }),
        running: this.isRunning(device.serial, room.display),
      });
    }
    const screens = buildScreenInfos(device.serial, displays, extras).map((screen) => ({
      ...screen,
      running: this.isRunning(device.serial, screen.display),
    }));
    return { displays, screens };
  }

  /** Lists physical displays and open screens for an agent or script, with view permission and a log line. */
  async listDisplays(agent: AgentSession, serial?: string): Promise<DisplaysData> {
    return this.act(agent, serial, "view", "list_displays", {}, async (device) => {
      const { displays, screens } = await this.collectDisplays(device);
      return { device, displays, screens };
    });
  }

  /** Lists physical displays and open screens for the window or settings, without a permission prompt. */
  async listDisplaysForUser(serial?: string): Promise<DisplaysData> {
    const device = await this.resolveDevice(serial);
    const { displays, screens } = await this.collectDisplays(device);
    return { device, displays, screens };
  }

  private async openVirtualDisplay(device: Device, options: StartVirtualDisplayOptions): Promise<ScreenInfo> {
    if (options.app !== undefined && !PACKAGE_NAME.test(options.app)) {
      throw new AgentError("That is not an app package name. Use a name such as com.android.chrome.");
    }
    const sdk = await this.readSdkInt(device.serial);
    if (sdk !== undefined && sdk < MIN_VIRTUAL_DISPLAY_API) {
      throw new AgentError(
        `Virtual displays need Android 10 or later. ${displayName(device)} reported Android API ${sdk}.`,
      );
    }
    // Creating a virtual display hangs while the phone dozes on some phones (seen on Nothing OS),
    // so wake it first. A fresh display has no session yet, so this goes through adb, not a session.
    if (options.keepScreenOff !== true) await this.wakeDeviceViaAdb(device.serial);
    const id = this.nextVirtualDisplayId();
    const width = options.width ?? DEFAULT_ROOM_WIDTH;
    const height = options.height ?? DEFAULT_ROOM_HEIGHT;
    const dpi = options.dpi ?? DEFAULT_ROOM_DPI;
    const screen: ScreenInfo = {
      id: screenId(device.serial, id),
      serial: device.serial,
      display: id,
      kind: "virtual",
      label: `Virtual display ${id.replace(/^virtual-/, "")}`,
      width,
      height,
      dpi,
      keepScreenOff: options.keepScreenOff === true,
    };
    try {
      await this.lockFor(device.serial, id).run(async () => {
        this.deps.screens.start?.(device.serial, id, {
          ...(options.app === undefined ? {} : { app: options.app }),
          virtualDisplay: { width, height, dpi },
          ...(options.keepScreenOff === true ? { keepScreenOff: true } : {}),
        });
        await this.waitRunningOn(device.serial, this.deps.screenStartTimeoutMs ?? 45_000, id);
      });
    } catch {
      this.deps.screens.stop?.(device.serial, id);
      throw new AgentError(
        `Could not start a virtual display on ${displayName(device)}. Its software may not let apps create extra screens; some phones block this even when others allow it.`,
      );
    }
    // The display is streaming, so show its panel now. A phone that cannot make one never leaves a dead panel behind.
    this.deps.send({ kind: "openScreen", serial: device.serial, display: id, screen });
    this.virtualDisplays.set(id, screen);
    return screen;
  }

  /** Starts a virtual display as an extra screen for an agent or script. */
  async startVirtualDisplay(
    agent: AgentSession,
    serial: string | undefined,
    options: StartVirtualDisplayOptions = {},
  ): Promise<{ readonly device: Device; readonly screen: ScreenInfo }> {
    return this.act(
      agent,
      serial,
      "control",
      "start_virtual_display",
      {},
      async (device) => {
        const screen = await this.openVirtualDisplay(device, options);
        return { device, screen };
      },
      { summary: (result) => `started virtual display ${result.screen.display}` },
    );
  }

  /** Starts a virtual display from the window's own UI. */
  async startVirtualDisplayAsUser(
    serial: string | undefined,
    options: StartVirtualDisplayOptions = {},
  ): Promise<{ readonly device: Device; readonly screen: ScreenInfo }> {
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    const device = await this.resolveDevice(serial);
    let ok = false;
    let summary = "Could not start a virtual display";
    try {
      const screen = await this.openVirtualDisplay(device, options);
      ok = true;
      summary = `started virtual display ${screen.display}`;
      return { device, screen };
    } finally {
      this.record(user, device, "start_virtual_display", summary, ok);
    }
  }

  /** Opens the screen if needed, wakes, swipes up, types the saved PIN, presses Enter and checks the lock screen. */
  async unlock(agent: AgentSession, serial?: string): Promise<UnlockOutcome> {
    this.assertNotPaused(agent);
    const resolved = await this.resolveDevice(serial, agent);
    const pin = this.deps.pins?.get(resolved.serial);
    if (pin === undefined) {
      throw new AgentError(`No saved PIN for ${displayName(resolved)}. Ask the user to unlock the phone, or to save a PIN in Ghosthands settings. Some apps, such as the calculator or camera, also open over the lock screen with launch_app.`);
    }
    return this.act(
      agent,
      resolved.serial,
      "control",
      "unlock",
      {},
      async (device) => {
        const result = await this.unlockWithPin(agent, device, MAIN_DISPLAY, pin);
        return { device, ...result };
      },
      {
        wake: false,
        ok: (result) => result.unlocked,
        summary: (result) => (result.unlocked ? "Unlocked with saved PIN" : "Could not unlock with saved PIN"),
      },
    );
  }

  /** Unlocks from the window's own UI, with the saved PIN and a "you" activity entry. */
  async unlockAsUser(serial: string): Promise<UnlockOutcome> {
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    const device = await this.resolveDevice(serial);
    const pin = this.deps.pins?.get(device.serial);
    if (pin === undefined) {
      throw new AgentError(`No saved PIN for ${displayName(device)}. Save one in Settings, then try again.`);
    }
    let ok = false;
    let summary = "Could not unlock with saved PIN";
    try {
      const result = await this.lockFor(device.serial, MAIN_DISPLAY).run(() =>
        this.unlockWithPin(user, device, MAIN_DISPLAY, pin),
      );
      ok = result.unlocked;
      if (ok) summary = "Unlocked with saved PIN";
      return { device, ...result };
    } finally {
      this.record(user, device, "unlock", summary, ok, MAIN_DISPLAY);
    }
  }

  private async ensureScreenRunning(serial: string, display: string): Promise<void> {
    await this.openIfNotVisible(serial, display);
    if (this.sizeOf(serial, display) === undefined) {
      throw new AgentError("The screen isn't running. Try again.");
    }
  }

  private async unlockWithPin(
    agent: AgentSession,
    device: Device,
    display: string,
    pin: string,
  ): Promise<{ readonly unlocked: boolean; readonly message: string }> {
    // Pause stops agents, macros and scripts, not the user's own unlock button.
    const check = agent.id === "user" ? () => undefined : () => this.assertGestureAllowed(agent, device);
    check();
    await this.ensureScreenRunning(device.serial, display);
    this.wakeOn(device.serial, display);
    this.wakeCache.set(device.serial, { asleep: false, at: this.now().getTime() });
    await this.sleep(250);
    check();
    let page = await this.waitForPinPage(device.serial, 1);
    check();
    if (page === "missing") {
      // The space bar opens the PIN page like on a keyboard. Pressed only while it is closed, so it
      // never ends up in a password.
      this.cursor(agent, device, display, "key", [], 0, "space");
      this.sendInput(device.serial, display, { kind: "key", keycode: AndroidKey.space, ctrl: false });
      page = await this.waitForPinPage(device.serial, 8);
      check();
    }
    if (page === "missing") {
      const video = this.sizeOf(device.serial, display);
      if (video === undefined) throw new AgentError("The screen isn't running. Try again.");
      const from = { x: Math.round(video.width * 0.5), y: Math.round(video.height * 0.82) };
      const to = { x: Math.round(video.width * 0.5), y: Math.round(video.height * 0.2) };
      this.cursor(agent, device, display, "swipe", [from, to], 250, "swipe up");
      await this.swipeOnScreen(agent, device, display, from, to, 250, check);
      page = await this.waitForPinPage(device.serial, 8);
      check();
    }
    if (page === "unlocked") return { unlocked: true, message: "The phone is already unlocked." };
    // Type the PIN through the existing UHID keyboard input path, never in a cursor label or log.
    this.cursor(agent, device, display, "text", [], 0, "typing saved PIN");
    this.sendInput(device.serial, display, { kind: "hidText", text: pin });
    await this.sleep(150);
    check();
    this.cursor(agent, device, display, "key", [], 0, "enter");
    this.sendInput(device.serial, display, { kind: "hidKey", key: "enter" });
    await this.sleep(200);
    const unlocked = await this.verifyUnlocked(device.serial);
    return {
      unlocked,
      message: unlocked
        ? "Unlocked with the saved PIN."
        : "The phone is still on the lock screen. Check the saved PIN in settings and try again.",
    };
  }

  /**
   * Waits for the PIN page. It can take two seconds to come up, and digits typed before that are lost.
   * Android marks the page as secure, unlike the lock screen behind it.
   */
  private async waitForPinPage(serial: string, looks: number): Promise<"ready" | "unlocked" | "missing"> {
    for (let attempt = 0; attempt < looks; attempt++) {
      try {
        const output = await this.dumpSystem(serial, "window");
        if (parseKeyguardShowing(output) === false) return "unlocked";
        if (parseFocusedWindowSecure(output) === true) {
          await this.sleep(300);
          return "ready";
        }
      } catch {
        // Retry while the lock screen animates.
      }
      if (attempt < looks - 1) await this.sleep(200);
    }
    return "missing";
  }

  /** Polls `dumpsys window` briefly for the keyguard state after Enter. */
  private async verifyUnlocked(serial: string): Promise<boolean> {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const output = await this.dumpSystem(serial, "window");
        if (parseKeyguardShowing(output) === false) return true;
      } catch {
        // Retry while the lock screen animates.
      }
      if (attempt < 5) await this.sleep(250);
    }
    return false;
  }

  // ---- Rooms ----

  listRooms(): readonly Room[] {
    return [...this.rooms.values()];
  }

  /** Lists open rooms for one agent, hiding rooms on phones it may not use. */
  listRoomsForAgent(agent: AgentSession): readonly Room[] {
    this.assertNotPaused(agent);
    return [...this.rooms.values()].filter((room) => this.phoneAllowed(agent, room.serial));
  }

  /** Opens a room: a scrcpy virtual display with an app launched into it, or the main-screen fallback. */
  async openRoom(
    agent: AgentSession,
    serial: string | undefined,
    app: string,
    options: OpenRoomOptions = {},
  ): Promise<Room> {
    if (!PACKAGE_NAME.test(app)) {
      throw new AgentError("That is not an app package name. Use a name such as com.android.chrome.");
    }
    this.assertNotPaused(agent);
    const device = await this.resolveDevice(serial, agent);
    const id = this.nextRoomId();
    const width = options.width ?? DEFAULT_ROOM_WIDTH;
    const height = options.height ?? DEFAULT_ROOM_HEIGHT;
    const dpi = options.dpi ?? DEFAULT_ROOM_DPI;
    const base: Room = { id, serial: device.serial, app, display: id, fallback: false, width, height, dpi };
    let ok = false;
    let summary = summarize("open_room", { app });
    let displayForLog = id;
    try {
      await this.permit(agent, device, "control", "open_room");
      this.assertNotPaused(agent);
      this.assertAgentPhoneAllowed(agent, device.serial);
      const sdk = await this.readSdkInt(device.serial);
      if (sdk !== undefined && sdk < MIN_VIRTUAL_DISPLAY_API) {
        const message = `Virtual displays need Android 10 or later. This device reported Android API ${sdk}, so ${app} opened on the main screen instead.`;
        const fallback = await this.openRoomFallback(agent, device, base, message, options.keepScreenOff === true);
        summary = summarize("open_room", { app, fallback: true });
        displayForLog = MAIN_DISPLAY;
        ok = true;
        return fallback;
      }
      try {
        await this.lockFor(device.serial, id).run(async () => {
          this.deps.send({ kind: "openScreen", serial: device.serial, display: id, room: base });
          this.deps.screens.start?.(device.serial, id, {
            app,
            virtualDisplay: { width, height, dpi },
            ...(options.keepScreenOff === true ? { keepScreenOff: true } : {}),
          });
          await this.deps.screens.waitRunning(device.serial, this.deps.screenStartTimeoutMs ?? 45_000, id);
        });
        this.rooms.set(id, base);
        this.sendRooms();
        this.cursor(agent, device, id, "launch", [], 0, app);
        ok = true;
        return base;
      } catch (error) {
        this.deps.screens.stop?.(device.serial, id);
        this.deps.send({ kind: "closeScreen", serial: device.serial, display: id });
        const reason = error instanceof Error ? error.message : String(error);
        const message = `Virtual displays aren't supported here, so ${app} opened on the main screen instead. (${reason})`;
        const fallback = await this.openRoomFallback(agent, device, base, message, options.keepScreenOff === true);
        summary = summarize("open_room", { app, fallback: true });
        displayForLog = MAIN_DISPLAY;
        ok = true;
        return fallback;
      }
    } finally {
      this.record(agent, device, "open_room", summary, ok, displayForLog);
    }
  }

  private async openRoomFallback(
    agent: AgentSession,
    device: Device,
    base: Room,
    message: string,
    keepScreenOff: boolean,
  ): Promise<Room> {
    const room: Room = { ...base, display: MAIN_DISPLAY, fallback: true, message };
    await this.lockFor(device.serial, MAIN_DISPLAY).run(async () => {
      if (!this.isRunning(device.serial, MAIN_DISPLAY)) {
        this.deps.send({ kind: "openScreen", serial: device.serial, display: MAIN_DISPLAY });
        this.deps.screens.start?.(device.serial, MAIN_DISPLAY, keepScreenOff ? { keepScreenOff: true } : undefined);
        await this.waitRunningOn(device.serial, this.deps.screenStartTimeoutMs ?? 45_000, MAIN_DISPLAY);
      }
      if (!keepScreenOff) await this.wakeIfAsleep(device.serial, MAIN_DISPLAY);
      this.startAppOn(device.serial, MAIN_DISPLAY, base.app);
    });
    this.rooms.set(room.id, room);
    this.sendRooms();
    this.cursor(agent, device, MAIN_DISPLAY, "launch", [], 0, `${base.app} on the main screen`);
    return room;
  }

  /** Closes a room as an agent: control permission and the action log apply. */
  async closeRoom(agent: AgentSession, roomId: string): Promise<Room> {
    this.assertNotPaused(agent);
    const room = this.rooms.get(roomId);
    if (room === undefined) {
      throw new AgentError(`No room ${roomId}. Call list_rooms to see the open rooms.`);
    }
    this.assertAgentPhoneAllowed(agent, room.serial);
    const devices = await this.listDevices();
    const device = devices.find((d) => d.serial === room.serial) ?? { serial: room.serial, state: "offline" };
    let ok = false;
    try {
      await this.permit(agent, device, "control", "close_room");
      this.removeRoom(room);
      ok = true;
      return room;
    } finally {
      this.record(agent, device, "close_room", summarize("close_room", { room: roomId }), ok, roomEffectiveDisplay(room));
    }
  }

  /** Closes a room from the window's own Close button, without a permission prompt or log line. */
  closeRoomAsUser(roomId: string): Room | undefined {
    const room = this.rooms.get(roomId);
    if (room === undefined) return undefined;
    this.removeRoom(room);
    return room;
  }

  private removeRoom(room: Room): void {
    this.rooms.delete(room.id);
    if (!room.fallback) {
      if (room.display === MAIN_DISPLAY) this.deps.screens.stop?.(room.serial);
      else this.deps.screens.stop?.(room.serial, room.display);
      this.closeAndroidSession(room.serial, room.display);
      this.lastTrees.delete(screenKey(room.serial, room.display));
      this.deps.send({ kind: "closeScreen", serial: room.serial, display: room.display });
    }
    this.sendRooms();
  }

  private sendRooms(): void {
    this.deps.send({ kind: "rooms", rooms: this.listRooms() });
  }

  private nextRoomId(): string {
    let id: string;
    do {
      id = `room-${this.nextRoomNumber}`;
      this.nextRoomNumber += 1;
    } while (this.rooms.has(id));
    return id;
  }

  private async readSdkInt(serial: string): Promise<number | undefined> {
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "getprop", "ro.build.version.sdk"]);
      const value = Number.parseInt(output.toString("utf8").trim(), 10);
      return Number.isInteger(value) && value > 0 ? value : undefined;
    } catch {
      return undefined;
    }
  }

  async screenshot(
    agent: AgentSession,
    serial: string | undefined,
    display?: string,
    area?: Area,
  ): Promise<{ device: Device; jpeg: Uint8Array; size: Size; warning?: string; part?: true }> {
    return this.act(
      agent,
      serial,
      "view",
      "screenshot",
      {},
      async (device, activeDisplay) => {
        const whole = await this.ensureShotSize(device.serial, activeDisplay);
        const video = area === undefined ? undefined : this.sizeOf(device.serial, activeDisplay);
        // A part comes in the video's own sharpness, so small things can be seen.
        const size =
          area === undefined || video === undefined
            ? whole
            : shotSize({ width: Math.max(1, Math.round(video.width * area[2])), height: Math.max(1, Math.round(video.height * area[3])) }, this.deps.screenshotMaxSide);
        const result = await this.capture(
          device.serial,
          activeDisplay,
          size,
          area === undefined ? (id) => this.lastShots.set(`${agent.nickname}\u0000${device.serial}\u0000${activeDisplay}`, id) : undefined,
          area,
        );
        const windowOutput = await this.readWindowDump(device.serial);
        const warning =
          windowOutput !== undefined && parseFocusedWindowSecure(windowOutput) === true
            ? "The app blocks screenshots, so the image is black. Use ui_tree to read the screen instead."
            : undefined;
        return { device, jpeg: result, size, ...(warning === undefined ? {} : { warning }), ...(area === undefined ? {} : { part: true as const }) };
      },
      {
        ...(display === undefined ? {} : { display }),
        picture: (result) => result.jpeg,
      },
    );
  }

  async screenState(agent: AgentSession, serial: string | undefined, display?: string): Promise<ScreenState> {
    return this.act(
      agent,
      serial,
      "view",
      "screen_state",
      {},
      async (device) => {
        const [windowResult, inputMethodResult, powerResult, inputResult] = await Promise.allSettled([
          this.dumpSystem(device.serial, "window"),
          this.dumpSystem(device.serial, "input_method"),
          this.dumpSystem(device.serial, "power"),
          this.dumpSystem(device.serial, "input"),
        ]);
        const windowOutput = windowResult.status === "fulfilled" ? windowResult.value : "";
        const inputMethodOutput = inputMethodResult.status === "fulfilled" ? inputMethodResult.value : "";
        const powerOutput = powerResult.status === "fulfilled" ? powerResult.value : "";
        const inputOutput = inputResult.status === "fulfilled" ? inputResult.value : "";
        const foreground = parseForegroundApp(windowOutput);
        return {
          app: foreground?.app,
          activity: foreground?.activity,
          keyboardShown: parseKeyboardShown(inputMethodOutput),
          wakefulness: parseScreenWakefulness(powerOutput),
          locked: parseKeyguardShowing(windowOutput),
          orientation: parseOrientation(inputOutput),
          secure: parseFocusedWindowSecure(windowOutput),
        };
      },
      display === undefined ? undefined : { display },
    );
  }

  async uiTree(
    agent: AgentSession,
    serial: string | undefined,
    display?: string,
  ): Promise<{ device: Device; text: string; size: Size; elements: readonly UiTreeElement[] }> {
    return this.act(
      agent,
      serial,
      "view",
      "ui_tree",
      {},
      async (device, activeDisplay) => {
        const { text, size, elements } = await this.readUiTree(agent, device, activeDisplay);
        return { device, text, size, elements };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** The latest ui_tree as structured elements, for the script API. Same numbers as the tool's listing. */
  async uiTreeElements(
    agent: AgentSession,
    serial: string | undefined,
    display?: string,
  ): Promise<{ device: Device; size: Size; elements: readonly UiTreeElement[] }> {
    return this.act(
      agent,
      serial,
      "view",
      "ui_tree",
      {},
      async (device, activeDisplay) => {
        const { size, elements } = await this.readUiTree(agent, device, activeDisplay);
        return { device, size, elements };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Waits for the screen to settle after an action, then reads a fresh ui_tree without a second log entry. */
  async settleUiTree(agent: AgentSession, device: Device, display: string = MAIN_DISPLAY): Promise<string> {
    const activeDisplay = this.resolveDisplay(device.serial, display);
    return this.lockFor(device.serial, activeDisplay).run(async () => {
      const reader = this.deps.reader;
      const androidDisplay = activeDisplay === MAIN_DISPLAY ? 0 : this.deps.screens.androidDisplayId?.(device.serial, activeDisplay);
      const slow = async (): Promise<string> => {
        const until = this.now().getTime() + EMPTY_MS;
        await this.sleep(SETTLE_MS);
        let page = await this.readUiTree(agent, device, activeDisplay);
        // An app that is still opening shows nothing yet. Games and videos stay empty, so this ends soon.
        while (page.elements.length === 0 && this.now().getTime() < until) {
          await this.sleep(SETTLE_MS);
          this.assertGestureAllowed(agent, device);
          page = await this.readUiTree(agent, device, activeDisplay);
        }
        return page.text;
      };
      if (reader === undefined || reader.running?.(device.serial) === false || androidDisplay === undefined) return slow();

      const shot = await this.ensureShotSize(device.serial, activeDisplay);
      const treeKey = screenKey(device.serial, activeDisplay);
      const remembered = this.lastTrees.get(treeKey);
      const fresh = remembered !== undefined && this.now().getTime() - remembered.at <= TREE_FRESH_MS;
      const readerFailed = new Error("The screen reader is not available.");
      let latest: { readonly read: ScreenRead; readonly nodes: readonly UiNode[] } | undefined;
      const readPage = async (settle?: SettleOptions) => {
        let read: ScreenRead | undefined;
        try {
          read = await this.readFast(device.serial, settle, androidDisplay);
        } catch {
          read = undefined;
        }
        if (read === undefined) throw readerFailed;
        const nodes = parseUiDump(read.xml);
        latest = { read, nodes };
        this.rememberTree(device.serial, activeDisplay, nodes, read.events);
        return { nodes, events: read.events };
      };
      let waited: Awaited<ReturnType<typeof waitForPage>> | undefined;
      try {
        waited = await waitForPage({
          read: readPage,
          ...(remembered === undefined
            ? {}
            : { before: { nodes: remembered.nodes, events: remembered.events } }),
          minMs: fresh ? 0 : SETTLE_MS,
          now: () => this.now().getTime(),
          sleep: this.sleep,
          assertAvailable: () => {
            this.assertGestureAllowed(agent, device);
          },
        });
      } catch (error) {
        if (error !== readerFailed) throw error;
      }
      if (waited === undefined) return slow();
      const nodes = waited.nodes;
      const last = latest;
      const deviceSize = last?.read.size ?? deviceSizeOf(nodes);
      if (deviceSize === undefined) return slow();
      const tree = this.androidSession(device.serial, activeDisplay).formatTree(nodes, deviceSize, shot);
      this.uiElements.set(elementKey(agent.id, device.serial, activeDisplay), tree.elements);
      this.rememberTree(device.serial, activeDisplay, nodes, last?.read.events);
      return tree.text;
    });
  }

  private rememberTree(
    serial: string,
    display: string,
    nodes: readonly UiNode[],
    events: number | undefined,
  ): void {
    if (nodes.length > 0) {
      this.lastTrees.set(screenKey(serial, display), { nodes, at: this.now().getTime(), events });
    }
  }

  /** Finds UI elements by text, resource id, content description or class; returns bounds in screenshot pixels. */
  async findElements(
    agent: AgentSession,
    serial: string | undefined,
    selector: ElementSelector,
    display?: string,
  ): Promise<ElementSearchResult> {
    if (!hasSelector(selector)) {
      throw new AgentError("Give at least one of text, resource_id, content_description or class to find an element.");
    }
    return this.act(
      agent,
      serial,
      "view",
      "find_element",
      { ...selector },
      async (device, activeDisplay) => {
        const session = this.androidSession(device.serial, activeDisplay);
        const found = await session.findElements(selector);
        return { device, size: found.tree.size, found: found.elements.length > 0, elements: found.elements };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Polls the UI tree until an element matches or the timeout runs out, always bounded. */
  async waitForElement(
    agent: AgentSession,
    serial: string | undefined,
    selector: ElementSelector,
    timeoutMs: number,
    display?: string,
  ): Promise<ElementSearchResult> {
    if (!hasSelector(selector)) {
      throw new AgentError("Give at least one of text, resource_id, content_description or class to wait for.");
    }
    return this.act(
      agent,
      serial,
      "view",
      "wait_for_element",
      { ...selector, timeout_ms: timeoutMs },
      async (device, activeDisplay) => {
        // Reading the screen takes time too, so the clock counts as well as the pauses.
        const startedAt = this.now().getTime();
        let slept = 0;
        const session = this.androidSession(device.serial, activeDisplay);
        for (;;) {
          this.assertNotPaused(agent);
          const found = await session.findElements(selector);
          if (found.elements.length > 0) {
            return { device, size: found.tree.size, found: true, elements: found.elements };
          }
          const remaining = timeoutMs - Math.max(slept, this.now().getTime() - startedAt);
          if (remaining <= 0) {
            return { device, size: found.tree.size, found: false, elements: [] };
          }
          const wait = Math.min(WAIT_FOR_ELEMENT_POLL_MS, remaining);
          await this.sleep(wait);
          slept += wait;
        }
      },
      { ok: (result) => result.found, ...(display === undefined ? {} : { display }) },
    );
  }

  /** Waits until the screen looks different from the start, or the timeout ends. */
  async waitForChange(
    agent: AgentSession,
    serial: string | undefined,
    timeoutMs: number,
    display?: string,
  ): Promise<{ readonly changed: boolean; readonly elapsed_ms: number; readonly difference: number }> {
    return this.act(
      agent,
      serial,
      "view",
      "wait_for_change",
      { timeout_ms: timeoutMs },
      async (device, activeDisplay) => {
        const result = await this.waitOnScreen(agent, device, activeDisplay, {
          kind: "change",
          timeoutMs,
        });
        return { changed: result.reached, elapsed_ms: result.elapsedMs, difference: result.difference };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Waits until the screen has not changed for quiet_ms, or the timeout ends. */
  async waitForIdle(
    agent: AgentSession,
    serial: string | undefined,
    quietMs: number,
    timeoutMs: number,
    display?: string,
  ): Promise<{ readonly idle: boolean; readonly elapsed_ms: number; readonly difference: number }> {
    return this.act(
      agent,
      serial,
      "view",
      "wait_for_idle",
      { quiet_ms: quietMs, timeout_ms: timeoutMs },
      async (device, activeDisplay) => {
        const result = await this.waitOnScreen(agent, device, activeDisplay, {
          kind: "idle",
          quietMs,
          timeoutMs,
        });
        return { idle: result.reached, elapsed_ms: result.elapsedMs, difference: result.difference };
      },
      display === undefined ? undefined : { display },
    );
  }

  private async waitOnScreen(
    agent: AgentSession,
    device: Device,
    display: string,
    options: {
      readonly kind: "change" | "idle";
      readonly timeoutMs: number;
      readonly quietMs?: number;
    },
  ): Promise<{ readonly reached: boolean; readonly elapsedMs: number; readonly difference: number }> {
    await this.ensureScreenRunning(device.serial, display);
    let checkedAt = this.now().getTime();
    const assertAvailable = async (): Promise<void> => {
      this.assertNotPaused(agent);
      this.assertAgentPhoneAllowed(agent, device.serial);
      if (!this.isRunning(device.serial, display)) {
        await this.assertDeviceConnected(device.serial);
        throw new AgentError("The screen is not running. Open the screen and try again.");
      }
      const at = this.now().getTime();
      if (at - checkedAt < WAIT_DEVICE_CHECK_MS) return;
      checkedAt = at;
      await this.assertDeviceConnected(device.serial);
    };
    return waitForScreen({
      ...options,
      now: () => this.now().getTime(),
      sleep: this.sleep,
      readSignature: () => this.captureSignature(device.serial, display, agent.nickname),
      assertAvailable,
    });
  }

  private async assertDeviceConnected(serial: string): Promise<void> {
    const devices = await this.listDevices();
    const device = devices.find((candidate) => candidate.serial === serial);
    if (device === undefined) {
      throw new AgentError(`No device ${serial}. Call list_devices to see what is connected.`);
    }
    if (!isReady(device)) throw new AgentError(`${displayName(device)} is ${device.state}, not ready.`);
  }

  /** Cuts the current UI tree, remembers its numbered elements and returns the text for the agent. */
  private async readUiTree(
    agent: AgentSession,
    device: Device,
    display: string = MAIN_DISPLAY,
  ): Promise<{ text: string; size: Size; elements: readonly UiTreeElement[] }> {
    const session = this.androidSession(device.serial, display);
    const tree: AndroidTree = await session.readTree();
    // Only a list the agent gets to see may change what its numbers mean.
    this.uiElements.set(elementKey(agent.id, device.serial, display), tree.elements);
    if (tree.elements.length === 0 && display === MAIN_DISPLAY && (await this.screenIsOff(device.serial))) {
      return { text: "The phone's screen is off, so there is nothing to read. Turn it on with wake, or open an app with launch_app.", size: tree.size, elements: [] };
    }
    return { text: tree.text, size: tree.size, elements: tree.elements };
  }

  /** Whether the phone is asleep. False when it can't be told. */
  private async screenIsOff(serial: string): Promise<boolean> {
    try {
      return isAsleepFromPowerDump((await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "power"])).toString("utf8"));
    } catch {
      return false;
    }
  }

  async listPackages(
    agent: AgentSession,
    serial: string | undefined,
    thirdPartyOnly: boolean,
    display?: string,
  ): Promise<{ device: Device; packages: string[] }> {
    return this.act(
      agent,
      serial,
      "view",
      "list_packages",
      {},
      async (device) => {
        const output = await this.deps.runAdb(["-s", device.serial, "shell", "pm", "list", "packages", ...(thirdPartyOnly ? ["-3"] : [])]);
        const packages = output
          .toString("utf8")
          .split(/\r?\n/)
          .map((line) => line.trim().replace(/^package:/, ""))
          .filter((line) => /^[\w.]+$/.test(line))
          .toSorted();
        return { device, packages };
      },
      display === undefined ? undefined : { display },
    );
  }

  async tap(agent: AgentSession, serial: string | undefined, at: Point, display?: string): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "tap",
      { ...at },
      async (device, activeDisplay) => {
        await this.tapPoint(agent, device, activeDisplay, at);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async tapElement(agent: AgentSession, serial: string | undefined, index: number, display?: string): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "tap_element",
      { index },
      async (device, activeDisplay) => {
        const elements = this.uiElements.get(elementKey(agent.id, device.serial, activeDisplay));
        if (elements === undefined) {
          throw new AgentError("There is no ui_tree for this device yet. Call ui_tree first, then pass an element number to tap_element.");
        }
        if (elements[index - 1] === undefined) {
          throw new AgentError(
            elements.length === 0
              ? "The latest ui_tree found no elements on this device. Call ui_tree again, or use a screenshot."
              : `Element ${index} is not in the latest ui_tree for ${displayName(device)}, which has ${elements.length} element${elements.length === 1 ? "" : "s"}. Call ui_tree again and use a number from the new list.`,
          );
        }
        // The screen may have changed since the agent looked: a popup, a toast, or the user.
        const session = this.androidSession(device.serial, activeDisplay);
        const now = await session.readTree();
        const found = session.findAgain(elements, index, now);
        if (found === undefined) {
          this.uiElements.set(elementKey(agent.id, device.serial, activeDisplay), now.elements);
          throw new AgentError(`The screen changed since your last ui_tree, so nothing was tapped. This is on it now:\n${now.text}`);
        }
        const screen: ScreenNow = { nodes: now.nodes, size: now.deviceSize };
        await this.tapPoint(agent, device, activeDisplay, found, screen);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Taps the first element matching a selector from a fresh UI tree. */
  async tapElementBySelector(
    agent: AgentSession,
    serial: string | undefined,
    selector: ElementSelector,
    display?: string,
  ): Promise<Device> {
    if (!hasSelector(selector)) {
      throw new AgentError("Give at least one of text, resource_id, content_description or class to tap an element.");
    }
    return this.act(
      agent,
      serial,
      "control",
      "tap_element",
      { ...selector },
      async (device, activeDisplay) => {
        const session = this.androidSession(device.serial, activeDisplay);
        const found = await session.findElements(selector);
        const first = found.elements[0];
        if (first === undefined) {
          throw new AgentError(
            `No element matching ${describeSelector(selector)} was found on ${displayName(device)}. Take a screenshot or call find_element to see what is on screen.`,
          );
        }
        await this.tapPoint(agent, device, activeDisplay, first.center, { nodes: found.tree.nodes, size: found.tree.deviceSize });
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Installs an APK from a validated path on this PC using adb install with an argument array. */
  async installApk(agent: AgentSession, serial: string | undefined, rawPath: string): Promise<Device> {
    const checked = validateApkPath(rawPath);
    if (!checked.ok) throw new AgentError(checked.error);
    const path = checked.path;
    if (this.deps.apkStat === undefined) {
      throw new AgentError("APK installation isn't available in this Ghosthands build.");
    }
    const stat = this.deps.apkStat(path);
    if (stat === undefined) {
      throw new AgentError(`The APK file was not found: ${path}. Check the path and try again.`);
    }
    if (!stat.isFile) {
      throw new AgentError(`That APK path is not a file: ${path}. Choose an .apk file and try again.`);
    }
    if (stat.size <= 0) {
      throw new AgentError(`The APK file is empty: ${path}. Pick the full app file and try again.`);
    }
    return this.act(
      agent,
      serial,
      "control",
      "install_apk",
      { apk: pathBasename(path) },
      async (device) => {
        const output = await this.deps.runAdb(["-s", device.serial, "install", "-r", path], { timeoutMs: 120_000 });
        const result = parseInstallOutput(output.toString("utf8"));
        if (!result.ok) {
          throw new AgentError(
            `Android could not install ${pathBasename(path)}: ${result.reason}. Check that the APK is valid for this device and try again.`,
          );
        }
        return device;
      },
    );
  }

  /** Clears an app's data with `pm clear`; needs control permission and is logged. */
  async clearAppData(agent: AgentSession, serial: string | undefined, packageName: string): Promise<Device> {
    if (!PACKAGE_NAME.test(packageName)) {
      throw new AgentError("That is not an app package name. Use a name such as com.android.chrome.");
    }
    return this.act(
      agent,
      serial,
      "control",
      "clear_app_data",
      { package: packageName },
      async (device) => {
        await this.askBeforeClearing(agent, device, packageName);
        const output = await this.deps.runAdb(
          ["-s", device.serial, "shell", "pm", "clear", quoteForDeviceShell(packageName)],
          {
            timeoutMs: 20_000,
          },
        );
        const result = parsePmClearOutput(output.toString("utf8"));
        if (!result.ok) {
          throw new AgentError(
            `Could not clear the data of ${packageName} on ${displayName(device)}: ${result.reason}. Check that the app is installed, then try again.`,
          );
        }
        return device;
      },
    );
  }

  /** Scripts are written by the user, and test runs clear an app many times with nobody there. */
  private async askBeforeClearing(agent: AgentSession, device: Device, packageName: string): Promise<void> {
    if (agent.id === "user" || isScript(agent)) return;
    const title = `delete everything ${packageName} stored on ${displayName(device)}`;
    const answer = await this.askForClick(agent, "delete_many", JSON.stringify(["clear", device.serial, packageName]), {
      serial: device.serial,
      deviceName: displayName(device),
      capability: "control",
      requestTitle: title,
    });
    if (answer === "deny") throw new AgentError(`The user said no: ${title}. Nothing was deleted. Ask the user how to go on.`);
    if (answer === "skipped") throw new AgentError(`${skippedMessage(title)} Nothing was deleted.`);
    if (answer === "pending") {
      throw new AgentError(`needs_user: ${title} needs a click from the user in Ghosthands. Nothing was deleted. Tell the user, then make the same call again.`);
    }
    this.assertGestureAllowed(agent, device);
    this.assertAgentPhoneAllowed(agent, device.serial);
  }

  /** Reads the last N lines of logcat once; never streams forever. */
  async logcat(
    agent: AgentSession,
    serial: string | undefined,
    options: LogcatOptions,
    display?: string,
  ): Promise<{ device: Device; lines: string[] }> {
    const validation = buildLogcatArgs("serial", {
      lines: options.lines,
      ...(options.tag === undefined ? {} : { tag: options.tag }),
    });
    if (!validation.ok) throw new AgentError(validation.error);
    if (options.package !== undefined && !PACKAGE_NAME.test(options.package)) {
      throw new AgentError("That is not an app package name. Use a name such as com.android.chrome.");
    }
    return this.act(
      agent,
      serial,
      "view",
      "logcat",
      { lines: options.lines },
      async (device) => {
        let pids: string[] | undefined;
        if (options.package !== undefined) {
          try {
            const pidOutput = await this.deps.runAdb(
              ["-s", device.serial, "shell", "pidof", quoteForDeviceShell(options.package)],
              {
                timeoutMs: 4000,
              },
            );
            pids = parsePidofOutput(pidOutput.toString("utf8"));
          } catch {
            pids = [];
          }
          if (pids.length === 0) return { device, lines: [] };
        }
        const command = buildLogcatArgs(device.serial, {
          lines: options.lines,
          ...(options.tag === undefined ? {} : { tag: options.tag }),
          ...(pids === undefined ? {} : { pids }),
        });
        if (!command.ok) throw new AgentError(command.error);
        const output = await this.deps.runAdb(command.args, { timeoutMs: 8000 });
        return { device, lines: parseLogcatLines(output.toString("utf8"), options.lines) };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Reads the phone's own clipboard, behind the separate clipboard permission. */
  async getClipboard(
    agent: AgentSession,
    serial: string | undefined,
    display?: string,
  ): Promise<{ device: Device; text: string }> {
    return this.act(
      agent,
      serial,
      "clipboard",
      "get_clipboard",
      {},
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const getter = this.deps.screens.getClipboard;
        if (getter === undefined) throw new AgentError("The device clipboard isn't available in this Ghosthands build.");
        const text = await getter(device.serial, activeDisplay);
        return { device, text };
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Reads the phone's current notifications, behind the separate notifications permission. */
  async listNotifications(
    agent: AgentSession,
    serial: string | undefined,
    options: { readonly package?: string; readonly limit?: number } = {},
  ): Promise<{ readonly device: Device; readonly notifications: readonly PhoneNotification[] }> {
    const limit = options.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new AgentError("limit must be a whole number from 1 to 50.");
    }
    return this.act(
      agent,
      serial,
      "notifications",
      "list_notifications",
      limit === 20 ? {} : { limit },
      async (device) => {
        let notifications: readonly PhoneNotification[];
        try {
          notifications = await readPhoneNotifications(this.deps.runAdb, device.serial);
        } catch (error) {
          if (error instanceof PhoneNotificationError) throw new AgentError(error.message);
          throw error;
        }
        const filtered =
          options.package === undefined
            ? notifications
            : notifications.filter((notification) => notification.package === options.package);
        return { device, notifications: filtered.slice(0, limit) };
      },
      {
        summary: (result) =>
          `read ${result.notifications.length} notification${result.notifications.length === 1 ? "" : "s"}`,
      },
    );
  }

  /** Waits for a notification posted or updated after the call started, behind the notifications permission. */
  async waitForNotification(
    agent: AgentSession,
    serial: string | undefined,
    options: { readonly package?: string; readonly contains?: string; readonly timeoutMs?: number } = {},
  ): Promise<{ readonly found: boolean; readonly notification?: PhoneNotification }> {
    const timeoutMs = options.timeoutMs ?? 30_000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 50_000) {
      throw new AgentError("timeout_ms must be a whole number from 1000 to 50000.");
    }
    return this.act(
      agent,
      serial,
      "notifications",
      "wait_for_notification",
      { timeout_ms: timeoutMs },
      async (device) => {
        try {
          return await waitForPhoneNotification({
            filter: {
              ...(options.package === undefined ? {} : { package: options.package }),
              ...(options.contains === undefined ? {} : { contains: options.contains }),
            },
            timeoutMs,
            now: () => this.now().getTime(),
            sleep: this.sleep,
            read: () => readPhoneNotificationSnapshots(this.deps.runAdb, device.serial),
            assertAvailable: async () => {
              this.assertNotPaused(agent);
              this.assertAgentPhoneAllowed(agent, device.serial);
              await this.assertDeviceConnected(device.serial);
            },
          });
        } catch (error) {
          if (error instanceof PhoneNotificationError) throw new AgentError(error.message);
          throw error;
        }
      },
      { summary: (result) => (result.found ? "found a notification" : "waited for a notification") },
    );
  }

  /** Sets the phone's own clipboard, behind the separate clipboard permission. Never touches the PC clipboard. */
  async setClipboard(
    agent: AgentSession,
    serial: string | undefined,
    text: string,
    display?: string,
  ): Promise<Device> {
    if (text.length > 100_000) {
      throw new AgentError("That clipboard text is too long. Keep it under 100,000 characters.");
    }
    return this.act(
      agent,
      serial,
      "clipboard",
      "set_clipboard",
      { length: [...text].length },
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const setter = this.deps.screens.setClipboard;
        if (setter === undefined) throw new AgentError("The device clipboard isn't available in this Ghosthands build.");
        setter(device.serial, text, activeDisplay);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Lists files in the phone's shared storage, behind the separate files permission. */
  async listFiles(
    agent: AgentSession,
    serial: string | undefined,
    path: string = DEFAULT_PHONE_PATH,
  ): Promise<ListFilesResult> {
    return this.act(
      agent,
      serial,
      "files",
      "list_files",
      { path },
      async (device) =>
        this.withFileTransfer(agent, device.serial, (signal, assertAvailable) =>
          this.phoneFiles.listFiles(device, path, { signal, assertAvailable }),
        ),
    );
  }

  /** Reads a small text or image file from the phone, behind the separate files permission. */
  async readFile(agent: AgentSession, serial: string | undefined, path: string): Promise<ReadFileResult> {
    return this.act(
      agent,
      serial,
      "files",
      "read_file",
      { path },
      async (device) =>
        this.withFileTransfer(agent, device.serial, (signal, assertAvailable) =>
          this.phoneFiles.readFile(device, path, { signal, assertAvailable }),
        ),
    );
  }

  /** Copies one file from the phone into the Ghosthands folder in Downloads, behind the files permission. */
  async copyFileToPc(agent: AgentSession, serial: string | undefined, path: string): Promise<CopyFileResult> {
    return this.act(
      agent,
      serial,
      "files",
      "copy_file_to_pc",
      { path },
      async (device) =>
        this.withFileTransfer(agent, device.serial, (signal, assertAvailable) =>
          this.phoneFiles.copyFileToPc(device, path, { signal, assertAvailable }),
        ),
    );
  }

  /** Copies a file from the Ghosthands folder, or text, onto the phone, behind the files permission. */
  async copyFileToPhone(
    agent: AgentSession,
    serial: string | undefined,
    request: CopyFileToPhoneRequest,
  ): Promise<CopyFileResult> {
    if (request.file !== undefined) assertPlainPcFileName(request.file, "file");
    if (request.name !== undefined) assertPlainPcFileName(request.name, "name");
    const targetPath = request.path ?? DEFAULT_PHONE_DOWNLOAD_PATH;
    const summaryArgs: Record<string, unknown> = {
      path: targetPath,
      ...(request.file === undefined ? {} : { file: request.file }),
      ...(request.name === undefined ? {} : { name: request.name }),
    };
    return this.act(
      agent,
      serial,
      "files",
      "copy_file_to_phone",
      summaryArgs,
      async (device) =>
        this.withFileTransfer(agent, device.serial, (signal, assertAvailable) =>
          this.phoneFiles.copyFileToPhone(
            device,
            { ...request, path: targetPath },
            { signal, assertAvailable },
          ),
        ),
    );
  }

  /** Runs one file action while pause, agent disconnect and phone disconnects can stop it. */
  private async withFileTransfer<T>(
    agent: AgentSession,
    serial: string,
    work: (signal: AbortSignal, assertAvailable: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    let controllers = this.fileTransfers.get(agent.id);
    if (controllers === undefined) {
      controllers = new Set<AbortController>();
      this.fileTransfers.set(agent.id, controllers);
    }
    controllers.add(controller);
    const assertAvailable = async (): Promise<void> => {
      this.assertNotPaused(agent);
      this.assertAgentPhoneAllowed(agent, serial);
      await this.assertDeviceConnected(serial);
    };
    try {
      return await work(controller.signal, assertAvailable);
    } finally {
      controllers.delete(controller);
      if (controllers.size === 0) this.fileTransfers.delete(agent.id);
    }
  }

  private async tapPoint(agent: AgentSession, device: Device, display: string, at: Point, known?: ScreenNow): Promise<void> {
    const p = this.toVideo(device.serial, display, at);
    const screen = known ?? (await this.quickScreen(device.serial, display));
    await this.askBeforeTap(agent, device, display, p, screen);
    const session = this.androidSession(device.serial, display);
    await session.tapAt(
      at,
      this.androidHooks(agent, device, display, {
        map: true,
        way: true,
        ...(screen === undefined ? {} : { screen: { nodes: screen.nodes, size: screen.size } }),
      }),
    );
    if (this.macroTrail !== undefined && agent.id !== "user") {
      const video = this.sizeOf(device.serial, display);
      if (video !== undefined) {
        const position = normalizedFromPoint(p, video);
        const found = screen === undefined ? this.phoneTrailTargetAt(device.serial, display, position) : phoneTargetAt(screen.nodes, screen.size, position);
        const scope = phoneScopeOf(screen?.nodes);
        this.macroTrail.record({
          type: "tap",
          device: this.phoneDevice(device.serial, display, scope),
          source: "agent",
          agentId: agent.id,
          position,
          ...(found?.target === undefined ? {} : { target: found.target }),
        });
      }
    }
  }

  async longPress(
    agent: AgentSession,
    serial: string | undefined,
    at: Point,
    durationMs: number,
    display?: string,
  ): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "long_press",
      { ...at },
      async (device, activeDisplay) => {
        const p = this.toVideo(device.serial, activeDisplay, at);
        const screen = await this.quickScreen(device.serial, activeDisplay);
        await this.askBeforeTap(agent, device, activeDisplay, p, screen);
        const session = this.androidSession(device.serial, activeDisplay);
        await session.longPressAt(
          at,
          durationMs,
          this.androidHooks(agent, device, activeDisplay, screen === undefined ? {} : { screen: { nodes: screen.nodes, size: screen.size } }),
        );
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async swipe(
    agent: AgentSession,
    serial: string | undefined,
    from: Point,
    to: Point,
    durationMs: number,
    display?: string,
  ): Promise<Device> {
    const args = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    return this.act(
      agent,
      serial,
      "control",
      "swipe",
      args,
      async (device, activeDisplay) => {
        const session = this.androidSession(device.serial, activeDisplay);
        // A point next to the screen is the agent's mistake, so it gets the hub's own error.
        for (const point of [from, to]) this.toVideo(device.serial, activeDisplay, point);
        await session.swipeAt(from, to, durationMs, this.androidHooks(agent, device, activeDisplay));
        if (this.macroTrail !== undefined && agent.id !== "user") {
          const video = this.sizeOf(device.serial, activeDisplay);
          if (video !== undefined) {
            const shot = shotSize(video, this.deps.screenshotMaxSide);
            const start = normalizedFromPoint(from, shot);
            const end = normalizedFromPoint(to, shot);
            const found = this.phoneTrailTargetAt(device.serial, activeDisplay, start);
            const scope = phoneScopeOf(this.lastTrees.get(screenKey(device.serial, activeDisplay))?.nodes);
            this.macroTrail.record({
              type: "swipe",
              device: this.phoneDevice(device.serial, activeDisplay, scope),
              source: "agent",
              agentId: agent.id,
              from: start,
              to: end,
              durationMs: Math.max(50, Math.round(durationMs)),
              ...(found?.target === undefined ? {} : { target: found.target }),
            });
          }
        }
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async scroll(
    agent: AgentSession,
    serial: string | undefined,
    direction: ScrollDirection,
    amount: ScrollAmount,
    at?: Point,
    display?: string,
  ): Promise<Device> {
    const args: Record<string, unknown> = at === undefined ? { direction, amount } : { direction, amount, x: at.x, y: at.y };
    return this.act(
      agent,
      serial,
      "control",
      "scroll",
      args,
      async (device, activeDisplay) => {
        if (this.sizeOf(device.serial, activeDisplay) === undefined) {
          throw new AgentError("Take a screenshot first, so the screen is open.");
        }
        if (at !== undefined) this.toVideo(device.serial, activeDisplay, at);
        const session = this.androidSession(device.serial, activeDisplay);
        await session.scroll(direction, amount, at, this.androidHooks(agent, device, activeDisplay));
        if (this.macroTrail !== undefined && agent.id !== "user") {
          const scope = phoneScopeOf(this.lastTrees.get(screenKey(device.serial, activeDisplay))?.nodes);
          this.macroTrail.record({
            type: "scroll",
            device: this.phoneDevice(device.serial, activeDisplay, scope),
            source: "agent",
            agentId: agent.id,
            direction,
            amount: amount === "page" ? 1 : 0.3,
          });
        }
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Throws when a running gesture should stop: pause always, user hold only for agents. */
  private assertGestureAllowed(agent: AgentSession, device: Device): void {
    this.assertNotPaused(agent);
    this.assertAgentPhoneAllowed(agent, device.serial);
    this.assertControlAvailable(agent, device);
  }

  /** Best-effort finger up after a failed or interrupted gesture without hiding the original error. */
  private liftTouch(serial: string, display: string, at: Point, pointerId?: number): void {
    try {
      this.sendInput(serial, display, {
        kind: "touch",
        action: "up",
        x: at.x,
        y: at.y,
        ...(pointerId === undefined ? {} : { pointerId }),
      });
    } catch {
      // Keep the error that stopped the gesture.
    }
  }

  /** Sends a straight-line swipe in video pixels, checking pause and holds before every point. */
  private async swipeOnScreen(
    agent: AgentSession,
    device: Device,
    display: string,
    from: Point,
    to: Point,
    durationMs: number,
    check: () => void = () => this.assertGestureAllowed(agent, device),
  ): Promise<void> {
    const session = this.androidSession(device.serial, display);
    await session.swipeVideoAt(
      from,
      to,
      durationMs,
      this.androidHooks(agent, device, display, { cursor: false, check }),
    );
  }

  /** Sends a tap in video pixels with pause and hold checks, lifting the finger if anything fails. */
  private async tapOnScreen(
    agent: AgentSession,
    device: Device,
    display: string,
    at: Point,
  ): Promise<void> {
    const session = this.androidSession(device.serial, display);
    await session.tapVideoAt(at, this.androidHooks(agent, device, display, { cursor: false }));
  }

  /** Presses a key with the driver, for the hub's own replays that drew their cursor already. */
  private async pressKeyOnScreen(
    agent: AgentSession,
    device: Device,
    display: string,
    key: AgentKey,
  ): Promise<void> {
    const session = this.androidSession(device.serial, display);
    await session.pressKey(key, this.androidHooks(agent, device, display, { cursor: false }));
  }

  /** Holds a press in video pixels in short slices so a pause or hold stops it within about 100 ms. */
  private async longPressOn(
    agent: AgentSession,
    device: Device,
    display: string,
    at: Point,
    durationMs: number,
  ): Promise<void> {
    const session = this.androidSession(device.serial, display);
    await session.longPressVideoAt(
      at,
      durationMs,
      this.androidHooks(agent, device, display, { cursor: false }),
    );
  }

  /** Types into the focused field, learns the way and remembers the focused field for the trail. */
  private async typePhoneText(
    agent: AgentSession,
    device: Device,
    display: string,
    text: string,
    options: {
      readonly recordTrail?: boolean | undefined;
      readonly recordWay?: boolean | undefined;
      readonly cursorLabel?: string | undefined;
    } = {},
  ): Promise<void> {
    const learning = options.recordWay !== false && this.wayRecorder?.isLearning(agent.id, device.serial) === true;
    const wantTrail = options.recordTrail !== false && this.macroTrail !== undefined && agent.id !== "user";
    let password = false;
    let field: WayField | undefined;
    let checked = false;
    let trailField: string | undefined;
    let trailSecret = false;
    let trailKnown = false;
    const session = this.androidSession(device.serial, display);
    await session.typeFocused(text, {
      ...this.androidHooks(agent, device, display, {
        ...(options.cursorLabel === undefined ? {} : { label: options.cursorLabel }),
        afterType: () => {
          if (!learning || display !== MAIN_DISPLAY) return;
          if (!checked) {
            this.wayRecorder?.markUnlearnable(agent.id, device.serial, "A typed text couldn't be checked on the screen.");
          } else {
            this.wayRecorder?.recordType(agent.id, device.serial, text, { password, field });
          }
        },
      }),
      prepare: async () => {
        if (learning || wantTrail) {
          if (display !== MAIN_DISPLAY) {
            if (learning) {
              this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It acted on another screen while a way was being learned.");
            }
          } else {
            const screen = await this.screenNow(device.serial, display);
            if (screen !== undefined) {
              const focused = focusedEditField(screen.nodes);
              if (learning) {
                password = focused?.password === true;
                field = focused?.field;
                checked = true;
              }
              if (wantTrail && focused !== undefined) {
                trailField = nodeName(focused.node);
                trailSecret = focused.password;
                trailKnown = true;
              }
            }
          }
        }
        await this.ensureShotSize(device.serial, display);
      },
    });
    if (wantTrail) {
      const scope = phoneScopeOf(this.lastTrees.get(screenKey(device.serial, display))?.nodes);
      this.macroTrail?.record({
        type: "type",
        device: this.phoneDevice(device.serial, display, scope),
        source: "agent",
        agentId: agent.id,
        text,
        known: trailKnown,
        ...(trailSecret ? { secret: true } : {}),
        ...(trailField === undefined ? {} : { field: trailField }),
      });
    }
  }

  async typeText(agent: AgentSession, serial: string | undefined, text: string, display?: string): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "type_text",
      { text },
      async (device, activeDisplay) => {
        await this.typePhoneText(agent, device, activeDisplay, text);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async clearText(agent: AgentSession, serial: string | undefined, display?: string): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "clear_text",
      {},
      async (device, activeDisplay) => {
        const session = this.androidSession(device.serial, activeDisplay);
        await session.clearFocused({
          ...this.androidHooks(agent, device, activeDisplay),
          prepare: async () => {
            await this.ensureShotSize(device.serial, activeDisplay);
          },
        });
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async key(agent: AgentSession, serial: string | undefined, key: AgentKey, display?: string): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "key",
      { key },
      async (device, activeDisplay) => {
        const learning = this.wayRecorder?.isLearning(agent.id, device.serial) === true;
        let enterRisky = true;
        const session = this.androidSession(device.serial, activeDisplay);
        await session.pressKey(key, {
          ...this.androidHooks(agent, device, activeDisplay, {
            afterKey: (pressed) => {
              if (!learning || activeDisplay !== MAIN_DISPLAY) return;
              if (pressed === "back") this.wayRecorder?.recordBack(agent.id, device.serial);
              else if (pressed === "enter") this.wayRecorder?.recordEnter(agent.id, device.serial, enterRisky);
              else this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It pressed a key that a remembered way can't replay.");
            },
          }),
          prepare: async () => {
            if (learning) {
              if (activeDisplay !== MAIN_DISPLAY) {
                this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It acted on another screen while a way was being learned.");
              } else if (key === "enter") {
                const screen = await this.screenNow(device.serial, activeDisplay);
                enterRisky = screen === undefined ? true : enterIsRisky(screen.nodes);
              }
            }
            await this.ensureShotSize(device.serial, activeDisplay);
            if (key === "back") await this.noteBackForMap(device.serial, activeDisplay);
            else this.mapRecorder?.interrupt(device.serial);
            if (key === "enter" && this.deps.reader?.running?.(device.serial) === true) {
              await this.askIfRisky(agent, device, activeDisplay, (now) => riskyFocus(now.nodes), await this.quickScreen(device.serial, activeDisplay));
            }
          },
        });
        if (this.macroTrail !== undefined && agent.id !== "user") {
          const scope = phoneScopeOf(this.lastTrees.get(screenKey(device.serial, activeDisplay))?.nodes);
          this.macroTrail.record({
            type: "press",
            device: this.phoneDevice(device.serial, activeDisplay, scope),
            source: "agent",
            agentId: agent.id,
            key,
          });
        }
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async launchApp(
    agent: AgentSession,
    serial: string | undefined,
    packageName: string,
    display?: string,
  ): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "launch_app",
      { package: packageName },
      async (device, activeDisplay) => {
        await this.ensureShotSize(device.serial, activeDisplay);
        const resolved = await this.resolveAppPackage(packageName, device.serial);
        if (activeDisplay === MAIN_DISPLAY) {
          this.wayRecorder?.launchedApp(agent.id, device.serial, resolved);
        } else {
          this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It acted on another screen while a way was being learned.");
        }
        this.cursor(agent, device, activeDisplay, "launch", [], 0, resolved);
        this.startAppOn(device.serial, activeDisplay, resolved);
        if (this.macroTrail !== undefined && agent.id !== "user") {
          this.macroTrail.record({
            type: "launch_app",
            device: this.phoneDevice(device.serial, activeDisplay, resolved),
            source: "agent",
            agentId: agent.id,
            package: resolved,
          });
        }
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Opens an address on the main screen, for open_uri, phone_act and macros. */
  private async openUriOn(
    agent: AgentSession,
    device: Device,
    display: string,
    uri: string,
    label: string = uri,
  ): Promise<void> {
    assertMainScreen(display, "Links");
    await this.ensureShotSize(device.serial, display);
    this.cursor(agent, device, display, "launch", [], 0, label);
    await this.deps.runAdb([
      "-s",
      device.serial,
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      quoteForDeviceShell(uri),
    ]);
  }

  async openUri(agent: AgentSession, serial: string | undefined, uri: string, display?: string): Promise<Device> {
    if (!uriSchema.safeParse(uri).success) {
      throw new AgentError("That is not a valid URI. Use a lowercase scheme such as https://example.com, with no spaces or quotes.");
    }
    return this.act(
      agent,
      serial,
      "control",
      "open_uri",
      { uri },
      async (device, activeDisplay) => {
        await this.openUriOn(agent, device, activeDisplay, uri);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  async openSettings(
    agent: AgentSession,
    serial: string | undefined,
    page: SettingsPage,
    display?: string,
  ): Promise<Device> {
    return this.act(
      agent,
      serial,
      "control",
      "open_settings",
      { page },
      async (device, activeDisplay) => {
        assertMainScreen(activeDisplay, "Settings pages");
        await this.ensureShotSize(device.serial, activeDisplay);
        this.cursor(agent, device, activeDisplay, "launch", [], 0, `settings: ${page}`);
        await this.deps.runAdb([
          "-s",
          device.serial,
          "shell",
          "am",
          "start",
          "-a",
          quoteForDeviceShell(`android.settings.${page}`),
        ]);
        return device;
      },
      display === undefined ? undefined : { display },
    );
  }

  /** Runs up to 20 phone actions in order through the phone macro device. */
  async phoneAct(
    agent: AgentSession,
    serial: string | undefined,
    actions: readonly PhoneActAction[],
    display?: string,
  ): Promise<PhoneActResult> {
    const details = new Map<number, PhoneActDone>();
    return this.act(
      agent,
      serial,
      "control",
      "phone_act",
      { actions: actions.length },
      async (device, activeDisplay) => {
        const listed = this.uiElements.get(elementKey(agent.id, device.serial, activeDisplay));
        const phone = this.phoneDeviceFor(agent, device, activeDisplay, undefined, false, true);
        await this.lockFor(device.serial, activeDisplay).run(async () => {
          if (this.isRunning(device.serial, activeDisplay)) {
            await this.openIfNotVisible(device.serial, activeDisplay);
          }
          await this.wakeIfAsleep(device.serial, activeDisplay);
          await this.ensureShotSize(device.serial, activeDisplay);
          this.wayRecorder?.onControlInput(device.serial, agent.id, "phone_act");
        });
        if (this.wayRecorder?.isLearning(agent.id, device.serial) === true) {
          for (const action of actions) {
            const problem = phoneActWayProblem(action);
            if (problem !== undefined) {
              this.wayRecorder.markUnlearnable(agent.id, device.serial, problem);
              break;
            }
          }
        }
        const trail = this.macroTrail;
        const recordStep = (done: PhoneActDone): void => {
          details.set(done.index, done);
          if (trail === undefined || agent.id === "user") return;
          const scope = done.scope ?? phoneScopeOf(this.lastTrees.get(screenKey(device.serial, activeDisplay))?.nodes);
          const trailDevice = this.phoneDevice(device.serial, activeDisplay, scope);
          const base = { device: trailDevice, source: "agent" as const, agentId: agent.id };
          const { action, element } = done;
          const target =
            element === undefined
              ? undefined
              : {
                  ...(element.role === "" ? {} : { role: element.role }),
                  ...(element.name === "" ? {} : { name: element.name }),
                };
          const namedTarget =
            target !== undefined && (target.role !== undefined || target.name !== undefined) ? target : undefined;
          switch (action.do) {
            case "click":
              trail.record({
                ...base,
                type: "tap",
                ...(namedTarget === undefined ? {} : { target: namedTarget }),
                ...(element?.at === undefined ? {} : { position: element.at }),
                ...(action.how === undefined ? {} : { how: action.how }),
              });
              return;
            case "fill":
              if (namedTarget === undefined) {
                trail.leaveOut(trailDevice, "Typing into something without a name was left out.", {
                  source: "agent",
                  agentId: agent.id,
                });
                return;
              }
              trail.record({
                ...base,
                type: "fill",
                target: namedTarget,
                text: action.text,
                known: true,
                ...(element?.secret === true ? { secret: true } : {}),
                ...(element?.name === undefined || element.name === "" ? {} : { field: element.name }),
              });
              return;
            case "type":
              return;
            case "press":
              trail.record({ ...base, type: "press", key: phoneActKey(action.key) });
              return;
            case "scroll":
              trail.record({ ...base, type: "scroll", direction: action.direction, amount: 1 });
              return;
            case "open": {
              const value = phoneActOpenTarget(action);
              if (value !== undefined) trail.record({ ...base, type: "open", address: value });
              return;
            }
            case "wait_for":
              trail.record({
                ...base,
                type: "wait_for",
                text: action.text,
                timeoutMs: action.timeoutMs ?? 10_000,
              });
              return;
          }
        };
        const outcome = await runPhoneAct(phone, actions, {
          ...(listed === undefined ? {} : { listed }),
          now: () => this.now().getTime(),
          sleep: (ms) => this.sleep(ms),
          onDone: recordStep,
        });
        let tree: AndroidTree | undefined;
        try {
          tree = await this.lockFor(device.serial, activeDisplay).run(() =>
            this.androidSession(device.serial, activeDisplay).readTree(),
          );
        } catch {
          tree = undefined;
        }
        if (tree !== undefined) {
          this.uiElements.set(elementKey(agent.id, device.serial, activeDisplay), tree.elements);
        }
        const size = tree?.size ?? this.sizeOf(device.serial, activeDisplay) ?? { width: 0, height: 0 };
        return {
          device,
          steps: outcome.steps,
          notRun: outcome.notRun,
          ui_tree: tree?.text ?? "The screen's elements could not be read.",
          width: size.width,
          height: size.height,
          elements: tree?.elements ?? [],
        };
      },
      {
        ok: (result) => result.notRun === 0 && result.steps.every((step) => step.outcome === "done"),
        summary: (result) => {
          const phrases = result.steps.flatMap((step, index) => {
            const action = actions[index];
            if (action === undefined) return [];
            return [phoneActStepWords(action, step.outcome, details.get(index))];
          });
          return phrases.length === 0 ? "did nothing on the phone" : joinStepWords(phrases);
        },
        locksItself: true,
        ...(display === undefined ? {} : { display }),
      },
    );
  }

  // ---- Macros ----

  /** Connects the shared macro runs after the services exist. */
  setMacroRuns(runs: MacroRuns | undefined): void {
    this.macroRuns = runs;
  }

  private macroStore(): MacroStore {
    if (this.deps.macros === undefined) throw new AgentError("Macros are not available in this Ghosthands build.");
    return this.deps.macros;
  }

  listMacros(): Macro[] {
    return this.macroStore().list();
  }

  findMacro(reference: string): Macro | undefined {
    return this.macroStore().find(reference);
  }

  private requireMacro(reference: string): Macro {
    const macro = this.macroStore().find(reference);
    if (macro === undefined) {
      throw new AgentError(`No macro named ${reference}. Call list_macros to see what is saved.`);
    }
    return macro;
  }

  private invalidMacroError(error: { readonly issues: readonly { readonly message: string }[] }): AgentError {
    const first = error.issues[0];
    return new AgentError(first === undefined ? "That macro is not valid." : `That macro is not valid: ${first.message}`);
  }

  /** Saves a new macro made by the user or an agent. It is available to run right away. */
  saveMacro(
    createdBy: string,
    name: string,
    steps: readonly MacroStep[],
    details: { readonly about?: string | undefined; readonly devices?: readonly MacroDeviceSlot[] | undefined } = {},
    options: { readonly agent?: boolean | undefined } = {},
  ): Macro {
    const maker = macroMaker(createdBy, options.agent === true);
    const parsed = macroSchema.safeParse({
      schemaVersion: MACRO_SCHEMA_VERSION,
      id: randomUUID(),
      name,
      createdBy: maker,
      ...(details.about === undefined ? {} : { about: details.about }),
      ...(details.devices === undefined ? {} : { devices: details.devices }),
      steps,
    });
    if (!parsed.success) throw this.invalidMacroError(parsed.error);
    return this.macroStore().save(parsed.data);
  }

  /** Changes a macro and records who changed it. */
  updateMacro(
    id: string,
    patch: {
      readonly name?: string | undefined;
      readonly about?: string | undefined;
      readonly devices?: readonly MacroDeviceSlot[] | undefined;
      readonly steps?: readonly MacroStep[] | undefined;
    },
    changedBy: string = "user",
    options: { readonly agent?: boolean | undefined } = {},
  ): Macro {
    const existing = this.macroStore().get(id);
    if (existing === undefined) throw new AgentError(`No macro with id ${id}. Refresh the list and try again.`);
    const changedSomething =
      patch.name !== undefined || patch.about !== undefined || patch.devices !== undefined || patch.steps !== undefined;
    const maker = macroMaker(changedBy, options.agent === true);
    const changed = changedSomething ? withChangedBy(existing.changedBy, maker) : existing.changedBy;
    const parsed = macroSchema.safeParse({
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.about === undefined ? {} : { about: patch.about }),
      ...(patch.devices === undefined ? {} : { devices: patch.devices }),
      ...(patch.steps === undefined ? {} : { steps: patch.steps }),
      ...(changed === undefined ? {} : { changedBy: changed }),
    });
    if (!parsed.success) throw this.invalidMacroError(parsed.error);
    return this.macroStore().save(parsed.data);
  }

  deleteMacro(id: string): boolean {
    return this.macroStore().delete(id);
  }

  /** Returns one saved macro as stored, validated, for export. */
  exportMacro(reference: string): Macro {
    return macroSchema.parse(this.requireMacro(reference));
  }

  /** Imports a macro file validated with the schema. A colliding id gets a fresh id instead of overwriting. */
  importMacro(
    raw: unknown,
    options: { readonly agent?: AgentSession | undefined; readonly file?: boolean | undefined } = {},
  ): Macro {
    const parsed = macroSchema.safeParse(raw);
    if (!parsed.success) throw this.invalidMacroError(parsed.error);
    let data = parsed.data;
    if (options.agent !== undefined) {
      const { changedBy: _dropped, ...rest } = data;
      data = macroSchema.parse({ ...rest, createdBy: macroMaker(options.agent.nickname, true) });
    }
    // A file can say anything about who made it, so its risky steps ask.
    if (options.file === true) data = macroSchema.parse({ ...data, createdBy: "file", changedBy: undefined });
    const collision = this.macroStore().get(data.id) !== undefined;
    const macro = collision ? macroSchema.parse({ ...data, id: randomUUID() }) : data;
    return this.macroStore().save(macro);
  }

  /** The last steps this agent did on one device, if it may use that device. */
  async lastMacroStepsFor(agent: AgentSession, given: string): Promise<MacroDraft> {
    const trail = this.macroTrail;
    if (trail === undefined) return { devices: [], steps: [], choices: [], notes: [] };
    const named = /^(browser|app)-\d+$/.test(given)
      ? []
      : (await this.listDevices()).filter((item) => displayName(item) === given.trim() && this.phoneAllowed(agent, item.serial));
    const device = named.length === 1 ? (named[0]?.serial ?? given) : given;
    const draft = trail.lastMacroSteps(device, { agentId: agent.id });
    const kind = draft.devices[0]?.kind;
    if (kind === "phone" && !this.phoneAllowed(agent, device)) {
      throw new AgentError(`The phone ${device} isn't one you may use. Choose a phone the user allowed.`);
    }
    if (kind === "browser") {
      const scope = this.browserScope;
      if (scope !== undefined) {
        try {
          await scope(agent, device);
        } catch {
          throw new AgentError(`The browser ${device} isn't one you may use. Open one with browser_open first.`);
        }
      }
    }
    if (kind === "desktop") {
      const scope = this.desktopScope;
      if (scope !== undefined) {
        try {
          await scope(agent, device);
        } catch {
          throw new AgentError(`The program ${device} isn't one you may use. Open it with desktop_open first.`);
        }
      }
    }
    return draft;
  }

  /** Resolves the phone a one-phone macro runs on to a device choice. */
  async resolvePhoneMacroChoice(
    agent: AgentSession,
    serial: string | undefined,
    slotId: string,
    display?: string,
  ): Promise<MacroDeviceChoice> {
    const device = await this.resolveDevice(serial, agent);
    return { slot: slotId, device: device.serial, ...(display === undefined ? {} : { display }) };
  }

  /** Runs a macro with chosen devices through MacroRuns for an agent and waits for the end. */
  async runMacroWithDevices(
    agent: AgentSession,
    reference: string,
    devices: readonly MacroDeviceChoice[],
    params: MacroParams = {},
  ): Promise<MacroRunResult> {
    const runs = this.macroRuns;
    if (runs === undefined) throw new AgentError("Macro runs are not available in this Ghosthands build.");
    const macro = this.requireMacro(reference);
    const missing = macro.devices.filter((slot) => !devices.some((choice) => choice.slot === slot.id));
    if (missing.length > 0) {
      const list = missing
        .map((slot) => `{"slot":"${slot.id}","device":"${slot.kind === "phone" ? "SERIAL1" : slot.kind === "browser" ? "new" : "<program id>"}"}`)
        .join(", ");
      throw new AgentError(
        `This macro needs a device for each slot. Missing ${missing.map((slot) => `${slot.id} (${slot.kind})`).join(", ")}. Pass devices: [${list}].`,
      );
    }
    const actor: MacroActor = { kind: "agent", name: agent.nickname, riskAllowed: false };
    const started = await runs.start({ macroId: macro.id, devices, params }, actor, agent.nickname, agent);
    if (!started.ok) throw new AgentError(started.error);
    const progress = await runs.wait(started.runId);
    const phoneSlot = macro.devices.find((slot) => slot.kind === "phone");
    const serial = phoneSlot === undefined ? undefined : devices.find((choice) => choice.slot === phoneSlot.id)?.device;
    const withSerial = (result: MacroRunResult): MacroRunResult =>
      serial === undefined ? result : { ...result, serial };
    const outcome = runs.outcome(started.runId);
    const result: MacroRunResult =
      outcome !== undefined
        ? withSerial(outcome)
        : progress.state === "done"
          ? withSerial({
              macroId: progress.macroId,
              macroName: progress.macroName,
              completed: true,
              stepsRun: progress.totalSteps,
              totalSteps: progress.totalSteps,
            })
          : withSerial({
              macroId: progress.macroId,
              macroName: progress.macroName,
              completed: false,
              stepsRun: Math.max(0, progress.step - 1),
              totalSteps: progress.totalSteps,
              failedStep: {
                index: progress.step,
                kind: macro.steps[progress.step - 1]?.kind ?? "tap",
                error: progress.error ?? "The macro stopped.",
              },
            });
    if (serial !== undefined) {
      const choice = devices.find((item) => item.slot === phoneSlot?.id);
      const model = this.names.get(serial);
      this.record(
        agent,
        { serial, state: "device", ...(model === undefined ? {} : { model }) },
        "run_macro",
        `ran macro ${macro.name}`,
        result.completed,
        choice?.display ?? MAIN_DISPLAY,
      );
    }
    return result;
  }

  /** Runs a macro as an agent: pause, control permission, per-display lock, cursor and log all apply. */
  async runMacro(
    agent: AgentSession,
    serial: string | undefined,
    reference: string,
    params: MacroParams = {},
    display?: string,
  ): Promise<MacroRunResult> {
    const macro = this.requireMacro(reference);
    const snapshot = snapshotMacroTree({ find: (name) => this.macroStore().find(name) }, macro);
    return this.act(
      agent,
      serial,
      "control",
      "run_macro",
      { macro: snapshot.macro.name, steps: snapshot.macro.steps.length },
      async (device, activeDisplay) =>
        this.runMacroOn(agent, device, activeDisplay, snapshot.macro, params, snapshot.library),
      { ok: (result) => result.completed, ...(display === undefined ? {} : { display }) },
    );
  }

  /** Runs a macro from the app's window, on the user's own behalf, with a cursor and log entry. */
  async runMacroAsUser(
    serial: string | undefined,
    reference: string,
    params: MacroParams = {},
    display?: string,
  ): Promise<MacroRunResult> {
    const macro = this.requireMacro(reference);
    const snapshot = snapshotMacroTree({ find: (name) => this.macroStore().find(name) }, macro);
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    return this.act(
      user,
      serial,
      "control",
      "run_macro",
      { macro: snapshot.macro.name, steps: snapshot.macro.steps.length },
      async (device, activeDisplay) =>
        this.runMacroOn(user, device, activeDisplay, snapshot.macro, params, snapshot.library),
      { permission: false, ok: (result) => result.completed, ...(display === undefined ? {} : { display }) },
    );
  }

  /**
   * Runs one macro on several screens at once for an agent. Each screen is its own hub
   * call, so permissions, locks, pause, cursors and log lines are checked per device and display.
   */
  async runMacroMany(
    agent: AgentSession,
    targets: readonly BulkMacroTarget[],
    reference: string,
    params: MacroParams = {},
  ): Promise<MacroBulkOutcome> {
    try {
      this.requireMacro(reference);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const results: readonly BulkMacroResult[] = await runMacroBulk(targets, (target) =>
      this.runMacro(agent, target.serial, reference, params, target.display),
    );
    return { ok: true, results };
  }

  /** Runs one macro on several selected tiles for the window's user, in parallel, each through the hub. */
  async runMacroManyAsUser(
    targets: readonly BulkMacroTarget[],
    reference: string,
    params: MacroParams = {},
  ): Promise<MacroBulkOutcome> {
    try {
      this.requireMacro(reference);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const results: readonly BulkMacroResult[] = await runMacroBulk(targets, (target) =>
      this.runMacroAsUser(target.serial, reference, params, target.display),
    );
    return { ok: true, results };
  }

  /** Opens one phone for a macro run from the window, a schedule or an agent. */
  async openPhoneMacroDevice(
    choice: MacroDeviceChoice,
    slot: MacroDeviceSlot,
    actor: MacroActor,
    signal?: AbortSignal,
    agent?: AgentSession,
  ): Promise<MacroDevice> {
    if (slot.kind !== "phone") {
      throw new Error(`${slot.id} isn't a phone.`);
    }
    const stopped = (): boolean => signal?.aborted === true;
    if (stopped()) throw new MacroStepError("Stopped.", false, true);
    let session: AgentSession;
    if (actor.kind === "user") {
      session = { id: "user", nickname: "you", slot: 1 };
    } else {
      if (agent === undefined) {
        throw new Error("An agent macro run needs the agent's session.");
      }
      session = agent;
    }
    this.assertNotPaused(session);
    const device = await this.resolveDevice(choice.device, session);
    if (actor.kind === "agent") await this.permit(session, device, "control", "run_macro");
    if (stopped()) throw new MacroStepError("Stopped.", false, true);
    this.assertNotPaused(session);
    const display = this.resolveDisplay(device.serial, choice.display);
    await this.ensureShotSize(device.serial, display);
    if (stopped()) throw new MacroStepError("Stopped.", false, true);
    return this.phoneDeviceFor(session, device, display, "macro", actor.riskAllowed, true);
  }

  private phoneDeviceFor(
    agent: AgentSession,
    device: Device,
    display: string,
    label: string | undefined,
    riskAllowed: boolean,
    perActionLock: boolean,
  ): MacroDevice {
    const deviceAgent: AgentSession = agent.id === "user" ? { ...agent } : agent;
    this.macroRiskAllowed.set(deviceAgent, riskAllowed);
    return createPhoneDevice(this.phoneBridge(deviceAgent, device, display, label, riskAllowed, perActionLock));
  }

  private async resolveAppPackage(what: string, serial: string): Promise<string> {
    const text = what.trim();
    if (PACKAGE_NAME.test(text)) return text;
    const appNames = this.deps.appNames;
    if (appNames === undefined) {
      throw new AgentError(`No app called ${JSON.stringify(text)} is known. Use its package name such as com.android.chrome.`);
    }
    const plain = (value: string): string => value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
    const wanted = plain(text);
    const find = (): { readonly packages: string[]; readonly exact: string[] } => {
      const packages: string[] = [];
      const exact: string[] = [];
      for (const [packageName, name] of Object.entries(appNames.names())) {
        if (plain(name) === wanted) packages.push(packageName);
        if (name.trim() === text) exact.push(packageName);
      }
      return { packages: packages.toSorted(), exact: exact.toSorted() };
    };
    let found = find();
    if (found.packages.length === 0) {
      await appNames.want([text], [serial]);
      found = find();
    }
    const exact = found.exact[0];
    if (exact !== undefined) return exact;
    const first = found.packages[0];
    if (first === undefined) {
      throw new AgentError(`No app called ${JSON.stringify(text)} was found on ${this.names.get(serial) ?? serial}.`);
    }
    if (found.packages.length > 1) {
      throw new AgentError(`More than one app is called ${JSON.stringify(text)}. Use the package name instead.`);
    }
    return first;
  }

  private phoneBridge(
    agent: AgentSession,
    device: Device,
    display: string,
    label: string | undefined,
    riskAllowed: boolean,
    perActionLock: boolean,
  ): PhoneMacroBridge {
    this.macroRiskAllowed.set(agent, riskAllowed);
    let photoAsked = false;
    const inputsBefore = this.userInputs.get(device.serial);
    /** Agents are held back by the control rules. The user's own macro isn't, so it stops here. */
    const assertNotTakenOver = (): void => {
      if (agent.id === "user" && this.userInputs.get(device.serial) !== inputsBefore) {
        throw new MacroStepError("You used this phone yourself, so the macro stopped.", false, true, "held");
      }
    };
    const checkReady = (): void => {
      try {
        this.assertNotPaused(agent);
        this.assertAgentPhoneAllowed(agent, device.serial);
        this.assertControlAvailable(agent, device);
        assertNotTakenOver();
      } catch (error) {
        throw asMacroStepError(error, false, "held");
      }
    };
    const guarded = async <T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> => {
      try {
        if (signal?.aborted === true) throw new MacroStepError("Stopped.", false, true, "held");
        const runWork = async (): Promise<T> => {
          checkReady();
          if (perActionLock) await this.ensureShotSize(device.serial, display);
          return work();
        };
        if (perActionLock) return await this.lockFor(device.serial, display).run(runWork);
        return await runWork();
      } catch (error) {
        throw asMacroStepError(error);
      }
    };

    const bridge: PhoneMacroBridge = {
      serial: device.serial,
      display,
      name: displayName(device),
      check: (): void => {
        checkReady();
      },
      readScreen: (signal): Promise<PhoneMacroScreen | undefined> =>
        guarded(signal, async () => {
          try {
            const tree = await this.androidSession(device.serial, display).readTree();
            return { nodes: tree.nodes, size: tree.deviceSize, listed: tree.listed, shot: tree.size };
          } catch {
            return undefined;
          }
        }),
      size: (): Size | undefined => this.sizeOf(device.serial, display),
      tap: (point, how, signal): Promise<void> =>
        guarded(signal, async () => {
          const p = this.normalizedToVideo(device.serial, display, point);
          const screen = await this.quickScreen(device.serial, display);
          await this.askBeforeTap(agent, device, display, p, screen);
          if (label === undefined) this.noteTapForWay(agent, device.serial, display, p, screen);
          if (how === "long") {
            const duration = 600;
            this.cursor(agent, device, display, "long_press", [p], duration, label);
            await this.longPressOn(agent, device, display, p, duration);
            return;
          }
          this.cursor(agent, device, display, "tap", [p], 0, label);
          await this.tapOnScreen(agent, device, display, p);
          if (how === "double") {
            await this.sleep(80);
            this.cursor(agent, device, display, "tap", [p], 0, label);
            await this.tapOnScreen(agent, device, display, p);
          }
        }),
      swipe: (from, to, durationMs, signal): Promise<void> =>
        guarded(signal, async () => {
          const a = this.normalizedToVideo(device.serial, display, from);
          const b = this.normalizedToVideo(device.serial, display, to);
          this.cursor(agent, device, display, "swipe", [a, b], durationMs, label);
          await this.swipeOnScreen(agent, device, display, a, b, durationMs);
        }),
      type: (text, signal, options): Promise<void> =>
        guarded(signal, async () => {
          const record = label === undefined && options?.fill !== true;
          await this.typePhoneText(agent, device, display, text, {
            recordTrail: record,
            recordWay: record,
            ...(label === undefined ? {} : { cursorLabel: `${label}: typing ${[...text].length} characters` }),
          });
        }),
      clear: (signal): Promise<void> =>
        guarded(signal, async () => {
          this.cursor(agent, device, display, "key", [], 0, label === undefined ? "clear text" : `${label}: clear text`);
          const session = this.androidSession(device.serial, display);
          await session.clearFocused(this.androidHooks(agent, device, display, { cursor: false }));
        }),
      press: (key: MacroKey, modifiers, signal): Promise<void> =>
        guarded(signal, async () => {
          if (key === "enter" && this.deps.reader?.running?.(device.serial) === true) {
            await this.askIfRisky(
              agent,
              device,
              display,
              (now) => riskyFocus(now.nodes),
              await this.quickScreen(device.serial, display),
            );
          }
          const learning = label === undefined && this.wayRecorder?.isLearning(agent.id, device.serial) === true;
          let enterRisky = true;
          if (learning && key === "enter") {
            const screen = await this.screenNow(device.serial, display);
            enterRisky = screen === undefined ? true : enterIsRisky(screen.nodes);
          }
          this.cursor(
            agent,
            device,
            display,
            "key",
            [],
            0,
            label === undefined ? key : `${label}: ${keyStepLabel(key, modifiers)}`,
          );
          this.assertGestureAllowed(agent, device);
          if (modifiers !== undefined && Object.values(modifiers).some((on) => on === true)) {
            this.sendInput(device.serial, display, { kind: "hidKey", key, modifiers });
          } else {
            this.sendInput(device.serial, display, { kind: "key", keycode: MACRO_KEY_CODES[key], ctrl: false });
          }
          if (learning) {
            if (key === "back") {
              this.wayRecorder?.recordBack(agent.id, device.serial);
            } else if (key === "enter") {
              this.wayRecorder?.recordEnter(agent.id, device.serial, enterRisky);
            } else {
              this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It pressed a key that a remembered way can't replay.");
            }
          }
        }),
      scroll: (direction, amount, signal, at): Promise<void> =>
        guarded(signal, async () => {
          const session = this.androidSession(device.serial, display);
          const scrollAmount: "page" | "small" = amount >= 0.75 ? "page" : "small";
          const times = amount > 1 ? Math.min(Math.round(amount), 20) : 1;
          let point: Point | undefined;
          if (at !== undefined) {
            const video = this.sizeOf(device.serial, display);
            if (video === undefined) throw new AgentError("The screen is not running. Try again once it is open.");
            point = normalizedToPoint(at, shotSize(video, this.deps.screenshotMaxSide));
          }
          for (let count = 0; count < times; count += 1) {
            await session.scroll(
              direction,
              scrollAmount,
              point,
              this.androidHooks(
                agent,
                device,
                display,
                label === undefined ? {} : { label: `${label}: scroll ${direction}` },
              ),
            );
          }
        }),
      open: (what, signal): Promise<void> =>
        guarded(signal, async () => {
          const text = what.trim();
          const withScheme = phoneOpenAddress(text);
          if (withScheme !== undefined) {
            if (!uriSchema.safeParse(withScheme).success) {
              throw asMacroStepError(
                new AgentError("That is not a valid address. Use one such as https://example.com, with no spaces or quotes."),
                false,
                "refused",
              );
            }
            if (label === undefined) {
              this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It opened a link, which a remembered way can't replay.");
            }
            try {
              await this.openUriOn(
                agent,
                device,
                display,
                withScheme,
                label === undefined ? withScheme : `${label}: ${withScheme}`,
              );
            } catch (error) {
              throw asMacroStepError(error, false, "refused");
            }
            return;
          }
          const packageName = await this.resolveAppPackage(text, device.serial);
          await this.ensureShotSize(device.serial, display);
          if (label === undefined) {
            if (display === MAIN_DISPLAY) {
              this.wayRecorder?.launchedApp(agent.id, device.serial, packageName);
            } else {
              this.wayRecorder?.markUnlearnable(agent.id, device.serial, "It acted on another screen while a way was being learned.");
            }
          }
          this.cursor(
            agent,
            device,
            display,
            "launch",
            [],
            0,
            label === undefined ? packageName : `${label}: ${packageName}`,
          );
          this.startAppOn(device.serial, display, packageName);
        }),
      speak: (text, signal): Promise<void> =>
        guarded(signal, async () => {
          if (this.deps.speak === undefined) {
            throw new AgentError("PC speech is not available. Read the voice step out loud yourself, or export the instructions.");
          }
          this.cursor(agent, device, display, "key", [], 0, `${label}: saying ${JSON.stringify(text)}`);
          await this.deps.speak(text);
        }),
      playGame: (packageName, moves, signal): Promise<void> =>
        guarded(signal, async () => {
          await this.playGameOn(agent, device, display, packageName, moves, `${label}: `);
        }),
      helper: (step, signal): Promise<void> =>
        guarded(signal, async () => {
          const move = { do: step.do, ...(step.when === undefined ? {} : { when: step.when }) };
          const result = await this.doActionsOn(agent, device, display, [move], 20_000, true);
          const failed = result.moves.find((item) => !item.ok);
          if (failed !== undefined) {
            throw new AgentError(failed.problem ?? `The helper couldn't do ${JSON.stringify(failed.do)}.`);
          }
        }),
      goal: (step, signal): Promise<void> =>
        guarded(signal, async () => {
          const result = await this.achieveOn(
            agent,
            device,
            display,
            { goal: step.goal, doneWhen: { text: step.doneWhen } },
            { knownOnly: true },
          );
          if (result.state !== "done") {
            throw new AgentError(result.reason ?? "Ghosthands doesn't know a way to do this yet. Let an agent do it once.");
          }
        }),
      goTo: (step, signal): Promise<void> =>
        guarded(signal, async () => {
          await this.walkTo(agent, device, display, step.place);
        }),
      photo: (step, signal): Promise<void> =>
        guarded(signal, async () => {
          const camera = this.deps.camera;
          if (camera?.photo === undefined) {
            throw new AgentError("Camera photos aren't available in this Ghosthands build.");
          }
          if (!riskAllowed && !photoAsked) {
            await this.requireCameraAccess(agent, device.serial, capabilityForFacing(step.camera), true);
            photoAsked = true;
          }
          const state = camera.state(device.serial);
          const wasRunning = state.running && state.audioOnly !== true;
          let started = false;
          try {
            if (!wasRunning) {
              await this.startCamera(
                agent,
                device.serial,
                {
                  camera: step.camera,
                  ...(step.lens === undefined ? {} : { lens: step.lens }),
                },
                true,
              );
              started = true;
            } else if (step.lens !== undefined) {
              try {
                await this.setCamera(agent, device.serial, { lens: step.lens });
              } catch {
                // A plain camera has no lenses; the current camera still takes the photo.
              }
            }
            await this.takePhoto(
              agent,
              device.serial,
              { format: "jpeg", quality: 95, count: 1, flash: false },
              undefined,
              true,
            );
          } finally {
            if (started) {
              try {
                await this.stopCamera(agent, device.serial);
              } catch {
                camera.stop(device.serial);
              }
            }
          }
        }),
    };
    return bridge;
  }

  private async runMacroOn(
    agent: AgentSession,
    device: Device,
    display: string,
    macro: Macro,
    params: MacroParams,
    library?: MacroLibrary,
  ): Promise<MacroRunResult> {
    const snapshotMacro = macro;
    const snapshotLibrary =
      library ?? snapshotMacroTree({ find: (reference) => this.macroStore().find(reference) }, macro).library;
    const phoneSlots = snapshotMacro.devices.filter((slot) => slot.kind === "phone");
    if (phoneSlots.length > 1) {
      throw new AgentError(
        "This macro uses more than one phone. Start it with devices so each slot can have its own phone.",
      );
    }
    await this.ensureShotSize(device.serial, display);
    const riskAllowed = agent.id === "user" ? macroTreeIsUsersOwn(snapshotMacro, snapshotLibrary) : false;
    const devices = new Map<string, MacroDevice>();
    for (const slot of snapshotMacro.devices) {
      if (slot.kind !== "phone") {
        throw new AgentError("This macro needs a browser or a program. Start it with devices, one for each slot.");
      }
      devices.set(slot.id, this.phoneDeviceFor(agent, device, display, snapshotMacro.name, riskAllowed, false));
    }
    const result = await new MacroRunner(devices, {
      macros: snapshotLibrary,
      checkParams: false,
      sleep: (ms) => this.sleep(ms),
      now: () => this.now().getTime(),
    }).run(snapshotMacro, params);
    return { ...result, serial: device.serial };
  }

  private normalizedToVideo(serial: string, display: string, point: NormalizedPoint): Point {
    const video = this.sizeOf(serial, display);
    if (video === undefined) throw new AgentError("The screen is not running. Try again once it is open.");
    return normalizedToPoint(point, video);
  }

  /** The selector of the UI element under a recorded point, for the user's recorder. */
  async macroTargetAt(serial: string, point: NormalizedPoint): Promise<MacroTarget | undefined> {
    try {
      const read = await this.readScreen(serial);
      if (read?.size === undefined) return undefined;
      return targetAt(read.nodes, read.size, point);
    } catch {
      return undefined;
    }
  }

  // ---- Internals ----

  /** Runs one tool call: pause check, device choice, permission, the work, and the activity record. */
  private async act<T>(
    agent: AgentSession,
    serial: string | undefined,
    capability: Capability,
    tool: string,
    args: Readonly<Record<string, unknown>>,
    work: (device: Device, display: string) => Promise<T>,
    options?: {
      readonly permission?: boolean;
      readonly ok?: (result: T) => boolean;
      readonly display?: string;
      /** False for unlock, which sends its own explicit wake before entering the PIN. */
      readonly wake?: boolean;
      /** Overrides summarize when the plain summary depends on the result. */
      readonly summary?: (result: T) => string;
      /** The JPEG to keep for the viewer, when the call returns one. */
      readonly picture?: (result: T) => Uint8Array | undefined;
      /** The work takes the screen's lock itself, only while it touches. For long calls that mostly wait. */
      readonly locksItself?: boolean;
    },
  ): Promise<T> {
    this.assertNotPaused(agent);
    const device = await this.resolveDevice(serial, agent);
    // Without a serial the only phone is meant, but not right after a browser or program: text for a page must never land in a chat.
    const other = this.lastOther.get(agent);
    if (other !== undefined && serial === undefined && capability === "control" && !NAMES_A_PHONE.has(tool)) {
      throw new AgentError(`Nothing was sent, because you used ${other.name} last. For ${displayName(device)} pass serial ${device.serial}. For ${other.name} use ${other.tool}.`);
    }
    this.lastOther.delete(agent);
    const display = this.resolveDisplay(device.serial, options?.display);
    if (capability === "control") this.assertControlAvailable(agent, device);
    if (capability === "control" && (tool === "scroll" || tool === "swipe")) this.mapRecorder?.scrolled(device.serial);
    else if (capability === "control" && !MAPPED_TOOLS.has(tool)) this.mapRecorder?.interrupt(device.serial);
    let ok = false;
    // Set once input is about to go out to a running screen.
    let sending = false;
    let summary = summarize(tool, args);
    let picture: Uint8Array | undefined;
    try {
      if (options?.permission !== false) await this.permit(agent, device, capability, tool);
      this.assertNotPaused(agent);
      this.assertAgentPhoneAllowed(agent, device.serial);
      if (capability === "control") this.assertControlAvailable(agent, device);
      const serialized = (capability === "control" || capability === "clipboard") && options?.locksItself !== true;
      const result = serialized
        ? await this.lockFor(device.serial, display).run(async () => {
            // A screen can run on without a picture, for example after the window reloaded. Show it again first.
            if (capability === "control" && this.isRunning(device.serial, display)) await this.openIfNotVisible(device.serial, display);
            if (capability === "control" && options?.wake !== false) await this.wakeIfAsleep(device.serial, display);
            if (tool !== "achieve" && (capability === "control" || tool === "set_clipboard")) {
              this.wayRecorder?.onControlInput(device.serial, agent.id, tool);
            }
            sending = INPUT_TOOLS.has(tool) && this.isRunning(device.serial, display);
            return work(device, display);
          })
        : await work(device, display);
      if (sending && !this.isRunning(device.serial, display)) throw lostScreen(device);
      ok = options?.ok === undefined ? true : options.ok(result);
      if (options?.summary !== undefined) summary = options.summary(result);
      if (ok && options?.picture !== undefined) picture = options.picture(result);
      return result;
    } catch (error) {
      if (sending && !this.isRunning(device.serial, display)) throw lostScreen(device);
      throw error;
    } finally {
      this.record(agent, device, tool, summary, ok, display, picture);
    }
  }

  private async permit(agent: AgentSession, device: Device, capability: Capability, tool: string): Promise<void> {
    // The user never needs their own permission, for example when the window runs the device doctor.
    if (agent.id === "user") return;
    this.assertPhoneWritable(agent, device, capability, tool);
    const answer = await this.mayUse(agent, device.serial, capability, tool);
    if (answer === "pending") {
      throw new AgentError(
        `The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then call ${tool} again.`,
      );
    }
    if (answer === "deny") {
      const verb =
        capability === "view"
          ? "see"
          : capability === "control"
            ? "control"
            : capability === "clipboard"
              ? "use the clipboard of"
              : capability === "notifications"
                ? "read the notifications of"
              : capability === "files"
                ? "use files on"
                : `use ${capabilityLabel(capability)} of`;
      throw new AgentError(`The user did not allow ${agent.nickname} to ${verb} ${displayName(device)}.`);
    }
  }

  /** Maps a room or virtual display id to the display its actions act on; the main screen passes through. */
  private resolveDisplay(serial: string, raw: string | undefined): string {
    if (raw === undefined || raw === "" || raw === MAIN_DISPLAY) return MAIN_DISPLAY;
    const room = this.rooms.get(raw);
    if (room !== undefined) {
      if (room.serial !== serial) throw new AgentError(`Room ${raw} is on ${room.serial}, not ${serial}.`);
      return room.display;
    }
    const virtual = this.virtualDisplays.get(raw);
    if (virtual !== undefined && virtual.serial !== serial) {
      throw new AgentError(`Display ${raw} is on ${virtual.serial}, not ${serial}.`);
    }
    return raw;
  }

  private lockFor(serial: string, display: string = MAIN_DISPLAY): AsyncMutex {
    const key = `${serial}\u0000${display}`;
    let lock = this.deviceLocks.get(key);
    if (lock === undefined) {
      lock = new AsyncMutex();
      this.deviceLocks.set(key, lock);
    }
    return lock;
  }

  /** Calls ScreenManager with two arguments for the main screen so simple fakes and warnings stay unchanged. */
  private isRunning(serial: string, display: string): boolean {
    return display === MAIN_DISPLAY
      ? this.deps.screens.isRunning(serial)
      : this.deps.screens.isRunning(serial, display);
  }

  private sizeOf(serial: string, display: string): Size | undefined {
    return display === MAIN_DISPLAY ? this.deps.screens.size(serial) : this.deps.screens.size(serial, display);
  }

  private waitRunningOn(serial: string, timeoutMs: number, display: string): Promise<void> {
    return display === MAIN_DISPLAY
      ? this.deps.screens.waitRunning(serial, timeoutMs)
      : this.deps.screens.waitRunning(serial, timeoutMs, display);
  }

  /** The last check before anything reaches a phone. Lifting a finger is always allowed, so none stays down. */
  private assertShown(serial: string, display: string): void {
    if (this.deps.screens.isShown?.(serial, display) !== false) return;
    throw new AgentError("This screen isn't shown in the Ghosthands window any more, so the rest was not done. Take a screenshot to open it, then try again.");
  }

  private sendInput(serial: string, display: string, input: ScreenInput): void {
    if (!(input.kind === "touch" && input.action === "up")) this.assertShown(serial, display);
    if (display === MAIN_DISPLAY) this.deps.screens.input(serial, input);
    else this.deps.screens.input(serial, input, display);
  }

  private startAppOn(serial: string, display: string, name: string): void {
    this.assertShown(serial, display);
    if (display === MAIN_DISPLAY) this.deps.screens.startApp(serial, name);
    else this.deps.screens.startApp(serial, name, display);
  }

  private wakeOn(serial: string, display: string): void {
    if (display === MAIN_DISPLAY) this.deps.screens.wake?.(serial);
    else this.deps.screens.wake?.(serial, display);
  }

  private pasteTextOn(serial: string, display: string, text: string): void {
    this.assertShown(serial, display);
    if (display === MAIN_DISPLAY) this.deps.screens.pasteText(serial, text);
    else this.deps.screens.pasteText(serial, text, display);
  }

  private async resolveDevice(serial: string | undefined, agent?: AgentSession): Promise<Device> {
    const devices = await this.listDevices();
    if (serial !== undefined && agent !== undefined) this.assertAgentPhoneAllowed(agent, serial);
    const visible = agent === undefined ? devices : devices.filter((device) => this.phoneAllowed(agent, device.serial));
    const ready = visible.filter(isReady);
    if (serial !== undefined) {
      const device = devices.find((d) => d.serial === serial);
      if (device === undefined) throw new AgentError(`No device ${serial}. Call list_devices to see what is connected.`);
      if (!isReady(device)) throw new AgentError(`${displayName(device)} is ${device.state}, not ready.`);
      return device;
    }
    const [only, ...others] = ready;
    if (only === undefined) {
      throw new AgentError((agent === undefined ? undefined : this.whyNoPhone(agent, devices)) ?? "No ready Android device is connected.");
    }
    if (others.length > 0) {
      throw new AgentError(`Several devices are connected (${ready.map((d) => d.serial).join(", ")}). Pass a serial.`);
    }
    return only;
  }

  /** Runs `adb shell dumpsys` for one service with a short timeout. */
  private async dumpSystem(serial: string, service: string): Promise<string> {
    const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", service], { timeoutMs: 4000 });
    return output.toString("utf8");
  }

  /** Reads `dumpsys window`, returning undefined if it fails so callers can skip optional hints. */
  private async readWindowDump(serial: string): Promise<string | undefined> {
    try {
      return await this.dumpSystem(serial, "window");
    } catch {
      return undefined;
    }
  }

  /**
   * Remembers what the next tap or Back starts from, so the map can learn where it leads. Only
   * while the helper runs anyway: without it a read takes seconds, and that's not worth it.
   */
  private noteTapForMap(serial: string, display: string, at: Point, screen: AndroidScreen | undefined): void {
    const video = this.sizeOf(serial, display);
    const learn = display === MAIN_DISPLAY && this.deps.reader?.running?.(serial) === true;
    if (!learn || screen === undefined || video === undefined) this.mapRecorder?.interrupt(serial);
    else this.mapRecorder?.before(serial, screen.nodes, toDevicePoint(at, video, screen.size));
  }

  private noteTapForWay(agent: AgentSession, serial: string, display: string, at: Point, screen: AndroidScreen | undefined): void {
    const video = this.sizeOf(serial, display);
    if (this.wayRecorder?.has(agent.id, serial) !== true) return;
    if (display !== MAIN_DISPLAY) {
      this.wayRecorder.markUnlearnable(agent.id, serial, "It acted on another screen while a way was being learned.");
    } else if (screen === undefined || video === undefined) {
      this.wayRecorder.markUnlearnable(agent.id, serial, "A tap couldn't be recorded because the screen wasn't read.");
    } else {
      this.wayRecorder.recordTap(agent.id, serial, screen.nodes, toDevicePoint(at, video, screen.size));
    }
  }

  private async noteBackForMap(serial: string, display: string): Promise<void> {
    const read = this.mapRecorder !== undefined && display === MAIN_DISPLAY && this.deps.reader?.running?.(serial) === true ? await this.quickScreen(serial, display) : undefined;
    if (read === undefined) this.mapRecorder?.interrupt(serial);
    else this.mapRecorder?.before(serial, read.nodes, "back");
  }

  /** The callbacks the driver uses for cursors, map learning and way learning. */
  private androidHooks(
    agent: AgentSession,
    device: Device,
    display: string,
    options: {
      readonly screen?: AndroidScreen;
      readonly cursor?: boolean;
      readonly map?: boolean;
      readonly way?: boolean;
      readonly afterType?: (text: string) => void;
      readonly afterKey?: (key: AgentKey) => void;
      readonly check?: () => void;
      readonly label?: string;
    } = {},
  ): AndroidHooks {
    const screen = options.screen;
    const way: AndroidWayHooks = {
      ...(options.way === true
        ? {
            tap: (atScreen: AndroidScreen | undefined, point: Point) =>
              this.noteTapForWay(agent, device.serial, display, point, atScreen),
          }
        : {}),
      ...(options.afterType === undefined ? {} : { afterType: options.afterType }),
      ...(options.afterKey === undefined ? {} : { afterKey: options.afterKey }),
    };
    return {
      pointerId: agent.slot,
      check: options.check ?? (() => this.assertGestureAllowed(agent, device)),
      ...(options.cursor === false
        ? {}
        : {
            cursor: (event: AndroidCursorEvent) =>
              this.cursor(agent, device, display, event.kind, [...event.points], event.durationMs, event.label),
          }),
      ...(options.map === true
        ? {
            map: {
              beforeTap: (atScreen: AndroidScreen | undefined, point: Point) =>
                this.noteTapForMap(device.serial, display, point, atScreen),
              beforeBack: async () => {
                await this.noteBackForMap(device.serial, display);
              },
              scrolled: () => this.mapRecorder?.scrolled(device.serial),
              interrupt: () => this.mapRecorder?.interrupt(device.serial),
            },
          }
        : {}),
      ...(Object.keys(way).length === 0 ? {} : { way }),
      ...(screen === undefined ? {} : { screen }),
      ...(options.label === undefined ? {} : { label: options.label }),
    };
  }

  /** One read by the helper. A web page that is only starting to list its elements gets a second look. */
  private async readFast(serial: string, settle: SettleOptions | undefined, androidDisplay: number | undefined): Promise<ScreenRead | undefined> {
    const read = await this.deps.reader?.read(serial, settle, androidDisplay);
    const app = read?.xml.includes("WebView\"") !== true ? undefined : silentWebPage(parseUiDump(read.xml));
    if (app === undefined) return read;
    // Some pages stay silent, such as games. They only cost this wait once in a while.
    const key = `${serial}\u0000${app}`;
    const now = this.now().getTime();
    if (now - (this.webPagesWoken.get(key) ?? 0) < WEB_PAGE_AGAIN_MS) return read;
    this.webPagesWoken.set(key, now);
    await this.sleep(WEB_PAGE_WAKES_MS);
    return (await this.deps.reader?.read(serial, undefined, androidDisplay)) ?? read;
  }

  /** The elements on screen: through the running helper, or the slower uiautomator when that isn't possible. */
  private async readScreen(
    serial: string,
    settle?: SettleOptions,
    display: string = MAIN_DISPLAY,
  ): Promise<{ readonly nodes: readonly UiNode[]; readonly size: Size | undefined; readonly events: number | undefined } | undefined> {
    const androidDisplay = display === MAIN_DISPLAY ? 0 : this.deps.screens.androidDisplayId?.(serial, display);
    // Better nothing than the elements of another screen.
    if (androidDisplay === undefined && this.deps.screens.androidDisplayId !== undefined) return undefined;
    const read = await this.readFast(serial, settle, androidDisplay);
    if (read !== undefined) {
      const nodes = parseUiDump(read.xml);
      if (nodes.length > 0) {
        if (display === MAIN_DISPLAY) this.mapRecorder?.saw(serial, nodes);
        this.rememberTree(serial, display, nodes, read.events);
        return { nodes, size: read.size ?? deviceSizeOf(nodes), events: read.events };
      }
      // Android allows one reader at a time, so the helper has to go before uiautomator can look.
      await this.deps.reader?.stop(serial);
    }
    // uiautomator reads whichever display was used last, which may be the user's own screen.
    if (androidDisplay !== undefined && androidDisplay !== 0) return undefined;
    const xml = await this.dumpUi(serial);
    if (xml === undefined) return undefined;
    const nodes = parseUiDump(xml);
    this.rememberTree(serial, display, nodes, undefined);
    return { nodes, size: (await this.readDeviceSize(serial)) ?? deviceSizeOf(nodes), events: undefined };
  }

  /** Runs uiautomator's dump, retrying once because it often fails while animations run. */
  private async dumpUi(serial: string): Promise<string | undefined> {
    let xml: string | undefined;
    for (let attempt = 0; attempt < 2 && xml === undefined; attempt++) {
      try {
        const output = await this.deps.runAdb(["-s", serial, "exec-out", "uiautomator", "dump", "/dev/tty"], {
          timeoutMs: 2500,
        });
        xml = extractDumpXml(output.toString("utf8"));
      } catch {
        xml = undefined;
      }
    }
    return xml;
  }

  /** Reads the current screen size and rotation from the device, if adb can tell us. */
  private async readDeviceSize(serial: string): Promise<Size | undefined> {
    const [sizeOutput, inputOutput] = await Promise.allSettled([
      this.deps.runAdb(["-s", serial, "shell", "wm", "size"]),
      this.deps.runAdb(["-s", serial, "shell", "dumpsys", "input"]),
    ]);
    const sizeText = sizeOutput.status === "fulfilled" ? sizeOutput.value.toString("utf8") : "";
    const inputText = inputOutput.status === "fulfilled" ? inputOutput.value.toString("utf8") : "";
    return deviceSizeFrom(sizeText, inputText);
  }

  private isVisible(serial: string, display: string): boolean {
    return this.isRunning(serial, display) && this.deps.screens.isShown?.(serial, display) !== false;
  }

  /** Opens the screen in the window unless it is there already. An agent never acts on a screen nobody can see. */
  private async openIfNotVisible(serial: string, display: string): Promise<boolean> {
    if (this.isVisible(serial, display)) return false;
    const room = this.rooms.get(display);
    this.deps.send({
      kind: "openScreen",
      serial,
      display,
      ...(room === undefined ? {} : { room }),
    });
    this.deps.screens.start?.(serial, display);
    await this.waitRunningOn(serial, this.deps.screenStartTimeoutMs ?? 45_000, display);
    for (let waited = 0; !this.isVisible(serial, display); waited += SHOWN_CHECK_MS) {
      if (waited >= SHOWN_WAIT_MS) {
        throw new AgentError(
          "Nothing was done, because this screen isn't shown in the Ghosthands window. Ask the user to open the canvas and show it, then try again.",
        );
      }
      await this.sleep(SHOWN_CHECK_MS);
    }
    return true;
  }

  /** Opens the screen in the window if needed, then returns the screenshot size. */
  private async ensureShotSize(serial: string, display: string = MAIN_DISPLAY): Promise<Size> {
    const opened = await this.openIfNotVisible(serial, display);
    const video = this.sizeOf(serial, display);
    if (video === undefined) throw new AgentError("The screen isn't running. Try again.");
    if (opened) await this.wakeIfAsleep(serial, display);
    return shotSize(video, this.deps.screenshotMaxSide);
  }

  /** Wakes the phone's screen through adb when it is asleep, without needing an open session. */
  private async wakeDeviceViaAdb(serial: string): Promise<void> {
    try {
      const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "power"]);
      if (!isAsleepFromPowerDump(output.toString("utf8"))) return;
      await this.deps.runAdb(["-s", serial, "shell", "input", "keyevent", "224"]);
      this.wakeCache.set(serial, { asleep: false, at: this.now().getTime() });
      await this.sleep(400);
    } catch {
      // If waking fails, starting the display still goes ahead and may work anyway.
    }
  }

  /** Wakes a sleeping device before an agent acts on it; skips the check for a moment after the last one. */
  private async wakeIfAsleep(serial: string, display: string = MAIN_DISPLAY): Promise<void> {
    if (this.deps.screens.isKeepingScreenOff?.(serial, display) === true) return;
    const at = this.now().getTime();
    const cached = this.wakeCache.get(serial);
    let asleep: boolean;
    if (cached !== undefined && at - cached.at < WAKE_CACHE_MS) {
      asleep = cached.asleep;
    } else {
      try {
        const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "power"]);
        asleep = isAsleepFromPowerDump(output.toString("utf8"));
      } catch {
        asleep = false;
      }
      this.wakeCache.set(serial, { asleep, at });
    }
    if (asleep) this.wakeOn(serial, display);
  }

  /** Maps a screenshot point to video pixels, refusing points outside the screenshot. */
  private toVideo(serial: string, display: string, at: Point): Point {
    const video = this.sizeOf(serial, display);
    if (video === undefined) throw new AgentError("Take a screenshot first, so the screen is open.");
    const shot = shotSize(video, this.deps.screenshotMaxSide);
    if (!inside(at, shot)) {
      throw new AgentError(`(${at.x}, ${at.y}) is outside the screen, which is ${shot.width}x${shot.height} in screenshot pixels.`);
    }
    return mapPoint(at, shot, video);
  }

  private captureSignature(serial: string, display: string, agentName?: string): Promise<Uint8Array> {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.signatureCaptures.delete(id);
        reject(new AgentError("The window didn't return a screen signature in time. Is Ghosthands still open?"));
      }, this.deps.captureTimeoutMs ?? 20_000);
      this.signatureCaptures.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          if (!result.ok) reject(new AgentError(result.error));
          else if (result.data.length !== SIGNATURE_LENGTH) {
            reject(new AgentError("The window returned a screen signature of the wrong size."));
          } else resolve(result.data);
        },
        agentName,
      });
      this.deps.send({ kind: "signature", id, serial, display });
    });
  }

  private capture(serial: string, display: string, size: Size, named?: (id: string) => void, area?: Area): Promise<Uint8Array> {
    return this.requestCapture((id) => {
      named?.(id);
      return { kind: "capture", id, serial, display, width: size.width, height: size.height, ...(area === undefined ? {} : { area }) };
    });
  }

  private requestCapture(event: (id: string) => AgentsEvent): Promise<Uint8Array> {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.captures.delete(id);
        reject(new AgentError("The window didn't return a screenshot in time. Is Ghosthands still open?"));
      }, this.deps.captureTimeoutMs ?? 20_000);
      this.captures.set(id, (result) => {
        clearTimeout(timer);
        if (result.ok) resolve(result.data);
        else reject(new AgentError(result.error));
      });
      this.deps.send(event(id));
    });
  }

  private cursor(
    agent: AgentSession,
    device: Device,
    display: string,
    kind: "tap" | "long_press" | "swipe" | "key" | "text" | "launch",
    points: Point[],
    durationMs: number,
    label?: string,
  ): void {
    this.deps.send({
      kind: "action",
      action: {
        serial: device.serial,
        display,
        agentName: agent.nickname,
        slot: agent.slot,
        kind,
        points,
        durationMs,
        ...(label === undefined ? {} : { label }),
      },
    });
  }

  private record(
    agent: AgentSession,
    device: Device,
    tool: string,
    summary: string,
    ok: boolean,
    display: string = MAIN_DISPLAY,
    picture?: Uint8Array,
  ): void {
    const actor =
      agent.id === "user" ? "you" : isScript(agent) ? "script" : "agent";
    this.deps.usage?.({ kind: "action", actor, tool, ok });
    const id = randomUUID();
    const base: ActivityEntry = {
      id,
      time: this.now().toISOString(),
      agentName: agent.nickname,
      slot: agent.slot,
      ...(agent.verified === true ? { verified: true } : {}),
      actor,
      serial: device.serial,
      display,
      deviceName: displayName(device),
      tool,
      summary,
      ok,
    };
    const kept = picture !== undefined && this.deps.evidence?.keep(base, picture) === true;
    const entry: ActivityEntry = kept ? { ...base, hasPicture: true } : base;
    this.deps.send({ kind: "activity", entry });
    this.deps.appendLog(JSON.stringify(entry));
  }

  private pushState(): void {
    this.deps.send({ kind: "state", state: this.state() });
  }
}
