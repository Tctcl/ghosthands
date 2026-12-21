import { useCallback, useEffect, useState } from "react";
import type { DeviceHealth } from "../../shared/health.js";

const HEALTH_POLL_MS = 5_000;

export interface HealthView {
  readonly health: readonly DeviceHealth[];
  readonly refresh: () => void;
}

/** Polls per-device health for Grid warnings and the connection check panel. */
export function useHealth(): HealthView {
  const [health, setHealth] = useState<readonly DeviceHealth[]>([]);

  const refresh = useCallback(() => {
    void window.ghosthands
      .checkHealth()
      .then((next) => setHealth(next))
      .catch(() => {
        // Keep the last known health when adb or the hub is unavailable.
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      try {
        const next = await window.ghosthands.checkHealth();
        if (!cancelled) setHealth(next);
      } catch {
        // Keep the last known health when adb or the hub is unavailable.
      }
      if (!cancelled) timer = setTimeout(() => void poll(), HEALTH_POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return { health, refresh };
}
