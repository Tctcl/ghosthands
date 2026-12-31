package com.ghosthands.dualcam;

/** Colour temperature to RGGB gains and color correction transform, without Android types. */
public final class KelvinMath {
  /** Linear sRGB (D65) to XYZ. */
  public static final double[] XYZ_FROM_LINEAR_SRGB = {
      0.4124564, 0.3575761, 0.1804375,
      0.2126729, 0.7151522, 0.0721750,
      0.0193339, 0.1191920, 0.9503041
  };
  /** XYZ (D65) to linear sRGB. */
  public static final double[] LINEAR_SRGB_FROM_XYZ_D65 = {
      3.2404542, -1.5371385, -0.4985314,
      -0.9692660, 1.8760108, 0.0415560,
      0.0556434, -0.2040259, 1.0572252
  };
  /** XYZ with a D50 whitepoint to linear sRGB (the whitepoint of Camera2's sensor forward matrix). */
  public static final double[] LINEAR_SRGB_FROM_XYZ_D50 = {
      3.1338561, -1.6168667, -0.4906146,
      -0.9787684, 1.9161415, 0.0334540,
      0.0719453, -0.2289914, 1.4052427
  };
  private static final double MIN_GAIN = 0.1;
  private static final double MAX_GAIN = 8.0;

  private KelvinMath() {}

  /** Planckian locus chromaticity (CIE 1931 x, y) for a colour temperature in kelvin. */
  public static double[] blackbodyXy(double kelvin) {
    double temperature = SettingsModel.clamp(kelvin, 1667, 25000);
    double x;
    if (temperature <= 4000) {
      x = -0.2661239e9 / (temperature * temperature * temperature)
          - 0.2343589e6 / (temperature * temperature)
          + 0.8776956e3 / temperature
          + 0.179910;
    } else {
      x = -3.0258469e9 / (temperature * temperature * temperature)
          + 2.1070379e6 / (temperature * temperature)
          + 0.2226347e3 / temperature
          + 0.240390;
    }
    double y;
    if (temperature <= 2222) {
      y = -1.1063814 * x * x * x - 1.34811020 * x * x + 2.18555832 * x - 0.20219683;
    } else if (temperature <= 4000) {
      y = -0.9549476 * x * x * x - 1.37418593 * x * x + 2.09137015 * x - 0.16748867;
    } else {
      y = 3.0817580 * x * x * x - 5.87338670 * x * x + 3.75112997 * x - 0.37001483;
    }
    return new double[] {x, y};
  }

  public static double[] xyzForKelvin(double kelvin) {
    double[] xy = blackbodyXy(kelvin);
    double x = xy[0];
    double y = Math.max(0.0001, xy[1]);
    return new double[] {x / y, 1.0, (1.0 - x - y) / y};
  }

  /**
   * RGGB gains (R, G_even, G_odd, B) for a colour temperature.
   * xyzToSensor maps CIE XYZ to the sensor's raw colour space; with null, linear sRGB is assumed.
   */
  public static double[] rggbGains(double kelvin, double[] xyzToSensor) {
    double[] toSensor = xyzToSensor == null || xyzToSensor.length != 9 ? LINEAR_SRGB_FROM_XYZ_D65 : xyzToSensor;
    double[] xyz = xyzForKelvin(kelvin);
    double[] raw = multiply3x3Vector(toSensor, xyz);
    double red = Math.max(1e-6, raw[0]);
    double green = Math.max(1e-6, raw[1]);
    double blue = Math.max(1e-6, raw[2]);
    double gainRed = SettingsModel.clamp(green / red, MIN_GAIN, MAX_GAIN);
    double gainBlue = SettingsModel.clamp(green / blue, MIN_GAIN, MAX_GAIN);
    return new double[] {gainRed, 1.0, 1.0, gainBlue};
  }

  /**
   * COLOR_CORRECTION_TRANSFORM from white balanced sensor RGB to linear sRGB: xyzToSrgb * sensorToXyz.
   * Every row adds up to one, so what the gains made neutral stays neutral.
   */
  public static double[] colorTransform(double[] sensorToXyz, double[] xyzToSrgb) {
    double[] left = xyzToSrgb == null || xyzToSrgb.length != 9 ? identity3x3() : xyzToSrgb;
    double[] right = sensorToXyz == null || sensorToXyz.length != 9 ? identity3x3() : sensorToXyz;
    double[] out = multiply3x3(left, right);
    for (int row = 0; row < 3; row++) {
      double sum = out[row * 3] + out[row * 3 + 1] + out[row * 3 + 2];
      if (sum < 0.1) return identity3x3();
      for (int col = 0; col < 3; col++) out[row * 3 + col] /= sum;
    }
    return out;
  }

  /**
   * Mixes the matrices measured under warm light (about 2856 K) and daylight (about 6504 K).
   * The mix follows 1/kelvin, like the DNG specification. With one matrix missing the other is used.
   */
  public static double[] between(double[] warm, double[] daylight, double kelvin) {
    if (warm == null) return daylight;
    if (daylight == null) return warm;
    double share = SettingsModel.clamp((1.0 / kelvin - 1.0 / 6504) / (1.0 / 2856 - 1.0 / 6504), 0, 1);
    double[] out = new double[9];
    for (int index = 0; index < 9; index++) out[index] = warm[index] * share + daylight[index] * (1 - share);
    return out;
  }

  public static boolean isAlmostIdentity(double[] matrix) {
    double[] identity = identity3x3();
    for (int index = 0; index < 9; index++) {
      if (Math.abs(matrix[index] - identity[index]) > 0.05) return false;
    }
    return true;
  }

  public static double[] identity3x3() {
    return new double[] {1, 0, 0, 0, 1, 0, 0, 0, 1};
  }

  public static double[] multiply3x3(double[] left, double[] right) {
    double[] out = new double[9];
    for (int row = 0; row < 3; row++) {
      for (int col = 0; col < 3; col++) {
        double sum = 0;
        for (int index = 0; index < 3; index++) {
          sum += left[row * 3 + index] * right[index * 3 + col];
        }
        out[row * 3 + col] = sum;
      }
    }
    return out;
  }

  public static double[] multiply3x3Vector(double[] matrix, double[] vector) {
    double[] out = new double[3];
    for (int row = 0; row < 3; row++) {
      out[row] = matrix[row * 3] * vector[0] + matrix[row * 3 + 1] * vector[1] + matrix[row * 3 + 2] * vector[2];
    }
    return out;
  }

  public static double[] invert3x3(double[] matrix) {
    double a = matrix[0], b = matrix[1], c = matrix[2];
    double d = matrix[3], e = matrix[4], f = matrix[5];
    double g = matrix[6], h = matrix[7], i = matrix[8];
    double determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(determinant) < 1e-12) return identity3x3();
    double inv = 1.0 / determinant;
    return new double[] {
        (e * i - f * h) * inv, (c * h - b * i) * inv, (b * f - c * e) * inv,
        (f * g - d * i) * inv, (a * i - c * g) * inv, (c * d - a * f) * inv,
        (d * h - e * g) * inv, (b * g - a * h) * inv, (a * e - b * d) * inv
    };
  }
}
