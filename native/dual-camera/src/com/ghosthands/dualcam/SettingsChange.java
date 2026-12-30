package com.ghosthands.dualcam;

/** A partial settings change. Only the fields that were sent are present. */
public final class SettingsChange {
  public boolean hasLens;
  public String lens;
  public boolean hasWidth;
  public int width;
  public boolean hasHeight;
  public int height;
  public boolean hasFps;
  public int fps;
  public boolean hasBitRate;
  public int bitRate;
  public boolean hasZoom;
  public double zoom;
  public boolean hasIso;
  public boolean isoAuto;
  public int iso;
  public boolean hasShutter;
  public boolean shutterAuto;
  public long shutterNs;
  public boolean hasEv;
  public double ev;
  public boolean hasFocus;
  public String focusKind;
  public double focusDistance;
  public double focusX;
  public double focusY;
  public boolean hasWhiteBalance;
  public boolean whiteBalanceKelvin;
  public String whiteBalance;
  public int kelvin;
  public boolean hasTorch;
  public int torch;
  public boolean hasStabilization;
  public String stabilization;
  public boolean hasLockExposure;
  public boolean lockExposure;
  public boolean hasLockWhiteBalance;
  public boolean lockWhiteBalance;
  public boolean hasNoiseReduction;
  public String noiseReduction;
  public boolean hasSharpening;
  public String sharpening;

  public SettingsModel applyTo(SettingsModel current) {
    SettingsModel next = current.copy();
    if (hasLens) next.lens = lens;
    if (hasWidth) next.width = width;
    if (hasHeight) next.height = height;
    if (hasFps) next.fps = fps;
    if (hasBitRate) next.bitRate = bitRate;
    if (hasZoom) next.zoom = zoom;
    if (hasIso) {
      next.isoAuto = isoAuto;
      if (!isoAuto) next.iso = iso;
    }
    if (hasShutter) {
      next.shutterAuto = shutterAuto;
      if (!shutterAuto) next.shutterNs = shutterNs;
    }
    if (hasEv) next.ev = ev;
    if (hasFocus) {
      next.focusKind = focusKind;
      if ("distance".equals(focusKind)) {
        next.focusDistance = focusDistance;
      } else if ("point".equals(focusKind)) {
        next.focusX = focusX;
        next.focusY = focusY;
      }
    }
    if (hasWhiteBalance) {
      next.whiteBalanceKelvin = whiteBalanceKelvin;
      if (whiteBalanceKelvin) {
        next.kelvin = kelvin;
      } else {
        next.whiteBalance = whiteBalance;
      }
    }
    if (hasTorch) next.torch = torch;
    if (hasStabilization) next.stabilization = stabilization;
    if (hasLockExposure) next.lockExposure = lockExposure;
    if (hasLockWhiteBalance) next.lockWhiteBalance = lockWhiteBalance;
    if (hasNoiseReduction) next.noiseReduction = noiseReduction;
    if (hasSharpening) next.sharpening = sharpening;
    return next;
  }
}
