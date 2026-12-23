import type { OpenRequest } from "./model.js";

/** At most one system notification every five seconds. */
export const NOTIFICATION_INTERVAL_MS = 5_000;
export const NOTIFICATION_BODY = "Open Ghosthands to answer.";

export interface NotificationMessage {
  readonly title: string;
  readonly body: string;
  /** Set only for a single-request notification. */
  readonly requestId?: string;
}

function singleMessage(request: OpenRequest): NotificationMessage {
  return {
    // The question itself stays in the window: a notification can show on a lock screen.
    title:
      request.question === true
        ? `${request.agentName} has a question for you`
        : `${request.agentName} wants to use ${request.deviceName}`,
    body: NOTIFICATION_BODY,
    requestId: request.id,
  };
}

function combinedMessage(count: number): NotificationMessage {
  return {
    title: `${count} requests are waiting`,
    body: NOTIFICATION_BODY,
  };
}

/**
 * Decides which system notifications to show and when. A request is notified at
 * most once, and only when it opens while no Ghosthands window is focused. Requests
 * that arrive during the five-second gap wait and are either shown alone or combined.
 */
export class NotificationPlanner {
  private readonly seen = new Set<string>();
  private readonly pending: OpenRequest[] = [];
  private lastShownAt: number | undefined;

  requestOpened(
    request: OpenRequest,
    options: { readonly focused: boolean; readonly now: number },
  ): NotificationMessage | undefined {
    if (this.seen.has(request.id)) return undefined;
    this.seen.add(request.id);
    if (options.focused) return undefined;
    this.pending.push(request);
    return this.flush(options.now);
  }

  requestClosed(id: string): void {
    const index = this.pending.findIndex((item) => item.id === id);
    if (index !== -1) this.pending.splice(index, 1);
  }

  /** A window came forward: pending notifications are already visible in the app. */
  focusGained(): void {
    this.pending.length = 0;
  }

  flush(now: number): NotificationMessage | undefined {
    if (this.pending.length === 0) return undefined;
    if (this.lastShownAt !== undefined && now - this.lastShownAt < NOTIFICATION_INTERVAL_MS) {
      return undefined;
    }
    this.lastShownAt = now;
    if (this.pending.length === 1) {
      const request = this.pending[0];
      this.pending.length = 0;
      return request === undefined ? undefined : singleMessage(request);
    }
    const count = this.pending.length;
    this.pending.length = 0;
    return combinedMessage(count);
  }

  /** When the pending batch may next be shown, or undefined when nothing waits. */
  nextFlushAt(now: number): number | undefined {
    if (this.pending.length === 0) return undefined;
    if (this.lastShownAt === undefined) return now;
    const due = this.lastShownAt + NOTIFICATION_INTERVAL_MS;
    return due > now ? due : now;
  }

  pendingCount(): number {
    return this.pending.length;
  }
}
