import type { GameMove } from "../../shared/game-play.js";
import type { Size } from "../../shared/geometry.js";
import {
  formatMacroTarget,
  renderMacroText,
  type Macro,
  type MacroKey,
  type MacroKeyModifiers,
  type MacroParams,
  type MacroRunResult,
  type MacroStep,
  type MacroTarget,
  type NormalizedPoint,
} from "../../shared/macros.js";
import type { UiNode } from "../ui-tree.js";
import { findTarget, targetCenter } from "./match.js";

/** The parsed UI tree a step target is matched against. */
export interface MacroUiSnapshot {
  readonly nodes: readonly UiNode[];
  readonly device: Size;
}

/**
 * The hub operations a running macro uses. The hub supplies one tied to the runner's
 * session, device, permission and lock; tests supply a fake.
 */
export interface MacroHost {
  /** Reads the current screen's elements for target matching. */
  readUi(): Promise<MacroUiSnapshot | undefined>;
  tap(point: NormalizedPoint): Promise<void>;
  swipe(from: NormalizedPoint, to: NormalizedPoint, durationMs: number): Promise<void>;
  typeText(text: string): Promise<void>;
  pressKey(key: MacroKey, modifiers?: MacroKeyModifiers): Promise<void>;
  /** Checks that the expected visible text is on screen; the hub reads the UI tree. */
  checkCheckpoint?(text: string): Promise<void>;
  /** Speaks a voice command on the PC, for a phone with a dead screen. */
  speak?(text: string): Promise<void>;
  launchApp(packageName: string): Promise<void>;
  /** Uses the game controls saved for an app. */
  playGame?(packageName: string, moves: readonly GameMove[]): Promise<void>;
  sleep(ms: number): Promise<void>;
  /** Throws when the user has paused agents. Checked before every step and retry. */
  assertRunning(): void;
}

const DEFAULT_WAIT_FOR_ELEMENT_TIMEOUT_MS = 5000;
const DEFAULT_ASSERT_TIMEOUT_MS = 2000;
const WAIT_POLL_MS = 200;
const RETRY_DELAY_MS = 200;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface PollOutcome {
  readonly matched: boolean;
  readonly lastReason: string | undefined;
  readonly lastReadError: string | undefined;
}

/**
 * Runs a macro's steps in order, matching targets against a fresh UI tree. A selector that
 * doesn't match fails the step unless the step explicitly allows its stored position as fallback.
 * Each step can set retries and a timeout.
 */
export class MacroRunner {
  constructor(
    private readonly host: MacroHost,
    private readonly now: () => number = Date.now,
  ) {}

  async run(macro: Macro, params: MacroParams = {}): Promise<MacroRunResult> {
    const totalSteps = macro.steps.length;
    let stepsRun = 0;
    for (const [index, step] of macro.steps.entries()) {
      // A pause stops the macro between steps instead of being reported as a failed step.
      this.host.assertRunning();
      try {
        await this.runWithRetries(step, params);
      } catch (error) {
        return {
          macroId: macro.id,
          macroName: macro.name,
          completed: false,
          stepsRun,
          totalSteps,
          failedStep: {
            index: index + 1,
            kind: step.kind,
            error: errorMessage(error),
          },
        };
      }
      stepsRun = index + 1;
    }
    return {
      macroId: macro.id,
      macroName: macro.name,
      completed: true,
      stepsRun,
      totalSteps,
    };
  }

  private async runWithRetries(step: MacroStep, params: MacroParams): Promise<void> {
    const retries = step.retries ?? 0;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        this.host.assertRunning();
        await this.host.sleep(RETRY_DELAY_MS);
      }
      try {
        await this.withTimeout(this.runStep(step, params), step.timeoutMs, step);
        return;
      } catch (error) {
        // Pause wins over a step failure: let it stop the whole run.
        this.host.assertRunning();
        lastError = error;
      }
    }
    throw lastError;
  }

  private async withTimeout(work: Promise<void>, timeoutMs: number | undefined, step: MacroStep): Promise<void> {
    if (timeoutMs === undefined) return work;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Step ${step.kind} timed out after ${timeoutMs} ms. Raise timeoutMs or check the phone's screen.`));
      }, timeoutMs);
    });
    try {
      await Promise.race([work, timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async runStep(step: MacroStep, params: MacroParams): Promise<void> {
    switch (step.kind) {
      case "tap": {
        if (step.position === undefined) throw new Error("This tap has no position.");
        const point = await this.resolvePoint(step.target, step.position, step.allowPositionFallback === true);
        await this.host.tap(point);
        return;
      }
      case "swipe": {
        const from = await this.resolvePoint(step.target, step.from, step.allowPositionFallback === true);
        await this.host.swipe(from, step.to, step.durationMs);
        return;
      }
      case "type":
        await this.host.typeText(renderMacroText(step.text, params));
        return;
      case "key":
        await this.host.pressKey(step.key, step.modifiers);
        return;
      case "wait":
        await this.host.sleep(step.ms);
        return;
      case "launch_app":
        await this.host.launchApp(step.package);
        return;
      case "game": {
        if (this.host.playGame === undefined) {
          throw new Error("This build cannot use game controls.");
        }
        await this.host.playGame(step.package, step.moves);
        return;
      }
      case "checkpoint": {
        if (this.host.checkCheckpoint === undefined) {
          throw new Error("This build cannot check a screen checkpoint. Check the phone's screen yourself and continue.");
        }
        await this.host.checkCheckpoint(step.text);
        return;
      }
      case "voice": {
        if (this.host.speak === undefined) {
          throw new Error("PC speech is not available. Read the voice step out loud yourself, or export the instructions.");
        }
        await this.host.speak(step.text);
        return;
      }
      case "wait_for_element": {
        const timeoutMs = step.timeoutMs ?? DEFAULT_WAIT_FOR_ELEMENT_TIMEOUT_MS;
        const outcome = await this.pollUntil(timeoutMs, (snapshot) =>
          findTarget(step.target, snapshot.nodes, snapshot.device) === undefined
            ? `element ${formatMacroTarget(step.target)} is not on screen`
            : undefined,
        );
        if (outcome.matched) return;
        const readNote = outcome.lastReadError === undefined ? "" : ` Last read error: ${outcome.lastReadError}`;
        throw new Error(
          `No element matching ${formatMacroTarget(step.target)} appeared within ${timeoutMs} ms.${readNote}`,
        );
      }
      case "assert": {
        const timeoutMs = step.timeoutMs ?? DEFAULT_ASSERT_TIMEOUT_MS;
        const outcome = await this.pollUntil(timeoutMs, (snapshot) => this.assertFailure(step, snapshot));
        if (outcome.matched) return;
        const readNote = outcome.lastReadError === undefined ? "" : ` Last read error: ${outcome.lastReadError}`;
        const detail = outcome.lastReason ?? "the screen's elements could not be read";
        throw new Error(`Assertion failed: ${detail}.${readNote}`);
      }
    }
  }

  /** Returns undefined when the assertion holds, or what failed to hold. */
  private assertFailure(
    step: Extract<MacroStep, { kind: "assert" }>,
    snapshot: MacroUiSnapshot,
  ): string | undefined {
    if (step.target !== undefined && findTarget(step.target, snapshot.nodes, snapshot.device) === undefined) {
      return `element ${formatMacroTarget(step.target)} is not present`;
    }
    if (step.text !== undefined) {
      const wanted = step.text.toLocaleLowerCase();
      const found = snapshot.nodes.some(
        (node) =>
          node.text.toLocaleLowerCase().includes(wanted) || node.description.toLocaleLowerCase().includes(wanted),
      );
      if (!found) return `text ${JSON.stringify(step.text)} is not visible`;
    }
    return undefined;
  }

  /**
   * Polls the UI tree until check returns undefined (success) or the timeout ends.
   * When it times out, lastReason is the most recent check failure, or undefined if no
   * readable snapshot was ever available.
   */
  private async pollUntil(
    timeoutMs: number,
    check: (snapshot: MacroUiSnapshot) => string | undefined,
  ): Promise<PollOutcome> {
    const deadline = this.now() + timeoutMs;
    const maxPolls = Math.max(1, Math.ceil(timeoutMs / WAIT_POLL_MS) + 1);
    let lastReason: string | undefined;
    let lastReadError: string | undefined;
    let everChecked = false;
    for (let poll = 0; poll < maxPolls; poll += 1) {
      this.host.assertRunning();
      try {
        const snapshot = await this.host.readUi();
        if (snapshot === undefined) {
          lastReadError = "the screen's elements could not be read";
        } else {
          lastReadError = undefined;
          everChecked = true;
          const reason = check(snapshot);
          if (reason === undefined) {
            return { matched: true, lastReason: undefined, lastReadError: undefined };
          }
          lastReason = reason;
        }
      } catch (error) {
        lastReadError = errorMessage(error);
      }
      const remaining = deadline - this.now();
      if (remaining <= 0) break;
      await this.host.sleep(Math.min(WAIT_POLL_MS, remaining));
    }
    return { matched: false, lastReason: everChecked ? lastReason : undefined, lastReadError };
  }

  /** Uses the matched element's centre. Without an explicit fallback, a missing selector fails hard. */
  private async resolvePoint(
    target: MacroTarget | undefined,
    fallback: NormalizedPoint,
    allowFallback: boolean,
  ): Promise<NormalizedPoint> {
    if (target === undefined) return fallback;
    let snapshot: MacroUiSnapshot | undefined;
    let readError: string | undefined;
    try {
      snapshot = await this.host.readUi();
    } catch (error) {
      readError = errorMessage(error);
    }
    if (snapshot !== undefined) {
      const center = targetCenter(target, snapshot.nodes, snapshot.device);
      if (center !== undefined) return center;
    }
    if (allowFallback) return fallback;
    const reason =
      readError !== undefined
        ? ` Could not read the screen: ${readError}`
        : snapshot === undefined
          ? " The screen's elements could not be read."
          : "";
    throw new Error(
      `Element not found: ${formatMacroTarget(target)}.${reason} Turn on allowPositionFallback on this step to use the stored position instead.`,
    );
  }
}
