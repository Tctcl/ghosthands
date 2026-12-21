import { useCallback, useEffect, useRef, useState } from "react";
import {
  controlFor,
  controlReducer,
  EMPTY_CONTROL_STATE,
  HOLD_MS,
  isHeldByUser,
  mergeControlState,
  type ControlMode,
  type ControlState,
  type DeviceControl,
} from "../../shared/control.js";

export interface ControlView {
  readonly state: ControlState;
  readonly setMode: (serial: string, mode: ControlMode) => void;
  /** Call whenever the user touches, types or presses a key on a device. */
  readonly noteUserInput: (serial: string) => void;
  /** Ends the 2-second Shared hold on a device right away. */
  readonly releaseHold: (serial: string) => void;
  readonly deviceFor: (serial: string) => DeviceControl;
  readonly isHeld: (serial: string) => boolean;
}

/**
 * Per-device control modes. Modes sync with main over `control:set` / `control:state`;
 * the 2-second Shared hold lives in the window and expires with a timer.
 */
export function useControl(): ControlView {
  const [state, setState] = useState<ControlState>(EMPTY_CONTROL_STATE);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands
      .controlState()
      .then((remote) => {
        if (cancelled) return;
        const parsed = remote;
        setState((current) => mergeControlState(current, parsed));
      })
      .catch(() => {
        // Main may not have the control registry yet; the window still works locally.
      });
    const unsubscribe = window.ghosthands.onControlState((remote) => {
      setState((current) => mergeControlState(current, remote));
    });
    const activeTimers = timers.current;
    return () => {
      cancelled = true;
      unsubscribe();
      for (const timer of activeTimers.values()) clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  const setMode = useCallback((serial: string, mode: ControlMode) => {
    const existing = timers.current.get(serial);
    if (existing !== undefined) {
      clearTimeout(existing);
      timers.current.delete(serial);
    }
    setState((current) => controlReducer(current, { type: "set-mode", serial, mode, at: Date.now() }));
    void window.ghosthands.setControl({ serial, mode }).catch(() => {
      // Keep the local mode if the hub is unavailable; it retries next time it is set.
    });
  }, []);

  const noteUserInput = useCallback((serial: string) => {
    const at = Date.now();
    setState((current) => controlReducer(current, { type: "user-input", serial, at }));
    const existing = timers.current.get(serial);
    if (existing !== undefined) clearTimeout(existing);
    const timer = setTimeout(() => {
      timers.current.delete(serial);
      setState((current) => controlReducer(current, { type: "user-idle", serial, at: Date.now() }));
    }, HOLD_MS);
    timers.current.set(serial, timer);
  }, []);

  const releaseHold = useCallback((serial: string) => {
    const existing = timers.current.get(serial);
    if (existing !== undefined) {
      clearTimeout(existing);
      timers.current.delete(serial);
    }
    setState((current) => controlReducer(current, { type: "release-hold", serial, at: Date.now() }));
  }, []);

  const deviceFor = useCallback((serial: string) => controlFor(state, serial), [state]);

  const isHeld = useCallback(
    (serial: string) => {
      const device = controlFor(state, serial);
      return isHeldByUser(device, Date.now());
    },
    [state],
  );

  return { state, setMode, noteUserInput, releaseHold, deviceFor, isHeld };
}
