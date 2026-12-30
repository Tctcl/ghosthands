import { describe, expect, it } from "vitest";
import {
  ACP_AGENTS,
  detectAcpAgents,
  parsePathList,
  parseWindowsShimTargets,
  type AcpDetectRuntime,
} from "./detect.js";

function runtime(overrides: Partial<AcpDetectRuntime> & { files: Record<string, string | true> }): AcpDetectRuntime {
  const files = overrides.files;
  return {
    platform: overrides.platform ?? "linux",
    pathEnv: overrides.pathEnv,
    isFile: (path) => path in files,
    readText: (path) => {
      const entry = files[path];
      return typeof entry === "string" ? entry : undefined;
    },
    ...(overrides.isExecutable === undefined ? {} : { isExecutable: overrides.isExecutable }),
  };
}

const PNPM_OPENCODE_CMD = `@SETLOCAL\r
@"%~dp0\\..\\global\\v11\\node_modules\\@opencode\\cli\\bin\\opencode.exe"  %*\r
`;

const NPM_SHIM = `@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\\node.exe" (
  SET "_prog=%dp0%\\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\claude-code-acp\\dist\\index.js" %*
`;

describe("parsePathList", () => {
  it("splits Windows and POSIX PATH values, keeping quoted folders", () => {
    expect(parsePathList("win32", 'C:\\Tools;"C:\\Program Files\\agent"; ;C:\\Other')).toEqual([
      "C:\\Tools",
      "C:\\Program Files\\agent",
      "C:\\Other",
    ]);
    expect(parsePathList("linux", "/usr/local/bin::/opt/bin/:/home/me/bin")).toEqual([
      "/usr/local/bin",
      "/opt/bin/",
      "/home/me/bin",
    ]);
    expect(parsePathList("darwin", undefined)).toEqual([]);
  });
});

describe("parseWindowsShimTargets", () => {
  it("resolves pnpm shims that point straight at an .exe", () => {
    const targets = parseWindowsShimTargets("C:\\Users\\me\\AppData\\Local\\pnpm\\bin\\opencode.cmd", PNPM_OPENCODE_CMD);
    expect(targets).toEqual([
      {
        kind: "exe",
        path: "C:\\Users\\me\\AppData\\Local\\pnpm\\global\\v11\\node_modules\\@opencode\\cli\\bin\\opencode.exe",
      },
    ]);
  });

  it("resolves npm-style shims to their node script and skips node.exe", () => {
    const targets = parseWindowsShimTargets("C:\\Users\\me\\AppData\\Roaming\\npm\\claude-code-acp.cmd", NPM_SHIM);
    expect(targets).toEqual([
      {
        kind: "node",
        scriptPath: "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js",
      },
    ]);
  });

  it("returns no targets for an unreadable or foreign shim", () => {
    expect(parseWindowsShimTargets("C:\\bin\\x.cmd", "@echo off\necho hello %*")).toEqual([]);
    expect(parseWindowsShimTargets("C:\\bin\\x.cmd", '@"C:\\Windows\\System32\\cmd.exe" /c echo hi')).toEqual([]);
  });
});

describe("detectAcpAgents", () => {
  it("reports all known agents in order and marks missing ones as not installed", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "linux",
        pathEnv: "/usr/bin:/opt/bin",
        files: { "/opt/bin/opencode": true, "/usr/bin/codex-acp": true, "/usr/bin/node": true },
      }),
    );
    expect(agents.map((agent) => agent.id)).toEqual(ACP_AGENTS.map((agent) => agent.id));
    expect(agents.find((agent) => agent.id === "opencode")).toMatchObject({
      name: "OpenCode",
      installed: true,
      command: "/opt/bin/opencode",
      args: ["acp"],
    });
    expect(agents.find((agent) => agent.id === "codex")).toMatchObject({
      name: "Codex",
      installed: true,
      command: "/usr/bin/codex-acp",
      args: [],
    });
    expect(agents.find((agent) => agent.id === "claude-code")).toMatchObject({
      name: "Claude Code",
      installed: false,
      command: "claude-code-acp",
    });
    expect(agents.find((agent) => agent.id === "gemini")).toMatchObject({
      name: "Gemini CLI",
      installed: false,
      args: ["--experimental-acp"],
    });
    expect(agents[0]?.installHelpUrl).toMatch(/^https:\/\//);
  });

  it("skips non-executable files on POSIX", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "linux",
        pathEnv: "/opt/bin:/usr/local/bin",
        files: { "/opt/bin/opencode": true, "/usr/local/bin/opencode": true },
        isExecutable: (path) => path === "/usr/local/bin/opencode",
      }),
    );
    expect(agents.find((agent) => agent.id === "opencode")?.command).toBe("/usr/local/bin/opencode");
  });

  it("resolves Windows .exe and pnpm .cmd exe shims without a shell", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "win32",
        pathEnv: "C:\\Tools;C:\\Users\\me\\AppData\\Local\\pnpm\\bin;C:\\Users\\me\\AppData\\Roaming\\npm",
        files: {
          "C:\\Tools\\gemini.exe": true,
          "C:\\Users\\me\\AppData\\Local\\pnpm\\bin\\opencode.cmd": PNPM_OPENCODE_CMD,
          "C:\\Users\\me\\AppData\\Local\\pnpm\\global\\v11\\node_modules\\@opencode\\cli\\bin\\opencode.exe": true,
          "C:\\Node\\node.exe": true,
          "C:\\Users\\me\\AppData\\Roaming\\npm\\claude-code-acp.cmd": NPM_SHIM,
          "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js": true,
        },
      }),
    );
    expect(agents.find((agent) => agent.id === "opencode")).toMatchObject({
      installed: true,
      command:
        "C:\\Users\\me\\AppData\\Local\\pnpm\\global\\v11\\node_modules\\@opencode\\cli\\bin\\opencode.exe",
      args: ["acp"],
    });
    expect(agents.find((agent) => agent.id === "gemini")).toMatchObject({
      installed: true,
      command: "C:\\Tools\\gemini.exe",
      args: ["--experimental-acp"],
    });
    // node is not on PATH in this fixture, so the npm shim is reported as unsupported.
    expect(agents.find((agent) => agent.id === "claude-code")).toMatchObject({
      installed: true,
      supported: false,
    });
  });

  it("uses node from PATH to start an npm shim", () => {
    let env = "";
    const files: Record<string, string | true> = {
      "C:\\nodejs\\node.exe": true,
      "C:\\Users\\me\\AppData\\Roaming\\npm\\claude-code-acp.cmd": NPM_SHIM,
      "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js": true,
    };
    const rt: AcpDetectRuntime = {
      platform: "win32",
      get pathEnv() {
        return env;
      },
      isFile: (path) => path in files,
      readText: (path) => {
        const entry = files[path];
        return typeof entry === "string" ? entry : undefined;
      },
    };
    env = "C:\\nodejs;C:\\Users\\me\\AppData\\Roaming\\npm";
    const agents = detectAcpAgents(rt);
    expect(agents.find((agent) => agent.id === "claude-code")).toMatchObject({
      installed: true,
      command: "C:\\nodejs\\node.exe",
      args: ["C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js"],
    });
  });

  it("reports an unresolvable .cmd shim as installed but unsupported", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "win32",
        pathEnv: "C:\\bin",
        files: { "C:\\bin\\codex-acp.cmd": "@echo off\nnode something-else\n" },
      }),
    );
    const codex = agents.find((agent) => agent.id === "codex");
    expect(codex).toMatchObject({ installed: true, supported: false, command: "C:\\bin\\codex-acp.cmd" });
    expect(codex?.reason).toMatch(/without a shell/);
  });

  it("says when Claude Code or Codex is installed but its ACP add-on is missing", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "linux",
        pathEnv: "/usr/local/bin",
        files: { "/usr/local/bin/claude": true, "/usr/local/bin/codex": true },
      }),
    );
    const claude = agents.find((agent) => agent.id === "claude-code");
    expect(claude).toMatchObject({ installed: false, addonMissing: true, command: "claude-code-acp" });
    expect(claude?.reason).toContain("claude-code-acp");
    expect(claude?.reason).toContain("missing");
    const codex = agents.find((agent) => agent.id === "codex");
    expect(codex).toMatchObject({ installed: false, addonMissing: true, command: "codex-acp" });
    expect(codex?.reason).toContain("codex-acp");
    const gemini = agents.find((agent) => agent.id === "gemini");
    expect(gemini?.addonMissing).toBeUndefined();
  });

  it("recognises a Claude Code Windows shim as the installed program when the add-on is missing", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "win32",
        pathEnv: "C:\\Users\\me\\AppData\\Roaming\\npm",
        files: { "C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd": NPM_SHIM },
      }),
    );
    expect(agents.find((agent) => agent.id === "claude-code")).toMatchObject({
      installed: false,
      addonMissing: true,
    });
  });

  it("does not claim an add-on is missing when neither the program nor the add-on is present", () => {
    const agents = detectAcpAgents(runtime({ platform: "linux", pathEnv: "/usr/bin", files: {} }));
    for (const agent of agents) {
      expect(agent.installed).toBe(false);
      expect(agent.addonMissing).toBeUndefined();
    }
  });

  it("prefers a later runnable copy over an earlier unsupported shim", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "win32",
        pathEnv: "C:\\old;C:\\new",
        files: {
          "C:\\old\\opencode.cmd": "@echo off\nnothing here\n",
          "C:\\new\\opencode.exe": true,
        },
      }),
    );
    expect(agents.find((agent) => agent.id === "opencode")).toMatchObject({
      installed: true,
      command: "C:\\new\\opencode.exe",
    });
  });

  it("finds node.exe beside an npm shim even when its folder is not on PATH", () => {
    const agents = detectAcpAgents(
      runtime({
        platform: "win32",
        pathEnv: "C:\\Users\\me\\AppData\\Roaming\\npm",
        files: {
          "C:\\Users\\me\\AppData\\Roaming\\npm\\claude-code-acp.cmd": NPM_SHIM,
          "C:\\Users\\me\\AppData\\Roaming\\npm\\node.exe": true,
          "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js": true,
        },
      }),
    );
    expect(agents.find((agent) => agent.id === "claude-code")).toMatchObject({
      installed: true,
      command: "C:\\Users\\me\\AppData\\Roaming\\npm\\node.exe",
      args: ["C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\claude-code-acp\\dist\\index.js"],
    });
  });
});
