import { z } from "zod";
// ".ts", because plain Node reads this file too, for the native build scripts.
import { earlyEnvSetting, earlySettingEnabled, type EarlyEnvSetting } from "../shared/early.ts";

/** The only module that reads process.env. */

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === "" ? undefined : value.trim()));

const envSchema = z.object({
  ADB_PATH: optionalString,
  ANDROID_HOME: optionalString,
  ANDROID_SDK_ROOT: optionalString,
  APPDATA: optionalString,
  LOCALAPPDATA: optionalString,
  PROGRAMFILES: optionalString,
  "PROGRAMFILES(X86)": optionalString,
  GHOSTHANDS_BROWSER: optionalString,
  GHOSTHANDS_DESKTOP: optionalString,
  GHOSTHANDS_BROWSER_PATH: optionalString,
  ELECTRON_RENDERER_URL: optionalString,
  GHOSTHANDS_MCP_PORT: optionalString.pipe(
    z
      .string()
      .regex(/^\d+$/, "must be a port number")
      .transform(Number)
      .pipe(z.number().int().min(1024).max(65535))
      .optional(),
  ),
});

const androidSdkEnvSchema = envSchema.pick({
  ANDROID_HOME: true,
  ANDROID_SDK_ROOT: true,
  LOCALAPPDATA: true,
});

export interface Config {
  /** adb set explicitly by the user; when undefined, Ghosthands looks for one (see adb-path.ts). */
  readonly adbPath: string | undefined;
  /** Android SDK folders named by the environment, in the order to try them. */
  readonly sdkRoots: readonly string[];
  /** Windows' roaming app data folder, where desktop app configs live by default. */
  readonly appData: string | undefined;
  /** Windows' per-user app data folder, where Android Studio puts the SDK by default. */
  readonly localAppData: string | undefined;
  /** The renderer's dev server, set by electron-vite in development only. */
  readonly rendererDevUrl: string | undefined;
  /** Port of the MCP server on 127.0.0.1 (GHOSTHANDS_MCP_PORT, default 47110). */
  readonly mcpPort: number;
  readonly browser: BrowserConfig;
  /** Lets agents use apps on this computer. Off until the user turns it on in Settings or GHOSTHANDS_DESKTOP=1. Windows only. */
  readonly desktop: boolean;
  /** What GHOSTHANDS_BROWSER and GHOSTHANDS_DESKTOP decide, when they say 1 or 0. */
  readonly earlyEnv: EarlyEnv;
}

export interface EarlyEnv {
  readonly browser: EarlyEnvSetting;
  readonly desktop: EarlyEnvSetting;
}

export interface EarlySettings {
  readonly earlyBrowser: boolean;
  readonly earlyDesktop: boolean;
}

export interface BrowserConfig {
  /** Lets agents open browsers. Off until the user turns it on in Settings or GHOSTHANDS_BROWSER=1. */
  readonly enabled: boolean;
  /** A browser to use instead of the first one found (GHOSTHANDS_BROWSER_PATH). */
  readonly path: string | undefined;
  /** Where Windows installs browsers, for everyone and for this user. */
  readonly programFolders: readonly string[];
}

export interface AndroidSdkConfig {
  readonly sdkRoots: readonly string[];
  readonly localAppData: string | undefined;
}

export function parseAndroidSdkConfig(
  env: Readonly<Record<string, string | undefined>>,
): AndroidSdkConfig {
  const result = androidSdkEnvSchema.safeParse({
    ANDROID_HOME: env["ANDROID_HOME"],
    ANDROID_SDK_ROOT: env["ANDROID_SDK_ROOT"],
    LOCALAPPDATA: env["LOCALAPPDATA"],
  });
  if (!result.success) {
    throw new Error(`Invalid Android SDK configuration: ${result.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  const data = result.data;
  return {
    sdkRoots: [data.ANDROID_HOME, data.ANDROID_SDK_ROOT].filter((root): root is string => root !== undefined),
    localAppData: data.LOCALAPPDATA,
  };
}

/** What an agent's config gives the relay it starts (src/main/bridge). */
export function readBridgeEnv(): { readonly token: string; readonly url: string | undefined } {
  const token = process.env["GHOSTHANDS_TOKEN"]?.trim() ?? "";
  if (token === "") throw new Error("No token. Set this agent up again in Ghosthands, under Agents and permissions.");
  return { token, url: process.env["GHOSTHANDS_MCP_URL"] };
}

/** The environment for an app the relay starts: a normal app on the same port, without the agent's token. */
export function bridgeAppEnv(port: number): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _node, GHOSTHANDS_TOKEN: _token, GHOSTHANDS_MCP_URL: _url, ...rest } = process.env;
  return { ...rest, GHOSTHANDS_MCP_PORT: String(port) };
}

/** Android SDK environment read by build tools. Keep process.env access here. */
export function readAndroidSdkConfig(): AndroidSdkConfig {
  return parseAndroidSdkConfig(process.env);
}

/** APPIMAGE is set by the AppImage runtime to the .AppImage file's full path. */
export function readAppImageEnv(): string | undefined {
  const value = process.env["APPIMAGE"];
  return value === undefined || value.trim() === "" ? undefined : value.trim();
}

/** PATH from the running process, for finding optional tools such as ffmpeg or pw-cat. */
export function readPathEnv(): string | undefined {
  const value = process.env["PATH"];
  return value === undefined || value.trim() === "" ? undefined : value;
}

export function parseConfig(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform = process.platform,
): Config {
  const result = envSchema.safeParse({
    ADB_PATH: env["ADB_PATH"],
    ANDROID_HOME: env["ANDROID_HOME"],
    ANDROID_SDK_ROOT: env["ANDROID_SDK_ROOT"],
    APPDATA: env["APPDATA"],
    LOCALAPPDATA: env["LOCALAPPDATA"],
    PROGRAMFILES: env["PROGRAMFILES"] ?? env["ProgramFiles"],
    "PROGRAMFILES(X86)": env["PROGRAMFILES(X86)"] ?? env["ProgramFiles(x86)"],
    GHOSTHANDS_BROWSER: env["GHOSTHANDS_BROWSER"],
    GHOSTHANDS_DESKTOP: env["GHOSTHANDS_DESKTOP"],
    GHOSTHANDS_BROWSER_PATH: env["GHOSTHANDS_BROWSER_PATH"],
    ELECTRON_RENDERER_URL: env["ELECTRON_RENDERER_URL"],
    GHOSTHANDS_MCP_PORT: env["GHOSTHANDS_MCP_PORT"],
  });
  if (!result.success) {
    throw new Error(`Invalid configuration: ${result.error.issues.map((i) => i.message).join("; ")}`);
  }
  const data = result.data;
  const browserEnv = earlyEnvSetting(data.GHOSTHANDS_BROWSER);
  const desktopEnv = earlyEnvSetting(data.GHOSTHANDS_DESKTOP);
  return {
    adbPath: data.ADB_PATH,
    sdkRoots: [data.ANDROID_HOME, data.ANDROID_SDK_ROOT].filter((root): root is string => root !== undefined),
    appData: data.APPDATA,
    localAppData: data.LOCALAPPDATA,
    rendererDevUrl: data.ELECTRON_RENDERER_URL,
    mcpPort: data.GHOSTHANDS_MCP_PORT ?? 47110,
    desktop: desktopEnv === "on" && platform === "win32",
    earlyEnv: { browser: browserEnv, desktop: desktopEnv },
    browser: {
      enabled: browserEnv === "on",
      path: data.GHOSTHANDS_BROWSER_PATH,
      programFolders: [data.PROGRAMFILES, data["PROGRAMFILES(X86)"], data.LOCALAPPDATA].filter((folder): folder is string => folder !== undefined),
    },
  };
}

/** Adds the user's saved early switches to the environment config. Variable "0" keeps a feature off, "1" turns it on. */
export function applyEarlySettings(
  config: Config,
  settings: EarlySettings,
  platform: NodeJS.Platform = process.platform,
): Config {
  return {
    ...config,
    browser: {
      ...config.browser,
      enabled: earlySettingEnabled(config.earlyEnv.browser, settings.earlyBrowser),
    },
    desktop:
      platform === "win32"
        ? earlySettingEnabled(config.earlyEnv.desktop, settings.earlyDesktop)
        : false,
  };
}

/**
 * A local usage server for development: only http://127.0.0.1:<port> or http://localhost:<port>,
 * and never in a packaged app.
 */
export function parseUsageEndpointOverride(value: string | undefined, packaged: boolean): string | undefined {
  if (packaged || value === undefined) return undefined;
  const trimmed = value.trim();
  const match = /^http:\/\/(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(trimmed);
  if (match === null) return undefined;
  const port = Number(match[2]);
  return port >= 1 && port <= 65535 ? trimmed : undefined;
}

/** GHOSTHANDS_USAGE_ENDPOINT, accepted under the rules of parseUsageEndpointOverride. */
export function readUsageEndpointOverride(packaged: boolean): string | undefined {
  return parseUsageEndpointOverride(process.env["GHOSTHANDS_USAGE_ENDPOINT"], packaged);
}

/** Reads the app configuration from the environment. The only place config is loaded. */
export function loadConfig(): Config {
  return parseConfig(process.env);
}
