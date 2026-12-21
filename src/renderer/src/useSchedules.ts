import { useCallback, useEffect, useState } from "react";
import type {
  Schedule,
  ScheduleInput,
  ScheduleUpdateInput,
} from "../../shared/schedules.js";

export interface SchedulesView {
  readonly schedules: readonly Schedule[];
  readonly error: string | undefined;
  readonly refresh: () => void;
  readonly create: (input: ScheduleInput) => Promise<boolean>;
  readonly setEnabled: (input: ScheduleUpdateInput) => Promise<boolean>;
  readonly remove: (id: string) => Promise<boolean>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Saved schedules as the window sees them, with create, enable/disable and delete. */
export function useSchedules(): SchedulesView {
  const [schedules, setSchedules] = useState<readonly Schedule[]>([]);
  const [error, setError] = useState<string>();

  const reload = useCallback(async (): Promise<void> => {
    try {
      setSchedules(await window.ghosthands.listSchedules());
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);

  const refresh = useCallback(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.listSchedules().then(
      (next) => {
        if (!cancelled) setSchedules(next);
      },
      (cause: unknown) => {
        if (!cancelled) setError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const create = async (input: ScheduleInput): Promise<boolean> => {
    const result = await window.ghosthands.createSchedule(input);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  const setEnabled = async (input: ScheduleUpdateInput): Promise<boolean> => {
    const result = await window.ghosthands.updateSchedule(input);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  const remove = async (id: string): Promise<boolean> => {
    const result = await window.ghosthands.deleteSchedule(id);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(undefined);
    await reload();
    return true;
  };

  return { schedules, error, refresh, create, setEnabled, remove };
}
