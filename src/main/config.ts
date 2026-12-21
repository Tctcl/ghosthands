import { z } from "zod";

/** The only module that reads process.env. */

const envSchema = z.object({
  ADB_PATH: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === "" ? "adb" : value.trim())),
});

export interface Config {
  /** Path or command name of adb. Bundling adb is an open question (docs/architecture.md). */
  readonly adbPath: string;
}

export function parseConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const result = envSchema.safeParse({ ADB_PATH: env["ADB_PATH"] });
  if (!result.success) {
    throw new Error(`Invalid configuration: ${result.error.issues.map((i) => i.message).join("; ")}`);
  }
  return { adbPath: result.data.ADB_PATH };
}
