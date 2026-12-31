package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Size and frame rate choices for video and photos without Android types. */
public final class MediaMath {
  /** The only video sizes Ghosthands offers, as width x height. */
  public static final int[][] COMMON_VIDEO_SIZES = {
      {3840, 2160}, {2560, 1440}, {1920, 1080}, {1080, 1080}, {1280, 720}, {640, 480}
  };

  private MediaMath() {}

  public static final class VideoInput {
    public final int width;
    public final int height;
    public final boolean inStreamMap;
    public final long minFrameDurationNs;
    public final int maxRangeUpperFps;
    public final int encoderMaxFps;

    public VideoInput(
        int width, int height, boolean inStreamMap, long minFrameDurationNs, int maxRangeUpperFps, int encoderMaxFps) {
      this.width = width;
      this.height = height;
      this.inStreamMap = inStreamMap;
      this.minFrameDurationNs = minFrameDurationNs;
      this.maxRangeUpperFps = maxRangeUpperFps;
      this.encoderMaxFps = encoderMaxFps;
    }
  }

  public static boolean isCommonVideoSize(int width, int height) {
    for (int[] size : COMMON_VIDEO_SIZES) {
      if (size[0] == width && size[1] == height) return true;
    }
    return false;
  }

  public static int maxFps(int maxRangeUpperFps, long minFrameDurationNs, int encoderMaxFps) {
    int result = maxRangeUpperFps > 0 ? maxRangeUpperFps : Integer.MAX_VALUE;
    if (minFrameDurationNs > 0) {
      int byDuration = (int) Math.floor(1_000_000_000.0 / minFrameDurationNs + 1e-3);
      if (byDuration < result) result = byDuration;
    }
    if (encoderMaxFps > 0 && encoderMaxFps < result) result = encoderMaxFps;
    return result == Integer.MAX_VALUE ? 0 : Math.max(0, result);
  }

  public static List<LensModel.Video> videoSizes(Collection<VideoInput> inputs) {
    List<LensModel.Video> out = new ArrayList<>();
    Set<String> seen = new LinkedHashSet<>();
    for (VideoInput input : inputs) {
      if (!input.inStreamMap || !isCommonVideoSize(input.width, input.height)) continue;
      String key = input.width + "x" + input.height;
      if (!seen.add(key)) continue;
      int maxFps = maxFps(input.maxRangeUpperFps, input.minFrameDurationNs, input.encoderMaxFps);
      if (maxFps < 1) continue;
      out.add(new LensModel.Video(input.width, input.height, maxFps));
    }
    out.sort((left, right) -> {
      long leftArea = (long) left.width * left.height;
      long rightArea = (long) right.width * right.height;
      if (leftArea != rightArea) return Long.compare(rightArea, leftArea);
      if (left.width != right.width) return Integer.compare(right.width, left.width);
      return Integer.compare(right.height, left.height);
    });
    return out;
  }

  public static List<LensModel.Size> largestPhotoSizes(Collection<LensModel.Size> sizes, int count) {
    Set<String> seen = new LinkedHashSet<>();
    List<LensModel.Size> unique = new ArrayList<>();
    for (LensModel.Size size : sizes) {
      if (size.width <= 0 || size.height <= 0) continue;
      if (seen.add(size.width + "x" + size.height)) unique.add(size);
    }
    unique.sort((left, right) -> {
      long leftArea = (long) left.width * left.height;
      long rightArea = (long) right.width * right.height;
      if (leftArea != rightArea) return Long.compare(rightArea, leftArea);
      if (left.width != right.width) return Integer.compare(right.width, left.width);
      return Integer.compare(right.height, left.height);
    });
    List<LensModel.Size> out = new ArrayList<>();
    for (int index = 0; index < unique.size() && index < count; index++) out.add(unique.get(index));
    return out;
  }
}
