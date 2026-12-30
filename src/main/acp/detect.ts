import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import type { AcpAgentId, AcpAgentInfo } from "../../shared/acp.js";

export interface AcpAgentDefinition {
  readonly id: AcpAgentId;
  readonly name: string;
  /** Executable base name to look for on PATH. */
  readonly command: string;
  readonly args: readonly string[];
  readonly installHelpUrl: string;
  /** The program the ACP command is an add-on for, such as "claude" or "codex". */
  readonly program?: string;
}

/** Known ACP agents, in the order the picker shows them. */
export const ACP_AGENTS: readonly AcpAgentDefinition[] = [
  {
    id: "opencode",
    name: "OpenCode",
    command: "opencode",
    args: ["acp"],
    installHelpUrl: "https://opencode.ai/docs/acp/",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    command: "claude-code-acp",
    args: [],
    installHelpUrl: "https://github.com/zed-industries/claude-code-acp",
    program: "claude",
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    command: "gemini",
    args: ["--experimental-acp"],
    installHelpUrl: "https://github.com/google-gemini/gemini-cli",
  },
  {
    id: "codex",
    name: "Codex",
    command: "codex-acp",
    args: [],
    installHelpUrl: "https://github.com/zed-industries/codex-acp",
    program: "codex",
  },
];

export interface AcpDetectRuntime {
  readonly platform: NodeJS.Platform;
  readonly pathEnv: string | undefined;
  readonly isFile: (path: string) => boolean;
  readonly readText: (path: string) => string | undefined;
  readonly isExecutable?: ((path: string) => boolean) | undefined;
}

/** The real filesystem and platform environment for detection. Tests pass fakes instead. */
export function nodeAcpDetectRuntime(platform: NodeJS.Platform, pathEnv: string | undefined): AcpDetectRuntime {
  return {
    platform,
    pathEnv,
    isFile: (path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    },
    readText: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    },
    ...(platform === "win32"
      ? {}
      : {
          isExecutable: (path: string) => {
            try {
              accessSync(path, constants.X_OK);
              return true;
            } catch {
              return false;
            }
          },
        }),
  };
}

/** Parses PATH into folders, dropping empty entries and surrounding quotes. */
export function parsePathList(platform: NodeJS.Platform, pathEnv: string | undefined): string[] {
  if (pathEnv === undefined) return [];
  const delimiter = platform === "win32" ? ";" : ":";
  const folders: string[] = [];
  for (const raw of pathEnv.split(delimiter)) {
    let folder = raw.trim();
    if (folder.length >= 2 && folder.startsWith('"') && folder.endsWith('"')) {
      folder = folder.slice(1, -1).trim();
    }
    if (folder !== "") folders.push(folder);
  }
  return folders;
}

export type WindowsShimTarget =
  | { readonly kind: "exe"; readonly path: string }
  | { readonly kind: "node"; readonly scriptPath: string };

function shimDirectory(shimPath: string): string {
  const dir = win32.dirname(shimPath);
  return dir.endsWith("\\") ? dir : `${dir}\\`;
}

function expandShimPath(raw: string, dirWithSep: string): string | undefined {
  let value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
  const hadPlaceholder = /%~?dp0%?/i.test(value);
  value = value.replace(/%~?dp0%?/gi, dirWithSep);
  if (value === "") return undefined;
  if (/^[A-Za-z]:/.test(value) || value.startsWith("\\\\") || value.startsWith("\\") || value.startsWith("/")) {
    return win32.normalize(value);
  }
  if (hadPlaceholder) return win32.normalize(value);
  if (value.startsWith(".")) return win32.normalize(win32.join(dirWithSep, value));
  return undefined;
}

/**
 * Reads a Windows .cmd/.bat shim (such as an npm or pnpm global shim) and finds
 * the real executable or Node script it runs, without ever invoking a shell.
 */
export function parseWindowsShimTargets(shimPath: string, content: string): WindowsShimTarget[] {
  const dir = shimDirectory(shimPath);
  const exeTargets: WindowsShimTarget[] = [];
  const nodeTargets: WindowsShimTarget[] = [];
  const seen = new Set<string>();
  const quoted = /["']([^"'\r\n]+\.(?:exe|com|cmd|bat|js|mjs|cjs))["']/gi;
  for (const match of content.matchAll(quoted)) {
    const raw = match[1];
    if (raw === undefined) continue;
    const expanded = expandShimPath(raw, dir);
    if (expanded === undefined) continue;
    const lower = expanded.toLowerCase();
    if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
      const key = `node:${lower}`;
      if (!seen.has(key)) {
        seen.add(key);
        nodeTargets.push({ kind: "node", scriptPath: expanded });
      }
      continue;
    }
    if (lower.endsWith(".exe") || lower.endsWith(".com")) {
      const base = win32.basename(lower);
      if (base === "node.exe" || base === "cmd.exe" || base === "powershell.exe" || base === "pwsh.exe" || base === "where.exe") {
        continue;
      }
      const key = `exe:${lower}`;
      if (!seen.has(key)) {
        seen.add(key);
        exeTargets.push({ kind: "exe", path: expanded });
      }
    }
  }
  return [...exeTargets, ...nodeTargets];
}

function isRunnable(runtime: AcpDetectRuntime, path: string): boolean {
  if (!runtime.isFile(path)) return false;
  return runtime.isExecutable === undefined ? true : runtime.isExecutable(path);
}

function findNodeExecutable(runtime: AcpDetectRuntime, extraDir?: string): string | undefined {
  const name = runtime.platform === "win32" ? "node.exe" : "node";
  const candidates: string[] = [];
  if (extraDir !== undefined) {
    candidates.push(runtime.platform === "win32" ? win32.join(extraDir, name) : posix.join(extraDir, name));
  }
  for (const dir of parsePathList(runtime.platform, runtime.pathEnv)) {
    candidates.push(runtime.platform === "win32" ? win32.join(dir, name) : posix.join(dir, name));
  }
  for (const candidate of candidates) {
    if (isRunnable(runtime, candidate)) return candidate;
  }
  return undefined;
}

/** True when a command exists on PATH, whether or not it is the ACP add-on itself. */
function hasProgram(runtime: AcpDetectRuntime, command: string): boolean {
  for (const dir of parsePathList(runtime.platform, runtime.pathEnv)) {
    if (runtime.platform === "win32") {
      for (const ext of [".exe", ".com", ".cmd", ".bat"]) {
        if (runtime.isFile(win32.join(dir, `${command}${ext}`))) return true;
      }
    } else if (isRunnable(runtime, posix.join(dir, command))) {
      return true;
    }
  }
  return false;
}

function missingResult(definition: AcpAgentDefinition, runtime: AcpDetectRuntime): AcpAgentInfo {
  const base = {
    id: definition.id,
    name: definition.name,
    command: definition.command,
    args: [...definition.args],
    installHelpUrl: definition.installHelpUrl,
  };
  if (definition.program !== undefined && hasProgram(runtime, definition.program)) {
    return {
      ...base,
      installed: false,
      addonMissing: true,
      reason: `${definition.name} is installed, but its ACP add-on (${definition.command}) is missing. Install the add-on, then try again.`,
    };
  }
  return { ...base, installed: false };
}

function detectOne(definition: AcpAgentDefinition, runtime: AcpDetectRuntime): AcpAgentInfo {
  const base = {
    id: definition.id,
    name: definition.name,
    args: [...definition.args],
    installHelpUrl: definition.installHelpUrl,
  };
  const dirs = parsePathList(runtime.platform, runtime.pathEnv);

  if (runtime.platform === "win32") {
    let unsupported: { readonly command: string; readonly reason: string } | undefined;
    for (const dir of dirs) {
      for (const ext of [".exe", ".com", ".cmd", ".bat"]) {
        const candidate = win32.join(dir, `${definition.command}${ext}`);
        if (!runtime.isFile(candidate)) continue;
        if (ext === ".exe" || ext === ".com") {
          return { ...base, installed: true, command: candidate };
        }
        const content = runtime.readText(candidate);
        if (content === undefined) {
          unsupported ??= {
            command: candidate,
            reason: `Found ${candidate}, but Ghosthands couldn't read this ${ext} shim. Reinstall ${definition.name}, then try again.`,
          };
          continue;
        }
        const targets = parseWindowsShimTargets(candidate, content);
        let reason: string | undefined;
        let scriptNeedsNode = false;
        for (const target of targets) {
          if (target.kind === "exe") {
            if (isRunnable(runtime, target.path)) {
              return { ...base, installed: true, command: target.path };
            }
            reason ??= `Found ${candidate}, but the program it runs (${target.path}) was not found. Reinstall ${definition.name}, then try again.`;
            continue;
          }
          if (!isRunnable(runtime, target.scriptPath)) {
            reason ??= `Found ${candidate}, but the script it runs (${target.scriptPath}) was not found. Reinstall ${definition.name}, then try again.`;
            continue;
          }
          const shimDir = win32.dirname(candidate);
          const node = findNodeExecutable(runtime, shimDir);
          if (node === undefined) {
            scriptNeedsNode = true;
            reason ??= `Found ${candidate}, but it needs Node.js, which was not found on PATH. Install Node.js, then try again.`;
            continue;
          }
          return { ...base, installed: true, command: node, args: [target.scriptPath, ...definition.args] };
        }
        unsupported ??= {
          command: candidate,
          reason:
            reason ??
            (scriptNeedsNode
              ? `Found ${candidate}, but it needs Node.js, which was not found on PATH. Install Node.js, then try again.`
              : `Found ${candidate}, but Ghosthands can't start this ${ext} shim without a shell. Install ${definition.name} as a Windows executable, or add its install folder to PATH.`),
        };
      }
    }
    if (unsupported !== undefined) {
      return {
        ...base,
        installed: true,
        command: unsupported.command,
        supported: false,
        reason: unsupported.reason,
      };
    }
    return missingResult(definition, runtime);
  }

  for (const dir of dirs) {
    const candidate = posix.join(dir, definition.command);
    if (isRunnable(runtime, candidate)) {
      return { ...base, installed: true, command: candidate };
    }
  }
  return missingResult(definition, runtime);
}

/** Detects the known ACP agents on PATH. Pure over the injected runtime. */
export function detectAcpAgents(runtime: AcpDetectRuntime): AcpAgentInfo[] {
  return ACP_AGENTS.map((definition) => detectOne(definition, runtime));
}
