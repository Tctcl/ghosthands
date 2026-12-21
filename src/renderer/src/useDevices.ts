import { useEffect, useState } from "react";
import type { DeviceListResult } from "../../shared/api.js";

const POLL_MS = 2000;

/** Polls the main process for adb devices. Phase 1 polls; later phases switch to `adb track-devices`. */
export function useDevices(): DeviceListResult | undefined {
  const [result, setResult] = useState<DeviceListResult>();
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const next = await window.ghosthands.listDevices();
      if (!cancelled) {
        setResult(next);
        timer = setTimeout(() => void poll(), POLL_MS);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
  return result;
}
