import type { BulkMacroResult, BulkMacroTarget, MacroRunResult } from "../../shared/macros.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs one macro on several screens at once. Every target starts before any await,
 * so actions in different rooms or on different phones run in parallel; each target's
 * permission check, lock, cursor and failure stays its own. Results keep the input order.
 */
export async function runMacroBulk<T extends BulkMacroTarget>(
  targets: readonly T[],
  runOne: (target: T) => Promise<MacroRunResult>,
): Promise<readonly BulkMacroResult[]> {
  return Promise.all(
    targets.map(async (target): Promise<BulkMacroResult> => {
      const display = target.display ?? MAIN_DISPLAY;
      try {
        const result = await runOne(target);
        return {
          serial: target.serial,
          display,
          ok: result.completed,
          result,
        };
      } catch (error) {
        return {
          serial: target.serial,
          display,
          ok: false,
          error: errorMessage(error),
        };
      }
    }),
  );
}
