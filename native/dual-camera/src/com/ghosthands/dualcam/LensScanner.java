package com.ghosthands.dualcam;

import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import android.os.Build;
import android.util.Range;
import android.util.Rational;
import android.util.Size;
import android.util.SizeF;

import java.lang.reflect.Array;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Reads every lens and its limits from Camera2, using the pure calculations for the numbers. */
final class LensScanner {
  static final class Catalog {
    final List<LensModel> models;
    final Map<String, LensHandle> handles;
    final List<LensHandle> orderedHandles;

    Catalog(List<LensModel> models, Map<String, LensHandle> handles, List<LensHandle> orderedHandles) {
      this.models = models;
      this.handles = handles;
      this.orderedHandles = orderedHandles;
    }

    LensHandle find(String lensId) {
      return handles.get(lensId);
    }
  }

  private static final class Candidate {
    final int order;
    final LensHandle handle;
    final LensMath.PhysicalLens physical;
    final boolean dedupe;

    Candidate(int order, LensHandle handle, LensMath.PhysicalLens physical, boolean dedupe) {
      this.order = order;
      this.handle = handle;
      this.physical = physical;
      this.dedupe = dedupe;
    }
  }

  private LensScanner() {}

  static Catalog scan(CameraManager manager) throws Exception {
    String[] cameraIds = manager.getCameraIdList();
    List<Candidate> all = new ArrayList<>();
    Map<String, Integer> encoderFps = new HashMap<>();
    int order = 0;
    for (String cameraId : cameraIds) {
      CameraCharacteristics logical = manager.getCameraCharacteristics(cameraId);
      Set<String> physicalIds = physicalIds(logical);
      boolean logicalMulti = !physicalIds.isEmpty();
      int cameraOrder = order++;
      LensHandle mainHandle = buildHandle(cameraId, null, logical, logical, logicalMulti, encoderFps);
      all.add(new Candidate(cameraOrder, mainHandle, null, false));

      List<Candidate> dedupeCandidates = new ArrayList<>();
      List<Candidate> undeduped = new ArrayList<>();
      List<String> sortedPhysical = new ArrayList<>(physicalIds);
      sortedPhysical.sort(Comparator.comparingInt(LensScanner::numericId));
      int physicalOrder = 0;
      for (String physicalId : sortedPhysical) {
        CameraCharacteristics physicalChars = null;
        try {
          physicalChars = manager.getCameraCharacteristics(physicalId);
        } catch (Throwable ignored) {
          // Some devices hide the individual characteristics; use the logical ones as a fallback.
        }
        CameraCharacteristics lensChars = physicalChars != null ? physicalChars : logical;
        LensHandle physicalHandle = buildHandle(cameraId, physicalId, logical, lensChars, false, encoderFps);
        LensMath.PhysicalLens physical = new LensMath.PhysicalLens(
            physicalOrder++, physicalId, physicalHandle.modelEquivalentFocal, physicalHandle.sensorWidthMm,
            physicalHandle.sensorHeightMm, physicalHandle.model.zoomMin, physicalHandle.model.zoomMax, physicalHandle.model.raw);
        Candidate candidate = new Candidate(cameraOrder * 1000 + physicalOrder, physicalHandle, physical, physicalChars != null);
        if (physicalChars != null) {
          dedupeCandidates.add(candidate);
        } else {
          undeduped.add(candidate);
        }
      }
      List<LensMath.PhysicalLens> physicalList = new ArrayList<>();
      for (Candidate candidate : dedupeCandidates) physicalList.add(candidate.physical);
      List<LensMath.PhysicalLens> kept = LensMath.filterDuplicatePhysicals(physicalList);
      Set<String> keptIds = new HashSet<>();
      for (LensMath.PhysicalLens physical : kept) keptIds.add(physical.id);
      for (Candidate candidate : dedupeCandidates) {
        if (keptIds.contains(candidate.physical.id)) all.add(candidate);
      }
      all.addAll(undeduped);
    }

    // Main lens first on each side, then the other lenses ordered by their focal length.
    Map<String, Candidate> mainByFacing = new HashMap<>();
    for (Candidate candidate : all) {
      String facing = candidate.handle.model.facing;
      Candidate current = mainByFacing.get(facing);
      if (current == null) {
        mainByFacing.put(facing, candidate);
      } else if (candidate.handle.model.automatic && !current.handle.model.automatic) {
        mainByFacing.put(facing, candidate);
      } else if (candidate.handle.model.automatic == current.handle.model.automatic
          && candidate.order < current.order) {
        mainByFacing.put(facing, candidate);
      }
    }
    all.sort((left, right) -> {
      int facingCompare = Integer.compare(facingRank(left.handle.model.facing), facingRank(right.handle.model.facing));
      if (facingCompare != 0) return facingCompare;
      boolean leftMain = mainByFacing.get(left.handle.model.facing) == left;
      boolean rightMain = mainByFacing.get(right.handle.model.facing) == right;
      if (leftMain != rightMain) return leftMain ? -1 : 1;
      int mmCompare = Double.compare(left.handle.model.equivalentMm, right.handle.model.equivalentMm);
      if (mmCompare != 0) return mmCompare;
      int orderCompare = Integer.compare(left.order, right.order);
      if (orderCompare != 0) return orderCompare;
      return Integer.compare(numericId(left.handle.physicalId), numericId(right.handle.physicalId));
    });

    List<LensModel> models = new ArrayList<>();
    Map<String, LensHandle> handles = new LinkedHashMap<>();
    List<LensHandle> ordered = new ArrayList<>();
    for (Candidate candidate : all) {
      models.add(candidate.handle.model);
      handles.put(candidate.handle.lensId, candidate.handle);
      ordered.add(candidate.handle);
    }
    return new Catalog(Collections.unmodifiableList(models), Collections.unmodifiableMap(handles), Collections.unmodifiableList(ordered));
  }

  private static LensHandle buildHandle(
      String cameraId, String physicalId, CameraCharacteristics logical, CameraCharacteristics lens,
      boolean logicalMulti, Map<String, Integer> encoderFps) {
    LensHandle handle = new LensHandle();
    handle.lensId = physicalId == null ? cameraId : cameraId + ":" + physicalId;
    handle.cameraId = cameraId;
    handle.physicalId = physicalId;
    handle.logicalCharacteristics = logical;
    handle.characteristics = lens;
    LensModel model = new LensModel();
    model.id = handle.lensId;
    handle.model = model;

    Integer facing = firstNonNull(lens.get(CameraCharacteristics.LENS_FACING), logical.get(CameraCharacteristics.LENS_FACING));
    String facingName = facing == null ? "back"
        : facing == CameraCharacteristics.LENS_FACING_FRONT ? "front"
        : facing == CameraCharacteristics.LENS_FACING_BACK ? "back" : "external";
    model.facing = facingName;
    handle.front = "front".equals(facingName);
    model.automatic = physicalId == null && logicalMulti;

    float[] focalLengths = firstNonNull(
        lens.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS),
        logical.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS));
    float focal = focalLengths != null && focalLengths.length > 0 ? focalLengths[0] : 0f;
    SizeF sensorSize = firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE),
        logical.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE));
    double sensorWidth = sensorSize != null ? sensorSize.getWidth() : 0;
    double sensorHeight = sensorSize != null ? sensorSize.getHeight() : 0;
    handle.modelEquivalentFocal = focal;
    handle.sensorWidthMm = sensorWidth;
    handle.sensorHeightMm = sensorHeight;
    model.equivalentMm = LensMath.equivalentMm(focal, sensorWidth, sensorHeight);

    float[] apertures = firstNonNull(
        lens.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES),
        logical.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES));
    model.aperture = apertures != null && apertures.length > 0 ? apertures[0] : 0;

    Range<Float> zoomRange = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE),
        logical.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE));
    if (zoomRange != null) {
      model.zoomMin = zoomRange.getLower();
      model.zoomMax = zoomRange.getUpper();
      handle.supportsZoomRatio = true;
    } else {
      model.zoomMin = 1;
      Float maxDigital = firstNonNull(
          lens.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM),
          logical.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM));
      model.zoomMax = maxDigital != null && maxDigital >= 1f ? maxDigital : 1;
      handle.supportsZoomRatio = logical.getAvailableCaptureRequestKeys().contains(CaptureRequest.CONTROL_ZOOM_RATIO);
      if (!handle.supportsZoomRatio) model.zoomMin = 1;
    }
    if (model.zoomMax < model.zoomMin) {
      double swap = model.zoomMin;
      model.zoomMin = model.zoomMax;
      model.zoomMax = swap;
    }

    int[] capabilities = firstNonNull(
        lens.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES),
        logical.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES));
    Set<Integer> capabilitySet = intSet(capabilities);
    handle.supportsManualSensor = capabilitySet.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR);
    handle.supportsManualPostProcessing =
        capabilitySet.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_POST_PROCESSING);
    handle.hasRawCapability = capabilitySet.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_RAW);
    model.hasManualSensor = handle.supportsManualSensor;
    if (handle.supportsManualSensor) {
      Range<Integer> sensitivity = firstNonNull(
          lens.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE),
          logical.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE));
      Range<Long> exposure = firstNonNull(
          lens.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE),
          logical.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE));
      if (sensitivity != null && exposure != null) {
        model.isoMin = sensitivity.getLower();
        Range<Integer> boost = firstNonNull(
            lens.get(CameraCharacteristics.CONTROL_POST_RAW_SENSITIVITY_BOOST_RANGE),
            logical.get(CameraCharacteristics.CONTROL_POST_RAW_SENSITIVITY_BOOST_RANGE));
        handle.sensorIsoMax = sensitivity.getUpper();
        handle.boostMax = boost == null ? 100 : boost.getUpper();
        model.isoMax = ExposureMath.highestIso(handle.sensorIsoMax, handle.boostMax);
        model.shutterMinNs = exposure.getLower();
        model.shutterMaxNs = exposure.getUpper();
      } else {
        model.hasManualSensor = false;
      }
    }

    handle.fpsRanges = fpsRanges(firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES),
        logical.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)));

    Range<Integer> compensation = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE),
        logical.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE));
    Rational step = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP),
        logical.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP));
    if (compensation != null && step != null && step.doubleValue() > 0) {
      double stepValue = step.doubleValue();
      model.hasEv = true;
      model.evStep = stepValue;
      model.evMin = compensation.getLower() * stepValue;
      model.evMax = compensation.getUpper() * stepValue;
    }

    Float nearestFocus = firstNonNull(
        lens.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE),
        logical.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE));
    model.nearestFocus = nearestFocus != null && Float.isFinite(nearestFocus) && nearestFocus > 0 ? nearestFocus : 0;
    Integer maxRegionsAf = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF),
        logical.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF));
    handle.maxAfRegions = maxRegionsAf == null ? 0 : Math.max(0, maxRegionsAf);
    Integer maxRegionsAe = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE),
        logical.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE));
    handle.maxAeRegions = maxRegionsAe == null ? 0 : Math.max(0, maxRegionsAe);
    Integer maxRegionsAwb = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AWB),
        logical.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AWB));
    handle.maxAwbRegions = maxRegionsAwb == null ? 0 : Math.max(0, maxRegionsAwb);
    model.focusPoint = handle.maxAfRegions > 0;

    int[] awbModes = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AWB_AVAILABLE_MODES),
        logical.get(CameraCharacteristics.CONTROL_AWB_AVAILABLE_MODES));
    handle.availableAwbModes = awbModes == null ? new int[0] : awbModes;
    model.whiteBalance = whiteBalancePresets(handle.availableAwbModes);

    int[] oisModes = firstNonNull(
        lens.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION),
        logical.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION));
    int[] videoStabModes = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES),
        logical.get(CameraCharacteristics.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES));
    handle.availableOpticalStabilization = oisModes == null ? new int[0] : oisModes;
    handle.availableVideoStabilization = videoStabModes == null ? new int[0] : videoStabModes;
    boolean optical = contains(handle.availableOpticalStabilization, CameraCharacteristics.LENS_OPTICAL_STABILIZATION_MODE_ON);
    boolean video = contains(handle.availableVideoStabilization, CameraCharacteristics.CONTROL_VIDEO_STABILIZATION_MODE_ON);
    boolean strong = contains(handle.availableVideoStabilization, CameraCharacteristics.CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION);
    model.stabilization = LensMath.stabilization(optical, video, strong);

    int[] noiseModes = firstNonNull(
        lens.get(CameraCharacteristics.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES),
        logical.get(CameraCharacteristics.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES));
    int[] edgeModes = firstNonNull(
        lens.get(CameraCharacteristics.EDGE_AVAILABLE_EDGE_MODES),
        logical.get(CameraCharacteristics.EDGE_AVAILABLE_EDGE_MODES));
    handle.availableNoiseReductionModes = noiseModes == null ? new int[0] : noiseModes;
    handle.availableEdgeModes = edgeModes == null ? new int[0] : edgeModes;
    model.processing = LensMath.processing(processingSet(handle.availableNoiseReductionModes), processingSet(handle.availableEdgeModes));

    int[] afModes = firstNonNull(
        lens.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES),
        logical.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES));
    handle.availableAfModes = afModes == null ? new int[0] : afModes;

    Boolean flashAvailable = firstNonNull(
        lens.get(CameraCharacteristics.FLASH_INFO_AVAILABLE),
        logical.get(CameraCharacteristics.FLASH_INFO_AVAILABLE));
    handle.hasFlash = flashAvailable != null && flashAvailable;
    Object maxLevel = AndroidKeys.characteristic(lens, "FLASH_INFO_STRENGTH_MAXIMUM_LEVEL");
    if (!(maxLevel instanceof Integer)) {
      maxLevel = AndroidKeys.characteristic(logical, "FLASH_INFO_STRENGTH_MAXIMUM_LEVEL");
    }
    model.torchLevels = maxLevel instanceof Integer maximum
        ? LensMath.torchLevels(true, maximum, handle.hasFlash)
        : LensMath.torchLevels(false, 1, handle.hasFlash);

    model.kelvin = handle.supportsManualPostProcessing;
    Range<Integer> cct = null;
    Object cctValue = AndroidKeys.characteristic(logical, "COLOR_CORRECTION_COLOR_TEMPERATURE_RANGE");
    if (cctValue instanceof Range<?> rawRange) {
      try {
        @SuppressWarnings("unchecked")
        Range<Integer> typed = (Range<Integer>) rawRange;
        cct = typed;
      } catch (Throwable ignored) {
        cct = null;
      }
    }
    handle.cctRange = cct;
    int[] colorModes = firstNonNull(
        lens.get(CameraCharacteristics.COLOR_CORRECTION_AVAILABLE_MODES),
        logical.get(CameraCharacteristics.COLOR_CORRECTION_AVAILABLE_MODES));
    Integer cctMode = AndroidKeys.metadataInt("COLOR_CORRECTION_MODE_CCT");
    handle.supportsCct = cct != null
        && AndroidKeys.hasRequestKey(logical, "COLOR_CORRECTION_COLOR_TEMPERATURE")
        && colorModes != null && cctMode != null && contains(colorModes, cctMode);

    Rect active = firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE),
        logical.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE));
    if (active != null) handle.activeArray = active;
    Integer orientation = firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_ORIENTATION),
        logical.get(CameraCharacteristics.SENSOR_ORIENTATION));
    handle.sensorOrientation = orientation == null ? 0 : orientation;
    handle.sensorOrientationForJpeg = handle.sensorOrientation;

    android.hardware.camera2.params.StreamConfigurationMap streamMap = AndroidKeys.characteristic(
        lens, "SCALER_STREAM_CONFIGURATION_MAP") instanceof android.hardware.camera2.params.StreamConfigurationMap found
        ? found : logical.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    android.hardware.camera2.params.StreamConfigurationMap maxResMap = null;
    if (streamMap == null) {
      streamMap = logical.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    }
    if (Build.VERSION.SDK_INT >= 31) {
      Object maxValue = AndroidKeys.characteristic(lens, "SCALER_STREAM_CONFIGURATION_MAP_MAXIMUM_RESOLUTION");
      if (!(maxValue instanceof android.hardware.camera2.params.StreamConfigurationMap)) {
        maxValue = AndroidKeys.characteristic(logical, "SCALER_STREAM_CONFIGURATION_MAP_MAXIMUM_RESOLUTION");
      }
      if (maxValue instanceof android.hardware.camera2.params.StreamConfigurationMap) {
        maxResMap = (android.hardware.camera2.params.StreamConfigurationMap) maxValue;
      }
    }
    handle.maxResolutionSupported = maxResMap != null;

    if (streamMap != null) {
      Size[] rawSizes = streamMap.getOutputSizes(ImageFormat.RAW_SENSOR);
      Size rawLargest = largest(rawSizes);
      handle.rawSize = rawLargest;
      handle.rawAvailable = handle.hasRawCapability && rawLargest != null;
      model.raw = handle.rawAvailable;
      if (rawLargest != null) handle.rawFrameNs = streamMap.getOutputMinFrameDuration(ImageFormat.RAW_SENSOR, rawLargest);

      Set<String> defaultJpegKeys = new LinkedHashSet<>();
      List<LensModel.Size> photoCandidates = new ArrayList<>();
      Size[] normalJpeg = streamMap.getOutputSizes(ImageFormat.JPEG);
      addPhotoSizes(photoCandidates, defaultJpegKeys, normalJpeg);
      Size[] highResJpeg = streamMap.getHighResolutionOutputSizes(ImageFormat.JPEG);
      addPhotoSizes(photoCandidates, defaultJpegKeys, highResJpeg);
      handle.defaultJpegSizeKeys.addAll(defaultJpegKeys);
      handle.normalMaxJpegSize = largestFromModel(photoCandidates);

      if (maxResMap != null) {
        Size[] maxJpeg = maxResMap.getOutputSizes(ImageFormat.JPEG);
        if (maxJpeg != null) {
          for (Size size : maxJpeg) {
            String key = size.getWidth() + "x" + size.getHeight();
            if (defaultJpegKeys.contains(key)) continue;
            if (!worksInNormalSession(logical, size, capabilitySet)) continue;
            if (!photoCandidates.isEmpty() && containsModelSize(photoCandidates, size)) continue;
            photoCandidates.add(new LensModel.Size(size.getWidth(), size.getHeight()));
          }
        }
        Size[] maxRaw = maxResMap.getOutputSizes(ImageFormat.RAW_SENSOR);
        handle.maxResolutionRawSize = largest(maxRaw);
      }
      model.photo = MediaMath.largestPhotoSizes(photoCandidates, 3);
      if (!model.photo.isEmpty()) {
        LensModel.Size first = model.photo.get(0);
        handle.photoSize = new Size(first.width, first.height);
        handle.photoNeedsMaxResolution = !defaultJpegKeys.contains(first.width + "x" + first.height);
        if (!handle.photoNeedsMaxResolution) {
          handle.photoFrameNs = streamMap.getOutputMinFrameDuration(ImageFormat.JPEG, handle.photoSize);
        }
      }

      model.video = buildVideo(streamMap, handle.fpsRanges, encoderFps);
    }

    readCalibration(handle, lens, logical);
    return handle;
  }

  private static int[][] fpsRanges(Range<Integer>[] ranges) {
    if (ranges == null) return new int[0][];
    int[][] out = new int[ranges.length][];
    for (int index = 0; index < ranges.length; index++) out[index] = new int[] {ranges[index].getLower(), ranges[index].getUpper()};
    return out;
  }

  private static List<LensModel.Video> buildVideo(
      android.hardware.camera2.params.StreamConfigurationMap streamMap, int[][] fpsRanges,
      Map<String, Integer> encoderFps) {
    Size[] mediaCodecSizes = streamMap.getOutputSizes(android.media.MediaCodec.class);
    Set<String> present = new HashSet<>();
    if (mediaCodecSizes != null) {
      for (Size size : mediaCodecSizes) present.add(size.getWidth() + "x" + size.getHeight());
    }
    int maxUpper = 0;
    for (int[] range : fpsRanges) maxUpper = Math.max(maxUpper, range[1]);
    if (maxUpper <= 0) maxUpper = 30;
    List<MediaMath.VideoInput> inputs = new ArrayList<>();
    for (int[] candidate : MediaMath.COMMON_VIDEO_SIZES) {
      int width = candidate[0];
      int height = candidate[1];
      Size size = new Size(width, height);
      boolean inMap = present.contains(width + "x" + height);
      long minDuration = inMap ? streamMap.getOutputMinFrameDuration(android.media.MediaCodec.class, size) : 0;
      String key = width + "x" + height;
      Integer cached = encoderFps.get(key);
      int encoder = cached != null ? cached : encoderMaxFps(width, height);
      encoderFps.put(key, encoder);
      inputs.add(new MediaMath.VideoInput(width, height, inMap, minDuration, maxUpper, encoder));
    }
    return MediaMath.videoSizes(inputs);
  }

  private static int encoderMaxFps(int width, int height) {
    int best = 0;
    try {
      MediaCodecInfo[] infos = new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
      for (MediaCodecInfo info : infos) {
        if (info == null || !info.isEncoder()) continue;
        if (!Arrays.asList(info.getSupportedTypes()).contains(MediaFormat.MIMETYPE_VIDEO_AVC)) continue;
        try {
          MediaCodecInfo.CodecCapabilities capabilities = info.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC);
          MediaCodecInfo.VideoCapabilities video = capabilities.getVideoCapabilities();
          if (video == null || !video.isSizeSupported(width, height)) continue;
          Range<Double> rates = video.getSupportedFrameRatesFor(width, height);
          double upper = rates != null ? rates.getUpper() : video.getSupportedFrameRates().getUpper();
          if (Double.isFinite(upper) && upper >= 1) {
            int fps = (int) Math.floor(Math.min(240, upper) + 1e-3);
            if (fps > best) best = fps;
          }
        } catch (Throwable ignored) {
          // Try the next encoder.
        }
      }
    } catch (Throwable ignored) {
      // No codec list means no video size can be offered.
    }
    return best;
  }

  private static boolean worksInNormalSession(
      CameraCharacteristics characteristics, Size size, Set<Integer> capabilitySet) {
    if (Build.VERSION.SDK_INT >= 33) {
      for (String field : new String[] {
          "SCALER_MANDATORY_STREAM_COMBINATIONS", "SCALER_MANDATORY_MAXIMUM_RESOLUTION_STREAM_COMBINATIONS"
      }) {
        Object combinations = AndroidKeys.characteristic(characteristics, field);
        if (mandatoryCombinationHasJpeg(combinations, size)) return true;
      }
      return false;
    }
    if (Build.VERSION.SDK_INT >= 31) {
      return capabilitySet.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_ULTRA_HIGH_RESOLUTION_SENSOR);
    }
    return false;
  }

  private static boolean mandatoryCombinationHasJpeg(Object combinations, Size wanted) {
    if (combinations == null || !combinations.getClass().isArray()) return false;
    int length = Array.getLength(combinations);
    for (int index = 0; index < length; index++) {
      Object combination = Array.get(combinations, index);
      if (combination == null) continue;
      try {
        Method reprocessable = combination.getClass().getMethod("isReprocessable");
        Object reprocess = reprocessable.invoke(combination);
        if (Boolean.TRUE.equals(reprocess)) continue;
        Method getStreams = combination.getClass().getMethod("getStreamsInformation");
        Object streamsObj = getStreams.invoke(combination);
        if (!(streamsObj instanceof List<?> streams)) continue;
        for (Object stream : streams) {
          if (stream == null) continue;
          Method getFormat = stream.getClass().getMethod("getFormat");
          Object format = getFormat.invoke(stream);
          if (!(format instanceof Integer) || (Integer) format != ImageFormat.JPEG) continue;
          Method isInput = stream.getClass().getMethod("isInput");
          if (Boolean.TRUE.equals(isInput.invoke(stream))) continue;
          Method getSizes = stream.getClass().getMethod("getAvailableSizes");
          Object sizesObj = getSizes.invoke(stream);
          if (!(sizesObj instanceof List<?> sizes)) continue;
          for (Object entry : sizes) {
            if (entry instanceof Size value && value.getWidth() == wanted.getWidth() && value.getHeight() == wanted.getHeight()) {
              return true;
            }
          }
        }
      } catch (Throwable ignored) {
        // A combination we cannot read is not proof that the size works.
      }
    }
    return false;
  }

  private static void readCalibration(LensHandle handle, CameraCharacteristics lens, CameraCharacteristics logical) {
    // A phone may name its two lights in either order. 21 is D65, 17 is standard light A.
    Integer first = firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_REFERENCE_ILLUMINANT1),
        logical.get(CameraCharacteristics.SENSOR_REFERENCE_ILLUMINANT1));
    boolean firstIsDaylight = first != null && first == CameraCharacteristics.SENSOR_REFERENCE_ILLUMINANT1_D65;
    double[] xyz1 = xyzToSensor(lens, logical,
        CameraCharacteristics.SENSOR_COLOR_TRANSFORM1, CameraCharacteristics.SENSOR_CALIBRATION_TRANSFORM1);
    double[] xyz2 = xyzToSensor(lens, logical,
        CameraCharacteristics.SENSOR_COLOR_TRANSFORM2, CameraCharacteristics.SENSOR_CALIBRATION_TRANSFORM2);
    double[] forward1 = toMatrix(firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_FORWARD_MATRIX1), logical.get(CameraCharacteristics.SENSOR_FORWARD_MATRIX1)));
    double[] forward2 = toMatrix(firstNonNull(
        lens.get(CameraCharacteristics.SENSOR_FORWARD_MATRIX2), logical.get(CameraCharacteristics.SENSOR_FORWARD_MATRIX2)));
    handle.warmXyzToSensor = firstIsDaylight ? xyz2 : xyz1;
    handle.daylightXyzToSensor = firstIsDaylight ? xyz1 : xyz2;
    handle.warmForward = firstIsDaylight ? forward2 : forward1;
    handle.daylightForward = firstIsDaylight ? forward1 : forward2;
  }

  private static double[] xyzToSensor(
      CameraCharacteristics lens, CameraCharacteristics logical,
      CameraCharacteristics.Key<android.hardware.camera2.params.ColorSpaceTransform> color,
      CameraCharacteristics.Key<android.hardware.camera2.params.ColorSpaceTransform> calibration) {
    double[] colorMatrix = toMatrix(firstNonNull(lens.get(color), logical.get(color)));
    if (colorMatrix == null) return null;
    double[] calibrationMatrix = toMatrix(firstNonNull(lens.get(calibration), logical.get(calibration)));
    return calibrationMatrix == null ? colorMatrix : KelvinMath.multiply3x3(calibrationMatrix, colorMatrix);
  }

  static double[] toMatrix(android.hardware.camera2.params.ColorSpaceTransform transform) {
    if (transform == null) return null;
    Rational[] elements = new Rational[9];
    transform.copyElements(elements, 0);
    double[] out = new double[9];
    for (int index = 0; index < 9; index++) {
      Rational value = elements[index];
      if (value == null || value.getDenominator() == 0) return null;
      out[index] = (double) value.getNumerator() / (double) value.getDenominator();
    }
    return out;
  }

  private static List<String> whiteBalancePresets(int[] availableModes) {
    List<String> out = new ArrayList<>();
    if (availableModes == null || availableModes.length == 0) {
      out.add("auto");
      return out;
    }
    int[] modes = {
        CameraCharacteristics.CONTROL_AWB_MODE_AUTO,
        CameraCharacteristics.CONTROL_AWB_MODE_INCANDESCENT,
        CameraCharacteristics.CONTROL_AWB_MODE_FLUORESCENT,
        CameraCharacteristics.CONTROL_AWB_MODE_WARM_FLUORESCENT,
        CameraCharacteristics.CONTROL_AWB_MODE_DAYLIGHT,
        CameraCharacteristics.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT,
        CameraCharacteristics.CONTROL_AWB_MODE_TWILIGHT,
        CameraCharacteristics.CONTROL_AWB_MODE_SHADE
    };
    for (int index = 0; index < ProProtocol.WHITE_BALANCE_PRESETS.size() && index < modes.length; index++) {
      if (contains(availableModes, modes[index])) out.add(ProProtocol.WHITE_BALANCE_PRESETS.get(index));
    }
    return out;
  }

  private static Set<Integer> processingSet(int[] modes) {
    Set<Integer> out = new HashSet<>();
    if (modes == null) return out;
    for (int mode : modes) {
      if (mode == CameraCharacteristics.NOISE_REDUCTION_MODE_OFF || mode == CameraCharacteristics.EDGE_MODE_OFF) out.add(0);
      else if (mode == CameraCharacteristics.NOISE_REDUCTION_MODE_FAST || mode == CameraCharacteristics.EDGE_MODE_FAST) out.add(1);
      else if (mode == CameraCharacteristics.NOISE_REDUCTION_MODE_HIGH_QUALITY
          || mode == CameraCharacteristics.EDGE_MODE_HIGH_QUALITY) out.add(2);
    }
    return out;
  }

  private static Set<Integer> intSet(int[] values) {
    Set<Integer> out = new HashSet<>();
    if (values != null) {
      for (int value : values) out.add(value);
    }
    return out;
  }

  private static boolean contains(int[] values, int wanted) {
    if (values == null) return false;
    for (int value : values) {
      if (value == wanted) return true;
    }
    return false;
  }

  private static Set<String> physicalIds(CameraCharacteristics characteristics) {
    try {
      Set<String> ids = characteristics.getPhysicalCameraIds();
      return ids == null ? Collections.emptySet() : ids;
    } catch (Throwable ignored) {
      return Collections.emptySet();
    }
  }

  private static void addPhotoSizes(List<LensModel.Size> out, Set<String> keys, Size[] sizes) {
    if (sizes == null) return;
    for (Size size : sizes) {
      if (size == null || size.getWidth() <= 0 || size.getHeight() <= 0) continue;
      String key = size.getWidth() + "x" + size.getHeight();
      if (keys.add(key)) out.add(new LensModel.Size(size.getWidth(), size.getHeight()));
    }
  }

  private static boolean containsModelSize(List<LensModel.Size> sizes, Size wanted) {
    for (LensModel.Size size : sizes) {
      if (size.width == wanted.getWidth() && size.height == wanted.getHeight()) return true;
    }
    return false;
  }

  private static Size largest(Size[] sizes) {
    Size best = null;
    if (sizes == null) return null;
    for (Size size : sizes) {
      if (size == null) continue;
      if (best == null || (long) size.getWidth() * size.getHeight() > (long) best.getWidth() * best.getHeight()) best = size;
    }
    return best;
  }

  private static Size largestFromModel(List<LensModel.Size> sizes) {
    Size best = null;
    for (LensModel.Size size : sizes) {
      Size candidate = new Size(size.width, size.height);
      if (best == null || (long) size.width * size.height > (long) best.getWidth() * best.getHeight()) best = candidate;
    }
    return best;
  }

  private static int facingRank(String facing) {
    if ("back".equals(facing)) return 0;
    if ("front".equals(facing)) return 1;
    return 2;
  }

  private static int numericId(String id) {
    if (id == null) return Integer.MAX_VALUE;
    try {
      return Integer.parseInt(id);
    } catch (NumberFormatException error) {
      return Integer.MAX_VALUE;
    }
  }

  private static <T> T firstNonNull(T first, T second) {
    return first != null ? first : second;
  }
}
