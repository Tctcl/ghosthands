import type { AdbRunner } from "../adb.js";
import {
  notificationMatches,
  parseNotificationSnapshots,
  type NotificationFilter,
  type NotificationSnapshot,
  type PhoneNotification,
} from "../../shared/notifications.js";

/** About how often the wait asks the phone for its notifications. */
export const NOTIFICATION_POLL_MS = 1000;
/** Longest time one `dumpsys notification` call may take. */
export const NOTIFICATION_DUMP_TIMEOUT_MS = 5000;
/** Most bytes one `dumpsys notification` call may return. */
export const MAX_NOTIFICATION_OUTPUT_BYTES = 16 * 1024 * 1024;

const UNSUPPORTED_MESSAGE =
  "This phone does not support reading notifications without redaction (dumpsys notification --noredact). Update Android, or try another phone.";
const TOO_LARGE_MESSAGE =
  "The phone's notification list is too large to read safely. Clear old notifications on the phone, then try again.";
const TIMEOUT_MESSAGE =
  "Reading notifications from the phone took too long. Check that the phone is unlocked, then try again.";
const FAILURE_MESSAGE =
  "Could not read notifications from the phone. Check that the phone is connected and unlocked, then try again.";

/** A notification read error whose message is safe to show and never includes notification content. */
export class PhoneNotificationError extends Error {
  override name = "PhoneNotificationError";
}

export interface ReadNotificationsOptions {
  readonly timeoutMs?: number;
}

function notificationDumpArgs(serial: string): string[] {
  return ["-s", serial, "shell", "dumpsys", "notification", "--noredact"];
}

function looksUnsupported(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes("--noredact")) {
    if (/(?:unknown|unrecognized|unrecognised|invalid|bad|unsupported|not supported|usage)/.test(lower)) {
      return true;
    }
  }
  return /(?:unknown|unrecognized|unrecognised|invalid|bad)\s+(?:\w+\s+)?(?:option|argument|flag)/.test(lower);
}

function flattenError(error: unknown): string {
  if (typeof error === "string") return error;
  if (!(error instanceof Error)) return "";
  const cause = (error as { readonly cause?: unknown }).cause;
  return cause === undefined ? error.message : `${error.message} ${flattenError(cause)}`;
}

function classifyReadFailure(error: unknown): string {
  const text = flattenError(error);
  if (looksUnsupported(text)) return UNSUPPORTED_MESSAGE;
  if (/maxbuffer|ERR_CHILD_PROCESS_STDIO_MAXBUFFER|ENOBUFS|stdout maxBuffer/i.test(text)) return TOO_LARGE_MESSAGE;
  if (/timed out|timeout/i.test(text)) return TIMEOUT_MESSAGE;
  return FAILURE_MESSAGE;
}

/** Reads and parses the phone's current notifications with update times. Errors never include the raw adb output. */
export async function readPhoneNotificationSnapshots(
  runAdb: AdbRunner,
  serial: string,
  options: ReadNotificationsOptions = {},
): Promise<NotificationSnapshot[]> {
  let output: Buffer;
  try {
    output = await runAdb(notificationDumpArgs(serial), {
      timeoutMs: options.timeoutMs ?? NOTIFICATION_DUMP_TIMEOUT_MS,
      maxBuffer: MAX_NOTIFICATION_OUTPUT_BYTES,
    });
  } catch (error) {
    throw new PhoneNotificationError(classifyReadFailure(error));
  }
  if (output.byteLength > MAX_NOTIFICATION_OUTPUT_BYTES) throw new PhoneNotificationError(TOO_LARGE_MESSAGE);
  const text = output.toString("utf8");
  // Only look for error text when there is no list: a message on the phone can say anything.
  if (!text.includes("Notification List:")) {
    if (looksUnsupported(text)) throw new PhoneNotificationError(UNSUPPORTED_MESSAGE);
    if (/usage:\s*dumpsys/i.test(text)) throw new PhoneNotificationError(UNSUPPORTED_MESSAGE);
    if (/(?:can't find service|permission denial|securityexception|\bexception\b|\berror:)/i.test(text)) {
      throw new PhoneNotificationError(FAILURE_MESSAGE);
    }
    return [];
  }
  return parseNotificationSnapshots(text);
}

/** Reads and parses the phone's current notifications. Errors never include the raw adb output. */
export async function readPhoneNotifications(
  runAdb: AdbRunner,
  serial: string,
  options: ReadNotificationsOptions = {},
): Promise<PhoneNotification[]> {
  const snapshots = await readPhoneNotificationSnapshots(runAdb, serial, options);
  return snapshots.map((item) => item.notification);
}

export interface WaitForNotificationOptions {
  readonly filter?: NotificationFilter;
  readonly timeoutMs: number;
  readonly pollMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly read: () => Promise<readonly NotificationSnapshot[]>;
  /** Throws the normal pause or disconnected-device error when waiting must end. */
  readonly assertAvailable: () => void | Promise<void>;
}

export interface WaitForNotificationResult {
  readonly found: boolean;
  readonly notification?: PhoneNotification;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function signature(item: NotificationSnapshot): string {
  const notification = item.notification;
  return [
    notification.package,
    notification.title,
    notification.text,
    notification.time,
    notification.ongoing ? "1" : "0",
    item.updatedMs,
  ].join("\u0000");
}

function snapshotMap(snapshots: readonly NotificationSnapshot[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const item of snapshots) seen.set(item.notification.key, signature(item));
  return seen;
}

/**
 * Polls one snapshot at a time until a matching notification is new or changed since the
 * baseline read at the start, or the timeout ends. Timeouts are a normal result.
 */
export async function waitForPhoneNotification(options: WaitForNotificationOptions): Promise<WaitForNotificationResult> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const pollMs = options.pollMs ?? NOTIFICATION_POLL_MS;
  const started = now();
  let slept = 0;
  const elapsedNow = (): number => Math.max(now() - started, slept);
  const filter = options.filter ?? {};

  await options.assertAvailable();
  let baseline: Map<string, string>;
  try {
    baseline = snapshotMap(await options.read());
  } catch (error) {
    await options.assertAvailable();
    throw error;
  }
  await options.assertAvailable();

  for (;;) {
    const before = elapsedNow();
    if (before >= options.timeoutMs) {
      await options.assertAvailable();
      return { found: false };
    }
    const wait = Math.min(pollMs, options.timeoutMs - before);
    await sleep(wait);
    slept += wait;
    await options.assertAvailable();

    let current: readonly NotificationSnapshot[];
    try {
      current = await options.read();
    } catch (error) {
      await options.assertAvailable();
      throw error;
    }
    await options.assertAvailable();

    const found = current.find(
      (item) =>
        notificationMatches(item.notification, filter) &&
        baseline.get(item.notification.key) !== signature(item),
    );
    if (found !== undefined) return { found: true, notification: found.notification };
    if (elapsedNow() >= options.timeoutMs) return { found: false };
  }
}
