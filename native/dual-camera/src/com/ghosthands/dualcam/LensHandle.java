package com.ghosthands.dualcam;

import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.util.Range;
import android.util.Size;

import java.util.HashSet;
import java.util.Set;

/** Everything the session needs to know about one lens, feature-gated for the phone it runs on. */
final class LensHandle {
  String lensId = "";
  String cameraId = "";
  String physicalId;
  LensModel model = new LensModel();
  CameraCharacteristics logicalCharacteristics;
  CameraCharacteristics characteristics;

  Rect activeArray = new Rect(0, 0, 1, 1);
  int sensorOrientation;
  boolean front;
  boolean hasFlash;
  boolean supportsManualSensor;
  boolean supportsManualPostProcessing;
  boolean hasRawCapability;
  boolean rawAvailable;
  boolean supportsZoomRatio;
  boolean supportsCct;
  Range<Integer> cctRange;
  /** The phone maker's color measurements under warm light and daylight; each can be missing. */
  double[] warmXyzToSensor;
  double[] daylightXyzToSensor;
  double[] warmForward;
  double[] daylightForward;
  final LightColors lights = new LightColors();
  int sensorIsoMax;
  int boostMax = 100;
  double modelEquivalentFocal;
  double sensorWidthMm;
  double sensorHeightMm;

  Size photoSize;
  boolean photoNeedsMaxResolution;
  /** The phone lists a full-resolution size but failed to take a picture with it. */
  boolean maxResolutionRefused;
  Size rawSize;
  /** Shortest time between frames while an output of this size is ready. Zero when the phone doesn't say. */
  long photoFrameNs;
  long rawFrameNs;
  Size maxResolutionRawSize;
  boolean maxResolutionSupported;
  Size normalMaxJpegSize;
  final Set<String> defaultJpegSizeKeys = new HashSet<>();

  int maxAfRegions;
  int maxAeRegions;
  int maxAwbRegions;
  int[] availableAfModes = new int[0];
  int[] availableAwbModes = new int[0];
  int[] availableNoiseReductionModes = new int[0];
  int[] availableEdgeModes = new int[0];
  int[] availableOpticalStabilization = new int[0];
  int[] availableVideoStabilization = new int[0];
  int[][] fpsRanges = new int[0][];
  int sensorOrientationForJpeg;

  double[] xyzToSensor(double kelvin) {
    return KelvinMath.between(warmXyzToSensor, daylightXyzToSensor, kelvin);
  }

  /** Some phones publish placeholder matrices that would leave every color as the sensor sees it. */
  boolean needsLightColors() {
    return KelvinMath.isAlmostIdentity(sensorToSrgb(5500));
  }

  /** Turns white balanced sensor colors into linear sRGB. */
  double[] sensorToSrgb(double kelvin) {
    double[] forward = KelvinMath.between(warmForward, daylightForward, kelvin);
    if (forward != null) return KelvinMath.colorTransform(forward, KelvinMath.LINEAR_SRGB_FROM_XYZ_D50);
    double[] toSensor = xyzToSensor(kelvin);
    if (toSensor == null) return KelvinMath.identity3x3();
    // Without a forward matrix the gains have to be taken out again before the way back to XYZ.
    double[] gains = KelvinMath.rggbGains(kelvin, toSensor);
    double[] ungain = {1 / gains[0], 0, 0, 0, 1, 0, 0, 0, 1 / gains[3]};
    return KelvinMath.colorTransform(
        KelvinMath.multiply3x3(KelvinMath.invert3x3(toSensor), ungain), KelvinMath.LINEAR_SRGB_FROM_XYZ_D65);
  }

  boolean physical() {
    return physicalId != null && !physicalId.isEmpty();
  }
}
