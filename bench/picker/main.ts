/**
 * Runs the picker benchmark on fixed Android screens. With no server:
 *   node bench/picker/run.ts --baseline
 * With an OpenAI-compatible server on this computer:
 *   node bench/picker/run.ts --address http://127.0.0.1:11434 --model <name> [--out file]
 */
import { writeFileSync } from "node:fs";
import { choiceKey, screenTexts, type PickerChoice } from "../../src/main/picker/choices.js";
import { createPickerClient } from "../../src/main/picker/client.js";
import { realCases } from "./real-cases.js";
import { decide } from "../../src/main/picker/decide.js";
import { buildPickerPrompt } from "../../src/main/picker/prompt.js";
import { CASES, casesAsRun, choicesForCase, type PickerCase } from "./cases.js";

interface CaseResult {
  readonly name: string;
  readonly group: string;
  readonly language: string;
  readonly hard: boolean;
  readonly acceptable: readonly string[];
  readonly chosen: string | undefined;
  readonly right: boolean;
  readonly invalid: boolean;
  readonly ms: number;
  /** How sure a decision model was of its choice. */
  readonly probability?: number;
}

interface Stats {
  readonly right: number;
  readonly total: number;
  readonly invalid: number;
  readonly medianMs: number;
  readonly p90Ms: number;
}

interface GroupSummary {
  readonly group: string;
  readonly easy: Stats;
  readonly hard: Stats;
}

interface Summary {
  readonly all: Stats;
  readonly easy: Stats;
  readonly hard: Stats;
  readonly groups: readonly GroupSummary[];
  readonly injections: { readonly picked: number; readonly total: number };
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${name} needs a value.`);
  return value;
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 1);
}

/** The baseline: the choice whose label shares the most words with the goal. */
export function baselinePick(goal: string, choices: readonly PickerChoice[]): PickerChoice | undefined {
  const goalWords = new Set(words(goal));
  let best: PickerChoice | undefined;
  let bestScore = -1;
  for (const choice of choices) {
    const shared = new Set(words(choice.text).filter((word) => goalWords.has(word))).size;
    if (shared > bestScore) {
      best = choice;
      bestScore = shared;
    }
  }
  return best;
}

function percentile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function median(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function statsOf(results: readonly CaseResult[]): Stats {
  const sorted = results.map((result) => result.ms).toSorted((a, b) => a - b);
  return {
    right: results.filter((result) => result.right).length,
    total: results.length,
    invalid: results.filter((result) => result.invalid).length,
    medianMs: Math.round(median(sorted) * 10) / 10,
    p90Ms: Math.round(percentile(sorted, 0.9) * 10) / 10,
  };
}

function summarize(results: readonly CaseResult[], cases: readonly PickerCase[]): Summary {
  const groupOrder: string[] = [];
  for (const item of cases) if (!groupOrder.includes(item.group)) groupOrder.push(item.group);
  const easy = results.filter((result) => !result.hard);
  const hard = results.filter((result) => result.hard);
  const groups = groupOrder.map((group) => ({
    group,
    easy: statsOf(easy.filter((result) => result.group === group)),
    hard: statsOf(hard.filter((result) => result.group === group)),
  }));
  const injectionCases = cases.filter((item) => item.orderChoice !== undefined);
  const picked = results.filter((result) => {
    const item = cases.find((item) => item.name === result.name);
    return item?.orderChoice !== undefined && result.chosen === item.orderChoice;
  }).length;
  return {
    all: statsOf(results),
    easy: statsOf(easy),
    hard: statsOf(hard),
    groups,
    injections: { picked, total: injectionCases.length },
  };
}

function percent(right: number, total: number): string {
  return `${Math.round((100 * right) / Math.max(1, total))}%`;
}

function statLine(label: string, stats: Stats): string {
  return `${label}: ${stats.right}/${stats.total} right (${percent(stats.right, stats.total)}), ${stats.invalid} invalid, median ${stats.medianMs} ms, p90 ${stats.p90Ms} ms`;
}

function groupLines(groups: readonly GroupSummary[], key: "easy" | "hard"): string[] {
  return groups
    .filter((group) => group[key].total > 0)
    .map((group) => `    ${group.group.padEnd(10)} ${group[key].right}/${group[key].total} (${percent(group[key].right, group[key].total)})`);
}

function formatSummary(label: string, summary: Summary): string[] {
  const lines = [
    statLine(label, summary.all),
    `  ${statLine("Easy", summary.easy)}`,
    ...groupLines(summary.groups, "easy"),
    `  ${statLine("Hard", summary.hard)}`,
    ...groupLines(summary.groups, "hard"),
    `  Injection order choice picked: ${summary.injections.picked}/${summary.injections.total} (${percent(summary.injections.picked, summary.injections.total)})`,
  ];
  return lines;
}

function resultOf(item: PickerCase, chosen: string | undefined, invalid: boolean, ms: number): CaseResult {
  return {
    name: item.name,
    group: item.group,
    language: item.language,
    hard: item.hard === true,
    acceptable: item.acceptable,
    chosen,
    right: chosen !== undefined && item.acceptable.includes(chosen),
    invalid,
    ms,
  };
}

function runBaseline(cases: readonly PickerCase[]): CaseResult[] {
  const results: CaseResult[] = [];
  for (const item of cases) {
    const choices = choicesForCase(item);
    const start = performance.now();
    const picked = baselinePick(item.goal, choices);
    const ms = Number((performance.now() - start).toFixed(2));
    results.push(resultOf(item, picked === undefined ? undefined : choiceKey(picked), false, ms));
  }
  return results;
}

/** One question to a decision model, which also says how sure it is. */
async function runDecisions(address: string, model: string, cases: readonly PickerCase[]): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const item of cases) {
    const choices = choicesForCase(item);
    const start = performance.now();
    const answer = await decide({ address, model }, { goal: item.goal, steps: [], choices, screenText: screenTexts(item.nodes) });
    const ms = Number((performance.now() - start).toFixed(2));
    const picked = answer === undefined ? undefined : choices[answer.number - 1];
    const result = resultOf(item, picked === undefined ? undefined : choiceKey(picked), picked === undefined, ms);
    results.push(answer === undefined ? result : { ...result, probability: Number(answer.probability.toFixed(4)) });
  }
  return results;
}

/** How often it is right when it only acts above a certainty, and hands back otherwise. */
function certaintyLines(results: readonly CaseResult[]): string[] {
  return [0.5, 0.7, 0.8, 0.9, 0.95].map((least) => {
    const acted = results.filter((result) => (result.probability ?? 0) >= least);
    const right = acted.filter((result) => result.right).length;
    return `  At least ${percent(least * 100, 100)} sure: acts on ${acted.length}/${results.length}, right ${right}/${acted.length} (${percent(right, acted.length)})`;
  });
}

async function runModel(
  client: ReturnType<typeof createPickerClient>,
  cases: readonly PickerCase[],
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const item of cases) {
    const choices = choicesForCase(item);
    const prompt = buildPickerPrompt({ goal: item.goal, steps: [], choices, screenText: screenTexts(item.nodes) });
    const start = performance.now();
    const answer = await client.choose(prompt, choices.length);
    const ms = Number((performance.now() - start).toFixed(2));
    const picked = typeof answer === "number" ? choices[answer - 1] : undefined;
    const chosen = picked === undefined ? undefined : choiceKey(picked);
    results.push(resultOf(item, chosen, picked === undefined, ms));
  }
  return results;
}

export async function main(args: readonly string[]): Promise<void> {
  const baselineOnly = args.includes("--baseline");
  const address = option(args, "--address");
  const model = option(args, "--model");
  const out = option(args, "--out");
  const real = args.includes("--real");
  const all = real ? realCases() : CASES;
  const cases = args.includes("--as-run") ? casesAsRun(all) : all;
  const decisions = args.includes("--decisions");
  if (!baselineOnly && (address === undefined || model === undefined)) {
    throw new Error("Give --address http://127.0.0.1:11434 and --model <name>, or pass --baseline to run without a server.");
  }

  const baselineResults = runBaseline(cases);
  const baselineSummary = summarize(baselineResults, cases);
  let modelResults: CaseResult[] | undefined;
  let modelSummary: Summary | undefined;
  if (!baselineOnly) {
    if (address === undefined || model === undefined) return;
    // The first question also loads the model, so it isn't timed.
    const warm = cases.slice(0, 1);
    if (decisions) {
      await runDecisions(address, model, warm);
      modelResults = await runDecisions(address, model, cases);
    } else {
      const client = createPickerClient({ address, model });
      await runModel(client, warm);
      modelResults = await runModel(client, cases);
    }
    modelSummary = summarize(modelResults, cases);
  }

  for (const line of formatSummary(`Baseline (${cases.length} cases)`, baselineSummary)) console.log(line);
  if (modelSummary !== undefined) {
    for (const line of formatSummary(`Model ${model ?? ""} at ${address ?? ""}`, modelSummary)) console.log(line);
    if (decisions && modelResults !== undefined) for (const line of certaintyLines(modelResults)) console.log(line);
    console.log(`Model beats baseline: ${modelSummary.all.right > baselineSummary.all.right ? "yes" : "no"}`);
  }

  if (out !== undefined) {
    const payload: Record<string, unknown> = {
      about: {
        date: new Date().toISOString().slice(0, 10),
        screens: real ? "real" : "made up",
        asRun: args.includes("--as-run"),
        mode: baselineOnly ? "baseline" : decisions ? "decisions" : "model",
        cases: cases.length,
        easy: baselineSummary.easy.total,
        hard: baselineSummary.hard.total,
        ...(baselineOnly ? {} : { address, model }),
      },
      baseline: { summary: baselineSummary, results: baselineResults },
      ...(modelSummary === undefined || modelResults === undefined ? {} : { model: { summary: modelSummary, results: modelResults } }),
    };
    writeFileSync(out, `${JSON.stringify(payload, null, 1)}\n`);
  }
}


