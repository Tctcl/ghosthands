// Builds native/phone-audio/src/.../PhoneAudioServer.java into resources/phone-audio.dex
// using javac and the Android SDK's d8.jar. Run with:
//   node native/phone-audio/build.ts   (or pnpm build:phone-audio)
import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const source = join(
  root,
  "native",
  "phone-audio",
  "src",
  "com",
  "ghosthands",
  "audio",
  "PhoneAudioServer.java",
);
const target = join(root, "resources", "phone-audio.dex");

interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(command: string, args: readonly string[], cwd = root): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      { cwd, encoding: "utf8", timeout: 120_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
          return;
        }
        const code = typeof error.code === "number" ? error.code : 1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

async function findJavaTool(name: string): Promise<string | undefined> {
  const probe = await run(name, ["-version"]);
  if (probe.code === 0) return name;
  const javaHome = process.env["JAVA_HOME"];
  if (javaHome !== undefined && javaHome.trim() !== "") {
    const candidate = join(javaHome, "bin", process.platform === "win32" ? `${name}.exe` : name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function sdkRoots(): string[] {
  const roots: string[] = [];
  for (const key of ["ANDROID_HOME", "ANDROID_SDK_ROOT"]) {
    const value = process.env[key];
    if (value !== undefined && value.trim() !== "" && !roots.includes(value.trim())) roots.push(value.trim());
  }
  if (process.platform === "win32") {
    const local = process.env["LOCALAPPDATA"];
    if (local !== undefined) roots.push(join(local, "Android", "Sdk"));
  }
  roots.push(join(homedir(), "Android", "Sdk"));
  return [...new Set(roots)];
}

function versionNumber(name: string): number {
  const match = /(\d+)/.exec(name);
  return match?.[1] === undefined ? -1 : Number.parseInt(match[1], 10);
}

function newestDir(parent: string, filter: (entry: string) => boolean = () => true): string | undefined {
  let entries: string[];
  try {
    entries = readdirSync(parent);
  } catch {
    return undefined;
  }
  const matches = entries
    .filter(filter)
    .toSorted((a, b) => versionNumber(b) - versionNumber(a) || b.localeCompare(a));
  const first = matches[0];
  return first === undefined ? undefined : join(parent, first);
}

function findAndroidJar(roots: readonly string[]): string | undefined {
  for (const sdkRoot of roots) {
    const platforms = join(sdkRoot, "platforms");
    let entries: string[];
    try {
      entries = readdirSync(platforms);
    } catch {
      continue;
    }
    const matches = entries
      .filter((entry) => /^android-\d+(?:\.\d+)?$/.test(entry))
      .map((entry) => ({ entry, jar: join(platforms, entry, "android.jar") }))
      .filter((item) => existsSync(item.jar))
      .toSorted((a, b) => versionNumber(b.entry) - versionNumber(a.entry));
    const first = matches[0];
    if (first !== undefined) return first.jar;
  }
  return undefined;
}

function findD8Jar(roots: readonly string[]): string | undefined {
  for (const sdkRoot of roots) {
    const buildTools = join(sdkRoot, "build-tools");
    const newest = newestDir(buildTools);
    if (newest === undefined) continue;
    const d8 = join(newest, "lib", "d8.jar");
    if (existsSync(d8)) return d8;
  }
  return undefined;
}

function classFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...classFiles(path));
    else if (entry.name.endsWith(".class")) out.push(path);
  }
  return out;
}

async function main(): Promise<void> {
  if (!existsSync(source)) throw new Error(`The phone audio source was not found at ${source}.`);
  const androidJar = findAndroidJar(sdkRoots());
  if (androidJar === undefined) {
    throw new Error(
      "The Android SDK platform (android.jar) was not found. Install an Android SDK platform, or set ANDROID_HOME.",
    );
  }
  const d8Jar = findD8Jar(sdkRoots());
  if (d8Jar === undefined) {
    throw new Error(
      "The Android SDK build-tools (d8.jar) were not found. Install Android SDK build-tools, or set ANDROID_HOME.",
    );
  }
  const javac = await findJavaTool("javac");
  if (javac === undefined) {
    throw new Error("javac was not found. Install a JDK and put javac on PATH, or set JAVA_HOME.");
  }
  const java = await findJavaTool("java");
  if (java === undefined) {
    throw new Error("java was not found. Install a JDK and put java on PATH, or set JAVA_HOME.");
  }

  const work = await mkdtemp(join(homedir(), ".ghosthands-phone-audio-"));
  try {
    const classes = join(work, "classes");
    const dexOut = join(work, "dex");
    await mkdir(classes, { recursive: true });
    await mkdir(dexOut, { recursive: true });
    const compile = await run(javac, [
      "-source",
      "11",
      "-target",
      "11",
      "-classpath",
      androidJar,
      "-d",
      classes,
      source,
    ]);
    if (compile.code !== 0) {
      throw new Error(`javac failed:\n${compile.stderr || compile.stdout}`);
    }
    const compiled = classFiles(classes);
    if (compiled.length === 0) throw new Error("javac did not produce any class files.");
    const d8 = await run(java, [
      "-cp",
      d8Jar,
      "com.android.tools.r8.D8",
      "--release",
      "--min-api",
      "26",
      "--lib",
      androidJar,
      "--output",
      dexOut,
      ...compiled,
    ]);
    if (d8.code !== 0) {
      throw new Error(`d8 failed:\n${d8.stderr || d8.stdout}`);
    }
    const classesDex = join(dexOut, "classes.dex");
    if (!existsSync(classesDex)) throw new Error("d8 finished without writing classes.dex.");
    await mkdir(join(root, "resources"), { recursive: true });
    await copyFile(classesDex, target);
    console.error(`Built ${target}.`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
