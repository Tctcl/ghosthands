import type { ProChange } from "../../../shared/pro-camera.js";

/** At most ten changes a second while a slider is dragged. */
export const CHANGE_INTERVAL_MS = 100;

export function mergeChanges(base: ProChange | undefined, next: ProChange): ProChange {
  if (base === undefined) return { ...next };
  return { ...base, ...next };
}

export interface ChangeQueueOptions {
  readonly intervalMs?: number;
  readonly now?: () => number;
  readonly schedule?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly cancel?: (timer: ReturnType<typeof setTimeout>) => void;
}

export interface ChangeQueue {
  /** Queues a partial change. Changes in the same interval are merged, the newest value wins. */
  push(change: ProChange): void;
  /** Sends what is waiting now and resolves when the phone has answered everything. */
  flush(): Promise<void>;
  dispose(): void;
  pending(): ProChange | undefined;
}

/**
 * Sends camera changes at a calm rate while dragging and always sends the last value.
 * Only one change is in flight, so answers arrive in the order the changes were made.
 */
export function createChangeQueue(
  send: (change: ProChange) => Promise<void>,
  options: ChangeQueueOptions = {},
): ChangeQueue {
  const intervalMs = options.intervalMs ?? CHANGE_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const schedule = options.schedule ?? ((callback, ms) => setTimeout(callback, ms));
  const cancel = options.cancel ?? ((timer) => clearTimeout(timer));

  let pending: ProChange | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let forced = false;
  let disposed = false;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let waiters: (() => void)[] = [];

  const settleWaiters = (): void => {
    const callbacks = waiters;
    waiters = [];
    for (const callback of callbacks) callback();
  };

  const sendNow = (): void => {
    if (disposed || inFlight || pending === undefined) return;
    const change = pending;
    pending = undefined;
    inFlight = true;
    lastSentAt = now();
    let result: Promise<void>;
    try {
      result = send(change);
    } catch {
      result = Promise.resolve();
    }
    void result
      .catch(() => undefined)
      .finally(() => {
        inFlight = false;
        if (disposed) {
          settleWaiters();
          return;
        }
        if (pending === undefined) {
          forced = false;
          settleWaiters();
          return;
        }
        scheduleNext();
      });
  };

  const scheduleNext = (): void => {
    if (disposed || inFlight || pending === undefined || timer !== undefined) return;
    const wait = forced ? 0 : Math.max(0, intervalMs - (now() - lastSentAt));
    if (wait <= 0) {
      sendNow();
      return;
    }
    timer = schedule(() => {
      timer = undefined;
      scheduleNext();
    }, wait);
  };

  const push = (change: ProChange): void => {
    if (disposed) return;
    pending = mergeChanges(pending, change);
    scheduleNext();
  };

  const flush = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (pending === undefined && !inFlight) return Promise.resolve();
    forced = true;
    if (timer !== undefined) {
      cancel(timer);
      timer = undefined;
    }
    if (!inFlight) sendNow();
    if (pending === undefined && !inFlight) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  };

  const dispose = (): void => {
    disposed = true;
    pending = undefined;
    if (timer !== undefined) {
      cancel(timer);
      timer = undefined;
    }
    settleWaiters();
  };

  return {
    push,
    flush,
    dispose,
    pending: () => pending,
  };
}
