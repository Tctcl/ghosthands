import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, safeStorage, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { z } from "zod";
import scrcpyServer from "../../scrcpy-server.json";
import type { AgentsEvent, TokenStorage } from "../shared/agents.js";
import { IPC, type AdbDownloadResult, type AdbSetupInfo, type DeviceListResult } from "../shared/api.js";
import {
  macroIdSchema,
  type Macro,
  type MacroDeleteResult,
  type MacroResult,
  type MacroRunOutcome,
  type MacroTarget,
} from "../shared/macros.js";
import type { ScreenEvent } from "../shared/screen.js";
import { resolveAdbPath } from "./adb-path.js";
import { createAdbRunner, createAdbSpawner, listDevices, type AdbRunner, type AdbSpawner } from "./adb.js";
import { parseConfig } from "./config.js";
import { AgentHub } from "./agents/hub.js";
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
import { MacroStore, nodeMacroFiles } from "./macros/store.js";
import { startMcpHttp } from "./mcp/http.js";
import { buildMcpServer } from "./mcp/tools.js";
import { installPlatformTools } from "./platform-tools/install.js";
import { downloadedAdbPath } from "./platform-tools/paths.js";
import { hasAcceptedTerms, rememberTermsAcceptance } from "./platform-tools/terms.js";
import { ScreenManager } from "./screens.js";
import {
  captureResultSchema,
  configureClientsSchema,
  copyTextSchema,
  createMacroSchema,
  macroTargetAtSchema,
  promptIdSchema,
  runMacroSchema,
  screenInputSchema,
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

ipcMain.handle(IPC.startScreen, (event, rawSerial: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  if (!isTrusted(event) || !serial.success) return;
  if (!existsSync(serverPath)) {
    sendToWindows({
      serial: serial.data,
      kind: "status",
      status: "error",
      message: "scrcpy-server is missing. Run pnpm fetch:scrcpy, then try again.",
    });
    return;
  }
  screens.start(serial.data);
});

ipcMain.handle(IPC.stopScreen, (event, rawSerial: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  if (!isTrusted(event) || !serial.success) return;
  screens.stop(serial.data);
});

ipcMain.on(IPC.screenInput, (event, rawSerial: unknown, rawInput: unknown) => {
  const serial = serialSchema.safeParse(rawSerial);
  const input = screenInputSchema.safeParse(rawInput);
  if (!isTrusted(event) || !serial.success || !input.success) return;
  if (input.data.kind === "clipboard" && input.data.action === "paste") {
    // The PC clipboard is read here, in main, and only for the user's own paste.
    clipboard
      .readText()
      .then((text) => screens.paste(serial.data, text))
      .catch((error: unknown) => console.error("Could not read the PC clipboard:", error));
    return;
  }
  screens.input(serial.data, input.data);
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

app.on("will-quit", () => screens.stopAll());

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

ipcMain.handle(IPC.macrosRun, async (event, rawSerial: unknown, rawId: unknown): Promise<MacroRunOutcome> => {
  if (!isTrusted(event)) return { ok: false, error: "Not allowed." };
  const parsed = runMacroSchema.safeParse({ serial: rawSerial, id: rawId });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const result = await hub.runMacroAsUser(parsed.data.serial, parsed.data.id);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
});

ipcMain.handle(IPC.macrosTargetAt, async (event, rawSerial: unknown, rawPoint: unknown): Promise<MacroTarget | undefined> => {
  if (!isTrusted(event)) return undefined;
  const parsed = macroTargetAtSchema.safeParse({ serial: rawSerial, point: rawPoint });
  if (!parsed.success) return undefined;
  return hub.macroTargetAt(parsed.data.serial, parsed.data.point);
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
