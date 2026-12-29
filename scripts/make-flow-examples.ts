// Converts the four design runs in docs/design/flows/runs/ into the new flow-run format
// under resources/flow-examples/, ready to ship as read-only examples.
// Run with Node's built-in TypeScript support: node scripts/make-flow-examples.ts
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Flow, FlowNode } from "../src/shared/flows/format.ts";
import type { Recording } from "../src/shared/flows/recording.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".js") && context.parentURL?.startsWith("file:")) {
      const resolved = fileURLToPath(new URL(specifier, context.parentURL));
      const tsPath = `${resolved.slice(0, -3)}.ts`;
      if (existsSync(tsPath)) return { url: pathToFileURL(tsPath).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const formatModule: typeof import("../src/shared/flows/format.ts") = await import(
  new URL("../src/shared/flows/format.ts", import.meta.url).href
);
const recordingModule: typeof import("../src/shared/flows/recording.ts") = await import(
  new URL("../src/shared/flows/recording.ts", import.meta.url).href
);
const officialModule: typeof import("../src/shared/flows/official.ts") = await import(
  new URL("../src/shared/flows/official.ts", import.meta.url).href
);
const { findNode } = formatModule;
const { checkRecording } = recordingModule;
const { smallModelsFirstFlow } = officialModule;

interface OldEvent {
  readonly round: number;
  readonly node: string;
  readonly at_ms: number;
  readonly took_ms: number;
  readonly status: string;
  readonly data: unknown;
}

interface OldRun {
  readonly format: number;
  readonly id: string;
  readonly flow: string;
  readonly settings: {
    readonly wait_for_page?: boolean;
    readonly d1_needs?: number;
    readonly max_steps?: number;
  };
  readonly task: unknown;
  readonly device: unknown;
  readonly recorded: string;
  readonly result: unknown;
  readonly events: readonly OldEvent[];
}

function applyOldSettings(flow: Flow, settings: OldRun["settings"]): Flow {
  function update(node: FlowNode): FlowNode {
    let nextSettings: Record<string, unknown> = { ...node.settings };
    if (node.piece === "read_screen" && typeof settings.wait_for_page === "boolean") {
      nextSettings = { ...nextSettings, wait_for_page: settings.wait_for_page };
    } else if (node.piece === "repeat" && typeof settings.max_steps === "number") {
      nextSettings = { ...nextSettings, max_steps: settings.max_steps };
    } else if (node.piece === "decision_model" && typeof settings.d1_needs === "number") {
      nextSettings = { ...nextSettings, needs: settings.d1_needs };
    }
    const children = node.children?.map(update);
    return { ...node, settings: nextSettings, ...(children === undefined ? {} : { children }) };
  }
  return { ...flow, root: update(flow.root) };
}

function convertRun(old: OldRun): Recording {
  if (old.flow !== smallModelsFirstFlow.id) {
    throw new Error(`Unknown flow in old run: ${old.flow}`);
  }
  const flow = applyOldSettings(smallModelsFirstFlow, old.settings ?? {});
  const converted = {
    format: 1,
    id: old.id,
    flow,
    task: old.task,
    device: old.device,
    recorded: old.recorded.includes("T") ? old.recorded : `${old.recorded}T00:00:00Z`,
    result: old.result,
    events: old.events.map((item) => {
      const node = findNode(flow, item.node);
      if (node === undefined) throw new Error(`Unknown node in old run: ${item.node}`);
      return {
        round: item.round,
        node: item.node,
        at_ms: item.at_ms,
        took_ms: item.took_ms,
        status: item.status,
        piece: node.piece,
        data: item.data,
      };
    }),
  };
  const checked = checkRecording(converted);
  if (!checked.ok) {
    const problems = checked.problems.map((problem) => `${problem.node ?? ""} ${problem.message}`.trim());
    throw new Error(`Converted run ${old.id} is not valid: ${problems.join("; ")}`);
  }
  return checked.recording;
}

const root = join(import.meta.dirname, "..");
const sourceFolder = join(root, "docs", "design", "flows", "runs");
const targetFolder = join(root, "resources", "flow-examples");
if (existsSync(targetFolder)) rmSync(targetFolder, { recursive: true, force: true });
mkdirSync(targetFolder, { recursive: true });

const names = readdirSync(sourceFolder);
let written = 0;
for (const name of names) {
  const sourceDir = join(sourceFolder, name);
  const old = JSON.parse(readFileSync(join(sourceDir, "run.json"), "utf8")) as OldRun;
  const recording = convertRun(old);
  const targetDir = join(targetFolder, recording.id);
  mkdirSync(targetDir, { recursive: true });
  writeFileSync(join(targetDir, "run.json"), `${JSON.stringify(recording, null, 1)}\n`, "utf8");
  for (const file of readdirSync(sourceDir)) {
    if (/\.(?:jpg|jpeg|png|webp)$/i.test(file)) copyFileSync(join(sourceDir, file), join(targetDir, file));
  }
  written += 1;
}
console.error(`Wrote ${written} example runs to ${targetFolder}.`);
