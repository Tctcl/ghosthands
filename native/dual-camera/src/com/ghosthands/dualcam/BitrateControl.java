package com.ghosthands.dualcam;

/** Lowers the video's bit rate when the connection can't carry it and raises it again when there is room. */
public final class BitrateControl {
  private static final int LOWEST = 1_000_000;
  /** Waiting longer than this means the connection is too slow. */
  private static final double FULL_MS = 250;
  private static final double EMPTY_MS = 60;
  private static final long LOWER_EVERY_MS = 600;
  private static final long RAISE_AFTER_MS = 4_000;

  private final int wanted;
  private int current;
  private long lastChangeMs;
  private long windowStartMs;
  private long windowBytes;
  private long calmSinceMs;

  public BitrateControl(int wanted, long nowMs) {
    this.wanted = Math.max(LOWEST, wanted);
    this.current = this.wanted;
    this.lastChangeMs = nowMs;
    this.windowStartMs = nowMs;
    this.calmSinceMs = nowMs;
  }

  public int current() {
    return current;
  }

  /** Called with what is waiting and how much went out since the last call. Returns a new bit rate, or 0 to keep it. */
  public int update(long nowMs, long waitingBytes, long sentBytes) {
    windowBytes += sentBytes;
    double waitingMs = waitingBytes * 8_000.0 / current;
    if (waitingMs > EMPTY_MS) calmSinceMs = nowMs;
    if (waitingMs > FULL_MS && nowMs - lastChangeMs >= LOWER_EVERY_MS) {
      double carried = windowBytes * 8_000.0 / Math.max(1, nowMs - windowStartMs);
      return change(nowMs, Math.min(current * 0.8, carried * 0.8));
    }
    if (current < wanted && nowMs - calmSinceMs >= RAISE_AFTER_MS && nowMs - lastChangeMs >= RAISE_AFTER_MS) {
      return change(nowMs, current * 1.15);
    }
    if (nowMs - windowStartMs >= 1_000) {
      windowStartMs = nowMs;
      windowBytes = 0;
    }
    return 0;
  }

  private int change(long nowMs, double rate) {
    int next = (int) Math.max(LOWEST, Math.min(wanted, rate));
    lastChangeMs = nowMs;
    windowStartMs = nowMs;
    windowBytes = 0;
    if (next == current) return 0;
    current = next;
    return next;
  }
}
