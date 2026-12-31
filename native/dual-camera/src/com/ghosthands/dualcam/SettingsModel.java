package com.ghosthands.dualcam;

import java.util.LinkedHashMap;
import java.util.Map;

/** All camera settings as the phone keeps them, plus the rules that limit them to a lens. */
public final class SettingsModel {
  public static final int MIN_BIT_RATE = 500_000;
  public static final int MAX_BIT_RATE = 200_000_000;

  public String lens = "0";
  public int width = 1920;
  public int height = 1080;
  public int fps = 30;
  public int bitRate = 16_000_000;
  public double zoom = 1;
  public boolean isoAuto = true;
  public int iso = 100;
  public boolean shutterAuto = true;
  public long shutterNs = 16_666_667L;
  public double ev;
  /** "auto", "distance" or "point". */
  public String focusKind = "auto";
  public double focusDistance;
  public double focusX = 0.5;
  public double focusY = 0.5;
  public boolean whiteBalanceKelvin;
  public String whiteBalance = "auto";
  public int kelvin = 5500;
  public int torch;
  public String stabilization = "off";
  public boolean lockExposure;
  public boolean lockWhiteBalance;
  public String noiseReduction = "fast";
  public String sharpening = "fast";

  public SettingsModel copy() {
    SettingsModel copy = new SettingsModel();
    copy.lens = lens;
    copy.width = width;
    copy.height = height;
    copy.fps = fps;
    copy.bitRate = bitRate;
    copy.zoom = zoom;
    copy.isoAuto = isoAuto;
    copy.iso = iso;
    copy.shutterAuto = shutterAuto;
    copy.shutterNs = shutterNs;
    copy.ev = ev;
    copy.focusKind = focusKind;
    copy.focusDistance = focusDistance;
    copy.focusX = focusX;
    copy.focusY = focusY;
    copy.whiteBalanceKelvin = whiteBalanceKelvin;
    copy.whiteBalance = whiteBalance;
    copy.kelvin = kelvin;
    copy.torch = torch;
    copy.stabilization = stabilization;
    copy.lockExposure = lockExposure;
    copy.lockWhiteBalance = lockWhiteBalance;
    copy.noiseReduction = noiseReduction;
    copy.sharpening = sharpening;
    return copy;
  }

  /** Limits every value to what the lens can do, the same way the window does. */
  public SettingsModel fit(LensModel lensModel) {
    SettingsModel out = copy();
    out.lens = lensModel.id;
    LensModel.Video known = null;
    for (LensModel.Video entry : lensModel.video) {
      if (entry.width == out.width && entry.height == out.height) {
        known = entry;
        break;
      }
    }
    if (known == null && !lensModel.video.isEmpty()) known = lensModel.video.get(0);
    if (known != null) {
      out.width = known.width;
      out.height = known.height;
      int maxFps = Math.max(1, (int) Math.floor(known.maxFps));
      out.fps = Math.max(1, Math.min(out.fps, maxFps));
    } else {
      out.width = (int) clamp(out.width, 160, 7680);
      out.height = (int) clamp(out.height, 120, 4320);
      out.fps = (int) clamp(out.fps, 1, 240);
    }
    out.bitRate = (int) clamp(out.bitRate, MIN_BIT_RATE, MAX_BIT_RATE);
    out.zoom = clamp(out.zoom, Math.min(lensModel.zoomMin, lensModel.zoomMax), Math.max(lensModel.zoomMin, lensModel.zoomMax));
    out.zoom = clamp(out.zoom, 0.1, 200);
    if (out.isoAuto || !lensModel.manualSensor()) {
      out.isoAuto = true;
    } else {
      out.iso = (int) Math.max(1, Math.round(clamp(out.iso, lensModel.isoMin, lensModel.isoMax)));
    }
    if (out.shutterAuto || !lensModel.manualSensor()) {
      out.shutterAuto = true;
    } else {
      out.shutterNs = Math.max(1, Math.round(clamp(out.shutterNs, lensModel.shutterMinNs, lensModel.shutterMaxNs)));
    }
    boolean autoExposure = out.isoAuto || out.shutterAuto;
    if (!autoExposure || !lensModel.hasEv) {
      out.ev = 0;
    } else {
      out.ev = clamp(out.ev, lensModel.evMin, lensModel.evMax);
    }
    if ("distance".equals(out.focusKind)) {
      if (lensModel.nearestFocus <= 0) {
        out.focusKind = "auto";
      } else {
        out.focusDistance = clamp(out.focusDistance, 0, lensModel.nearestFocus);
      }
    } else if ("point".equals(out.focusKind)) {
      if (!lensModel.focusPoint) {
        out.focusKind = "auto";
      } else {
        out.focusX = clamp(out.focusX, 0, 1);
        out.focusY = clamp(out.focusY, 0, 1);
      }
    } else {
      out.focusKind = "auto";
    }
    if (out.whiteBalanceKelvin) {
      if (lensModel.kelvin) {
        out.kelvin = (int) clamp(Math.round(out.kelvin), 2000, 10000);
      } else {
        out.whiteBalanceKelvin = false;
        out.whiteBalance = "auto";
      }
    } else if (!lensModel.whiteBalance.contains(out.whiteBalance)) {
      out.whiteBalance = "auto";
    }
    out.torch = (int) Math.max(0, Math.min(out.torch, lensModel.torchLevels));
    if (!lensModel.stabilization.contains(out.stabilization)) out.stabilization = "off";
    if (!lensModel.processing.contains(out.noiseReduction)) out.noiseReduction = "fast";
    if (!lensModel.processing.contains(out.sharpening)) out.sharpening = "fast";
    return out;
  }

  public Map<String, Object> toJson() {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("lens", lens);
    out.put("width", width);
    out.put("height", height);
    out.put("fps", fps);
    out.put("bitRate", bitRate);
    out.put("zoom", zoom);
    out.put("iso", isoAuto ? "auto" : (long) iso);
    out.put("shutterNs", shutterAuto ? "auto" : shutterNs);
    out.put("ev", ev);
    if ("distance".equals(focusKind)) {
      out.put("focus", focusDistance);
    } else if ("point".equals(focusKind)) {
      out.put("focus", Json.object("x", focusX, "y", focusY));
    } else {
      out.put("focus", "auto");
    }
    if (whiteBalanceKelvin) {
      out.put("whiteBalance", (long) kelvin);
    } else {
      out.put("whiteBalance", whiteBalance);
    }
    out.put("torch", torch);
    out.put("stabilization", stabilization);
    out.put("lockExposure", lockExposure);
    out.put("lockWhiteBalance", lockWhiteBalance);
    out.put("noiseReduction", noiseReduction);
    out.put("sharpening", sharpening);
    return out;
  }

  static double clamp(double value, double low, double high) {
    if (Double.isNaN(value)) return low;
    return Math.min(high, Math.max(low, value));
  }
}
