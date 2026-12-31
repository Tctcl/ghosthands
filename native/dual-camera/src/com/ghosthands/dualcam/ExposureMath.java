package com.ghosthands.dualcam;

/** Exposure following, compensation and bracketing, without Android types. */
public final class ExposureMath {
  public static final class Exposure {
    public final double iso;
    public final long shutterNs;

    public Exposure(double iso, long shutterNs) {
      this.iso = iso;
      this.shutterNs = shutterNs;
    }
  }

  /** How an ISO value is reached: the sensor first, then brightening in the phone's picture processor (100 is none). */
  public static final class Gain {
    public final int sensorIso;
    public final int boost;

    Gain(int sensorIso, int boost) {
      this.sensorIso = sensorIso;
      this.boost = boost;
    }
  }

  /** The highest ISO offered when brightening is included. More than this is only noise. */
  public static final int HIGHEST_ISO = 12_800;

  private ExposureMath() {}

  public static Gain gain(double iso, int sensorMax, int boostMax) {
    int sensor = (int) Math.max(1, Math.round(sensorMax > 0 ? Math.min(iso, sensorMax) : iso));
    int boost = (int) Math.round(100.0 * iso / sensor);
    return new Gain(sensor, Math.max(100, Math.min(Math.max(100, boostMax), boost)));
  }

  public static double highestIso(int sensorMax, int boostMax) {
    double withBoost = sensorMax * Math.max(100, boostMax) / 100.0;
    return Math.max(sensorMax, Math.min(HIGHEST_ISO, withBoost));
  }

  public static double evFactor(double ev) {
    return Math.pow(2.0, ev);
  }

  public static boolean bothAuto(boolean isoAuto, boolean shutterAuto) {
    return isoAuto && shutterAuto;
  }

  public static boolean bothManual(boolean isoAuto, boolean shutterAuto) {
    return !isoAuto && !shutterAuto;
  }

  /**
   * The exposure pair to put into the capture request. Returns null with both auto, so the phone's own AE runs,
   * and null for half manual when there is no usable measured exposure yet.
   */
  public static Exposure follow(
      boolean isoAuto, double fixedIso, boolean shutterAuto, double fixedShutterNs,
      double measuredIso, double measuredShutterNs, double ev, LensModel lens) {
    if (isoAuto && shutterAuto) return null;
    if (!isoAuto && !shutterAuto) {
      return new Exposure(
          clampIso(fixedIso, lens),
          roundClamp(fixedShutterNs, lens.shutterMinNs, lens.shutterMaxNs));
    }
    if (!(measuredIso > 0) || !(measuredShutterNs > 0) || !lens.manualSensor()) return null;
    double factor = evFactor(ev);
    if (!isoAuto) {
      double shutter = measuredShutterNs * (measuredIso / fixedIso) * factor;
      return new Exposure(clampIso(fixedIso, lens), roundClamp(shutter, lens.shutterMinNs, lens.shutterMaxNs));
    }
    double iso = measuredIso * (measuredShutterNs / fixedShutterNs) * factor;
    return new Exposure(clampIso(iso, lens), roundClamp(fixedShutterNs, lens.shutterMinNs, lens.shutterMaxNs));
  }

  /** Exposure compensation in steps for CONTROL_AE_EXPOSURE_COMPENSATION. */
  public static int compensationSteps(double ev, LensModel lens) {
    if (!lens.hasEv || !(lens.evStep > 0)) return 0;
    int minSteps = (int) Math.round(lens.evMin / lens.evStep);
    int maxSteps = (int) Math.round(lens.evMax / lens.evStep);
    if (minSteps > maxSteps) {
      int swap = minSteps;
      minSteps = maxSteps;
      maxSteps = swap;
    }
    long steps = Math.round(ev / lens.evStep);
    if (steps < minSteps) steps = minSteps;
    if (steps > maxSteps) steps = maxSteps;
    return (int) steps;
  }

  /** Manual exposure for one bracket step around a measured or fixed pair; shutter moves first, then ISO. */
  public static Exposure bracketManual(double baseIso, double baseShutterNs, double offsetEv, LensModel lens) {
    if (!lens.manualSensor() || !(baseIso > 0) || !(baseShutterNs > 0)) return null;
    double factor = evFactor(offsetEv);
    double targetProduct = baseIso * baseShutterNs * factor;
    double desiredShutter = baseShutterNs * factor;
    double shutter = SettingsModel.clamp(desiredShutter, lens.shutterMinNs, lens.shutterMaxNs);
    double iso = targetProduct / shutter;
    iso = SettingsModel.clamp(iso, lens.isoMin, lens.isoMax);
    return new Exposure(Math.max(1, Math.round(iso)), Math.max(1, Math.round(shutter)));
  }

  /** Frame duration for a manual or half-manual request, lowered when the shutter is longer than one frame at fps. */
  public static long frameDurationNs(int fps, long shutterNs) {
    long frame = Math.round(1_000_000_000.0 / Math.max(1, fps));
    return Math.max(frame, Math.max(0, shutterNs));
  }

  private static double clampIso(double iso, LensModel lens) {
    if (!lens.manualSensor()) return Math.max(1, Math.round(iso));
    return Math.max(1, Math.round(SettingsModel.clamp(iso, lens.isoMin, lens.isoMax)));
  }

  private static long roundClamp(double value, double low, double high) {
    return Math.max(1, Math.round(SettingsModel.clamp(value, low, high)));
  }
}
