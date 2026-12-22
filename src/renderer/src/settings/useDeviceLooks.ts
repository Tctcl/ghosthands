import { useCallback, useEffect, useMemo, useState } from "react";
import type { DeviceLook, DeviceLookEntry, LooksResult } from "../../../shared/looks.js";

export interface DeviceLooksView {
  /** Remembered devices, connected first and newest last seen next. */
  readonly entries: readonly DeviceLookEntry[];
  /** Looks keyed by device serial, so the sidebar and panels can look one up. */
  readonly looks: Readonly<Record<string, DeviceLook>>;
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly refresh: () => Promise<void>;
  readonly setLook: (look: DeviceLook) => Promise<boolean>;
  readonly forget: (hardwareId: string) => Promise<boolean>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Loads remembered device looks from main and keeps them in sync after edits. */
export function useDeviceLooks(): DeviceLooksView {
  const [entries, setEntries] = useState<readonly DeviceLookEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const apply = useCallback((result: LooksResult): void => {
    if (result.ok) {
      setEntries(result.devices);
      setError(undefined);
    } else {
      setError(result.error);
    }
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      apply(await window.ghosthands.looks.list());
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.looks.list().then(
      (result) => {
        if (cancelled) return;
        apply(result);
        setLoading(false);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setError(errorText(cause));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const setLook = useCallback(
    async (look: DeviceLook): Promise<boolean> => {
      try {
        const result = await window.ghosthands.looks.set(look);
        if (!result.ok) {
          setError(result.error);
          return false;
        }
        setEntries(result.devices);
        setError(undefined);
        return true;
      } catch (cause) {
        setError(errorText(cause));
        return false;
      }
    },
    [],
  );

  const forget = useCallback(async (hardwareId: string): Promise<boolean> => {
    try {
      const result = await window.ghosthands.looks.forget(hardwareId);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      setEntries(result.devices);
      setError(undefined);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  }, []);

  const looks = useMemo(() => {
    const map: Record<string, DeviceLook> = {};
    for (const entry of entries) {
      const look: DeviceLook = {
        hardwareId: entry.hardwareId,
        nickname: entry.nickname,
        icon: entry.icon,
        color: entry.color,
      };
      for (const serial of entry.serials) map[serial] = look;
    }
    return map;
  }, [entries]);

  return { entries, looks, loading, error, refresh, setLook, forget };
}
