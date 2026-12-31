package com.ghosthands.dualcam;

import android.hardware.camera2.TotalCaptureResult;

import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.Map;

/** Keeps recent still capture results so images can find the metadata of their frame by timestamp. */
final class ResultStore {
  static final class Pending {
    final TotalCaptureResult result;
    final double reportedEv;

    Pending(TotalCaptureResult result, double reportedEv) {
      this.result = result;
      this.reportedEv = reportedEv;
    }
  }

  private static final int MAX_RECENT = 32;
  private final Map<Long, Pending> byTimestamp = new LinkedHashMap<>();
  private final ArrayDeque<Pending> recent = new ArrayDeque<>();

  synchronized void clear() {
    byTimestamp.clear();
    recent.clear();
  }

  synchronized void put(long timestamp, Pending pending) {
    byTimestamp.put(timestamp, pending);
    recent.addLast(pending);
    while (recent.size() > MAX_RECENT) recent.removeFirst();
    while (byTimestamp.size() > MAX_RECENT) {
      Long oldest = byTimestamp.keySet().iterator().next();
      byTimestamp.remove(oldest);
    }
    notifyAll();
  }

  /** Returns the result for this timestamp, waiting briefly for the capture callback, or null when none came. */
  synchronized Pending await(long timestamp, long timeoutMs) {
    long deadline = System.currentTimeMillis() + timeoutMs;
    while (!byTimestamp.containsKey(timestamp)) {
      long left = deadline - System.currentTimeMillis();
      if (left <= 0) return null;
      try {
        wait(Math.min(left, 100));
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        return null;
      }
    }
    return byTimestamp.get(timestamp);
  }

  synchronized Pending latest() {
    return recent.isEmpty() ? null : recent.peekLast();
  }
}
