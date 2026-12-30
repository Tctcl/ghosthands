package com.ghosthands.dualcam;

/** H.264 profile order and level choice for an encoder, without Android types. */
public final class AvcMath {
  public static final int PROFILE_BASELINE = 1;
  public static final int PROFILE_MAIN = 2;
  public static final int PROFILE_HIGH = 8;
  public static final int[] PROFILES_TO_TRY = {PROFILE_HIGH, PROFILE_MAIN, PROFILE_BASELINE};

  public static final int LEVEL_1 = 1;
  public static final int LEVEL_1B = 2;
  public static final int LEVEL_11 = 4;
  public static final int LEVEL_12 = 8;
  public static final int LEVEL_13 = 16;
  public static final int LEVEL_2 = 32;
  public static final int LEVEL_21 = 64;
  public static final int LEVEL_22 = 128;
  public static final int LEVEL_3 = 256;
  public static final int LEVEL_31 = 512;
  public static final int LEVEL_32 = 1024;
  public static final int LEVEL_4 = 2048;
  public static final int LEVEL_41 = 4096;
  public static final int LEVEL_42 = 8192;
  public static final int LEVEL_5 = 16384;
  public static final int LEVEL_51 = 32768;
  public static final int LEVEL_52 = 65536;
  public static final int LEVEL_6 = 131072;
  public static final int LEVEL_61 = 262144;
  public static final int LEVEL_62 = 524288;

  private static final int[] LEVELS = {
      LEVEL_1, LEVEL_1B, LEVEL_11, LEVEL_12, LEVEL_13, LEVEL_2, LEVEL_21, LEVEL_22, LEVEL_3, LEVEL_31,
      LEVEL_32, LEVEL_4, LEVEL_41, LEVEL_42, LEVEL_5, LEVEL_51, LEVEL_52, LEVEL_6, LEVEL_61, LEVEL_62
  };
  /** Max macroblocks per frame. */
  private static final int[] MAX_FRAME_MACROBLOCKS = {
      99, 99, 396, 396, 396, 396, 792, 1620, 1620, 3600,
      5120, 8192, 8192, 8704, 22080, 36864, 36864, 139264, 139264, 139264
  };
  /** Max macroblocks per second. */
  private static final int[] MAX_MACROBLOCKS_PER_SECOND = {
      1485, 1485, 3000, 6000, 11880, 11880, 19800, 20250, 40500, 108000,
      216000, 245760, 245760, 522240, 589824, 983040, 2073600, 4177920, 8355840, 16711680
  };

  private AvcMath() {}

  /** The smallest level that fits the size and frame rate, or the best level the encoder lists. */
  public static int chooseLevel(int width, int height, int fps, int[] supportedLevels) {
    int mbWidth = (Math.max(1, width) + 15) / 16;
    int mbHeight = (Math.max(1, height) + 15) / 16;
    long macroblocks = (long) mbWidth * mbHeight;
    long perSecond = macroblocks * Math.max(1, fps);
    boolean hasSupported = supportedLevels != null && supportedLevels.length > 0;
    int firstFitting = 0;
    int highestSupported = 0;
    for (int index = 0; index < LEVELS.length; index++) {
      int level = LEVELS[index];
      boolean supported = !hasSupported || contains(supportedLevels, level);
      if (supported) highestSupported = level;
      if (firstFitting == 0 && supported && macroblocks <= MAX_FRAME_MACROBLOCKS[index]
          && perSecond <= MAX_MACROBLOCKS_PER_SECOND[index]) {
        firstFitting = level;
      }
    }
    if (firstFitting != 0) return firstFitting;
    if (highestSupported != 0) return highestSupported;
    return LEVEL_62;
  }

  private static boolean contains(int[] values, int value) {
    for (int item : values) {
      if (item == value) return true;
    }
    return false;
  }
}
