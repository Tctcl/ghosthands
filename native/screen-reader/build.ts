// Builds native/screen-reader/src/.../ScreenReaderServer.java into resources/screen-reader.dex.
// Run with pnpm build:screen-reader.
import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { readAndroidSdkConfig } from "../../src/main/config.ts";

const root = join(import.meta.dirname, "..", "..");
const source = join(root, "native", "screen-reader", "src", "com", "ghosthands", "reader", "ScreenReaderServer.java");
const target = join(root, "resources", "screen-reader.dex");

interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(command: string, args: readonly string[]): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(command, [...args], { cwd: root, encoding: "utf8", timeout: 120_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : 1, stdout, stderr });
    });
  });
}

function sdkRoots(): string[] {
  const config = readAndroidSdkConfig();
  const roots = [...config.sdkRoots];
  if (process.platform === "win32" && config.localAppData !== undefined) {
    roots.push(join(config.localAppData, "Android", "Sdk"));
  }
  roots.push(join(homedir(), "Android", "Sdk"));
  return [...new Set(roots)];
}

function newestDir(parent: string): string | undefined {
  try {
    const dirs = readdirSync(parent).filter((entry) => /^\d+(?:\.\d+)*$/.test(entry));
    dirs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    const first = dirs[0];
    return first === undefined ? undefined : join(parent, first);
  } catch {
    return undefined;
  }
}

function findAndroidJar(roots: readonly string[]): string | undefined {
  for (const sdk of roots) {
    const platforms = join(sdk, "platforms");
    try {
      const entries = readdirSync(platforms)
        .filter((entry) => /^android-\d+(?:\.\d+)?$/.test(entry))
        .toSorted((a, b) => Number.parseInt(b.slice(8), 10) - Number.parseInt(a.slice(8), 10));
      for (const entry of entries) {
        const jar = join(platforms, entry, "android.jar");
        if (existsSync(jar)) return jar;
      }
    } catch {
      // Check the next SDK root.
    }
  }
  return undefined;
}

function findD8Jar(roots: readonly string[]): string | undefined {
  for (const sdk of roots) {
    const tools = newestDir(join(sdk, "build-tools"));
    if (tools !== undefined && existsSync(join(tools, "lib", "d8.jar"))) return join(tools, "lib", "d8.jar");
  }
  return undefined;
}

function classFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return classFiles(path);
    return entry.name.endsWith(".class") ? [path] : [];
  });
}

async function main(): Promise<void> {
  const roots = sdkRoots();
  const androidJar = findAndroidJar(roots);
  const d8Jar = findD8Jar(roots);
  if (androidJar === undefined) throw new Error("The Android SDK platform (android.jar) was not found. Install an SDK platform, or set ANDROID_HOME.");
  if (d8Jar === undefined) throw new Error("Android build-tools (d8.jar) were not found. Install build-tools, or set ANDROID_HOME.");
  const javac = process.platform === "win32" ? "javac.exe" : "javac";
  const java = process.platform === "win32" ? "java.exe" : "java";
  const work = await mkdtemp(join(homedir(), ".ghosthands-screen-reader-"));
  try {
    const classes = join(work, "classes");
    const dex = join(work, "dex");
    await mkdir(classes, { recursive: true });
    await mkdir(dex, { recursive: true });
    const compile = await run(javac, ["--release", "17", "-classpath", androidJar, "-d", classes, source]);
    if (compile.code !== 0) throw new Error(`javac failed:\n${compile.stderr || compile.stdout}`);
    const compiled = classFiles(classes);
    if (compiled.length === 0) throw new Error("javac did not produce any class files.");
    const result = await run(java, ["-cp", d8Jar, "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", androidJar, "--output", dex, ...compiled]);
    if (result.code !== 0) throw new Error(`d8 failed:\n${result.stderr || result.stdout}`);
    const dexFile = join(dex, "classes.dex");
    if (!existsSync(dexFile)) throw new Error("d8 finished without writing classes.dex.");
    await mkdir(join(root, "resources"), { recursive: true });
    await copyFile(dexFile, target);
    console.error(`Built ${target}.`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
