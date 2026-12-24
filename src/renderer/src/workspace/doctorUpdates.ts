import type { DoctorCheck, DoctorTarget } from "../../../shared/devices.js";

/** Shares fresh check results between a device's page and its warning chip, so a fix shows in both at once. */

type Listener = (target: DoctorTarget, checks: readonly DoctorCheck[]) => void;

const listeners = new Set<Listener>();

export function publishDoctorChecks(target: DoctorTarget, checks: readonly DoctorCheck[]): void {
  for (const listener of listeners) listener(target, checks);
}

export function onDoctorChecks(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
