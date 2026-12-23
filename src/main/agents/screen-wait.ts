import { SIGNATURE_LENGTH } from "../../shared/screen-signature.js";

/** A cell must differ by more than this many gray levels (0-255) to count as different. */
export const SIGNATURE_CELL_THRESHOLD = 24;

/** A change counts only when at least this share of cells differs. Ignores cursors, clocks and small noise. */
export const SIGNATURE_CHANGE_SHARE = 0.01;

/** How often the main process asks for a new screen signature while waiting. */
export const SIGNATURE_POLL_MS = 200;

export interface SignatureComparison {
  /** Share of cells that differ by more than SIGNATURE_CELL_THRESHOLD, from 0 to 1. */
  readonly difference: number;
  readonly changed: boolean;
}

/** Compares two grayscale signatures by the share of cells that differ by more than the threshold. */
export function compareSignatures(first: Uint8Array, second: Uint8Array): SignatureComparison {
  if (first.length !== second.length) {
    throw new Error(`Screen signatures have different sizes (${first.length} and ${second.length}).`);
  }
  if (first.length === 0) throw new Error("Screen signatures are empty.");
  let differing = 0;
  for (let index = 0; index < first.length; index++) {
    const a = first[index] ?? 0;
    const b = second[index] ?? 0;
    if (Math.abs(a - b) > SIGNATURE_CELL_THRESHOLD) differing += 1;
  }
  const difference = differing / first.length;
  return { difference, changed: difference >= SIGNATURE_CHANGE_SHARE };
}

export type ScreenWaitKind = "change" | "idle";

export interface ScreenWaitResult {
  /** True when the wait reached its goal (the screen changed or became idle). */
  readonly reached: boolean;
  readonly elapsedMs: number;
  /** The latest measured difference share between compared signatures. */
  readonly difference: number;
}

export interface ScreenWaitOptions {
  readonly kind: ScreenWaitKind;
  readonly timeoutMs: number;
  /** Required for idle: the screen must stay unchanged this long. */
  readonly quietMs?: number;
  readonly pollMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Returns the current grayscale signature. Never called again until the previous call settled. */
  readonly readSignature: () => Promise<Uint8Array>;
  /** Throws the normal pause, closed-screen or disconnected-device error when waiting must end. */
  readonly assertAvailable: () => void | Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function assertSignatureLength(signature: Uint8Array): void {
  if (signature.length !== SIGNATURE_LENGTH) {
    throw new Error(`Screen signature is ${signature.length} bytes, expected ${SIGNATURE_LENGTH}.`);
  }
}

/**
 * Polls screen signatures one at a time until the screen changes, stays still, or the timeout ends.
 * Pure and injectable so tests need no window, device or real clock.
 */
export async function waitForScreen(options: ScreenWaitOptions): Promise<ScreenWaitResult> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const pollMs = options.pollMs ?? SIGNATURE_POLL_MS;
  const quietMs = options.kind === "idle" ? (options.quietMs ?? 800) : 0;
  const start = now();
  let slept = 0;
  const elapsedNow = (): number => Math.max(now() - start, slept);

  await options.assertAvailable();
  let reference: Uint8Array;
  try {
    reference = await options.readSignature();
    assertSignatureLength(reference);
  } catch (error) {
    // Prefer the normal pause, closed-screen or disconnected-device error when the first read failed.
    await options.assertAvailable();
    throw error;
  }

  let quietSince = elapsedNow();
  let difference = 0;

  for (;;) {
    const at = elapsedNow();
    if (options.kind === "idle" && at - quietSince >= quietMs) {
      await options.assertAvailable();
      return { reached: true, elapsedMs: at, difference };
    }
    if (at >= options.timeoutMs) {
      await options.assertAvailable();
      return { reached: false, elapsedMs: options.timeoutMs, difference };
    }
    const remaining = options.timeoutMs - at;
    const wait = Math.min(pollMs, remaining);
    await sleep(wait);
    slept += wait;
    await options.assertAvailable();

    if (elapsedNow() >= options.timeoutMs) {
      return { reached: false, elapsedMs: options.timeoutMs, difference };
    }

    let next: Uint8Array;
    try {
      next = await options.readSignature();
      assertSignatureLength(next);
    } catch (error) {
      // Prefer the normal pause, closed-screen or disconnected-device error when the read failed.
      await options.assertAvailable();
      throw error;
    }

    const afterRead = elapsedNow();
    const comparison = compareSignatures(reference, next);
    difference = comparison.difference;
    if (options.kind === "change") {
      if (comparison.changed) {
        await options.assertAvailable();
        return { reached: true, elapsedMs: afterRead, difference };
      }
    } else if (comparison.changed) {
      reference = next;
      quietSince = afterRead;
    } else if (afterRead - quietSince >= quietMs) {
      await options.assertAvailable();
      return { reached: true, elapsedMs: afterRead, difference };
    }
  }
}
