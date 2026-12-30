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
  double[] kelvinXyzToSensor;
  double[] kelvinTransform;
  double modelEquivalentFocal;
  double sensorWidthMm;
  double sensorHeightMm;

  Size photoSize;
  boolean photoNeedsMaxResolution;
  Size rawSize;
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

  boolean physical() {
    return physicalId != null && !physicalId.isEmpty();
  }
}
