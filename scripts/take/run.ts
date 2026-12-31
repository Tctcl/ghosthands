import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { takeEnvironment, takeRoot, windowsComSpec } from "./env.ts";

/** `pnpm take <command...>`: sets GHOSTHANDS_TAKE (default takes/), runs the command, then shows the cuts. */

function quoteForCmd(value: string): string {
  if (value === "") return '""';
  if (!/[\s"&|<>^()]/.test(value)) return value;
  return `"${value.replaceAll('"', '\\"')}"`;
}

function findTakes(root: string, runId: string): string[] {
  if (!existsSync(root)) return [];
  const folders: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = resolve(root, entry.name);
    try {
      const marker = readFileSync(join(folder, ".take-run"), "utf8").trim();
      if (marker === runId && existsSync(join(folder, "take.json"))) folders.push(folder);
    } catch {
      // Not a take of this run.
    }
  }
  return folders.toSorted();
}

function printTakes(root: string, runId: string): void {
  const takes = findTakes(root, runId);
  if (takes.length === 0) {
    console.log(`\nNo take was written under ${root}.`);
    return;
  }
  for (const folder of takes) {
    const shown = relative(process.cwd(), folder);
    const readable = shown === "" ? folder : shown;
    console.log(`\nTake: ${readable}`);
    console.log(`Cut in the marketing repo's media/ folder: node cut.mjs ${quoteForCmd(folder)}`);
  }
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs;
  const [command, ...rest] = args;
  if (command === undefined) {
    console.error("Usage: pnpm take <command...>");
    process.exitCode = 1;
    return;
  }
  const configuredRoot = takeRoot();
  const root = resolve(process.cwd(), configuredRoot ?? "takes");
  mkdirSync(root, { recursive: true });
  const runId = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const env = takeEnvironment(root, runId);
  const options = { stdio: "inherit" as const, cwd: process.cwd(), env };
  const child =
    process.platform === "win32"
      ? spawn(windowsComSpec(), ["/d", "/s", "/c", [command, ...rest].map(quoteForCmd).join(" ")], {
          ...options,
          windowsVerbatimArguments: true,
        })
      : spawn(command, rest, options);
  await new Promise<void>((resolveExit) => {
    child.once("error", (error) => {
      console.error(`pnpm take: ${error.message}`);
      process.exitCode = 1;
      resolveExit();
    });
    child.once("exit", (code) => {
      process.exitCode = code ?? 1;
      resolveExit();
    });
  });
  printTakes(root, runId);
}

await main();
