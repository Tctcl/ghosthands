import {
  controlFor,
  controlReducer,
  EMPTY_CONTROL_STATE,
  HOLD_MS,
  isHeldByUser,
  isTemporaryHoldActive,
  type ControlAction,
  type ControlMode,
  type ControlSetRequest,
  type ControlState,
  type DeviceControl,
} from "../shared/control.js";

/** How long a user input holds agents on a device after the last input. */
export const USER_INPUT_HOLD_MS = HOLD_MS;

/**
 * The main process's per-device control state. Uses the shared reducer so the
 * hub, the window and the control tests agree on modes and the two-second hold.
 */
export class ControlManager {
  private state: ControlState = EMPTY_CONTROL_STATE;

  constructor(
    private readonly onChange: (state: ControlState) => void = () => undefined,
    private readonly now: () => number = Date.now,
  ) {}

  snapshot(): ControlState {
    return this.state;
  }

  /** Changes a device's mode and notifies listeners. */
  setMode(request: ControlSetRequest): ControlState {
    return this.apply({ type: "set-mode", serial: request.serial, mode: request.mode, at: this.now() });
  }

  /** Changes a device's mode from the hub or the window. */
  setModeFor(serial: string, mode: ControlMode): ControlState {
    return this.apply({ type: "set-mode", serial, mode, at: this.now() });
  }

  /** Records that the user touched, typed on or otherwise used the device. */
  noteUserInput(serial: string): ControlState {
    return this.apply({ type: "user-input", serial, at: this.now() });
  }

  /** Ends a temporary Shared hold for a device. */
  releaseHold(serial: string): ControlState {
    return this.apply({ type: "release-hold", serial, at: this.now() });
  }

  device(serial: string): DeviceControl {
    const device = controlFor(this.state, serial);
    if (device.mode !== "you" && device.heldByUser && this.now() >= device.heldUntil) {
      return { ...device, heldByUser: false, heldUntil: 0 };
    }
    return device;
  }

  /** True while agents must wait: user-only mode, or within two seconds of the user's last input. */
  holding(serial: string): boolean {
    return isHeldByUser(this.device(serial), this.now());
  }

  /** Why agents are held, for clear error messages. */
  heldReason(serial: string): "user-only" | "user-input" | undefined {
    const device = this.device(serial);
    if (device.mode === "you") return "user-only";
    if (isTemporaryHoldActive(device, this.now())) return "user-input";
    return undefined;
  }

  private apply(action: ControlAction): ControlState {
    this.state = controlReducer(this.state, action);
    this.onChange(this.state);
    return this.state;
  }
}
