import { screenKey } from "../../shared/screen.js";

/** Runs a callback after the current task, returning a cancel function. */
export type ScreenStopScheduler = (callback: () => void) => () => void;

function scheduleTask(callback: () => void): () => void {
  const timer = setTimeout(callback, 0);
  return () => {
    clearTimeout(timer);
  };
}

/**
 * Keeps screen sessions alive through React StrictMode's mount-cleanup-mount cycle.
 * A released screen is stopped after the current task, unless a ScreenView acquires it first.
 */
export class ScreenLifecycle {
  private readonly pending = new Map<string, () => void>();

  constructor(private readonly schedule: ScreenStopScheduler = scheduleTask) {}

  /** Marks a screen as mounted and cancels a pending stop for it. */
  acquire(serial: string, display: string): void {
    const key = screenKey(serial, display);
    const cancel = this.pending.get(key);
    if (cancel === undefined) return;
    cancel();
    this.pending.delete(key);
  }

  /** Schedules a stop for a screen that unmounted, unless another view acquires it in the same task. */
  release(serial: string, display: string, stop: (serial: string, display: string) => void): void {
    const key = screenKey(serial, display);
    const previous = this.pending.get(key);
    if (previous !== undefined) {
      previous();
      this.pending.delete(key);
    }
    let settled = false;
    const cancelTask = this.schedule(() => {
      if (settled) return;
      settled = true;
      this.pending.delete(key);
      stop(serial, display);
    });
    this.pending.set(key, () => {
      settled = true;
      cancelTask();
    });
  }
}

export const screenLifecycle = new ScreenLifecycle();
