#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Ghosthands, type GhosthandsOptions } from "./client.js";
import type {
  Macro,
  MacroDeviceChoice,
  MacroDeviceSlot,
  MacroRunResult,
  MacroStep,
  RunMacroRequest,
} from "./types.js";

const DEFAULT_JUNIT_PATH = "ghosthands-junit.xml";
const DEFAULT_AGENT = "ghosthands-run";
const DEFAULT_TIMEOUT_MS = 120_000;

export const RUNNER_USAGE = `Usage: ghosthands-run [options] [files...]

Runs saved macros or SDK test files against a running Ghosthands app and writes JUnit XML.
Needs the app open on this PC and a token from the Agents card (or GHOSTHANDS_TOKEN).

Options:
  --macro <name|id>    Run a saved macro. Repeat to run several.
  --serial <serial>    Phone serial for a macro with one phone slot. Optional with one ready device.
  --device <slot>=<device>
                       Choose the device for a macro slot. Repeat for each slot, such as
                       --device browser=new, --device browser=saved:work or
                       --device phone=SERIAL1. A macro with one browser slot uses new when
                       no choice is given.
  --param <name>=<value>
                       Fill a {{name}} blank in a macro. Repeat for each blank.
  --junit <path>       Where to write JUnit XML. Default ${DEFAULT_JUNIT_PATH}.
  --token <token>      API token. Defaults to GHOSTHANDS_TOKEN.
  --base-url <url>     App root address. Default http://127.0.0.1:47110.
  --agent <name>       Caller name shown in Ghosthands. Default ${DEFAULT_AGENT}.
  --timeout-ms <ms>    Per-test timeout. Default ${DEFAULT_TIMEOUT_MS}.
  --help               Show this help.

Files:
  *.json               A macro file, ["macro name", ...], or { "macros": [...] }.
  *.js, *.mjs, *.ts    An SDK test file. Default export is a function (gh, context) or an
                       array of { name, run } cases.

Examples:
  ghosthands-run --macro "Order coffee" --serial SERIAL1 --junit reports/ghosthands.xml
  ghosthands-run nightly.json tests/login-flow.mjs
  ghosthands-run shop.json --device shop=saved:work --param code=1234`;

export class RunnerUsageError extends Error {
  override name = "RunnerUsageError";
}

export interface RunnerOptions {
  readonly token?: string;
  readonly baseUrl?: string;
  readonly agent: string;
  readonly serial?: string;
  readonly devices: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, string>>;
  readonly junitPath: string;
  readonly timeoutMs: number;
  readonly macros: readonly string[];
  readonly files: readonly string[];
  readonly help: boolean;
}

function optionValue(argv: readonly string[], index: number, name: string): { readonly value: string; readonly next: number } {
  const value = argv[index + 1];
  if (value === undefined) throw new RunnerUsageError(`Missing value for ${name}. Run ghosthands-run --help for usage.`);
  return { value, next: index + 1 };
}

function optionAssignment(raw: string, option: string): { readonly name: string; readonly value: string } {
  const split = raw.indexOf("=");
  if (split <= 0 || split === raw.length - 1) {
    throw new RunnerUsageError(`${option} needs <name>=<value>. Run ghosthands-run --help for usage.`);
  }
  return { name: raw.slice(0, split), value: raw.slice(split + 1) };
}

export function parseRunnerArgs(argv: readonly string[]): RunnerOptions {
  const macros: string[] = [];
  const files: string[] = [];
  const devices: Record<string, string> = {};
  const params: Record<string, string> = {};
  let token: string | undefined;
  let baseUrl: string | undefined;
  let agent = DEFAULT_AGENT;
  let serial: string | undefined;
  let junitPath = DEFAULT_JUNIT_PATH;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    switch (arg) {
      case "--help":
      case "-h":
        help = true;
        break;
      case "--token": {
        const parsed = optionValue(argv, index, arg);
        token = parsed.value;
        index = parsed.next;
        break;
      }
      case "--base-url": {
        const parsed = optionValue(argv, index, arg);
        baseUrl = parsed.value;
        index = parsed.next;
        break;
      }
      case "--agent": {
        const parsed = optionValue(argv, index, arg);
        agent = parsed.value;
        index = parsed.next;
        break;
      }
      case "--serial": {
        const parsed = optionValue(argv, index, arg);
        serial = parsed.value;
        index = parsed.next;
        break;
      }
      case "--device": {
        const parsed = optionValue(argv, index, arg);
        const assignment = optionAssignment(parsed.value, arg);
        if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(assignment.name)) {
          throw new RunnerUsageError(
            `--device needs a slot name such as browser or phone. Run ghosthands-run --help for usage.`,
          );
        }
        devices[assignment.name] = assignment.value;
        index = parsed.next;
        break;
      }
      case "--param": {
        const parsed = optionValue(argv, index, arg);
        const assignment = optionAssignment(parsed.value, arg);
        if (!/^[A-Za-z0-9_-]+$/.test(assignment.name)) {
          throw new RunnerUsageError(
            `--param needs a blank name of letters, digits, underscores or hyphens. Run ghosthands-run --help for usage.`,
          );
        }
        params[assignment.name] = assignment.value;
        index = parsed.next;
        break;
      }
      case "--junit": {
        const parsed = optionValue(argv, index, arg);
        junitPath = parsed.value;
        index = parsed.next;
        break;
      }
      case "--macro": {
        const parsed = optionValue(argv, index, arg);
        macros.push(parsed.value);
        index = parsed.next;
        break;
      }
      case "--timeout-ms": {
        const parsed = optionValue(argv, index, arg);
        const value = Number(parsed.value);
        if (!Number.isInteger(value) || value < 1) {
          throw new RunnerUsageError("--timeout-ms needs a whole number of milliseconds. Run ghosthands-run --help for usage.");
        }
        timeoutMs = value;
        index = parsed.next;
        break;
      }
      default:
        if (arg.startsWith("-")) {
          throw new RunnerUsageError(`Unknown option ${arg}. Run ghosthands-run --help for usage.`);
        }
        files.push(arg);
        break;
    }
  }
  return {
    ...(token === undefined ? {} : { token }),
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(serial === undefined ? {} : { serial }),
    devices,
    params,
    agent,
    junitPath,
    timeoutMs,
    macros,
    files,
    help,
  };
}

export interface TestResult {
  readonly suite: string;
  readonly name: string;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly failure?: string;
}

function xmlEscape(value: string): string {
  let cleaned = "";
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code === undefined) continue;
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) continue;
    cleaned += char;
  }
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(3);
}

/** Formats test results as JUnit XML for CI systems. */
export function junitXml(results: readonly TestResult[], suiteName = "ghosthands"): string {
  const suites = new Map<string, TestResult[]>();
  for (const result of results) {
    const list = suites.get(result.suite);
    if (list === undefined) suites.set(result.suite, [result]);
    else list.push(result);
  }
  const totalFailures = results.filter((result) => !result.passed).length;
  const totalDuration = results.reduce((sum, result) => sum + result.durationMs, 0);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="${xmlEscape(suiteName)}" tests="${results.length}" failures="${totalFailures}" time="${seconds(totalDuration)}">`,
  ];
  for (const [name, list] of suites) {
    const failures = list.filter((result) => !result.passed).length;
    const duration = list.reduce((sum, result) => sum + result.durationMs, 0);
    lines.push(
      `  <testsuite name="${xmlEscape(name)}" tests="${list.length}" failures="${failures}" time="${seconds(duration)}">`,
    );
    for (const result of list) {
      const open = `    <testcase classname="${xmlEscape(`ghosthands.${name}`)}" name="${xmlEscape(result.name)}" time="${seconds(result.durationMs)}"`;
      if (result.passed) {
        lines.push(`${open} />`);
      } else {
        const message = result.failure ?? "Test failed.";
        lines.push(`${open}>`);
        lines.push(`      <failure message="${xmlEscape(message)}">${xmlEscape(message)}</failure>`);
        lines.push("    </testcase>");
      }
    }
    lines.push("  </testsuite>");
  }
  lines.push("</testsuites>");
  return `${lines.join("\n")}\n`;
}

export interface SdkTestContext {
  readonly serial?: string;
  readonly baseUrl?: string;
  readonly agent: string;
}

export type SdkTestFunction = (gh: Ghosthands, context: SdkTestContext) => void | Promise<void>;

export interface SdkTestCase {
  readonly name: string;
  readonly run: SdkTestFunction;
}

export interface RunnerIo {
  readonly stdout: (line: string) => void;
  readonly stderr: (line: string) => void;
  readonly readText: (path: string) => string;
  readonly writeText: (path: string, content: string) => void;
  readonly importFile: (path: string) => Promise<unknown>;
}

export function defaultRunnerIo(): RunnerIo {
  return {
    stdout: (line) => process.stdout.write(`${line}\n`),
    stderr: (line) => process.stderr.write(`${line}\n`),
    readText: (path) => readFileSync(path, "utf8"),
    writeText: (path, content) => writeFileSync(path, content, "utf8"),
    importFile: (path) => import(pathToFileURL(resolve(path)).href),
  };
}

export interface RunnerDeps {
  readonly createClient?: (options: GhosthandsOptions) => Ghosthands;
  readonly io?: Partial<RunnerIo>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSdkTestFunction(value: unknown): value is SdkTestFunction {
  return typeof value === "function";
}

function testsFromModule(module: unknown, file: string, label: string): readonly SdkTestCase[] {
  if (!isRecord(module)) throw new RunnerUsageError(`SDK test file ${file} has no exports.`);
  const exported: unknown = module["default"] ?? module["tests"];
  if (isSdkTestFunction(exported)) {
    return [{ name: label, run: exported }];
  }
  if (Array.isArray(exported)) {
    return exported.map((item, index) => {
      if (!isRecord(item) || typeof item["name"] !== "string" || !isSdkTestFunction(item["run"])) {
        throw new RunnerUsageError(`Test ${index + 1} in ${file} needs a name and a run function.`);
      }
      return { name: item["name"], run: item["run"] };
    });
  }
  throw new RunnerUsageError(
    `SDK test file ${file} must export a default function or an array of { name, run } tests.`,
  );
}

interface PreparedTest {
  readonly suite: string;
  readonly name: string;
  readonly run: () => Promise<void>;
}

function macroFailure(result: MacroRunResult): string | undefined {
  if (result.completed) return undefined;
  const failed = result.failedStep;
  if (failed === undefined) {
    return `Macro "${result.macroName}" stopped after ${result.stepsRun} of ${result.totalSteps} steps.`;
  }
  return `Macro "${result.macroName}" stopped at step ${failed.index} (${failed.kind}): ${failed.error}`;
}

function macroSlots(devices: readonly MacroDeviceSlot[] | undefined): readonly MacroDeviceSlot[] {
  return devices !== undefined && devices.length > 0 ? devices : [{ id: "phone", kind: "phone" }];
}

function macroRunBody(
  name: string,
  devices: readonly MacroDeviceSlot[] | undefined,
  options: RunnerOptions,
  alone: boolean,
): RunMacroRequest {
  const slots = macroSlots(devices);
  const known = new Set(slots.map((slot) => slot.id));
  // With several macros, a choice may be meant for another one.
  for (const slot of alone ? Object.keys(options.devices) : []) {
    if (!known.has(slot)) throw new Error(`Macro "${name}" has no device slot "${slot}".`);
  }
  const params = Object.keys(options.params).length === 0 ? {} : { params: options.params };
  const phones = slots.filter((slot) => slot.kind === "phone");
  const browsers = slots.filter((slot) => slot.kind === "browser");
  const only = slots.length === 1 ? slots[0] : undefined;
  if (only !== undefined && only.kind === "phone" && options.devices[only.id] === undefined) {
    return {
      name,
      ...(options.serial === undefined ? {} : { serial: options.serial }),
      ...params,
    };
  }
  const choices: MacroDeviceChoice[] = [];
  const missing: MacroDeviceSlot[] = [];
  for (const slot of slots) {
    const chosen = options.devices[slot.id];
    if (chosen !== undefined) {
      choices.push({ slot: slot.id, device: chosen });
    } else if (slot.kind === "browser" && browsers.length === 1) {
      choices.push({ slot: slot.id, device: "new" });
    } else if (slot.kind === "phone" && phones.length === 1 && options.serial !== undefined) {
      choices.push({ slot: slot.id, device: options.serial });
    } else {
      missing.push(slot);
    }
  }
  if (missing.length > 0) {
    const first = missing[0];
    const list = missing.map((slot) => `${slot.id} (${slot.kind})`).join(", ");
    const hint = first?.kind === "browser" ? " A browser accepts new or saved:<name>." : "";
    throw new Error(
      `Macro "${name}" needs a device for ${list}. Pass --device ${first?.id ?? "slot"}=<device>.${hint}`,
    );
  }
  return { name, devices: choices, ...params };
}

async function runNamedMacro(
  client: Ghosthands,
  name: string,
  devices: readonly MacroDeviceSlot[] | undefined,
  options: RunnerOptions,
  alone: boolean,
): Promise<void> {
  const result = await client.runMacro(macroRunBody(name, devices, options, alone));
  const failure = macroFailure(result);
  if (failure !== undefined) throw new Error(failure);
}

async function runSavedMacro(
  client: Ghosthands,
  name: string,
  options: RunnerOptions,
  alone: boolean,
): Promise<void> {
  const { macros } = await client.listMacros();
  const wanted = name.trim().toLowerCase();
  const found =
    macros.find((macro) => macro.id === name) ??
    macros.find((macro) => macro.name.trim().toLowerCase() === wanted);
  if (found === undefined) throw new Error(`Macro "${name}" was not found.`);
  await runNamedMacro(client, name, found.devices, options, alone);
}

function isMacroShape(value: unknown): value is Record<string, unknown> & { id: string; name: string } {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    typeof value["name"] === "string" &&
    typeof value["createdBy"] === "string" &&
    Array.isArray(value["steps"])
  );
}

function macroFromRecord(value: Record<string, unknown> & { id: string; name: string }): Macro {
  const schemaVersion = typeof value["schemaVersion"] === "number" ? value["schemaVersion"] : 1;
  const createdBy = typeof value["createdBy"] === "string" ? value["createdBy"] : "user";
  const about = typeof value["about"] === "string" ? value["about"] : undefined;
  const changedBy =
    Array.isArray(value["changedBy"]) && value["changedBy"].every((item) => typeof item === "string")
      ? (value["changedBy"] as readonly string[])
      : undefined;
  const devices: readonly MacroDeviceSlot[] = Array.isArray(value["devices"])
    ? (value["devices"] as readonly MacroDeviceSlot[])
    : [{ id: "phone", kind: "phone" }];
  return {
    schemaVersion,
    id: value.id,
    name: value.name,
    ...(about === undefined ? {} : { about }),
    createdBy,
    ...(changedBy === undefined ? {} : { changedBy }),
    devices,
    steps: value["steps"] as readonly MacroStep[],
  };
}

function addImportedMacroJob(
  jobs: PreparedTest[],
  client: Ghosthands,
  suite: string,
  label: string,
  record: Record<string, unknown> & { id: string; name: string },
  options: RunnerOptions,
): void {
  const macro = macroFromRecord(record);
  jobs.push({
    suite,
    name: label,
    run: async () => {
      const imported = await client.importMacro(macro);
      const slots = imported.macro.devices ?? macro.devices;
      await runNamedMacro(client, imported.macro.id, slots, options, jobs.length === 1);
    },
  });
}

function addMacroListJobs(
  jobs: PreparedTest[],
  client: Ghosthands,
  suite: string,
  items: readonly unknown[],
  file: string,
  options: RunnerOptions,
): void {
  for (const item of items) {
    if (typeof item === "string") {
      const name = item.trim();
      if (name === "") throw new RunnerUsageError(`Empty macro name in ${file}.`);
      jobs.push({
        suite,
        name: `run macro ${name}`,
        run: () => runSavedMacro(client, name, options, jobs.length === 1),
      });
    } else if (isMacroShape(item)) {
      addImportedMacroJob(jobs, client, suite, `import and run macro ${item.name}`, item, options);
    } else {
      throw new RunnerUsageError(`Each entry in ${file} must be a macro name or a macro JSON object.`);
    }
  }
}

function addManifestJobs(
  jobs: PreparedTest[],
  client: Ghosthands,
  parsed: unknown,
  file: string,
  options: RunnerOptions,
): void {
  const suite = basename(file);
  if (Array.isArray(parsed)) {
    addMacroListJobs(jobs, client, suite, parsed, file, options);
    return;
  }
  if (isRecord(parsed) && Array.isArray(parsed["macros"])) {
    addMacroListJobs(jobs, client, suite, parsed["macros"], file, options);
    return;
  }
  if (isMacroShape(parsed)) {
    addImportedMacroJob(jobs, client, suite, `import and run macro ${parsed.name}`, parsed, options);
    return;
  }
  throw new RunnerUsageError(
    `Don't know what to run in ${file}. Use a macro JSON file, a list of macro names, or { "macros": [...] }.`,
  );
}

async function withTimeout(work: Promise<void>, timeoutMs: number, label: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Test "${label}" timed out after ${timeoutMs} ms.`)), timeoutMs);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Runs the CLI and returns the process exit code: 0 all passed, 1 test failures, 2 usage or setup error. */
export async function runRunner(argv: readonly string[], deps: RunnerDeps = {}): Promise<number> {
  const defaults = defaultRunnerIo();
  const io: RunnerIo = {
    stdout: deps.io?.stdout ?? defaults.stdout,
    stderr: deps.io?.stderr ?? defaults.stderr,
    readText: deps.io?.readText ?? defaults.readText,
    writeText: deps.io?.writeText ?? defaults.writeText,
    importFile: deps.io?.importFile ?? defaults.importFile,
  };
  let options: RunnerOptions;
  try {
    options = parseRunnerArgs(argv);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (options.help) {
    io.stdout(RUNNER_USAGE);
    return 0;
  }
  if (options.macros.length === 0 && options.files.length === 0) {
    io.stderr("Give at least one --macro or file. Run ghosthands-run --help for usage.");
    return 2;
  }
  let client: Ghosthands;
  try {
    const clientOptions: GhosthandsOptions = {
      ...(options.token === undefined ? {} : { token: options.token }),
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      agent: options.agent,
    };
    client = deps.createClient?.(clientOptions) ?? new Ghosthands(clientOptions);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const context: SdkTestContext = {
    ...(options.serial === undefined ? {} : { serial: options.serial }),
    ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    agent: options.agent,
  };
  const jobs: PreparedTest[] = [];
  try {
    for (const macro of options.macros) {
      jobs.push({
        suite: "macros",
        name: `run macro ${macro}`,
        run: () => runSavedMacro(client, macro, options, jobs.length === 1),
      });
    }
    for (const file of options.files) {
      if (/\.(?:mjs|cjs|js|mts|cts|ts)$/i.test(file)) {
        const module = await io.importFile(file);
        const label = basename(file);
        for (const test of testsFromModule(module, file, label)) {
          jobs.push({
            suite: label,
            name: test.name,
            run: async () => {
              await test.run(client, context);
            },
          });
        }
      } else if (/\.json$/i.test(file)) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(io.readText(file));
        } catch {
          throw new RunnerUsageError(`Could not read ${file} as JSON. Check the file and try again.`);
        }
        addManifestJobs(jobs, client, parsed, file, options);
      } else {
        throw new RunnerUsageError(`Don't know how to run ${file}. Use a .json macro list or a .js/.mjs/.ts SDK test file.`);
      }
    }
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const results: TestResult[] = [];
  for (const job of jobs) {
    const started = Date.now();
    let failure: string | undefined;
    try {
      await withTimeout(job.run(), options.timeoutMs, job.name);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    const durationMs = Math.max(0, Date.now() - started);
    const result: TestResult = {
      suite: job.suite,
      name: job.name,
      passed: failure === undefined,
      durationMs,
      ...(failure === undefined ? {} : { failure }),
    };
    results.push(result);
    io.stdout(
      `${failure === undefined ? "PASS" : "FAIL"} ${job.suite} > ${job.name}${failure === undefined ? "" : `: ${failure}`}`,
    );
  }
  try {
    io.writeText(options.junitPath, junitXml(results));
  } catch (error) {
    io.stderr(`Could not write ${options.junitPath}: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const failed = results.filter((result) => !result.passed).length;
  io.stdout(`${results.length - failed} passed, ${failed} failed. JUnit XML written to ${options.junitPath}.`);
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runRunner(process.argv.slice(2));
}
