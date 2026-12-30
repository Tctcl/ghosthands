package com.ghosthands.dualcam;

/** Small choices about capture requests, photo orientation and when a stream must be reopened. */
public final class CaptureMath {
  private CaptureMath() {}

  /** Whether an output with this shortest time between frames is fast enough for a frame rate. */
  public static boolean keepsUp(long frameNs, int fps) {
    return frameNs <= Math.round(1.02e9 / Math.max(1, fps));
  }

  /** A size the sensor only has in its full-resolution mode can't share a session with the video. */
  public static boolean photoFitsVideo(boolean needsMaxResolution, long frameNs, int fps) {
    return !needsMaxResolution && keepsUp(frameNs, fps);
  }

  /** The full-resolution mode has no light metering, so flash and automatic brackets use the normal size. */
  public static boolean photoInMaxResolution(boolean needsMaxResolution, boolean needsMeter, boolean refusedBefore, boolean hasNormalSize) {
    return needsMaxResolution && (!hasNormalSize || (!needsMeter && !refusedBefore));
  }

  /** Picks the closest available target frame rate range for a requested fps. */
  public static int[] chooseFpsRange(int fps, int[][] ranges) {
    if (ranges == null || ranges.length == 0) return null;
    int bestLower = ranges[0][0];
    int bestUpper = ranges[0][1];
    int bestCost = Integer.MAX_VALUE;
    for (int[] range : ranges) {
      int lower = Math.min(range[0], range[1]);
      int upper = Math.max(range[0], range[1]);
      int cost;
      if (lower == fps && upper == fps) {
        cost = 0;
      } else if (upper == fps && lower <= fps) {
        cost = 1 + (fps - lower);
      } else if (lower <= fps && fps <= upper) {
        cost = 1000 + (upper - fps);
      } else {
        cost = 10000 + Math.abs(upper - fps) * 10 + Math.abs(lower - fps);
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestLower = lower;
        bestUpper = upper;
      }
    }
    return new int[] {bestLower, bestUpper};
  }

  /** JPEG orientation in degrees clockwise from the phone's display rotation and the sensor's mounting. */
  public static int jpegOrientation(int sensorOrientation, int deviceRotationDegrees, boolean front) {
    int sensor = normalizeDegrees(sensorOrientation);
    int device = normalizeDegrees(deviceRotationDegrees);
    if (front) return normalizeDegrees(sensor + device);
    return normalizeDegrees(sensor - device);
  }

  public static int exifOrientation(int degreesClockwise) {
    int degrees = normalizeDegrees(degreesClockwise);
    if (degrees == 90) return 6;
    if (degrees == 180) return 3;
    if (degrees == 270) return 8;
    return 1;
  }

  public static int normalizeDegrees(int degrees) {
    int value = degrees % 360;
    return value < 0 ? value + 360 : value;
  }

  public static boolean needsRestart(SettingsModel before, SettingsModel after) {
    return !before.lens.equals(after.lens)
        || before.width != after.width
        || before.height != after.height
        || before.fps != after.fps
        || before.bitRate != after.bitRate;
  }
}
