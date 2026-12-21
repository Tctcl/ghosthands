import { z } from "zod";

/** The only module that reads process.env. */

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === "" ? undefined : value.trim()));

const envSchema = z.object({
  ADB_PATH: optionalString,
  ANDROID_HOME: optionalString,
  ANDROID_SDK_ROOT: optionalString,
  LOCALAPPDATA: optionalString,
  ELECTRON_RENDERER_URL: optionalString,
});

export interface Config {
  /** adb set explicitly by the user; when undefined, Ghosthands looks for one (see adb-path.ts). */
  readonly adbPath: string | undefined;
  /** Android SDK folders named by the environment, in the order to try them. */
  readonly sdkRoots: readonly string[];
  /** Windows' per-user app data folder, where Android Studio puts the SDK by default. */
  readonly localAppData: string | undefined;
  /** The renderer's dev server, set by electron-vite in development only. */
  readonly rendererDevUrl: string | undefined;
}

export function parseConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const result = envSchema.safeParse({
    ADB_PATH: env["ADB_PATH"],
    ANDROID_HOME: env["ANDROID_HOME"],
    ANDROID_SDK_ROOT: env["ANDROID_SDK_ROOT"],
    LOCALAPPDATA: env["LOCALAPPDATA"],
    ELECTRON_RENDERER_URL: env["ELECTRON_RENDERER_URL"],
  });
  if (!result.success) {
    throw new Error(`Invalid configuration: ${result.error.issues.map((i) => i.message).join("; ")}`);
  }
  const data = result.data;
  return {
    adbPath: data.ADB_PATH,
    sdkRoots: [data.ANDROID_HOME, data.ANDROID_SDK_ROOT].filter((root): root is string => root !== undefined),
    localAppData: data.LOCALAPPDATA,
    rendererDevUrl: data.ELECTRON_RENDERER_URL,
  };
}
