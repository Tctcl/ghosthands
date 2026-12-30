import { useCallback, useEffect, useState } from "react";
import type { CreateMacroInput, UpdateMacroInput } from "../../shared/api.js";
import type {
  BulkMacroTarget,
  Macro,
  MacroBulkOutcome,
  MacroDeviceSlot,
  MacroRunOutcome,
  MacroStep,
} from "../../shared/macros.js";

export interface MacroRunMessage {
  readonly ok: boolean;
  readonly message: string;
}

export interface MacrosView {
  readonly macros: readonly Macro[];
  readonly error: string | undefined;
  readonly refresh: () => void;
  /** Saves a new macro. `about` and `devices` are optional so old callers keep working. */
  readonly saveNew: (
    name: string,
    steps: readonly MacroStep[],
    about?: string | undefined,
    devices?: readonly MacroDeviceSlot[] | undefined,
  ) => Promise<boolean>;
  readonly update: (input: UpdateMacroInput) => Promise<boolean>;
  readonly remove: (id: string) => Promise<boolean>;
  readonly run: (serial: string, id: string, display?: string) => Promise<MacroRunMessage>;
  readonly runMany: (targets: readonly BulkMacroTarget[], id: string) => Promise<MacroBulkOutcome>;
  readonly importNew: () => Promise<MacroRunMessage>;
  readonly exportOne: (id: string) => Promise<MacroRunMessage>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function runOutcome(outcome: MacroRunOutcome): MacroRunMessage {
  if (!outcome.ok) return { ok: false, message: outcome.error };
  const result = outcome.result;
  if (result.completed) {
    return {
      ok: true,
      message: `Ran ${result.macroName}: ${result.stepsRun} of ${result.totalSteps} steps.`,
    };
  }
  const failed = result.failedStep;
  const stepText = failed === undefined ? "an unknown step" : `step ${failed.index} (${failed.kind})`;
  const reason = failed === undefined ? "" : `: ${failed.error}`;
  return {
    ok: false,
    message: `${result.macroName} stopped at ${stepText}${reason} (${result.stepsRun} of ${result.totalSteps} steps ran).`,
  };
}

async function runMacroRequest(serial: string, id: string, display?: string): Promise<MacroRunMessage> {
  return runOutcome(await window.ghosthands.runMacro(serial, id, display));
}

async function runManyRequest(targets: readonly BulkMacroTarget[], id: string): Promise<MacroBulkOutcome> {
  return window.ghosthands.runMacroMany(targets, id);
}

/** The saved macros as the window sees them, with the operations the Macros panel needs. */
export function useMacros(): MacrosView {
  const [macros, setMacros] = useState<readonly Macro[]>([]);
  const [error, setError] = useState<string>();

  const reload = useCallback(async (): Promise<void> => {
    try {
      const next = await window.ghosthands.listMacros();
      setMacros(next);
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);

  const refresh = useCallback(() => {
    void reload();
  }, [reload]);

  // An agent can save one at any time.
  useEffect(() => window.ghosthands.onMacrosChanged(() => void reload()), [reload]);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.listMacros().then(
      (next) => {
        if (!cancelled) setMacros(next);
      },
      (cause: unknown) => {
        if (!cancelled) setError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const saveNew = async (
    name: string,
    steps: readonly MacroStep[],
    about?: string | undefined,
    devices?: readonly MacroDeviceSlot[] | undefined,
  ): Promise<boolean> => {
    const input: CreateMacroInput = {
      name,
      steps,
      ...(about === undefined || about.trim() === "" ? {} : { about: about.trim() }),
      ...(devices === undefined ? {} : { devices }),
    };
    const result = await window.ghosthands.createMacro(input);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  const update = async (input: UpdateMacroInput): Promise<boolean> => {
    const result = await window.ghosthands.updateMacro(input);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  const remove = async (id: string): Promise<boolean> => {
    const result = await window.ghosthands.deleteMacro(id);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  const run = runMacroRequest;
  const runMany = runManyRequest;

  const importNew = async (): Promise<MacroRunMessage> => {
    const result = await window.ghosthands.importMacro();
    if (!result.ok) return { ok: false, message: result.error };
    setError(undefined);
    await reload();
    return { ok: true, message: `Imported ${result.macro.name}.` };
  };

  const exportOne = async (id: string): Promise<MacroRunMessage> => {
    const result = await window.ghosthands.exportMacro(id);
    if (!result.ok) {
      if (result.cancelled === true) return { ok: true, message: "" };
      return { ok: false, message: result.error };
    }
    return { ok: true, message: `Exported to ${result.path}.` };
  };

  return { macros, error, refresh, saveNew, update, remove, run, runMany, importNew, exportOne };
}
