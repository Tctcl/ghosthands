package com.ghosthands.dualcam;

import java.util.TreeMap;

/**
 * Color gains learned from the phone's own white balance presets. Many phones only publish placeholder
 * color matrices, but the gains they use for their presets fit the sensor.
 */
public final class LightColors {
  private final TreeMap<Double, double[]> byMired = new TreeMap<>();
  private double[] transform;

  /** Keeps the red and blue gain (green is one) the phone used for light of this temperature. */
  public synchronized void learn(double kelvin, double red, double green, double blue, double[] sensorToSrgb) {
    if (!(kelvin > 0) || !(red > 0) || !(green > 0) || !(blue > 0)) return;
    byMired.put(1e6 / kelvin, new double[] {red / green, blue / green});
    if (sensorToSrgb != null && sensorToSrgb.length == 9) transform = sensorToSrgb.clone();
  }

  public synchronized boolean ready() {
    return byMired.size() >= 2 && transform != null;
  }

  public synchronized double[] transform() {
    return transform == null ? KelvinMath.identity3x3() : transform.clone();
  }

  /** RGGB gains between the learned lights, continued in a straight line a little beyond them. */
  public synchronized double[] gains(double kelvin) {
    double mired = 1e6 / Math.max(1, kelvin);
    Double low = byMired.floorKey(mired);
    Double high = byMired.ceilingKey(mired);
    if (low == null) {
      low = byMired.firstKey();
      high = byMired.higherKey(low);
    } else if (high == null) {
      high = byMired.lastKey();
      low = byMired.lowerKey(high);
    }
    double[] a = byMired.get(low);
    double[] b = byMired.get(high);
    double share = low.equals(high) ? 0 : SettingsModel.clamp((mired - low) / (high - low), -0.75, 1.75);
    return new double[] {mix(a[0], b[0], share), 1, 1, mix(a[1], b[1], share)};
  }

  private static double mix(double a, double b, double share) {
    return SettingsModel.clamp(a * Math.pow(b / a, share), 0.2, 8);
  }
}
