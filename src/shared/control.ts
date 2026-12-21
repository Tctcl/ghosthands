import { z } from "zod";

/**
 * Control state shared by the main process and the window.
 *
 * IPC contract:
 * - `control:set` takes a ControlSetRequest and returns the fresh ControlState.
 * - `control:state` returns a ControlState and is also pushed as an event on change.
 *
 * TODO(control): merge this shape with the main-process control registry when it lands.
 * Keeping the request and state schemas here makes both sides validate the same contract.
 */

export const CONTROL_MODES = ["you", "shared", "agents"] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

export const CONTROL_MODE_LABELS: Readonly<Record<ControlMode, string>> = {
  you: "You only",
  shared: "Shared",
  agents: "Agents",
};

/** In Shared, user input holds agents on that device until the user stops for this long. */
export const HOLD_MS = 2_000;

/** adb serials: USB serials, host:port, emulator-NNNN and mDNS names. Matches main's serialSchema. */
export const controlSerialSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/, "not an adb serial");

export const controlHolderSchema = z
  .object({
    agentName: z.string().min(1).max(100),
    slot: z.number().int().min(1).max(4),
  })
  .strict();
export type ControlHolder = z.infer<typeof controlHolderSchema>;

export const controlModeSchema = z.enum(CONTROL_MODES);

export const deviceControlSchema = z
  .object({
    serial: controlSerialSchema,
    mode: controlModeSchema,
    activeAgent: controlHolderSchema.optional(),
    heldByUser: z.boolean(),
    heldUntil: z.number().finite().min(0),
  })
  .strict();
export type DeviceControl = z.infer<typeof deviceControlSchema>;

export const controlStateSchema = z
  .object({
    devices: z.array(deviceControlSchema).max(64),
  })
  .strict();
export type ControlState = z.infer<typeof controlStateSchema>;

export const controlSetRequestSchema = z
  .object({
    serial: controlSerialSchema,
    mode: controlModeSchema,
  })
  .strict();
export type ControlSetRequest = z.infer<typeof controlSetRequestSchema>;

export const EMPTY_CONTROL_STATE: ControlState = { devices: [] };

/** The stored control state for one device, or the Shared default when it has none yet. */
export function controlFor(state: ControlState, serial: string): DeviceControl {
  return (
    state.devices.find((device) => device.serial === serial) ?? {
      serial,
      mode: "shared",
      heldByUser: false,
      heldUntil: 0,
    }
  );
}

/** True while agents on this device are held by the user, taking expiry into account. */
export function isHeldByUser(device: DeviceControl, now: number): boolean {
  if (device.mode === "you") return true;
  return device.heldByUser && now < device.heldUntil;
}

/** The 2-second Shared hold still applies after its deadline once `now` reaches heldUntil. */
export function isTemporaryHoldActive(device: DeviceControl, now: number): boolean {
  return device.mode !== "you" && device.heldByUser && now < device.heldUntil;
}

function withoutActiveAgent(device: DeviceControl): DeviceControl {
  return {
    serial: device.serial,
    mode: device.mode,
    heldByUser: device.heldByUser,
    heldUntil: device.heldUntil,
  };
}

function updateDevice(
  state: ControlState,
  serial: string,
  update: (device: DeviceControl) => DeviceControl,
): ControlState {
  const existing = state.devices.find((device) => device.serial === serial);
  const next = update(
    existing ?? {
      serial,
      mode: "shared",
      heldByUser: false,
      heldUntil: 0,
    },
  );
  const devices =
    existing === undefined
      ? [...state.devices, next]
      : state.devices.map((device) => (device.serial === serial ? next : device));
  return { ...state, devices };
}

export type ControlAction =
  | { readonly type: "set-mode"; readonly serial: string; readonly mode: ControlMode; readonly at: number }
  | { readonly type: "user-input"; readonly serial: string; readonly at: number }
  | { readonly type: "user-idle"; readonly serial: string; readonly at: number }
  | { readonly type: "release-hold"; readonly serial: string; readonly at: number }
  | { readonly type: "agent-input"; readonly serial: string; readonly agent: ControlHolder; readonly at: number }
  | { readonly type: "replace"; readonly state: ControlState };

/**
 * Pure control reducer. User input in Shared or Agents holds agents on that device until
 * the user has stopped for HOLD_MS. You only holds agents until the user releases the device.
 */
export function controlReducer(state: ControlState, action: ControlAction): ControlState {
  switch (action.type) {
    case "replace":
      return action.state;
    case "set-mode":
      return updateDevice(state, action.serial, (device) => {
        switch (action.mode) {
          case "you":
            return { ...device, mode: "you", heldByUser: true, heldUntil: 0 };
          case "shared":
            return withoutActiveAgent({ ...device, mode: "shared", heldByUser: false, heldUntil: 0 });
          case "agents":
            return {
              ...device,
              mode: "agents",
              heldByUser: false,
              heldUntil: 0,
            };
        }
      });
    case "user-input":
      return updateDevice(state, action.serial, (device) => {
        if (device.mode === "you") return { ...device, heldByUser: true, heldUntil: 0 };
        return {
          ...device,
          heldByUser: true,
          heldUntil: action.at + HOLD_MS,
        };
      });
    case "user-idle":
      return updateDevice(state, action.serial, (device) => {
        if (device.mode === "you") return device;
        if (!device.heldByUser) return device;
        if (action.at < device.heldUntil) return device;
        return { ...device, heldByUser: false, heldUntil: 0 };
      });
    case "release-hold":
      return updateDevice(state, action.serial, (device) => {
        if (device.mode === "you") return device;
        return { ...device, heldByUser: false, heldUntil: 0 };
      });
    case "agent-input":
      return updateDevice(state, action.serial, (device) => {
        if (device.mode === "you" || isHeldByUser(device, action.at)) return device;
        return { ...device, activeAgent: action.agent };
      });
  }
}

/** True when an agent may act on the device right now. Global pause is checked separately. */
export function agentInputAllowed(state: ControlState, serial: string, now: number): boolean {
  const device = controlFor(state, serial);
  if (isHeldByUser(device, now)) return false;
  if (device.mode === "you") return false;
  return true;
}

/**
 * Merges a state snapshot from main into the window's local state. Modes come from main;
 * short holds live only in the window, so a device with the same mode keeps its hold.
 */
export function mergeControlState(local: ControlState, remote: ControlState): ControlState {
  const bySerial = new Map(local.devices.map((device) => [device.serial, device] as const));
  const remoteSerials = new Set(remote.devices.map((device) => device.serial));
  const devices = remote.devices.map((incoming) => {
    const current = bySerial.get(incoming.serial);
    if (current === undefined) return incoming;
    if (current.mode !== incoming.mode) return incoming;
    return {
      ...incoming,
      heldByUser: current.heldByUser,
      heldUntil: current.heldUntil,
    };
  });
  for (const device of local.devices) {
    if (!remoteSerials.has(device.serial) && device.heldByUser) devices.push(device);
  }
  return { devices };
}
