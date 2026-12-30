import { z } from "zod";

/**
 * Agent Client Protocol (ACP) shared types, request schemas and pure helpers.
 *
 * Ghosthands is the ACP client: the main process starts an in-app agent, opens a
 * session with its own Ghosthands MCP server injected, and forwards updates and
 * permission requests to the window.
 */

export const ACP_AGENT_IDS = ["opencode", "claude-code", "gemini", "codex"] as const;
export type AcpAgentId = (typeof ACP_AGENT_IDS)[number];

/** One agent Ghosthands knows how to detect and start over ACP. */
export interface AcpAgentInfo {
  readonly id: AcpAgentId;
  readonly name: string;
  readonly installed: boolean;
  /** The resolved executable, or the command name when it is not installed. */
  readonly command: string;
  readonly args: readonly string[];
  readonly installHelpUrl: string;
  /** True when the agent's own program is installed but the add-on that speaks ACP is missing. */
  readonly addonMissing?: boolean;
  /** False when the agent was found but cannot be started without a shell (for example an unresolvable Windows .cmd shim). */
  readonly supported?: boolean;
  readonly reason?: string;
}

export const acpAgentIdSchema = z.enum(ACP_AGENT_IDS);

export const acpStartRequestSchema = z
  .object({
    agentId: acpAgentIdSchema,
  })
  .strict();

export type AcpStartRequest = z.infer<typeof acpStartRequestSchema>;

export const acpSessionIdSchema = z.string().uuid();

export const acpPromptRequestSchema = z
  .object({
    sessionId: acpSessionIdSchema,
    text: z
      .string()
      .max(20_000, "Keep the request under 20000 characters.")
      .refine((value) => value.trim() !== "", "Write a request for the agent."),
  })
  .strict();

export type AcpPromptRequest = z.infer<typeof acpPromptRequestSchema>;

export const acpPermissionResponseSchema = z
  .object({
    requestId: z.string().uuid(),
    optionId: z.string().min(1).max(200).optional(),
  })
  .strict();

export type AcpPermissionResponse = z.infer<typeof acpPermissionResponseSchema>;

export const ACP_SESSION_STATUSES = [
  "starting",
  "ready",
  "running",
  "cancelling",
  "done",
  "cancelled",
  "stopped",
  "error",
] as const;
export type AcpSessionStatus = (typeof ACP_SESSION_STATUSES)[number];

export const PLAN_PRIORITIES = ["high", "medium", "low"] as const;
export type AcpPlanPriority = (typeof PLAN_PRIORITIES)[number];

export const PLAN_STATUSES = ["pending", "in_progress", "completed"] as const;
export type AcpPlanStatus = (typeof PLAN_STATUSES)[number];

export interface AcpPlanEntry {
  readonly content: string;
  readonly priority: AcpPlanPriority;
  readonly status: AcpPlanStatus;
}

export interface AcpToolCallInfo {
  readonly toolCallId: string;
  readonly title: string;
  readonly kind?: string;
  readonly status?: string;
}

/** A live or finished in-app agent session, as the window sees it. */
export interface AcpSessionSnapshot {
  readonly sessionId: string;
  readonly agentId: AcpAgentId;
  readonly agentName: string;
  /** The named Ghosthands token/agent name, such as "opencode" or "opencode-2". */
  readonly tokenName: string;
  /** Cursor colour slot: agent-1 .. agent-4. */
  readonly slot: number;
  /** Increments on every session/prompt request. */
  readonly turn: number;
  readonly status: AcpSessionStatus;
  /** The latest request text for this session. */
  readonly request: string;
  readonly plan: readonly AcpPlanEntry[];
  readonly toolCalls: readonly AcpToolCallInfo[];
  /** Device or display tokens the agent's tool calls mentioned, for panel chips. */
  readonly panels: readonly string[];
  readonly stopReason?: string;
  readonly error?: string;
}

export const ACP_PERMISSION_OPTION_KINDS = [
  "allow_once",
  "allow_always",
  "reject_once",
  "reject_always",
] as const;
export type AcpPermissionOptionKind = (typeof ACP_PERMISSION_OPTION_KINDS)[number];

export interface AcpPermissionOption {
  readonly optionId: string;
  readonly name: string;
  readonly kind: AcpPermissionOptionKind;
}

export interface AcpGuardInfo {
  readonly tools: readonly string[];
  readonly serials: readonly string[];
  /** Resolved device name(s), or the serial(s) when no device name is known. */
  readonly deviceName?: string;
}

/** A permission request from an in-app agent for one of its own PC tools. */
export interface AcpPermissionRequest {
  readonly requestId: string;
  readonly sessionId: string;
  readonly agentId: AcpAgentId;
  readonly agentName: string;
  readonly tokenName: string;
  readonly slot: number;
  readonly toolCallId: string;
  readonly title: string;
  readonly kind: string;
  readonly detail?: string;
  readonly cwd?: string;
  readonly options: readonly AcpPermissionOption[];
  /** True when the tool command would run adb, fastboot or scrcpy directly. */
  readonly bypassesGhosthands: boolean;
  readonly guard?: AcpGuardInfo;
}

export type AcpEvent =
  | { readonly kind: "session"; readonly session: AcpSessionSnapshot }
  | { readonly kind: "message"; readonly sessionId: string; readonly turn: number; readonly text: string }
  | { readonly kind: "thought"; readonly sessionId: string; readonly turn: number; readonly text: string }
  | { readonly kind: "permission"; readonly request: AcpPermissionRequest }
  | { readonly kind: "permission-done"; readonly requestId: string };

export type AcpStartResult =
  | { readonly ok: true; readonly session: AcpSessionSnapshot }
  | { readonly ok: false; readonly error: string };

export type AcpPromptResult =
  | { readonly ok: true; readonly stopReason: string }
  | { readonly ok: false; readonly error: string };

/** Options the UI may show. Always-allow is hidden unless the user opted in. */
export function visiblePermissionOptions(
  options: readonly AcpPermissionOption[],
  allowAlways = false,
): readonly AcpPermissionOption[] {
  return allowAlways ? options : options.filter((option) => option.kind !== "allow_always");
}

// ---- adb / fastboot / scrcpy guard ----

export type AdbGuardTool = "adb" | "fastboot" | "scrcpy";

export interface AdbGuardResult {
  readonly bypassesGhosthands: boolean;
  readonly tools: readonly AdbGuardTool[];
  readonly serials: readonly string[];
}

const GUARD_TOOLS: readonly AdbGuardTool[] = ["adb", "fastboot", "scrcpy"];
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
const WRAPPERS_WITH_FLAGS = new Set(["nice", "nohup", "time", "exec", "command", "builtin", "stdbuf", "timeout", "xargs"]);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SERIAL_ENV = /^(?:ANDROID_SERIAL|ADB_SERIAL|ANDROID_SERIAL_NUMBER)=(.+)$/i;

interface WordToken {
  readonly kind: "word";
  readonly value: string;
}
interface SepToken {
  readonly kind: "sep";
}
type Token = WordToken | SepToken;

/** Splits a command line into words and command separators, respecting quotes. */
export function tokenizeShell(input: string): Token[] {
  const tokens: Token[] = [];
  let word = "";
  let hasWord = false;
  const pushWord = (): void => {
    if (!hasWord) return;
    tokens.push({ kind: "word", value: word });
    word = "";
    hasWord = false;
  };
  let quote: "'" | '"' | undefined;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i);
    if (quote !== undefined) {
      if (ch === quote) {
        quote = undefined;
        hasWord = true;
        continue;
      }
      if (quote === '"' && ch === "\\") {
        const next = input.charAt(i + 1);
        if (next === '"' || next === "\\") {
          word += next;
          hasWord = true;
          i++;
          continue;
        }
      }
      word += ch;
      hasWord = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasWord = true;
      continue;
    }
    if (ch === "\n" || ch === "\r" || ch === ";" || ch === "|" || ch === "(" || ch === ")") {
      pushWord();
      if (tokens[tokens.length - 1]?.kind !== "sep") tokens.push({ kind: "sep" });
      continue;
    }
    if (ch === "&") {
      // Part of a redirection such as 2>&1 stays in the word.
      if (input.charAt(i - 1) === ">") {
        word += ch;
        hasWord = true;
        continue;
      }
      pushWord();
      if (tokens[tokens.length - 1]?.kind !== "sep") tokens.push({ kind: "sep" });
      continue;
    }
    if (/\s/.test(ch)) {
      pushWord();
      continue;
    }
    word += ch;
    hasWord = true;
  }
  pushWord();
  return tokens;
}

function splitSegments(tokens: readonly Token[]): string[][] {
  const segments: string[][] = [];
  let current: string[] = [];
  for (const token of tokens) {
    if (token.kind === "sep") {
      if (current.length > 0) segments.push(current);
      current = [];
    } else {
      current.push(token.value);
    }
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function baseName(raw: string): string {
  const cleaned = raw.replace(/^@/, "").replace(/^["']|["']$/g, "").trim();
  const cut = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf("\\"));
  let name = cut === -1 ? cleaned : cleaned.slice(cut + 1);
  name = name.toLowerCase();
  for (const ext of [".exe", ".cmd", ".bat", ".com"]) {
    if (name.endsWith(ext)) {
      name = name.slice(0, -ext.length);
      break;
    }
  }
  return name;
}

interface GuardAccumulator {
  readonly tools: Set<AdbGuardTool>;
  readonly serials: Set<string>;
}

function addSerials(out: GuardAccumulator, serials: Iterable<string>): void {
  for (const serial of serials) {
    const trimmed = serial.trim();
    if (trimmed !== "") out.serials.add(trimmed);
  }
}

function isRedirection(token: string): boolean {
  return /^\d*[<>]/.test(token) || /^[<>]/.test(token);
}

function extractToolSerials(args: readonly string[]): string[] {
  const serials: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === "-s" || arg === "--serial") {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        serials.push(next);
        i++;
      }
      continue;
    }
    if (arg.startsWith("--serial=")) {
      serials.push(arg.slice("--serial=".length));
      continue;
    }
    if (arg.startsWith("-s=")) {
      serials.push(arg.slice("-s=".length));
    }
  }
  return serials;
}

function analyzeTokens(
  input: readonly string[],
  out: GuardAccumulator,
  depth: number,
  inheritedSerials: readonly string[] = [],
): void {
  if (depth > 6) return;
  const tokens = input.map((token) => token.trim()).filter((token) => token !== "");
  let index = 0;
  const serialEnv: string[] = [...inheritedSerials];
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === undefined) break;
    if (ENV_ASSIGNMENT.test(token)) {
      const match = SERIAL_ENV.exec(token);
      if (match?.[1] !== undefined) serialEnv.push(match[1]);
      index++;
      continue;
    }
    if (isRedirection(token)) {
      index++;
      continue;
    }
    break;
  }
  if (index >= tokens.length) return;
  const headToken = tokens[index];
  if (headToken === undefined) return;
  const head = baseName(headToken);
  const rest = tokens.slice(index + 1);

  if (head === "adb" || head === "fastboot" || head === "scrcpy") {
    out.tools.add(head);
    addSerials(out, serialEnv);
    addSerials(out, extractToolSerials(rest));
    return;
  }

  if (head === "sudo" || head === "doas") {
    const skipped = skipFlags(rest, new Set(["-u", "-g", "-h", "-p", "-C", "-T"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
    return;
  }
  if (head === "env") {
    const skipped = skipFlags(rest, new Set(["-u", "-C", "-S"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
    return;
  }
  if (head === "npx" || head === "bunx") {
    const payloadIndex = flagValueIndex(rest, new Set(["-c", "--call"]));
    if (payloadIndex !== -1) {
      const payload = rest.slice(payloadIndex + 1).join(" ");
      analyzeCommandString(payload, out, depth + 1, serialEnv);
      return;
    }
    const skipped = skipFlags(rest, new Set(["-p", "--package", "-w", "--workspace"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
    return;
  }
  if (head === "npm" || head === "pnpm" || head === "yarn" || head === "bun") {
    const sub = rest[0]?.toLowerCase();
    if (sub === "exec" || sub === "dlx" || sub === "x") {
      let after = rest.slice(1);
      const skipped = skipFlags(after, new Set(["-p", "--package", "-c", "--call", "--filter", "-F"]));
      after = skipped;
      if (after[0] === "--") after = after.slice(1);
      analyzeTokens(after, out, depth + 1, serialEnv);
      return;
    }
    return;
  }
  if (head === "cmd") {
    const flagIndex = rest.findIndex((token) => {
      const lower = token.toLowerCase();
      return lower === "/c" || lower === "/k";
    });
    if (flagIndex !== -1) {
      const payload = rest.slice(flagIndex + 1).join(" ");
      analyzeCommandString(payload, out, depth + 1, serialEnv);
      return;
    }
    analyzeTokens(rest, out, depth + 1, serialEnv);
    return;
  }
  if (head === "powershell" || head === "pwsh") {
    const encodedIndex = flagValueIndex(rest, new Set(["-encodedcommand", "-enc", "-e", "-ec"]));
    if (encodedIndex !== -1) {
      const encoded = rest[encodedIndex + 1];
      if (encoded !== undefined) {
        const decoded = decodePowerShellEncoded(encoded);
        if (decoded !== undefined) analyzeCommandString(decoded, out, depth + 1, serialEnv);
      }
      return;
    }
    const commandIndex = flagValueIndex(rest, new Set(["-command", "-c"]));
    if (commandIndex !== -1) {
      const payload = rest.slice(commandIndex + 1).join(" ");
      analyzeCommandString(payload, out, depth + 1, serialEnv);
      return;
    }
    const skipped = skipFlags(rest, new Set(["-executionpolicy", "-ep", "-windowstyle", "-w", "-configurationname", "-version", "-inputformat", "-outputformat", "-workingdirectory", "-file"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
    return;
  }
  if (SHELLS.has(head)) {
    let flagIndex = -1;
    for (let i = 0; i < rest.length; i++) {
      const token = rest[i];
      if (token === undefined) continue;
      if (token === "-c" || token === "--command" || (/^-[A-Za-z]+$/.test(token) && token.includes("c"))) {
        flagIndex = i;
        break;
      }
      if (!token.startsWith("-")) break;
    }
    if (flagIndex !== -1) {
      const payload = rest.slice(flagIndex + 1).join(" ");
      analyzeCommandString(payload, out, depth + 1, serialEnv);
      return;
    }
    analyzeTokens(rest, out, depth + 1, serialEnv);
    return;
  }
  if (head === "wsl") {
    const skipped = skipFlags(rest, new Set(["-d", "--distribution", "-u", "--user", "--cd", "--shell-type"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
    return;
  }
  if (WRAPPERS_WITH_FLAGS.has(head)) {
    const skipped = skipFlags(rest, new Set(["-n", "-k", "-s", "-I"]));
    analyzeTokens(skipped, out, depth + 1, serialEnv);
  }
}

function skipFlags(tokens: readonly string[], valueFlags: ReadonlySet<string>): string[] {
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === undefined) break;
    if (token === "--") {
      i++;
      break;
    }
    if (!token.startsWith("-") || token === "-") break;
    const lower = token.toLowerCase();
    if (valueFlags.has(lower)) {
      i += 2;
      continue;
    }
    if (!lower.startsWith("--") && lower.length > 2 && valueFlags.has(`-${lower.charAt(1)}`)) {
      i++;
      continue;
    }
    i++;
  }
  return tokens.slice(i);
}

function flagValueIndex(tokens: readonly string[], flags: ReadonlySet<string>): number {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;
    const lower = token.toLowerCase();
    if (flags.has(lower)) return i;
    for (const flag of flags) {
      if (flag.startsWith("--") && lower.startsWith(`${flag}=`)) return i;
    }
  }
  return -1;
}

function decodePowerShellEncoded(encoded: string): string | undefined {
  try {
    if (typeof atob !== "function") return undefined;
    const binary = atob(encoded.trim());
    let text = "";
    for (let i = 0; i + 1 < binary.length; i += 2) {
      const code = binary.charCodeAt(i) | (binary.charCodeAt(i + 1) << 8);
      text += String.fromCharCode(code);
    }
    return text;
  } catch {
    return undefined;
  }
}

function analyzeCommandString(
  command: string,
  out: GuardAccumulator,
  depth: number,
  inheritedSerials: readonly string[] = [],
): void {
  if (depth > 6 || command.trim() === "") return;
  const segments = splitSegments(tokenizeShell(command));
  for (const segment of segments) analyzeTokens(segment, out, depth + 1, inheritedSerials);
}

/**
 * Classifies a command the agent wants to run on this PC. Any direct adb,
 * fastboot or scrcpy invocation (including through shells and npx) bypasses
 * Ghosthands' visible, paused and logged device tools.
 */
export function classifyAdbGuard(command: string): AdbGuardResult {
  const out: GuardAccumulator = { tools: new Set(), serials: new Set() };
  analyzeCommandString(command, out, 0);
  return {
    bypassesGhosthands: out.tools.size > 0,
    tools: [...out.tools],
    serials: [...out.serials],
  };
}

export function mergeAdbGuardResults(results: readonly AdbGuardResult[]): AdbGuardResult {
  const tools = new Set<AdbGuardTool>();
  const serials = new Set<string>();
  for (const result of results) {
    for (const tool of result.tools) if (GUARD_TOOLS.includes(tool)) tools.add(tool);
    for (const serial of result.serials) serials.add(serial);
  }
  return { bypassesGhosthands: tools.size > 0, tools: [...tools], serials: [...serials] };
}

/** Extracts a command line string from a tool call's rawInput. */
export function extractToolCommand(rawInput: unknown): string | undefined {
  if (typeof rawInput === "string") return rawInput.trim() === "" ? undefined : rawInput;
  if (Array.isArray(rawInput)) {
    const parts = rawInput.filter((item): item is string => typeof item === "string");
    const joined = parts.join(" ").trim();
    return joined === "" ? undefined : joined;
  }
  if (typeof rawInput !== "object" || rawInput === null) return undefined;
  const record = rawInput as Record<string, unknown>;
  for (const key of ["command", "cmd", "commandLine", "command_line", "script", "shellCommand"]) {
    const value = record[key];
    if (value === undefined) continue;
    const extracted = extractToolCommand(value);
    if (extracted !== undefined) return extracted;
  }
  return undefined;
}

/** Extracts a short human-readable detail for a permission prompt. */
export function extractToolDetail(rawInput: unknown): string | undefined {
  const command = extractToolCommand(rawInput);
  if (command !== undefined) return command;
  if (typeof rawInput === "string") return rawInput.trim() === "" ? undefined : rawInput;
  if (typeof rawInput !== "object" || rawInput === null) return undefined;
  const record = rawInput as Record<string, unknown>;
  for (const key of ["path", "file_path", "filePath", "file", "target_file", "url", "pattern", "query"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  if (Array.isArray(rawInput)) {
    const parts = rawInput.filter((item): item is string => typeof item === "string");
    const joined = parts.join(" ").trim();
    if (joined !== "") return joined;
  }
  try {
    const text = JSON.stringify(rawInput);
    if (text === undefined || text === "{}") return undefined;
    return text.length > 600 ? `${text.slice(0, 597)}...` : text;
  } catch {
    return undefined;
  }
}

const PANEL_KEYS = new Set([
  "serial",
  "device",
  "devicename",
  "device_name",
  "deviceid",
  "device_id",
  "display",
  "room",
  "roomid",
  "room_id",
]);

/** Pulls device/display values out of a tool call's rawInput for panel chips. */
export function extractPanelTokens(rawInput: unknown, depth = 0): string[] {
  if (depth > 5 || rawInput === null || typeof rawInput !== "object") return [];
  const tokens: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "" && trimmed.length <= 120 && !tokens.includes(trimmed)) tokens.push(trimmed);
    } else if (Array.isArray(value)) {
      for (const item of value) add(item);
    }
  };
  if (Array.isArray(rawInput)) {
    for (const item of rawInput) {
      for (const token of extractPanelTokens(item, depth + 1)) if (!tokens.includes(token)) tokens.push(token);
    }
    return tokens;
  }
  for (const [key, value] of Object.entries(rawInput)) {
    if (PANEL_KEYS.has(key.toLowerCase())) add(value);
    else if (typeof value === "object" && value !== null) {
      for (const token of extractPanelTokens(value, depth + 1)) if (!tokens.includes(token)) tokens.push(token);
    }
  }
  return tokens;
}

/** Last folder name of a path, for labels such as "ghosthands project". */
export function folderLabel(cwd: string | undefined): string | undefined {
  if (cwd === undefined) return undefined;
  const parts = cwd.split(/[\\/]+/).filter((part) => part !== "");
  const last = parts[parts.length - 1];
  return last === undefined || last === "" ? undefined : last;
}
