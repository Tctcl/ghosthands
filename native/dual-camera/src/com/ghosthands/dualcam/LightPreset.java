package com.ghosthands.dualcam;

/** White balance presets every phone knows, with the color temperature they stand for. */
public enum LightPreset {
  INCANDESCENT("incandescent", 2856),
  DAYLIGHT("daylight", 5500),
  SHADE("shade", 7500);

  /** Frames asked for per preset. The last one counts, in case the colors need a frame to settle. */
  static final int FRAMES = 2;

  final String preset;
  final double kelvin;

  LightPreset(String preset, double kelvin) {
    this.preset = preset;
    this.kelvin = kelvin;
  }

  public static LightPreset nearest(double kelvin) {
    LightPreset best = DAYLIGHT;
    for (LightPreset light : values()) {
      if (Math.abs(1 / light.kelvin - 1 / kelvin) < Math.abs(1 / best.kelvin - 1 / kelvin)) best = light;
    }
    return best;
  }
}
