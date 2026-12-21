import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import scrcpyServer from "../../scrcpy-server.json";
import { IPC, type DeviceListResult } from "../shared/api.js";
import type { ScreenEvent } from "../shared/screen.js";
import { resolveAdbPath } from "./adb-path.js";
import { createAdbRunner, createAdbSpawner, listDevices } from "./adb.js";
import { parseConfig } from "./config.js";
import { ScreenManager } from "./screens.js";
import { screenInputSchema, serialSchema } from "./validate.js";

const config = parseConfig(process.env);
const adbPath = resolveAdbPath(config, { platform: process.platform, homeDir: homedir(), exists: existsSync });
const runAdb = createAdbRunner(adbPath);

const serverPath = app.isPackaged
  ? join(process.resourcesPath, "scrcpy-server")
  : join(app.getAppPath(), "resources", "scrcpy-server");

function sendToWindows(event: ScreenEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.screenEvent, event);
  }
}

const screens = new ScreenManager(
  {
    runAdb,
    spawnAdb: createAdbSpawner(adbPath),
    connect: (port) => createConnection({ host: "127.0.0.1", port }),
    serverPath,
    serverVersion: scrcpyServer.version,
    log: (line) => console.error(line),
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
