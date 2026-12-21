import type { Size } from "../../shared/geometry.js";
import {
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
import { targetCenter } from "./match.js";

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
  /** Reads the current screen's elements for target matching. Undefined falls back to position. */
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
  sleep(ms: number): Promise<void>;
  /** Throws when the user has paused agents. Checked before every step. */
  assertRunning(): void;
}

/** Runs a macro's steps in order, matching targets against a fresh UI tree and falling back to positions. */
export class MacroRunner {
  constructor(private readonly host: MacroHost) {}

  async run(macro: Macro, params: MacroParams = {}): Promise<MacroRunResult> {
    const totalSteps = macro.steps.length;
    let stepsRun = 0;
    for (const [index, step] of macro.steps.entries()) {
      // A pause stops the macro between steps instead of being reported as a failed step.
      this.host.assertRunning();
      try {
        await this.runStep(step, params);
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
            error: error instanceof Error ? error.message : String(error),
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

  private async runStep(step: MacroStep, params: MacroParams): Promise<void> {
    switch (step.kind) {
      case "tap": {
        const point = await this.resolvePoint(step.target, step.position);
        await this.host.tap(point);
        return;
      }
      case "swipe": {
        const from = await this.resolvePoint(step.target, step.from);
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
    }
  }

  /** Uses the matched element's centre when the target is present and found, else the stored position. */
  private async resolvePoint(
    target: MacroTarget | undefined,
    fallback: NormalizedPoint,
  ): Promise<NormalizedPoint> {
    if (target === undefined) return fallback;
    try {
      const snapshot = await this.host.readUi();
      if (snapshot === undefined) return fallback;
      return targetCenter(target, snapshot.nodes, snapshot.device) ?? fallback;
    } catch {
      return fallback;
    }
  }
}
