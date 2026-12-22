import { useCallback, useEffect, useState } from "react";

export interface DevicePinsView {
  readonly serials: readonly string[];
  readonly error: string | undefined;
  readonly refresh: () => void;
}

/** Which devices have a saved PIN. PIN values are never sent to the window. */
export function useDevicePins(): DevicePinsView {
  const [serials, setSerials] = useState<readonly string[]>([]);
  const [error, setError] = useState<string>();

  const load = useCallback(async (): Promise<void> => {
    try {
      setSerials(await window.ghosthands.savedDevicePins());
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.savedDevicePins().then(
      (next) => {
        if (!cancelled) setSerials(next);
      },
      (cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(() => {
    void load();
  }, [load]);

  return { serials, error, refresh };
}
