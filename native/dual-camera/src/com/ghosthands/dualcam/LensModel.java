package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A lens as the phone reports it to the PC. Plain Java so the calculations can be tested. */
public final class LensModel {
  public static final class Video {
    public final int width;
    public final int height;
    public final double maxFps;

    public Video(int width, int height, double maxFps) {
      this.width = width;
      this.height = height;
      this.maxFps = maxFps;
    }
  }

  public static final class Size {
    public final int width;
    public final int height;

    public Size(int width, int height) {
      this.width = width;
      this.height = height;
    }
  }

  public String id = "";
  public String facing = "back";
  public boolean automatic;
  public double equivalentMm;
  public double aperture;
  public double zoomMin = 1;
  public double zoomMax = 1;
  public boolean hasManualSensor;
  public double isoMin;
  public double isoMax;
  public double shutterMinNs;
  public double shutterMaxNs;
  public boolean hasEv;
  public double evMin;
  public double evMax;
  public double evStep = 1;
  public double nearestFocus;
  public boolean focusPoint;
  public List<String> whiteBalance = new ArrayList<>();
  public boolean kelvin;
  public List<String> stabilization = new ArrayList<>();
  public List<String> processing = new ArrayList<>();
  public int torchLevels;
  public boolean raw;
  public List<Video> video = new ArrayList<>();
  public List<Size> photo = new ArrayList<>();

  public boolean manualSensor() {
    return hasManualSensor && isoMax >= isoMin && shutterMaxNs >= shutterMinNs;
  }

  public Map<String, Object> toJson() {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", id);
    out.put("facing", facing);
    out.put("automatic", automatic);
    out.put("equivalentMm", (long) Math.round(equivalentMm));
    out.put("aperture", aperture);
    out.put("zoom", Json.list(zoomMin, zoomMax));
    if (hasManualSensor) {
      out.put("iso", Json.list(isoMin, isoMax));
      out.put("shutterNs", Json.list(shutterMinNs, shutterMaxNs));
    }
    if (hasEv) {
      out.put("ev", Json.object("min", evMin, "max", evMax, "step", evStep));
    }
    out.put("nearestFocus", nearestFocus);
    out.put("focusPoint", focusPoint);
    out.put("whiteBalance", new ArrayList<>(whiteBalance));
    out.put("kelvin", kelvin);
    out.put("stabilization", new ArrayList<>(stabilization));
    out.put("processing", new ArrayList<>(processing));
    out.put("torchLevels", torchLevels);
    out.put("raw", raw);
    List<Object> videoJson = new ArrayList<>();
    for (Video entry : video) {
      videoJson.add(Json.object("width", entry.width, "height", entry.height, "maxFps", wholeOrDecimal(entry.maxFps)));
    }
    out.put("video", videoJson);
    List<Object> photoJson = new ArrayList<>();
    for (Size entry : photo) {
      photoJson.add(Json.object("width", entry.width, "height", entry.height));
    }
    out.put("photo", photoJson);
    return out;
  }

  private static Object wholeOrDecimal(double value) {
    if (value == Math.rint(value) && Math.abs(value) < 1e15) return (long) value;
    return value;
  }
}
