package com.ghosthands.dualcam;

/** Turns a point in the picture the user sees into a focus and metering rectangle on the sensor. */
public final class FocusMath {
  public static final class Rect {
    public final int left;
    public final int top;
    public final int right;
    public final int bottom;

    public Rect(int left, int top, int right, int bottom) {
      this.left = left;
      this.top = top;
      this.right = right;
      this.bottom = bottom;
    }

    public int width() {
      return right - left;
    }

    public int height() {
      return bottom - top;
    }

    @Override
    public String toString() {
      return "Rect(" + left + "," + top + "," + right + "," + bottom + ")";
    }
  }

  private FocusMath() {}

  /**
   * The part of the active array visible in the video after zoom and cropping to the stream's shape.
   * The camera crops the center of the active array to the aspect ratio of each output stream.
   */
  public static double[] visibleCrop(
      int activeLeft, int activeTop, int activeWidth, int activeHeight, int videoWidth, int videoHeight, double zoom) {
    double cropWidth = activeWidth;
    double cropHeight = activeHeight;
    if (zoom > 1) {
      cropWidth = activeWidth / zoom;
      cropHeight = activeHeight / zoom;
    }
    double videoAspect = videoWidth > 0 && videoHeight > 0 ? (double) videoWidth / (double) videoHeight : 1.0;
    double cropAspect = cropWidth / cropHeight;
    if (cropAspect > videoAspect) {
      cropWidth = cropHeight * videoAspect;
    } else if (cropAspect < videoAspect) {
      cropHeight = cropWidth / videoAspect;
    }
    double centerX = activeLeft + activeWidth / 2.0;
    double centerY = activeTop + activeHeight / 2.0;
    return new double[] {
        centerX - cropWidth / 2.0, centerY - cropHeight / 2.0, centerX + cropWidth / 2.0, centerY + cropHeight / 2.0
    };
  }

  /** Where a point of the upright picture lies in the picture as the sensor sends it. The turn is clockwise in degrees. */
  public static double[] uprightToSensor(double x, double y, int turn) {
    return switch (CaptureMath.normalizeDegrees(turn)) {
      case 90 -> new double[] {y, 1 - x};
      case 180 -> new double[] {1 - x, 1 - y};
      case 270 -> new double[] {1 - y, x};
      default -> new double[] {x, y};
    };
  }

  /**
   * Focus point as a fraction of the picture the user sees. The picture we send and save from the front camera
   * is not mirrored, so pictureMirrored is false for it; the parameter stays here so the mirrored case is tested.
   */
  public static Rect focusRegion(
      double pointX, double pointY, int activeLeft, int activeTop, int activeWidth, int activeHeight,
      int videoWidth, int videoHeight, double zoom, boolean frontFacing, boolean pictureMirrored) {
    double x = SettingsModel.clamp(pointX, 0, 1);
    double y = SettingsModel.clamp(pointY, 0, 1);
    if (frontFacing && pictureMirrored) x = 1.0 - x;
    double[] crop = visibleCrop(activeLeft, activeTop, activeWidth, activeHeight, videoWidth, videoHeight, Math.max(1.0, zoom));
    double cropLeft = crop[0];
    double cropTop = crop[1];
    double cropRight = crop[2];
    double cropBottom = crop[3];
    double cropWidth = cropRight - cropLeft;
    double cropHeight = cropBottom - cropTop;
    double centerX = cropLeft + x * cropWidth;
    double centerY = cropTop + y * cropHeight;
    double patchWidth = Math.max(1.0, cropWidth * 0.12);
    double patchHeight = Math.max(1.0, cropHeight * 0.12);
    double left = centerX - patchWidth / 2.0;
    double top = centerY - patchHeight / 2.0;
    left = SettingsModel.clamp(left, cropLeft, cropRight - patchWidth);
    top = SettingsModel.clamp(top, cropTop, cropBottom - patchHeight);
    double right = left + patchWidth;
    double bottom = top + patchHeight;
    int activeRight = activeLeft + activeWidth;
    int activeBottom = activeTop + activeHeight;
    int leftInt = (int) Math.round(left);
    int topInt = (int) Math.round(top);
    int rightInt = (int) Math.round(right);
    int bottomInt = (int) Math.round(bottom);
    leftInt = Math.max(activeLeft, Math.min(activeRight - 1, leftInt));
    topInt = Math.max(activeTop, Math.min(activeBottom - 1, topInt));
    rightInt = Math.max(leftInt + 1, Math.min(activeRight, rightInt));
    bottomInt = Math.max(topInt + 1, Math.min(activeBottom, bottomInt));
    if (rightInt > activeRight) {
      rightInt = activeRight;
      leftInt = Math.max(activeLeft, rightInt - 1);
    }
    if (bottomInt > activeBottom) {
      bottomInt = activeBottom;
      topInt = Math.max(activeTop, bottomInt - 1);
    }
    return new Rect(leftInt, topInt, Math.max(leftInt + 1, rightInt), Math.max(topInt + 1, bottomInt));
  }
}
