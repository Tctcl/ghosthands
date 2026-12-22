import { useEffect, useMemo, useState } from "react";
import { isReady, type Device } from "../../../shared/devices.js";
import type { Room } from "../../../shared/rooms.js";
import type { ScreenInfo } from "../../../shared/screen.js";
import { useDevices } from "../useDevices";
import { deriveScreens, type ScreenRef, type SwitchDeviceInfo } from "./screens";

export interface CanvasScreensOptions {
  readonly rooms?: readonly Room[];
  readonly switches?: readonly SwitchDeviceInfo[];
  /** How often to refresh physical and virtual displays for each ready device. */
  readonly pollMs?: number;
}

export interface CanvasScreensView {
  readonly screens: readonly ScreenRef[];
  readonly screensBySerial: Readonly<Record<string, readonly ScreenInfo[]>>;
}

const DEFAULT_POLL_MS = 8_000;
const NO_DEVICES: readonly Device[] = [];

/**
 * Screens the sidebar can add to the canvas. Android screens come from the device list,
 * the main process's display list and open rooms; Switch consoles are passed in by the
 * sidebar because the hub has no Switch device-list hook yet.
 */
export function useCanvasScreens(options: CanvasScreensOptions = {}): CanvasScreensView {
  const result = useDevices();
  const devices = useMemo(() => (result?.ok === true ? result.devices : NO_DEVICES), [result]);
  const [screensBySerial, setScreensBySerial] = useState<Readonly<Record<string, readonly ScreenInfo[]>>>({});
  const readySerials = useMemo(
    () => devices.filter(isReady).map((device) => device.serial),
    [devices],
  );
  const serialKey = readySerials.join("\u0000");
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const rooms = options.rooms;
  const switches = options.switches;

  useEffect(() => {
    const serials = serialKey === "" ? [] : serialKey.split("\u0000");
    if (serials.length === 0) return;
    let cancelled = false;
    const load = async (): Promise<void> => {
      for (const serial of serials) {
        if (cancelled) return;
        try {
          const displays = await window.ghosthands.listDisplays(serial);
          if (cancelled || !displays.ok) continue;
          const screens = displays.screens;
          setScreensBySerial((previous) => ({ ...previous, [serial]: screens }));
        } catch {
          // Keep the last known screens when the device is busy or unplugged.
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [serialKey, pollMs]);

  const screens = useMemo(
    () =>
      deriveScreens({
        devices,
        screens: screensBySerial,
        ...(rooms === undefined ? {} : { rooms }),
        ...(switches === undefined ? {} : { switches }),
      }),
    [devices, screensBySerial, rooms, switches],
  );

  return { screens, screensBySerial };
}
