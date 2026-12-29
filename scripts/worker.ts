import { execFileSync, spawn } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { dirname, resolve } from "node:path";

/**
 * The only way to start a background worker:
 *   node scripts/worker.ts <worktree> <task.md> [--continue]
 *
 * Holds the rules in AGENTS.md: this one model, at most five workers at once, one per worktree, never on main.
 * A worker holds a local port while it runs. The system frees it when the launcher ends, also after a crash.
 */

const MODEL = "opencode-go/deepseek-v4.1-flash";
const SLOTS = [47151, 47152, 47153, 47154, 47155];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}

function checkedWorktree(path: string): string {
  const root = realpathSync.native(git(path, "rev-parse", "--show-toplevel"));
  if (resolve(root, git(root, "rev-parse", "--git-dir")) === resolve(root, git(root, "rev-parse", "--git-common-dir"))) {
    throw new Error(`${root} is the main checkout. Make a worktree for this task with git worktree add.`);
  }
  const branch = git(root, "branch", "--show-current");
  if (branch === "" || branch === "main") throw new Error("A worker needs a branch of its own, not main.");
  return root;
}

/** Holds a slot and tells whoever connects which worktree it is for. */
function hold(port: number, worktree: string): Promise<Server | undefined> {
  return new Promise((done, fail) => {
    const server = createServer((socket) => {
      socket.on("error", () => socket.destroy());
      socket.end(worktree);
    });
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") done(undefined);
      else fail(error);
    });
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => done(server));
  });
}

function holder(port: number): Promise<string | undefined> {
  return new Promise((done) => {
    let text = "";
    const socket = connect({ port, host: "127.0.0.1" });
    socket.setTimeout(2_000, () => socket.destroy());
    socket.on("data", (data) => (text += data.toString()));
    socket.on("error", () => done(undefined));
    socket.on("close", () => done(text === "" ? undefined : text));
  });
}

async function takeSlot(worktree: string): Promise<Server> {
  for (const port of SLOTS) {
    const server = await hold(port, worktree);
    if (server === undefined) continue;
    // Looks after taking the slot, so of two started at the same moment at least one sees the other.
    const others = await Promise.all(SLOTS.filter((other) => other !== port).map(holder));
    if (!others.includes(worktree)) return server;
    server.close();
    throw new Error(`A worker is already running in ${worktree}. Wait for it to finish.`);
  }
  throw new Error(`${SLOTS.length} workers are running, which is the limit. Wait for one to finish.`);
}

/** On Windows opencode is a .cmd file, which can't start without a shell. It names the real program. */
function opencodeProgram(): string {
  if (process.platform !== "win32") return "opencode";
  const shim = execFileSync("where.exe", ["opencode.cmd"], { encoding: "utf8" }).split(/\r?\n/)[0] ?? "";
  const target = /"%~dp0\\?([^"]+\.exe)"/i.exec(readFileSync(shim, "utf8"))?.[1];
  if (target === undefined) throw new Error(`${shim} names no opencode.exe. Reinstall opencode with pnpm.`);
  return resolve(dirname(shim), target.replace(/^\\/, ""));
}

async function main(): Promise<void> {
  const [path, task, flag, ...rest] = process.argv.slice(2);
  if (path === undefined || task === undefined || rest.length > 0 || (flag !== undefined && flag !== "--continue")) {
    throw new Error("Usage: node scripts/worker.ts <worktree> <task.md> [--continue]");
  }
  const prompt = readFileSync(task, "utf8").trim();
  if (prompt === "") throw new Error(`${task} is empty. Write the task into it.`);
  const worktree = checkedWorktree(path);
  const program = opencodeProgram();
  const slot = await takeSlot(worktree);
  const args = ["run", "--standalone", "--model", MODEL, ...(flag === undefined ? [] : [flag]), "--", prompt];
  // With its input open, opencode hangs.
  const worker = spawn(program, args, { cwd: worktree, stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
  worker.once("error", (error) => {
    console.error(`opencode did not start: ${error.message}`);
    process.exitCode = 1;
    slot.close();
  });
  worker.once("exit", (code) => {
    process.exitCode = code ?? 1;
    slot.close();
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
