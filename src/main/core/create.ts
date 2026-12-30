import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { nodeJsonFile } from "../usage/json-file.js";
import { nodeUsageFetch } from "../usage/sender.js";
import { UsageService } from "../usage/service.js";
import type { UsageEnvironment } from "../usage/recorder.js";
import { join } from "node:path";
import scrcpyServer from "../../../scrcpy-server.json";
import type { AgentsEvent, TokenStorage } from "../../shared/agents.js";
import type { ControlState } from "../../shared/control.js";
import type { AudioSetupPlan, AudioStateEvent } from "../../shared/audio.js";
import type { WifiDevice } from "../../shared/wifi.js";
import type { CameraEvent, CameraPhotoPreview } from "../../shared/camera.js";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import type { ScreenEvent } from "../../shared/screen.js";
import type { ChooseFolderResult } from "../../shared/rescue.js";
import type { SwitchChooseFilesResult, SwitchChooseFolderResult } from "../../shared/switch.js";
import { SwitchService } from "../devices/switch/service.js";
import { FilesService } from "../files/service.js";
import { resolveAdbPath } from "../adb-path.js";
import { createRecognition } from "../recognition/create.js";
import { MapStore } from "../adapters/maps.js";
import { WaysStore } from "../adapters/ways.js";
import type { Recording } from "../../shared/flows/recording.js";
import { AdapterStore } from "../adapters/store.js";
import { HelperStore } from "../helpers/helper-store.js";
import { KnowledgeStore, nodeKnowledgeFiles } from "../knowledge/store.js";
import { ScreenReader } from "../reader/screen-reader.js";
import { createAdbRunner, createAdbSpawner, createAdbTalker, type AdbRunner, type AdbSpawner } from "../adb.js";
import { readPathEnv } from "../config.js";
import { ControlManager } from "../control.js";
import { readInstalledImages, resolveSdkRoot, resolveSdkTools } from "../emulator.js";
import { RescueService } from "../rescue/service.js";
import { detectSpeech, findOnPath, speakText } from "../speech.js";
import { WifiReconnector } from "../wifi-reconnect.js";
import { nodeWifiDeviceFile, WifiDeviceStore } from "../wifi-store.js";
import { AgentHub, type AdminControl, type PhoneAudioControl } from "../agents/hub.js";
import { logAdaptive, logError, logInfo, logWarn } from "../diagnostics/app-log.js";
import { UnavailableAudioBackend, type AudioSinkBackend } from "../camera/backend.js";
import { createCameraBackends } from "../camera/factory.js";
import { spawnCommand } from "../camera/process.js";
import { CameraFleet, DualCameraFleet } from "../camera/fleet.js";
import { ProLensService } from "../camera/pro-lenses.js";
import { nodeProSettingsFile, ProSettingsStore } from "../camera/pro-settings-store.js";
import {
  cableInputEndpointId,
  detectAudioSetup,
} from "../audio/setup.js";
import { readPhoneAudioRoute } from "../audio/route.js";
import { LinuxPhoneMicBackend, WindowsCablePlaybackBackend } from "../audio/phone-mic-backend.js";
import { PhoneMicService } from "../audio/phone-mic.js";
import { PhoneSpeakerService } from "../audio/phone-speaker.js";
import { createCaptureResolver } from "../audio/platform.js";
import { CameraSession } from "../scrcpy/camera-session.js";
import { DevicePinStore, nodePinFile, type SecretCipher } from "../device-pins.js";
import { nodeSettingsFile, SettingsStore } from "../settings-store.js";
import { nodeLooksFile, LookStore } from "../looks/store.js";
import { HardwareIdentityResolver } from "../looks/identity.js";
import { NamedTokenStore } from "../agents/named-tokens.js";
import { AgentControlStore } from "../agents/agent-controls.js";
import { AgentLevels } from "../agents/levels.js";
import { PermissionStore } from "../agents/permission-store.js";
import { TokenStore, type TokenCipher } from "../agents/store.js";
import type { AppSettings } from "../../shared/settings.js";
import { EvidenceStore } from "../agents/evidence.js";
import { describeServer } from "../mcp/describe.js";
import { createSession } from "../agents/identity.js";
import { forwardFile, ForwardStore } from "../forwards.js";
import { GameProfileStore, nodeGameProfileFiles } from "../games/store.js";
import { parseAppList } from "../../shared/app-names.js";
import { AppNameStore } from "../app-names.js";
import { appListShellArgs, DEVICE_SERVER_PATH } from "../scrcpy/server.js";
import { MacroStore, nodeMacroFiles } from "../macros/store.js";
import { MacroTrail } from "../macros/trail.js";
import { nodeScheduleFile, ScheduleStore } from "../macros/schedule-store.js";
import { MacroScheduler } from "../macros/scheduler.js";
import { MacroRuns, type OpenMacroDevice } from "../macros/runs.js";
import type { MacroRunProgress } from "../../shared/macros.js";
import { startMcpHttp } from "../mcp/http.js";
import { CombinedCamera } from "../media/combined.js";
import { createObsHandler } from "../media/obs-http.js";
import { MediaRelay } from "../media/relay.js";
import { PictureRequests } from "../media/window.js";
import { cameraSource, type MediaEvent } from "../../shared/media.js";
import { GivenPhones } from "../agents/given-phones.js";
import { ReadOnlyPhones } from "../agents/read-only.js";
import { buildMcpServer } from "../mcp/tools.js";
import { ScreenManager } from "../screens.js";
import { POWER_READING_COMMAND, POWER_TICK_MS, ScreenPowerWatch, parsePowerReading } from "../screen-power.js";
import type { HelperRoom } from "../helpers/locked-room.js";
import type { TextProcess } from "../recognition/text-reader.js";
import type { Config } from "../config.js";
import type { BrowsersEvent, OwnBrowsersState } from "../../shared/browsers.js";
import type { AppsEvent } from "../../shared/desktops.js";
import { BrowserDriver } from "../drivers/browser/driver.js";
import { findBrowser, launchBrowser, removeOldProfiles } from "../drivers/browser/launch.js";
import { ExtensionLink } from "../extension/link.js";
import { OwnBrowsers } from "../extension/own-browsers.js";
import { ExtensionPairing } from "../extension/pairing.js";
import { SavedSessions } from "../drivers/browser/saved.js";
import { DesktopDriver } from "../drivers/desktop/driver.js";
import { DesktopHelper, startHelper } from "../drivers/desktop/helper.js";
import { Browsers } from "./browsers.js";
import { Desktops } from "./desktops.js";

/** Longest side of screenshots agents get, in pixels. */
const SCREENSHOT_MAX_SIDE = 1280;

/** What the core tells the pane, the part of Ghosthands with a window. */
export interface CorePane {
  screen(event: ScreenEvent): void;
  control(state: ControlState): void;
  media(event: MediaEvent): void;
  /** Asks for one camera picture. False when no window can take it. */
  askPicture(event: MediaEvent): boolean;
  camera(event: CameraEvent): void;
  dualCamera(event: DualCameraEvent): void;
  audio(event: AudioStateEvent): void;
  agents(event: AgentsEvent): void;
  browsers(event: BrowsersEvent): void;
  apps(event: AppsEvent): void;
  /** One of the user's own browsers was paired, connected or left. */
  ownBrowsers(state: OwnBrowsersState): void;
  /** Puts text the user copied on a phone on the PC's clipboard. */
  copyText(text: string): void;
  /** Reports one macro run step or final state. */
  macroProgress?(progress: MacroRunProgress): void;
  /** The PC's clipboard, for the user's own Ctrl+C and Ctrl+V in a browser. Agents never get to it. */
  readonly clipboard: { read(): Promise<string>; write(text: string): Promise<void> };
}

/** What the core needs from the program it runs in. Nothing here is Electron's own. */
export interface CoreDeps {
  /** Saves the recording of a repeated way. Only called while the user has Record runs switched on. */
  readonly saveRun?: ((recording: Recording) => void) | undefined;
  readonly config: Config;
  readonly dataDir: string;
  readonly paths: {
    readonly scrcpyServer: string;
    readonly screenReaderDex: string;
    readonly dualCameraDex: string;
    readonly phoneAudioDex: string;
    readonly windowsAudioHelper: string;
    readonly cameraHelper: string;
    /** ghosthands-desktop-helper.exe */
    readonly desktopHelper: string;
    /** Where the tool list is saved for the relay agents start. */
    readonly agentTools: string;
    readonly downloads: string;
    readonly temp: string;
  };
  readonly pinCipher: SecretCipher;
  /** Asked when tokens are opened, because Electron can't encrypt before it is ready. */
  readonly tokenCipher: () => TokenCipher | undefined;
  readonly helperRoom: HelperRoom;
  readonly startTextReader: (folder: string) => TextProcess;
  /** Where camera photos and videos go, next to the window recordings. */
  readonly cameraFolder?: string | undefined;
  /** Makes the preview picture of a photo smaller. Electron supplies nativeImage; tests pass a fake. */
  readonly resizeJpeg?:
    | ((jpeg: Uint8Array, maxSide: number) => Promise<CameraPhotoPreview> | CameraPhotoPreview)
    | undefined;
  readonly usage: {
    /** Undefined turns sharing off. */
    readonly endpoint: string | undefined;
    readonly environment: () => UsageEnvironment;
    readonly crashedLastTime: boolean;
  };
  /** Questions only a window can ask. */
  readonly choose: {
    readonly folder: () => Promise<ChooseFolderResult>;
    readonly switchFolder: () => Promise<SwitchChooseFolderResult>;
    readonly switchFiles: () => Promise<SwitchChooseFilesResult>;
  };
  /** The diagnostics log. */
  readonly trace: {
    readonly screen: (event: ScreenEvent) => void;
    readonly camera: (event: CameraEvent) => void;
    readonly dualCamera: (event: DualCameraEvent) => void;
  };
  readonly pane: CorePane;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type Core = ReturnType<typeof createCore>;

/**
 * Everything that works without a window: phones, agents, permissions, macros and the local server.
 * It runs in the app's main process for now and must never import Electron (boundary.test.ts, ADR 0001).
 */
export function createCore(deps: CoreDeps) {
  const { config, dataDir, paths, pane } = deps;

  const settingsStore = new SettingsStore(nodeSettingsFile(join(dataDir, "settings.json")));

  const devicePinStore = new DevicePinStore(nodePinFile(join(dataDir, "device-pins.json")), deps.pinCipher);

  const looksStore = new LookStore(nodeLooksFile(join(dataDir, "device-looks.json")));
  let appSettings: AppSettings = settingsStore.get();
  const evidenceStore = new EvidenceStore({ keep: appSettings.evidence.keep });
  const speechDetection = detectSpeech({
    platform: process.platform,
    pathEnv: readPathEnv(),
    exists: (path) => existsSync(path),
  });
  let hub: AgentHub;
  let macroRuns: MacroRuns | undefined;
  const macroStore = new MacroStore(nodeMacroFiles(join(dataDir, "macros")));
  const scheduleStore = new ScheduleStore(nodeScheduleFile(join(dataDir, "schedules.json")));
  const gameStore = new GameProfileStore(nodeGameProfileFiles(join(dataDir, "games")));
  const mapStore = new MapStore(nodeGameProfileFiles(join(dataDir, "maps")));
  const wayStore = new WaysStore(nodeGameProfileFiles(join(dataDir, "ways")));
  let handleHelpersChanged: () => void = () => undefined;
  const helperStore = new HelperStore(nodeGameProfileFiles(join(dataDir, "written-helpers")), () => handleHelpersChanged());

  const knowledgeDir = join(dataDir, "knowledge");
  const knowledgeStore = new KnowledgeStore(nodeKnowledgeFiles(knowledgeDir));
  const adapterStore = new AdapterStore(nodeGameProfileFiles(join(dataDir, "adapters")));

  const recognition = createRecognition({
    dir: join(dataDir, "recognition"),
    tempDir: paths.temp,
    platform: process.platform,
    arch: process.arch,
    whisperOnPath: findOnPath("whisper-cli", process.platform, readPathEnv(), existsSync),
    startReader: deps.startTextReader,
    log: (line) => logAdaptive("recognition", line),
  });

  const adbLookup = { platform: process.platform, homeDir: homedir(), exists: existsSync, userDataDir: dataDir };
  let adbPath = resolveAdbPath(config, adbLookup);
  let directRunAdb = createAdbRunner(adbPath);
  let directSpawnAdb = createAdbSpawner(adbPath);
  let talkToAdb = createAdbTalker(adbPath);
  /** Delegates pick up a downloaded adb after it is installed, without a restart. */
  const runAdb: AdbRunner = (args, options) => directRunAdb(args, options);

  /** Which adb the app found, in the words the report uses. */
  function adbSourceLabel(): string {
    if (config.adbPath !== undefined) return "ADB_PATH";
    if (adbPath === "adb") return "PATH";
    return adbPath.includes(dataDir) ? "downloaded platform-tools" : "Android SDK";
  }

  function refreshAdbPath(): void {
    adbPath = resolveAdbPath(config, adbLookup);
    directRunAdb = createAdbRunner(adbPath);
    directSpawnAdb = createAdbSpawner(adbPath);
    talkToAdb = createAdbTalker(adbPath);
  }

  /** Usage sharing. Nothing is recorded or sent unless the endpoint is set and the user chose to share. */
  const usage = new UsageService({
    endpoint: deps.usage.endpoint,
    files: {
      settings: nodeJsonFile(join(dataDir, "usage-settings.json")),
      runCodes: nodeJsonFile(join(dataDir, "usage-runs.json")),
      pending: nodeJsonFile(join(dataDir, "usage-pending.json")),
      dates: nodeJsonFile(join(dataDir, "usage-dates.json")),
    },
    fetch: nodeUsageFetch,
    now: () => Date.now(),
    randomRun: () => randomBytes(16).toString("hex"),
    appStartedAt: Date.now(),
    environment: deps.usage.environment,
    adbSourceLabel,
    androidVersion: async (serial) => {
      const output = await runAdb(["-s", serial, "shell", "getprop", "ro.build.version.release"], { timeoutMs: 2500 });
      const version = output.toString("utf8").trim();
      return version === "" ? undefined : version;
    },
    crashedLastTime: deps.usage.crashedLastTime,
    sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    log: (message) => logWarn("diagnostics", message),
  });

  const identityResolver = new HardwareIdentityResolver({
    runAdb,
    log: (line) => logAdaptive("adb", line),
  });

  const spawnAdb: AdbSpawner = (args) => directSpawnAdb(args);

  const control = new ControlManager((state) => pane.control(state));

  /** Screen errors feed the health view's last error, then go on to the pane. */
  function handleScreenEvent(event: ScreenEvent): void {
    queueMicrotask(() => screenPower.note(event));
    deps.trace.screen(event);
    usage.traceScreenEvent(event);
    if (event.kind === "status") {
      if (event.status === "error") {
        hub.noteDeviceError(event.serial, event.message ?? "The screen stopped.");
      } else if (event.status === "running" && event.display === "main") {
        hub.clearDeviceError(event.serial);
      }
      if (event.status === "stopped" || event.status === "error") {
        hub.stopRules(event.serial, event.display);
        hub.forgetRuleMoments(event.serial, event.display);
      }
    }
    if (event.kind === "frame") hub.noteScreenFrame(event.serial, event.display);
    mediaRelay.screenEvent(event);
    pane.screen(event);
  }

  const forwards = new ForwardStore(forwardFile(join(dataDir, "forwards.json")));

  const screens = new ScreenManager(
    {
      runAdb,
      spawnAdb,
      connect: (port) => createConnection({ host: "127.0.0.1", port }),
      serverPath: paths.scrcpyServer,
      serverVersion: scrcpyServer.version,
      log: (line) => logAdaptive("screen", line),
      forwards,
    },
    {
      emit: handleScreenEvent,
      // Only reached after the user pressed copy or cut in a screen: clipboard autosync is off.
      onDeviceClipboard: (_serial, text) => pane.copyText(text),
    },
  );
  screens.setVideoOptions(appSettings.video);

  const screenPower = new ScreenPowerWatch({
    read: async (serial) =>
      parsePowerReading((await runAdb(["-s", serial, "shell", POWER_READING_COMMAND], { timeoutMs: 4_000 })).toString("utf8")),
    changed: (serial, on) => {
      logInfo("screen", `Phone screen ${on ? "on" : "off"}: ${serial}`);
      pane.screen({ serial, display: "main", kind: "power", on });
    },
    refresh: (serial) => screens.refresh(serial),
    restart: (serial) => {
      logInfo("screen", `No picture after the phone woke, starting its screen again: ${serial}`);
      screens.restart(serial);
    },
  });
  setInterval(() => void screenPower.tick(), POWER_TICK_MS).unref();

  /** Hardware ids by serial. A serial that isn't known yet stands for itself until the phone is remembered. */
  const phoneIds = new Map<string, string>();
  function lastingPhoneId(serial: string): string {
    const cached = phoneIds.get(serial);
    if (cached !== undefined) return cached;
    const found = looksStore.list().find((look) => look.hardwareId === serial || look.serials.includes(serial));
    if (found === undefined) return serial;
    phoneIds.set(serial, found.hardwareId);
    return found.hardwareId;
  }

  const mediaRelay = new MediaRelay({
    phoneId: lastingPhoneId,
    refreshScreen: (serial, display) => screens.refresh(serial, display),
    obsChanged: (sources) => pane.media({ kind: "obs", sources }),
  });

  const cameraPictures = new PictureRequests((event) => pane.askPicture(event));

  const phoneSoundListeners = new Set<(serial: string, pcm: Uint8Array) => void>();

  function sendCameraEvent(event: CameraEvent): void {
    deps.trace.camera(event);
    usage.traceCameraEvent(event);
    mediaRelay.cameraEvent(event, camera.state(event.serial).cameraFacing);
    pane.camera(event);
  }

  function sendDualCameraEvent(event: DualCameraEvent): void {
    deps.trace.dualCamera(event);
    usage.traceDualCameraEvent(event);
    mediaRelay.dualCameraEvent(event);
    pane.dualCamera(event);
  }

  const cameraBackends = createCameraBackends({
    platform: process.platform,
    pathEnv: readPathEnv(),
    exists: (path) => existsSync(path),
    windowsHelperPath: paths.cameraHelper,
  });

  const proLenses = new ProLensService({
    runAdb,
    dexPath: paths.dualCameraDex,
    exists: (path) => existsSync(path),
    log: (line) => logAdaptive("camera", line),
  });
  const proStore = new ProSettingsStore(nodeProSettingsFile(join(dataDir, "camera-settings.json")));

  const camera = new CameraFleet({
    runAdb,
    spawnAdb,
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    serverPath: paths.scrcpyServer,
    serverVersion: scrcpyServer.version,
    virtualCamera: cameraBackends.virtualCamera,
    audioSink: cameraBackends.audioSink,
    emit: sendCameraEvent,
    onAudio: (serial, pcm) => {
      for (const listener of phoneSoundListeners) listener(serial, pcm);
    },
    forwards,
    log: (line) => logAdaptive("camera", line),
    platform: process.platform,
    cameraBaseName: appSettings.audio.cameraName,
    micBaseName: appSettings.audio.micName,
    proLenses,
    proStore,
    dexPath: paths.dualCameraDex,
    exists: (path) => existsSync(path),
    cameraFolder: deps.cameraFolder,
    resizeJpeg: deps.resizeJpeg,
  });

  const combinedCamera = new CombinedCamera({
    virtualCamera: cameraBackends.virtualCamera,
    webcam: camera.webcam,
    relay: mediaRelay,
    cameraName: () => appSettings.audio.cameraName,
    log: (line) => logAdaptive("camera", line),
  });

  const dualCamera = new DualCameraFleet({
    runAdb,
    spawnAdb,
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    dexPath: paths.dualCameraDex,
    exists: (path) => existsSync(path),
    emit: sendDualCameraEvent,
    forwards,
    log: (line) => logAdaptive("camera", line),
  });

  const screenReader = new ScreenReader({
    runAdb,
    spawnAdb: (args) => talkToAdb(args),
    dexPath: paths.screenReaderDex,
    exists: (path) => existsSync(path),
    log: (line) => logAdaptive("agents", line),
  });

  function detectAudioPlan(): Promise<AudioSetupPlan> {
    return detectAudioSetup({
      platform: process.platform,
      pathEnv: readPathEnv(),
      exists: (path) => existsSync(path),
      windowsAudioHelper: existsSync(paths.windowsAudioHelper),
      phoneAudioDex: existsSync(paths.phoneAudioDex),
    });
  }

  function createPhoneMicBackend(): AudioSinkBackend {
    if (process.platform === "win32") {
      return new WindowsCablePlaybackBackend({
        resolveDeviceId: async () => cableInputEndpointId(await detectAudioPlan()),
        helperPath: paths.windowsAudioHelper,
        exists: (path) => existsSync(path),
        spawn: spawnCommand,
        log: (line) => logAdaptive("audio", line),
      });
    }
    if (process.platform === "linux") {
      return new LinuxPhoneMicBackend({
        pathEnv: readPathEnv(),
        exists: (path) => existsSync(path),
        spawn: spawnCommand,
        log: (line) => logAdaptive("audio", line),
      });
    }
    return new UnavailableAudioBackend("unsupported");
  }

  function sendAudioState(): void {
    const event: AudioStateEvent = {
      phoneMic: phoneMicService.state(),
      phoneSpeaker: phoneSpeakerService.state(),
    };
    pane.audio(event);
  }

  const phoneMicService = new PhoneMicService({
    createBackend: createPhoneMicBackend,
    sessionFactory: (serial, options, onEvent) =>
      new CameraSession(
        serial,
        {
          runAdb,
          spawnAdb,
          connect: (port) => createConnection({ host: "127.0.0.1", port }),
          serverPath: paths.scrcpyServer,
          serverVersion: scrcpyServer.version,
          options,
          forwards,
          log: (line) => logAdaptive("audio", line),
        },
        onEvent,
      ),
    sinkName:
      process.platform === "win32" ? "CABLE Input" : process.platform === "linux" ? "Ghosthands phone mic" : "unsupported",
    log: (line) => logAdaptive("audio", line),
    onState: () => sendAudioState(),
  });

  const phoneSpeakerService = new PhoneSpeakerService({
    runAdb,
    spawnAdb,
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    forwards,
    exists: (path) => existsSync(path),
    dexPath: paths.phoneAudioDex,
    resolveCapture: createCaptureResolver({
      platform: process.platform,
      pathEnv: readPathEnv(),
      exists: (path) => existsSync(path),
      windowsHelperPath: paths.windowsAudioHelper,
      log: (line) => logAdaptive("audio", line),
    }),
    log: (line) => logAdaptive("audio", line),
    onState: () => sendAudioState(),
  });

  const phoneAudioControl: PhoneAudioControl = {
    plan: () => detectAudioPlan(),
    route: (serial) => readPhoneAudioRoute({ runAdb, serial }),
    state: () => ({
      phoneMic: phoneMicService.state(),
      phoneSpeaker: phoneSpeakerService.state(),
    }),
    startPhoneMic: async (serial, startedBy) => {
      try {
        const state = await phoneMicService.start(serial, startedBy);
        logInfo("audio", "Phone mic started.");
        usage.sound("phone-mic", serial);
        return state;
      } catch (error) {
        logError("audio", `Phone mic failed: ${error instanceof Error ? error.message : String(error)}`);
        usage.sound("phone-mic", serial, errorText(error));
        throw error;
      }
    },
    stopPhoneMic: () => phoneMicService.stop(),
    startPhoneSpeaker: async (serial, startedBy) => {
      try {
        const state = await phoneSpeakerService.start(serial, startedBy);
        logInfo("audio", "Phone speaker started.");
        usage.sound("phone-speaker", serial);
        return state;
      } catch (error) {
        logError("audio", `Phone speaker failed: ${error instanceof Error ? error.message : String(error)}`);
        usage.sound("phone-speaker", serial, errorText(error));
        throw error;
      }
    },
    stopPhoneSpeaker: () => phoneSpeakerService.stop(),
  };

  const NAMES_AN_APP: ReadonlySet<string> = new Set(["launch_app", "open_room", "do_actions", "clear_app_data", "save_helper", "teach_adapter"]);
  const appNames = new AppNameStore(
    nodeGameProfileFiles(join(dataDir, "app-names")),
    async (serial) => {
      await runAdb(["-s", serial, "push", paths.scrcpyServer, DEVICE_SERVER_PATH], { timeoutMs: 30_000 });
      return parseAppList((await runAdb(["-s", serial, "shell", ...appListShellArgs(scrcpyServer.version)], { timeoutMs: 30_000 })).toString("utf8"));
    },
    (names) => pane.agents({ kind: "appNames", names }),
    (line) => logAdaptive("adb", line),
  );

  function sendAgentsEvent(event: AgentsEvent): void {
    // The first app an agent opens on a phone is the moment its name is needed.
    if (event.kind === "activity" && event.entry.ok && NAMES_AN_APP.has(event.entry.tool)) {
      void appNames.want(event.entry.summary.match(/[\w.]*\.[\w.]+/g) ?? [], [event.entry.serial]);
    }
    pane.agents(event);
    if (event.kind === "state") {
      browsers?.sync(event.state);
      desktops?.sync(event.state);
    }
  }

  const tokenFile = join(dataDir, "token");
  const namedTokenFile = join(dataDir, "named-tokens.json");
  const permissionsFile = join(dataDir, "permissions.json");
  const agentControlsFile = join(dataDir, "agent-controls.json");
  const logDir = join(dataDir, "logs");
  const actionLogFile = join(logDir, "actions.jsonl");

  let tokens: TokenStore | undefined;
  let namedTokensStore: NamedTokenStore | undefined;

  function openNamedTokens(): NamedTokenStore {
    if (namedTokensStore !== undefined) return namedTokensStore;
    namedTokensStore = new NamedTokenStore(
      {
        read: () => (existsSync(namedTokenFile) ? readFileSync(namedTokenFile) : undefined),
        write: (data, mode) => {
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(namedTokenFile, data, { mode });
        },
      },
      deps.tokenCipher(),
    );
    return namedTokensStore;
  }

  /** Opens (and on first start creates) the shared token and named tokens after the app is ready. */
  function openTokens(): TokenStore {
    if (tokens !== undefined) return tokens;
    openNamedTokens();
    tokens = new TokenStore(
      {
        read: () => (existsSync(tokenFile) ? readFileSync(tokenFile) : undefined),
        write: (data, mode) => {
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(tokenFile, data, { mode });
        },
      },
      deps.tokenCipher(),
    );
    return tokens;
  }

  function tokenStorage(): TokenStorage {
    return tokens?.storage ?? "plain";
  }

  const permissionStore = new PermissionStore({
    read: () => (existsSync(permissionsFile) ? readFileSync(permissionsFile, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(permissionsFile, text, { encoding: "utf8", mode: 0o600 });
    },
  });

  const agentControlStore = new AgentControlStore({
    read: () => (existsSync(agentControlsFile) ? readFileSync(agentControlsFile, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(agentControlsFile, text, { encoding: "utf8", mode: 0o600 });
    },
  });

  const levelsFile = join(dataDir, "agent-levels.json");
  const levels = new AgentLevels({
    read: () => (existsSync(levelsFile) ? readFileSync(levelsFile, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(levelsFile, text, { encoding: "utf8", mode: 0o600 });
    },
  });

  const readOnlyFile = join(dataDir, "read-only-phones.json");
  const readOnlyPhones = new ReadOnlyPhones(
    {
      read: () => (existsSync(readOnlyFile) ? readFileSync(readOnlyFile, "utf8") : undefined),
      write: (text) => {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(readOnlyFile, text, { encoding: "utf8", mode: 0o600 });
      },
    },
    () => looksStore.list(),
  );

  const givenPhonesFile = join(dataDir, "given-phones.json");
  const givenPhones = new GivenPhones(
    {
      read: () => (existsSync(givenPhonesFile) ? readFileSync(givenPhonesFile, "utf8") : undefined),
      write: (text) => {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(givenPhonesFile, text, { encoding: "utf8", mode: 0o600 });
      },
    },
    () => looksStore.list(),
  );

  const agentSessionClosers = new Map<string, () => void>();

  const wifiStore = new WifiDeviceStore(nodeWifiDeviceFile(join(dataDir, "wifi-devices.json")));

  let handleWifiConnected: (serial: string) => void = () => undefined;
  let handleTokenCreated: () => void = () => undefined;
  let handleTokenRevoked: (name: string) => void = () => undefined;

  const rescueService = new RescueService({
    runAdb,
    getAdbPath: () => adbPath,
    platform: process.platform,
    sdk: () => sdkToolsForCurrentPlatform(),
    speech: {
      info: speechDetection.info,
      speak: (text) => speakText(speechDetection, text),
    },
    chooseFolder: deps.choose.folder,
    onWifiConnected: (serial) => handleWifiConnected(serial),
    wifi: {
      list: () => wifiStore.list(),
      setEnabled: (address, enabled) => setWifiEnabledForAction(address, enabled),
      forget: (address) => forgetWifiForAction(address),
    },
    log: (line) => logAdaptive("rescue", line),
  });

  const adminControl: AdminControl = {
    token: () => openTokens().token,
    regenerateToken: () => {
      openTokens().regenerate();
    },
    listNamedTokens: () => openNamedTokens().metadata(),
    createNamedToken: (name) => {
      try {
        const token = openNamedTokens().create(name);
        handleTokenCreated();
        return { ok: true, token };
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
    },
    revokeNamedToken: (id) => {
      const removed = openNamedTokens().revoke(id);
      if (removed === undefined) return;
      hub.takePhones(removed.name);
      handleTokenRevoked(removed.name);
    },
  };

  const switchService = new SwitchService({
    chooseFolder: deps.choose.switchFolder,
    chooseFiles: deps.choose.switchFiles,
    log: (line) => logAdaptive("switch", line),
  });

  const filesService = new FilesService({ runAdb, chooseFolder: deps.choose.folder });

  hub = new AgentHub({
    usage: (event) => usage.hubEvent(event),
    screens,
    runAdb,
    reader: screenReader,
    adapters: adapterStore,
    knowledge: knowledgeStore,
    helperFiles: nodeGameProfileFiles(join(dataDir, "helpers")),
    writtenHelpers: { store: helperStore, room: deps.helperRoom },
    maps: mapStore,
    ways: wayStore,
    recordRuns: () => (appSettings.flowRuns.record ? deps.saveRun : undefined),
    recognition,
    port: config.mcpPort,
    tokenStored: tokenStorage,
    send: sendAgentsEvent,
    appendLog: (line) => {
      try {
        mkdirSync(logDir, { recursive: true });
        appendFileSync(actionLogFile, `${line}\n`, "utf8");
      } catch (error) {
        logError("agents", "Could not write the action log:", error);
      }
    },
    screenshotMaxSide: SCREENSHOT_MAX_SIDE,
    macros: macroStore,
    appNames,
    onPausedChanged: (paused) => {
      if (paused) macroRuns?.pause();
    },
    permissionStore,
    agentControls: agentControlStore,
    levels,
    readOnly: readOnlyPhones,
    givenPhones,
    endSession: (session) => {
      const close = agentSessionClosers.get(session.id);
      if (close !== undefined) {
        agentSessionClosers.delete(session.id);
        close();
      }
    },
    namedTokens: () => namedTokensStore?.metadata() ?? [],
    apkStat: (path) => {
      try {
        const stat = statSync(path);
        return { isFile: stat.isFile(), size: stat.size };
      } catch {
        return undefined;
      }
    },
    speak: (text) => speakText(speechDetection, text),
    camera: {
      state: (serial) => camera.state(serial),
      info: () => camera.info(),
      start: (settings, startedBy, options) => camera.start(settings, startedBy, options),
      stop: (serial) => camera.stop(serial),
      isLive: (serial, facing) => mediaRelay.isLive(cameraSource(serial, facing)),
      picture: (serial, facing) => cameraPictures.take(cameraSource(serial, facing)),
      lenses: (serial) => camera.lenses(serial),
      retainLenses: (serials) => camera.retainLenses(serials),
      change: (serial, change) => camera.change(serial, change),
      photo: (serial, request, previewMaxSide) => camera.photo(serial, request, previewMaxSide),
      recordStart: (serial) => camera.recordStart(serial),
      recordStop: (serial) => camera.recordStop(serial),
      onSound: (listener) => {
        phoneSoundListeners.add(listener);
        return () => void phoneSoundListeners.delete(listener);
      },
    },
    games: gameStore,
    phoneAudio: phoneAudioControl,
    rescue: rescueService,
    console: switchService,
    admin: adminControl,
    control,
    pins: devicePinStore,
    evidence: evidenceStore,
    downloadsDir: paths.downloads,
  });

  handleTokenCreated = () => hub.notifyState();
  handleHelpersChanged = () => hub.helpersChanged();
  handleTokenRevoked = (name) => hub.revokeNamedToken(name);

  const wifiReconnector = new WifiReconnector({
    runAdb,
    store: wifiStore,
    onError: (address, message) => hub.noteDeviceError(address, message),
    onConnected: (address) => hub.clearDeviceError(address),
    log: (line) => logAdaptive("wifi", line),
  });

  handleWifiConnected = (serial) => {
    wifiStore.remember(serial);
    hub.clearDeviceError(serial);
    wifiReconnector.retryNow(serial);
  };

  function rememberWifiDevice(address: string): void {
    try {
      wifiStore.remember(address);
      hub.clearDeviceError(address);
      wifiReconnector.retryNow(address);
    } catch (error) {
      logError("wifi", "Could not remember the Wi-Fi device:", error);
    }
  }

  function setWifiEnabledForAction(address: string, enabled: boolean): WifiDevice[] {
    const updated = wifiStore.setEnabled(address, enabled);
    if (updated !== undefined) {
      if (updated.enabled) wifiReconnector.retryNow(updated.address);
      else wifiReconnector.cancel(updated.address);
    }
    return wifiStore.list();
  }

  function forgetWifiForAction(address: string): WifiDevice[] {
    wifiStore.remove(address);
    wifiReconnector.cancel(address);
    return wifiStore.list();
  }

  const openMacroDevice: OpenMacroDevice = async (choice, slot, actor) => {
    if (slot.kind === "phone") return hub.openPhoneMacroDevice(choice, slot, actor);
    // ---- Session devices plug in here ----
    // Another worker supplies openSessionDevice(choice, slot, actor) in ./macros/session-device.ts.
    // When it is ready, replace this throw with: return openSessionDevice(choice, slot, actor);
    throw new Error("Browsers and programs are not available in this build.");
  };

  macroRuns = new MacroRuns({
    macros: macroStore,
    openDevice: openMacroDevice,
    send: (progress) => pane.macroProgress?.(progress),
    isPaused: () => hub.isPaused(),
    now: () => Date.now(),
    sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    log: (line) => logAdaptive("macros", line),
  });

  const resolvedMacroRuns = macroRuns;
  const scheduler = new MacroScheduler({
    store: scheduleStore,
    isPaused: () => hub.isPaused(),
    now: () => new Date(),
    log: (line) => logAdaptive("macros", line),
    run: async (schedule) => {
      const macro = macroStore.get(schedule.macroId) ?? macroStore.find(schedule.macroId);
      if (macro === undefined) throw new Error(`No macro named ${schedule.macroId}.`);
      const actor = { kind: "user" as const, name: "user", riskAllowed: false };
      const started: string[] = [];
      if (schedule.devices !== undefined && schedule.devices.length > 0) {
        const choices = schedule.devices.map((device) => ({
          slot: device.slot,
          device: device.device,
          ...(device.display === undefined ? {} : { display: device.display }),
        }));
        const outcome = await resolvedMacroRuns.start({ macroId: macro.id, devices: choices }, actor, "schedule");
        if (!outcome.ok) throw new Error(outcome.error);
        started.push(outcome.runId);
      } else {
        for (const serial of schedule.serials) {
          const choices = macro.devices.map((slot) => ({ slot: slot.id, device: serial }));
          const outcome = await resolvedMacroRuns.start({ macroId: macro.id, devices: choices }, actor, "schedule");
          if (!outcome.ok) throw new Error(outcome.error);
          started.push(outcome.runId);
        }
      }
      if (started.length === 0) throw new Error("This schedule has no device to run on.");
      const finished = await Promise.all(started.map((runId) => resolvedMacroRuns.wait(runId)));
      const failures = finished
        .filter((progress) => progress.state !== "done")
        .map((progress) => {
          const where = progress.devices.map((device) => device.device).join(", ");
          return `${where}: ${progress.error ?? "stopped early"}`;
        });
      if (failures.length > 0) throw new Error(failures.join("; "));
    },
  });

  const obsKeyFile = join(dataDir, "obs-key");
  let obsKeys: TokenStore | undefined;

  /** The secret in OBS addresses. It exists once the user has copied an address. */
  function openObsKeys(create: boolean): TokenStore | undefined {
    if (obsKeys !== undefined || (!create && !existsSync(obsKeyFile))) return obsKeys;
    obsKeys = new TokenStore(
      {
        read: () => (existsSync(obsKeyFile) ? readFileSync(obsKeyFile) : undefined),
        write: (data, mode) => {
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(obsKeyFile, data, { mode });
        },
      },
      deps.tokenCipher(),
    );
    return obsKeys;
  }

  const obsHttp = createObsHandler({
    port: config.mcpPort,
    relay: mediaRelay,
    checkKey: (key) => openObsKeys(false)?.matches(key) === true,
  });

  function sdkToolsForCurrentPlatform(): {
    readonly root: string | undefined;
    readonly tools: ReturnType<typeof resolveSdkTools>;
    readonly images: ReturnType<typeof readInstalledImages>;
  } {
    const root = resolveSdkRoot(config, { platform: process.platform, homeDir: homedir(), exists: existsSync });
    const tools = root === undefined ? {} : resolveSdkTools(root, process.platform, existsSync);
    const images = root === undefined ? [] : readInstalledImages(root);
    return { root, tools, images };
  }

  /** Saves settings the user changed and uses them at once. */
  let extension: { readonly pairing: ExtensionPairing; readonly link: ExtensionLink } | undefined;
  const ownBrowsers = new OwnBrowsers(() => extension?.link.list() ?? []);

  /** The user's own browsers. Opened late, because its secrets need the system's encryption. */
  function openExtension(): typeof extension {
    if (!config.browser.enabled) return undefined;
    if (extension !== undefined) return extension;
    const file = join(dataDir, "paired-browsers.json");
    const pairing = new ExtensionPairing(
      {
        read: () => (existsSync(file) ? readFileSync(file) : undefined),
        write: (data, mode) => {
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(file, data, { mode });
        },
      },
      deps.tokenCipher(),
    );
    extension = { pairing, link: new ExtensionLink(pairing, config.mcpPort, () => pane.ownBrowsers(ownBrowsersState())) };
    return extension;
  }

  function ownBrowsersState(): OwnBrowsersState {
    const open = openExtension();
    if (open === undefined) return { enabled: false, port: config.mcpPort, browsers: [] };
    const connected = new Map(open.link.list().map((browser) => [browser.id, browser.tabs.length]));
    return {
      enabled: true,
      port: config.mcpPort,
      browsers: open.pairing.list().map((browser) => ({ ...browser, connected: connected.has(browser.id), tabs: connected.get(browser.id) ?? 0 })),
    };
  }
  const browsers = config.browser.enabled ? createBrowsers() : undefined;

  const desktops = config.desktop ? createDesktops() : undefined;
  hub.setDeviceScopes({
    ...(browsers === undefined ? {} : { browsers }),
    ...(desktops === undefined ? {} : { desktops }),
  });

  function createDesktops(): Desktops {
    let helper: DesktopHelper | undefined;
    // Started when an agent first needs it, because it watches for the user's mouse and keyboard.
    const running = (): DesktopHelper => {
      if (helper?.open !== true) {
        if (!existsSync(paths.desktopHelper)) throw new Error("The desktop helper is missing. Install Ghosthands again, or build native/desktop-helper.");
        helper = new DesktopHelper(startHelper(paths.desktopHelper));
      }
      return helper;
    };
    const logFile = join(logDir, "desktop-actions.jsonl");
    return new Desktops({
      driver: new DesktopDriver(running, () => ({ exe: process.execPath, pids: new Set([process.pid]) })),
      helper: running,
      hub,
      appendLog: (line) => {
        mkdirSync(logDir, { recursive: true });
        appendFileSync(logFile, `${line}\n`, "utf8");
      },
      emit: (event) => pane.apps(event),
    });
  }

  function createBrowsers(): Browsers {
    const profiles = join(dataDir, "browser-profiles");
    const saved = new SavedSessions(join(dataDir, "browser-sessions"));
    const cleaned = removeOldProfiles(profiles);
    const logFile = join(logDir, "browser-actions.jsonl");
    return new Browsers({
      saved,
      dataDir,
      driver: new BrowserDriver(async (start) => {
        if (start !== undefined && "own" in start) return ownBrowsers.open(start.own, start.handed);
        const session = start?.saved;
        const path = findBrowser({ platform: process.platform, chosen: config.browser.path, programFolders: config.browser.programFolders });
        if (path === undefined) throw new Error("No Chrome, Edge or Chromium was found. Install one, or set GHOSTHANDS_BROWSER_PATH.");
        await cleaned;
        return launchBrowser(path, profiles, {}, session === undefined ? undefined : saved.profile(session), join(paths.downloads, "Ghosthands"));
      }),
      hub,
      send: (event) => pane.browsers(event),
      clipboard: pane.clipboard,
      draw: (action) => pane.agents({ kind: "action", action }),
      // Not caught here: an action that can't be written down doesn't run.
      appendLog: (line) => {
        mkdirSync(logDir, { recursive: true });
        appendFileSync(logFile, `${line}\n`, "utf8");
      },
    });
  }

  function applySettings(settings: AppSettings): AppSettings {
    appSettings = settingsStore.set(settings);
    evidenceStore.setKeep(appSettings.evidence.keep);
    screens.setVideoOptions(appSettings.video);
    camera.setDeviceNames(appSettings.audio.cameraName, appSettings.audio.micName);
    return appSettings;
  }

  function start(): void {
    void forwards.cleanup(runAdb).catch((error: unknown) => logError("adb", "Could not clean up adb forwards:", error));
    openTokens();
    scheduler.start();
  }

  /** Lets agents in. With a pane that has to be there first, waits for it. */
  async function listen(paneReady?: Promise<void>): Promise<void> {
    openTokens();
    wifiReconnector.start();
    void describeServer(buildMcpServer(createSession("description"), hub, browsers, desktops)).then(
      (description) => writeFileSync(paths.agentTools, JSON.stringify(description), "utf8"),
      (error: unknown) => logError("mcp", "Could not save the tool list for agents:", error),
    );
    if (paneReady !== undefined) await paneReady;
    try {
      await startMcpHttp({
        port: config.mcpPort,
        hub,
        checkToken: (token) => {
          if (openTokens().matches(token)) return { kind: "shared" };
          const named = openNamedTokens().resolve(token);
          return named === undefined
            ? undefined
            : { kind: "named", id: named.id, name: named.name, slot: named.slot };
        },
        buildServer: (session) => buildMcpServer(session, hub, browsers, desktops),
        obs: obsHttp.handle,
        openSession: (session, clientName, close) => {
          hub.openSession(session, clientName);
          if (close !== undefined) agentSessionClosers.set(session.id, close);
        },
        closeSession: (session) => {
          agentSessionClosers.delete(session.id);
          hub.closeSession(session);
        },
        ...(openExtension() === undefined ? {} : { upgrade: (request, socket, head) => openExtension()?.link.upgrade(request, socket, head) }),
        log: (line) => logAdaptive("mcp", line),
      });
      logInfo("mcp", `MCP server listening on 127.0.0.1:${config.mcpPort}.`);
      hub.setListening(true);
    } catch (error) {
      const reason = (error as { code?: string }).code === "EADDRINUSE" ? `port ${config.mcpPort} is in use` : String(error);
      logError("mcp", `The MCP server could not start: ${reason}.`);
      hub.setListening(false, `The MCP server couldn't start: ${reason}. Set GHOSTHANDS_MCP_PORT to another port.`);
    }
  }

  function stop(): void {
    browsers?.stop();
    desktops?.stop();
    extension?.link.stop();
    wifiReconnector.stop();
    scheduler.stop();
    combinedCamera.stop();
    camera.stopAll();
    dualCamera.stopAll();
    phoneMicService.stopAll();
    phoneSpeakerService.stopAll();
    screenReader.stopAll();
    hub.close();
    screens.stopAll();
    deps.helperRoom.close();
    evidenceStore.clear();
    recognition.stop();
    rescueService.stop();
  }

  // Remembered and recorded macro steps stay in memory only, fed by phones, browsers and programs.
  const macroTrail = new MacroTrail();
  hub.setMacroTrail(macroTrail);
  browsers?.setMacroTrail(macroTrail);
  desktops?.setMacroTrail(macroTrail);
  browsers?.setWrittenHelpers(() => hub.writtenHelperService());
  desktops?.setWrittenHelpers(() => hub.writtenHelperService());
  screens.setInputHook((serial, input, display) => hub.noteScreenInput(serial, input, display));

  return {
    start, listen, stop,
    settings: () => appSettings, applySettings,
    adbPath: () => adbPath, adbSourceLabel, refreshAdbPath,
    ownBrowsers: { state: ownBrowsersState, code: () => openExtension()?.pairing.newCode(), endCode: () => extension?.pairing.endCode(), forget: (id: string) => extension?.link.forget(id) },
    actionLogFile, appNames, browsers, camera, cameraPictures, combinedCamera, control, desktops, detectAudioPlan, devicePinStore, dualCamera,
    evidenceStore, filesService, gameStore, helperStore, hub, identityResolver, knowledgeDir, knowledgeStore, lastingPhoneId,
    looksStore, macroRuns: resolvedMacroRuns, macroTrail, mediaRelay, obsHttp, openNamedTokens, openObsKeys, openTokens, phoneAudioControl, phoneMicService,
    phoneSpeakerService, recognition, rememberWifiDevice, rescueService, runAdb, scheduler, scheduleStore, screens,
    settingsStore, switchService, usage, wifiReconnector, wifiStore,
  };
}
