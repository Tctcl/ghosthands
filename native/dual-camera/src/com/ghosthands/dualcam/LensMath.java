package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Lens numbers and choices without Android types. */
public final class LensMath {
  public static final double FULL_FRAME_DIAGONAL_MM = 43.266615;

  private LensMath() {}

  /** Focal length on a 35 mm camera, rounded to whole millimetres; 0 when the phone does not say. */
  public static int equivalentMm(double focalLengthMm, double sensorWidthMm, double sensorHeightMm) {
    if (!(focalLengthMm > 0) || !(sensorWidthMm > 0) || !(sensorHeightMm > 0)) return 0;
    double diagonal = Math.sqrt(sensorWidthMm * sensorWidthMm + sensorHeightMm * sensorHeightMm);
    if (!(diagonal > 0)) return 0;
    return (int) Math.round(focalLengthMm * FULL_FRAME_DIAGONAL_MM / diagonal);
  }

  public static final class PhysicalLens {
    public final int index;
    public final String id;
    public final double focalLengthMm;
    public final double sensorWidthMm;
    public final double sensorHeightMm;
    public final double zoomMin;
    public final double zoomMax;
    public final boolean raw;

    public PhysicalLens(
        int index, String id, double focalLengthMm, double sensorWidthMm, double sensorHeightMm,
        double zoomMin, double zoomMax, boolean raw) {
      this.index = index;
      this.id = id;
      this.focalLengthMm = focalLengthMm;
      this.sensorWidthMm = sensorWidthMm;
      this.sensorHeightMm = sensorHeightMm;
      this.zoomMin = zoomMin;
      this.zoomMax = zoomMax;
      this.raw = raw;
    }
  }

  /**
   * Drops physical lenses that only crop another one: same focal length and sensor size.
   * Keeps the one with RAW when one has it, otherwise the one with the wider zoom range.
   */
  public static List<PhysicalLens> filterDuplicatePhysicals(List<PhysicalLens> lenses) {
    if (lenses.isEmpty()) return new ArrayList<>();
    List<List<PhysicalLens>> groups = new ArrayList<>();
    for (PhysicalLens lens : lenses) {
      List<PhysicalLens> match = null;
      for (List<PhysicalLens> group : groups) {
        if (sameSensorAndFocal(group.get(0), lens)) {
          match = group;
          break;
        }
      }
      if (match == null) {
        List<PhysicalLens> group = new ArrayList<>();
        group.add(lens);
        groups.add(group);
      } else {
        match.add(lens);
      }
    }
    List<PhysicalLens> kept = new ArrayList<>();
    for (List<PhysicalLens> group : groups) {
      PhysicalLens best = group.get(0);
      for (int index = 1; index < group.size(); index++) {
        PhysicalLens other = group.get(index);
        if (better(other, best)) best = other;
      }
      kept.add(best);
    }
    kept.sort((left, right) -> Integer.compare(left.index, right.index));
    return kept;
  }

  private static boolean sameSensorAndFocal(PhysicalLens left, PhysicalLens right) {
    double focalTolerance = Math.max(0.01, Math.max(Math.abs(left.focalLengthMm), Math.abs(right.focalLengthMm)) * 0.005);
    double widthTolerance = Math.max(0.02, Math.max(Math.abs(left.sensorWidthMm), Math.abs(right.sensorWidthMm)) * 0.005);
    double heightTolerance = Math.max(0.02, Math.max(Math.abs(left.sensorHeightMm), Math.abs(right.sensorHeightMm)) * 0.005);
    return Math.abs(left.focalLengthMm - right.focalLengthMm) <= focalTolerance
        && Math.abs(left.sensorWidthMm - right.sensorWidthMm) <= widthTolerance
        && Math.abs(left.sensorHeightMm - right.sensorHeightMm) <= heightTolerance;
  }

  private static boolean better(PhysicalLens candidate, PhysicalLens current) {
    if (candidate.raw != current.raw) return candidate.raw;
    double candidateSpan = candidate.zoomMax - candidate.zoomMin;
    double currentSpan = current.zoomMax - current.zoomMin;
    if (candidateSpan != currentSpan) return candidateSpan > currentSpan;
    if (candidate.zoomMax != current.zoomMax) return candidate.zoomMax > current.zoomMax;
    if (candidate.zoomMin != current.zoomMin) return candidate.zoomMin < current.zoomMin;
    return candidate.index < current.index;
  }

  /** The lens id of the picture that was just taken. Only the automatic camera changes lenses by itself. */
  public static String activeLensId(String cameraId, String requestedLensId, String activePhysicalId) {
    if (requestedLensId != null && requestedLensId.matches("\\d{1,4}:\\d{1,4}")) return requestedLensId;
    if (activePhysicalId != null && !activePhysicalId.isEmpty() && activePhysicalId.matches("\\d{1,4}")
        && cameraId != null && cameraId.matches("\\d{1,4}")) {
      return cameraId + ":" + activePhysicalId;
    }
    if (requestedLensId != null && requestedLensId.matches("\\d{1,4}(?::\\d{1,4})?")) return requestedLensId;
    if (cameraId != null && cameraId.matches("\\d{1,4}")) return cameraId;
    return "0";
  }

  /** Maps Camera2's CONTROL_AF_STATE code to the measured focus state. */
  public static String focusState(Integer afState) {
    if (afState == null) return "idle";
    return switch (afState) {
      case 1, 3 -> "searching";
      case 2, 4 -> "focused";
      case 5, 6 -> "failed";
      default -> "idle";
    };
  }

  public static int torchLevels(boolean hasMaximumLevel, int maximumLevel, boolean flashAvailable) {
    if (hasMaximumLevel) return Math.max(0, maximumLevel);
    return flashAvailable ? 1 : 0;
  }

  public static List<String> stabilization(boolean optical, boolean video, boolean strong) {
    List<String> out = new ArrayList<>();
    out.add("off");
    if (optical) out.add("optical");
    if (video) out.add("video");
    if (strong) out.add("strong");
    return out;
  }

  /** Modes that both noise reduction and edge enhancement support: 0 off, 1 fast, 2 high quality. */
  public static List<String> processing(Set<Integer> noiseModes, Set<Integer> edgeModes) {
    List<String> out = new ArrayList<>();
    int[] values = {0, 1, 2};
    String[] names = {"off", "fast", "high"};
    for (int index = 0; index < values.length; index++) {
      if (noiseModes.contains(values[index]) && edgeModes.contains(values[index])) out.add(names[index]);
    }
    if (out.isEmpty()) out.add("fast");
    return out;
  }
}
