import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir, release } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, safeStorage, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { z } from "zod";
import scrcpyServer from "../../scrcpy-server.json";
import type { AgentsEvent, TokenStorage } from "../shared/agents.js";
import { IPC, type AdbDownloadResult, type AdbSetupInfo, type DeviceListResult } from "../shared/api.js";
import type { CameraEvent, CameraModeInfo, CameraModeState } from "../shared/camera.js";
import {
  gamePackageSchema,
  gameProfileSchema,
  gameTouchBatchSchema,
  parseGameProfileJson,
  serializeGameProfile,
  type GameForegroundResult,
  type GameProfile,
  type GameProfileDeleteResult,
  type GameProfileExportResult,
  type GameProfileResult,
} from "../shared/games.js";
import {
  macroIdSchema,
  type Macro,
  type MacroBulkOutcome,
  type MacroDeleteResult,
  type MacroResult,
  type MacroRunOutcome,
  type MacroTarget,
} from "../shared/macros.js";
import type { ScreenEvent } from "../shared/screen.js";
import { resolveAdbPath } from "./adb-path.js";
import { createAdbRunner, createAdbSpawner, listDevices, type AdbRunner, type AdbSpawner } from "./adb.js";
import { parseConfig, readPathEnv } from "./config.js";
import { AgentHub } from "./agents/hub.js";
import { createCameraBackends } from "./camera/factory.js";
import { CameraManager } from "./camera/manager.js";
import { TokenStore, type TokenCipher } from "./agents/store.js";
import type { ClientEnv, ClientPlatform, McpConnection } from "./clients/clients.js";
import {
  configureClients,
  detectClients,
  nodeConfigureFs,
  type ClientInfo,
  type ClientResult,
} from "./clients/configure.js";
import { forwardFile, ForwardStore } from "./forwards.js";
import { GameProfileStore, nodeGameProfileFiles } from "./games/store.js";
import { MacroStore, nodeMacroFiles } from "./macros/store.js";
import { startMcpHttp } from "./mcp/http.js";
import { buildMcpServer } from "./mcp/tools.js";
import { installPlatformTools } from "./platform-tools/install.js";
import { downloadedAdbPath } from "./platform-tools/paths.js";
import { hasAcceptedTerms, rememberTermsAcceptance } from "./platform-tools/terms.js";
import { ScreenManager } from "./screens.js";
import { parseForegroundApp } from "./screen-state.js";
import {
  cameraSettingsSchema,
  captureResultSchema,
  configureClientsSchema,
  copyTextSchema,
  createMacroSchema,
  macroTargetAtSchema,
  promptIdSchema,
  roomIdSchema,
  runMacroManySchema,
  runMacroSchema,
  screenInputSchema,
  screenQualitySchema,
  serialSchema,
  updateMacroSchema,
} from "./validate.js";

/** Longest side of screenshots agents get, in pixels. */
const SCREENSHOT_MAX_SIDE = 1280;
/** Pauses and resumes every agent, from anywhere. */
const PAUSE_SHORTCUT = "CommandOrControl+Alt+P";

const config = parseConfig(process.env);
const dataDir = app.getPath("userData");
const macroStore = new MacroStore(nodeMacroFiles(join(dataDir, "macros")));
const gameStore = new GameProfileStore(nodeGameProfileFiles(join(dataDir, "games")));
const adbLookup = { platform: process.platform, homeDir: homedir(), exists: existsSync, userDataDir: dataDir };
let adbPath = resolveAdbPath(config, adbLookup);
let directRunAdb = createAdbRunner(adbPath);
let directSpawnAdb = createAdbSpawner(adbPath);
/** Delegates pick up a downloaded adb after it is installed, without a restart. */
const runAdb: AdbRunner = (args, options) => directRunAdb(args, options);
const spawnAdb: AdbSpawner = (args) => directSpawnAdb(args);
const clientPlatform: ClientPlatform =
  process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux";
const clientEnv: ClientEnv = {
  homeDir: homedir(),
  appData: config.appData,
  localAppData: config.localAppData,
};

const serverPath = app.isPackaged
  ? join(process.resourcesPath, "scrcpy-server")
  : join(app.getAppPath(), "resources", "scrcpy-server");

function sendToWindows(event: ScreenEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.screenEvent, event);
  }
}

const forwards = new ForwardStore(forwardFile(join(dataDir, "forwards.json")));

const screens = new ScreenManager(
  {
    runAdb,
    spawnAdb,
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    serverPath,
    serverVersion: scrcpyServer.version,
    log: (line) => console.error(line),
    forwards,
  },
  {
    emit: sendToWindows,
    // Only reached after the user pressed copy or cut in a screen: clipboard autosync is off.
    onDeviceClipboard: (_serial, text) => {
      clipboard.writeText(text).catch((error: unknown) => console.error("Could not write the PC clipboard:", error));
    },
  },
);

function sendCameraEvent(event: CameraEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.cameraEvent, event);
  }
}

const cameraBackends = createCameraBackends({
  platform: process.platform,
  osRelease: release(),
  pathEnv: readPathEnv(),
  exists: (path) => existsSync(path),
});

const camera = new CameraManager({
  runAdb,
  spawnAdb,
  connect: (port) => createConnection({ host: "127.0.0.1", port }),
  serverPath,
  serverVersion: scrcpyServer.version,
  virtualCamera: cameraBackends.virtualCamera,
  audioSink: cameraBackends.audioSink,
  emit: sendCameraEvent,
  forwards,
  log: (line) => console.error(line),
});

/** Only our own windows' top frames may talk to the hub. */
function isTrusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return BrowserWindow.fromWebContents(event.sender) !== null && event.senderFrame === event.sender.mainFrame;
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "Ghosthands",
    backgroundColor: "#0f1115",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Agents get screenshots from this window, so it keeps decoding while minimised.
      backgroundThrottling: false,
    },
  });

  window.once("ready-to-show", () => window.show());

  // Links open in the user's browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (!app.isPackaged && config.rendererDevUrl !== undefined) {
    void window.loadURL(config.rendererDevUrl);
  } else {
    void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  }
}

ipcMain.handle(IPC.listDevices, async (event): Promise<DeviceListResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  try {
    return { ok: true, devices: await listDevices(runAdb) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

const adbDownloadSchema = z.boolean();
let installingPlatformTools = false;

function refreshAdbPath(): void {
  adbPath = resolveAdbPath(config, adbLookup);
  directRunAdb = createAdbRunner(adbPath);
  directSpawnAdb = createAdbSpawner(adbPath);
}

ipcMain.handle(IPC.adbSetup, (event): AdbSetupInfo => {
  if (!isTrusted(event)) return { supported: false, termsAccepted: false, installed: false };
  return {
    supported: process.platform === "win32",
    termsAccepted: hasAcceptedTerms(dataDir),
    installed: existsSync(downloadedAdbPath(dataDir)),
  };
});

ipcMain.handle(IPC.adbDownload, async (event, rawAcceptTerms: unknown): Promise<AdbDownloadResult> => {
  const acceptTerms = adbDownloadSchema.safeParse(rawAcceptTerms);
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  if (!acceptTerms.success) return { ok: false, error: "Not allowed." };
  if (process.platform !== "win32") {
    return {
      ok: false,
      error: "Automatic download works on Windows 10 and Windows 11. On Linux, install Android platform tools yourself, or set ADB_PATH.",
    };
  }
  if (acceptTerms.data) {
    try {
      rememberTermsAcceptance(dataDir);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  } else if (!hasAcceptedTerms(dataDir)) {
    return { ok: false, error: "Google's terms haven't been accepted yet. Accept them to download platform-tools." };
  }
  if (installingPlatformTools) {
    return { ok: false, error: "A platform-tools download is already running. Wait for it to finish." };
  }
  installingPlatformTools = true;
  try {
    await installPlatformTools({ userDataDir: dataDir });
    refreshAdbPath();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    installingPlatformTools = false;
  }
});

function optionalRoom(raw: unknown): { readonly success: true; readonly data: string | undefined } | { readonly success: false } {
  return roomIdSchema.optional().safeParse(raw ?? undefined);
}

ipcMain.handle(IPC.startScreen, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !display.success) return;
  if (!existsSync(serverPath)) {
    sendToWindows({
      serial: serial.data,
      display: display.data ?? "main",
      kind: "status",
      status: "error",
      message: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again.",
    });
    return;
  }
  screens.start(serial.data, display.data);
});

ipcMain.handle(IPC.stopScreen, (event, rawSerial: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !display.success) return;
  screens.stop(serial.data, display.data);
});

ipcMain.handle(IPC.screenQuality, (event, raw: unknown) => {
  if (!isTrusted(event)) return;
  const parsed = screenQualitySchema.safeParse(raw);
  if (!parsed.success) return;
  screens.setQuality(parsed.data.serial, parsed.data.display, parsed.data.quality);
});

ipcMain.on(IPC.screenInput, (event, rawSerial: unknown, rawInput: unknown, rawDisplay: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const input = screenInputSchema.safeParse(rawInput);
  const display = optionalRoom(rawDisplay);
  if (!isTrusted(event) || !serial.success || !input.success || !display.success) return;
  if (input.data.kind === "clipboard" && input.data.action === "paste") {
    // The PC clipboard is read here, in main, and only for the user's own paste.
    clipboard
      .readText()
      .then((text) => screens.paste(serial.data, text, display.data))
      .catch((error: unknown) => console.error("Could not read the PC clipboard:", error));
    return;
  }
  screens.input(serial.data, input.data, display.data);
});

// Games mode is the user's own input, sent as a batch of mapped touches per animation frame.
ipcMain.on(IPC.gamesInput, (event, rawSerial: unknown, rawTouches: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const touches = gameTouchBatchSchema.safeParse(rawTouches);
  if (!isTrusted(event) || !serial.success || !touches.success) return;
  for (const touch of touches.data) {
    screens.input(serial.data, {
      kind: "touch",
      action: touch.action,
      x: touch.x,
      y: touch.y,
      pointerId: touch.pointerId,
    });
  }
});

void app.whenReady().then(() => {
  void forwards.cleanup(runAdb).catch((error: unknown) => console.error("Could not clean up adb forwards:", error));
  openTokens();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  camera.stopAll();
  screens.stopAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// ---- Agents ----

function sendAgentsEvent(event: AgentsEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.agentsEvent, event);
  }
}

const tokenFile = join(dataDir, "token");
const logDir = join(dataDir, "logs");

let tokens: TokenStore | undefined;

/** Opens (and on first start creates) the single MCP token after the app is ready. */
function openTokens(): TokenStore {
  if (tokens !== undefined) return tokens;
  const cipher: TokenCipher | undefined = safeStorage.isEncryptionAvailable()
    ? {
        encrypt: (text) => safeStorage.encryptString(text),
        decrypt: (encrypted) => safeStorage.decryptString(encrypted),
      }
    : undefined;
  tokens = new TokenStore(
    {
      read: () => (existsSync(tokenFile) ? readFileSync(tokenFile) : undefined),
      write: (data, mode) => {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(tokenFile, data, { mode });
      },
    },
    cipher,
  );
  return tokens;
}

function tokenStorage(): TokenStorage {
  return tokens?.storage ?? "plain";
}

const hub = new AgentHub({
  screens,
  runAdb,
  port: config.mcpPort,
  tokenStored: tokenStorage,
  send: sendAgentsEvent,
  appendLog: (line) => {
    try {
      mkdirSync(logDir, { recursive: true });
      appendFileSync(join(logDir, "actions.jsonl"), `${line}\n`, "utf8");
    } catch (error) {
      console.error("Could not write the action log:", error);
    }
  },
  screenshotMaxSide: SCREENSHOT_MAX_SIDE,
  macros: macroStore,
});

ipcMain.handle(IPC.agentsState, (event) => (isTrusted(event) ? hub.state() : undefined));

ipcMain.handle(IPC.agentsToken, (event) => (isTrusted(event) ? openTokens().token : undefined));

ipcMain.handle(IPC.regenerateToken, (event) => {
  if (isTrusted(event)) openTokens().regenerate();
});

ipcMain.handle(IPC.setPaused, (event, paused: unknown) => {
  if (isTrusted(event) && typeof paused === "boolean") hub.setPaused(paused);
});

ipcMain.on(IPC.answerPermission, (event, rawId: unknown, allow: unknown) => {
  const id = promptIdSchema.safeParse(rawId);
  if (isTrusted(event) && id.success && typeof allow === "boolean") hub.answerPermission(id.data, allow);
});

ipcMain.on(IPC.captureResult, (event, raw: unknown) => {
  const result = captureResultSchema.safeParse(raw);
  if (isTrusted(event) && result.success) hub.captureResult(result.data);
});

ipcMain.handle(IPC.copyText, async (event, raw: unknown) => {
  const text = copyTextSchema.safeParse(raw);
  if (isTrusted(event) && text.success) await clipboard.writeText(text.data);
});

ipcMain.handle(IPC.clientsList, (event): ClientInfo[] => {
  if (!isTrusted(event)) return [];
  return detectClients({ platform: clientPlatform, env: clientEnv, fs: nodeConfigureFs });
});

ipcMain.handle(IPC.clientsConfigure, (event, rawIds: unknown): ClientResult[] => {
  if (!isTrusted(event)) return [];
  const ids = configureClientsSchema.safeParse(rawIds);
  if (!ids.success) return [];
  const connection: McpConnection = {
    url: `http://127.0.0.1:${config.mcpPort}/mcp`,
    token: openTokens().token,
  };
  return configureClients(ids.data, {
    platform: clientPlatform,
    env: clientEnv,
    fs: nodeConfigureFs,
    connection,
  });
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return "Not allowed.";
  const path = issue.path.map(String).join(".");
  return path === "" ? issue.message : `${path}: ${issue.message}`;
}

ipcMain.handle(IPC.macrosList, (event): Macro[] => {
  if (!isTrusted(event)) return [];
  try {
    return hub.listMacros();
  } catch (error) {
    console.error("Could not list macros:", error);
    return [];
  }
});

ipcMain.handle(IPC.macrosCreate, (event, raw: unknown): MacroResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = createMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, macro: hub.saveMacro("user", parsed.data.name, parsed.data.steps) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosUpdate, (event, raw: unknown): MacroResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = updateMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const patch = {
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.steps === undefined ? {} : { steps: parsed.data.steps }),
    };
    return { ok: true, macro: hub.updateMacro(parsed.data.id, patch) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosDelete, (event, raw: unknown): MacroDeleteResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const id = macroIdSchema.safeParse(raw);
  if (!id.success) return { ok: false, error: "That macro id is not valid." };
  try {
    return hub.deleteMacro(id.data)
      ? { ok: true }
      : { ok: false, error: "That macro is no longer saved. Refresh the list." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosRun, async (event, rawSerial: unknown, rawId: unknown, rawDisplay: unknown): Promise<MacroRunOutcome> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const raw = {
    serial: rawSerial,
    id: rawId,
    ...(rawDisplay === undefined || rawDisplay === null ? {} : { display: rawDisplay }),
  };
  const parsed = runMacroSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const result = await hub.runMacroAsUser(parsed.data.serial, parsed.data.id, {}, parsed.data.display);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(
  IPC.macrosRunMany,
  async (event, rawTargets: unknown, rawId: unknown): Promise<MacroBulkOutcome> => {
    if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
    const parsed = runMacroManySchema.safeParse({ targets: rawTargets, id: rawId });
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    try {
      return await hub.runMacroManyAsUser(parsed.data.targets, parsed.data.id);
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  },
);

ipcMain.handle(IPC.roomsClose, (event, rawRoomId: unknown) => {
  if (!isTrusted(event)) return;
  const roomId = roomIdSchema.safeParse(rawRoomId);
  if (!roomId.success) return;
  hub.closeRoomAsUser(roomId.data);
});

ipcMain.handle(IPC.macrosTargetAt, async (event, rawSerial: unknown, rawPoint: unknown): Promise<MacroTarget | undefined> => {
  if (!isTrusted(event)) return undefined;
  const parsed = macroTargetAtSchema.safeParse({ serial: rawSerial, point: rawPoint });
  if (!parsed.success) return undefined;
  return hub.macroTargetAt(parsed.data.serial, parsed.data.point);
});

const UNAVAILABLE_INFO: CameraModeInfo = {
  virtualCamera: { available: false, backend: "unsupported", reason: "Not allowed." },
  virtualMic: { available: false, backend: "unsupported", reason: "Not allowed." },
};
const STOPPED_CAMERA_STATE: CameraModeState = { running: false, mic: false, phoneSpeaker: false };

ipcMain.handle(IPC.cameraInfo, async (event): Promise<CameraModeInfo> => {
  if (!isTrusted(event)) return UNAVAILABLE_INFO;
  try {
    return await camera.info();
  } catch (error) {
    const reason = errorText(error);
    return {
      virtualCamera: { available: false, backend: "unsupported", reason },
      virtualMic: { available: false, backend: "unsupported", reason },
    };
  }
});

ipcMain.handle(IPC.cameraState, (event): CameraModeState => (isTrusted(event) ? camera.state() : STOPPED_CAMERA_STATE));

ipcMain.handle(IPC.cameraList, async (event, rawSerial: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: "That device serial is not valid." };
  return camera.listCameras(serial.data);
});

ipcMain.handle(IPC.cameraStart, async (event, rawSettings: unknown) => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const settings = cameraSettingsSchema.safeParse(rawSettings);
  if (!settings.success) return { ok: false, error: firstIssue(settings.error) };
  if (!existsSync(serverPath)) {
    return { ok: false, error: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again." };
  }
  try {
    await camera.start(settings.data);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.cameraStop, (event) => {
  if (isTrusted(event)) camera.stop();
});

// ---- Games ----

const gameProfileFilters = [{ name: "Game profile", extensions: ["json"] }];

ipcMain.handle(IPC.gamesProfiles, (event): GameProfile[] => {
  if (!isTrusted(event)) return [];
  try {
    return gameStore.list();
  } catch (error) {
    console.error("Could not list game profiles:", error);
    return [];
  }
});

ipcMain.handle(IPC.gamesSaveProfile, (event, raw: unknown): GameProfileResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gameProfileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, profile: gameStore.save(parsed.data) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesDeleteProfile, (event, rawPackage: unknown): GameProfileDeleteResult => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gamePackageSchema.safeParse(rawPackage);
  if (!parsed.success) return { ok: false, error: "That is not a valid Android package name." };
  try {
    return gameStore.delete(parsed.data)
      ? { ok: true }
      : { ok: false, error: "That game profile is no longer saved. Refresh the list." };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesImportProfile, async (event): Promise<GameProfileResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const picked =
    parent === null
      ? await dialog.showOpenDialog({
          title: "Import game profile",
          filters: gameProfileFilters,
          properties: ["openFile"],
        })
      : await dialog.showOpenDialog(parent, {
          title: "Import game profile",
          filters: gameProfileFilters,
          properties: ["openFile"],
        });
  const file = picked.filePaths[0];
  if (picked.canceled || file === undefined) {
    return { ok: false, error: "No file was chosen.", cancelled: true };
  }
  try {
    const text = readFileSync(file, "utf8");
    if (text.length > 1_000_000) {
      return { ok: false, error: "That file is too large. Game profiles are under 1 MB." };
    }
    const profile = parseGameProfileJson(text);
    return { ok: true, profile: gameStore.save(profile) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesExportProfile, async (event, rawPackage: unknown): Promise<GameProfileExportResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = gamePackageSchema.safeParse(rawPackage);
  if (!parsed.success) return { ok: false, error: "That is not a valid Android package name." };
  let profile: GameProfile | undefined;
  try {
    profile = gameStore.get(parsed.data);
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
  if (profile === undefined) {
    return { ok: false, error: `There is no saved game profile for ${parsed.data}. Save it first.` };
  }
  const parent = BrowserWindow.fromWebContents(event.sender);
  const picked =
    parent === null
      ? await dialog.showSaveDialog({
          title: "Export game profile",
          defaultPath: `${profile.package}.json`,
          filters: gameProfileFilters,
        })
      : await dialog.showSaveDialog(parent, {
          title: "Export game profile",
          defaultPath: `${profile.package}.json`,
          filters: gameProfileFilters,
        });
  if (picked.canceled || picked.filePath === "") {
    return { ok: false, error: "No file was chosen.", cancelled: true };
  }
  try {
    writeFileSync(picked.filePath, serializeGameProfile(profile), "utf8");
    return { ok: true, path: picked.filePath };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.gamesForegroundApp, async (event, rawSerial: unknown): Promise<GameForegroundResult> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const serial = serialSchema.safeParse(rawSerial);
  if (!serial.success) return { ok: false, error: firstIssue(serial.error) };
  try {
    const output = await runAdb(["-s", serial.data, "shell", "dumpsys", "window"], { timeoutMs: 4000 });
    return { ok: true, package: parseForegroundApp(output.toString("utf8"))?.app };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});
void app.whenReady().then(async () => {
  globalShortcut.register(PAUSE_SHORTCUT, () => hub.setPaused(!hub.isPaused()));
  openTokens();
  try {
    await startMcpHttp({
      port: config.mcpPort,
      hub,
      checkToken: (token) => openTokens().matches(token),
      buildServer: (session) => buildMcpServer(session, hub),
      openSession: (session, clientName) => {
        hub.openSession(session, clientName);
      },
      closeSession: (session) => hub.closeSession(session),
      log: (line) => console.error(line),
    });
    hub.setListening(true);
  } catch (error) {
    const reason = (error as { code?: string }).code === "EADDRINUSE" ? `port ${config.mcpPort} is in use` : String(error);
    hub.setListening(false, `The MCP server couldn't start: ${reason}. Set GHOSTHANDS_MCP_PORT to another port.`);
  }
});

app.on("will-quit", () => globalShortcut.unregisterAll());
