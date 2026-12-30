package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Parsing and building of the JSON messages on the control socket. */
public final class ProProtocol {
  public static final int TYPE_JSON = 0x4a;
  public static final int TYPE_PHOTO = 0x50;
  public static final int MAX_JSON_BYTES = 64 * 1024;
  public static final int MAX_PHOTO_BYTES = 128 * 1024 * 1024;
  public static final List<String> WHITE_BALANCE_PRESETS =
      List.of("auto", "incandescent", "fluorescent", "warm-fluorescent", "daylight", "cloudy", "twilight", "shade");
  public static final List<String> STABILIZATION_MODES = List.of("off", "optical", "video", "strong");
  public static final List<String> PROCESSING_MODES = List.of("off", "fast", "high");

  private static final Pattern LENS_ID = Pattern.compile("^\\d{1,4}(?::\\d{1,4})?$");
  private static final Set<String> SETTING_KEYS = new HashSet<>(Arrays.asList(
      "lens", "width", "height", "fps", "bitRate", "zoom", "iso", "shutterNs", "ev", "focus", "whiteBalance",
      "torch", "stabilization", "lockExposure", "lockWhiteBalance", "noiseReduction", "sharpening"));
  private static final Set<String> PHOTO_KEYS = new HashSet<>(Arrays.asList(
      "format", "quality", "count", "bracket", "flash"));

  private ProProtocol() {}

  public static SettingsModel parseInitialSettings(String json) {
    Object value = Json.parse(json);
    Map<String, Object> object = Json.asObject(value, "Settings");
    SettingsChange change = parseChange(object);
    return change.applyTo(new SettingsModel());
  }

  public static SettingsChange parseChange(Map<String, Object> object) {
    for (String key : object.keySet()) {
      if (!SETTING_KEYS.contains(key)) throw new IllegalArgumentException("Unknown setting: " + key);
    }
    SettingsChange change = new SettingsChange();
    if (object.containsKey("lens")) {
      change.hasLens = true;
      change.lens = requireLensId(object.get("lens"));
    }
    if (object.containsKey("width")) {
      change.hasWidth = true;
      change.width = requireInt(object.get("width"), "width");
    }
    if (object.containsKey("height")) {
      change.hasHeight = true;
      change.height = requireInt(object.get("height"), "height");
    }
    if (object.containsKey("fps")) {
      change.hasFps = true;
      change.fps = requireInt(object.get("fps"), "fps");
    }
    if (object.containsKey("bitRate")) {
      change.hasBitRate = true;
      change.bitRate = requireInt(object.get("bitRate"), "bitRate");
    }
    if (object.containsKey("zoom")) {
      change.hasZoom = true;
      change.zoom = requireNumber(object.get("zoom"), "zoom");
    }
    if (object.containsKey("iso")) {
      change.hasIso = true;
      Object iso = object.get("iso");
      if ("auto".equals(iso)) {
        change.isoAuto = true;
      } else {
        change.isoAuto = false;
        change.iso = requireInt(iso, "iso");
      }
    }
    if (object.containsKey("shutterNs")) {
      change.hasShutter = true;
      Object shutter = object.get("shutterNs");
      if ("auto".equals(shutter)) {
        change.shutterAuto = true;
      } else {
        change.shutterAuto = false;
        change.shutterNs = requireLong(shutter, "shutterNs");
      }
    }
    if (object.containsKey("ev")) {
      change.hasEv = true;
      change.ev = requireNumber(object.get("ev"), "ev");
    }
    if (object.containsKey("focus")) {
      change.hasFocus = true;
      Object focus = object.get("focus");
      if ("auto".equals(focus)) {
        change.focusKind = "auto";
      } else if (focus instanceof Map<?, ?> raw) {
        Map<String, Object> point = Json.asObject(raw, "focus");
        if (point.size() != 2 || !point.containsKey("x") || !point.containsKey("y")) {
          throw new IllegalArgumentException("focus point needs x and y.");
        }
        change.focusKind = "point";
        change.focusX = requireNumber(point.get("x"), "focus.x");
        change.focusY = requireNumber(point.get("y"), "focus.y");
      } else if (focus instanceof Number) {
        change.focusKind = "distance";
        change.focusDistance = requireNumber(focus, "focus");
      } else {
        throw new IllegalArgumentException("focus must be auto, a distance or a point.");
      }
    }
    if (object.containsKey("whiteBalance")) {
      change.hasWhiteBalance = true;
      Object whiteBalance = object.get("whiteBalance");
      if (whiteBalance instanceof String text) {
        if (!WHITE_BALANCE_PRESETS.contains(text)) throw new IllegalArgumentException("Unknown white balance: " + text);
        change.whiteBalanceKelvin = false;
        change.whiteBalance = text;
      } else if (whiteBalance instanceof Number) {
        change.whiteBalanceKelvin = true;
        change.kelvin = (int) Math.round(requireNumber(whiteBalance, "whiteBalance"));
      } else {
        throw new IllegalArgumentException("whiteBalance must be a preset or kelvin.");
      }
    }
    if (object.containsKey("torch")) {
      change.hasTorch = true;
      change.torch = requireInt(object.get("torch"), "torch");
    }
    if (object.containsKey("stabilization")) {
      change.hasStabilization = true;
      change.stabilization = requireChoice(object.get("stabilization"), "stabilization", STABILIZATION_MODES);
    }
    if (object.containsKey("lockExposure")) {
      change.hasLockExposure = true;
      change.lockExposure = requireBoolean(object.get("lockExposure"), "lockExposure");
    }
    if (object.containsKey("lockWhiteBalance")) {
      change.hasLockWhiteBalance = true;
      change.lockWhiteBalance = requireBoolean(object.get("lockWhiteBalance"), "lockWhiteBalance");
    }
    if (object.containsKey("noiseReduction")) {
      change.hasNoiseReduction = true;
      change.noiseReduction = requireChoice(object.get("noiseReduction"), "noiseReduction", PROCESSING_MODES);
    }
    if (object.containsKey("sharpening")) {
      change.hasSharpening = true;
      change.sharpening = requireChoice(object.get("sharpening"), "sharpening", PROCESSING_MODES);
    }
    return change;
  }

  public static PhotoRequest parsePhoto(Map<String, Object> object) {
    for (String key : object.keySet()) {
      if (!PHOTO_KEYS.contains(key)) throw new IllegalArgumentException("Unknown photo setting: " + key);
    }
    PhotoRequest request = new PhotoRequest();
    if (object.containsKey("format")) {
      request.format = requireChoice(object.get("format"), "format", List.of("jpeg", "raw", "both"));
    }
    if (object.containsKey("quality")) {
      request.quality = (int) SettingsModel.clamp(requireInt(object.get("quality"), "quality"), 1, 100);
    }
    if (object.containsKey("count")) {
      request.count = (int) SettingsModel.clamp(requireInt(object.get("count"), "count"), 1, 10);
    }
    if (object.containsKey("flash")) {
      request.flash = requireBoolean(object.get("flash"), "flash");
    }
    if (object.containsKey("bracket")) {
      List<Object> values = Json.asArray(object.get("bracket"), "bracket");
      if (values.size() < 2 || values.size() > 7) throw new IllegalArgumentException("bracket needs 2 to 7 exposures.");
      List<Double> bracket = new ArrayList<>();
      for (Object item : values) {
        bracket.add(SettingsModel.clamp(requireNumber(item, "bracket"), -6, 6));
      }
      if (object.containsKey("count") && request.count != 1) {
        throw new IllegalArgumentException("Use count or bracket, not both.");
      }
      request.bracket = bracket;
    }
    return request;
  }

  public static String extractDo(Map<String, Object> command) {
    Object value = command.get("do");
    if (value instanceof String text) return text;
    throw new IllegalArgumentException("Command has no do field.");
  }

  public static int extractId(Map<String, Object> command) {
    return requireInt(command.get("id"), "id");
  }

  public static Map<String, Object> okAnswer(int id, SettingsModel settings) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", id);
    out.put("ok", true);
    if (settings != null) out.put("settings", settings.toJson());
    return out;
  }

  public static Map<String, Object> errorAnswer(int id, String message) {
    String text = message == null || message.isEmpty() ? "The command failed." : message;
    if (text.length() > 500) text = text.substring(0, 500);
    return Json.object("id", id, "ok", false, "error", text);
  }

  public static Map<String, Object> measuredEvent(
      String lens, double iso, long shutterNs, double aperture, double focus, String focusState, double zoom,
      int rotation) {
    Map<String, Object> measured = Json.object(
        "lens", lens,
        "iso", Math.max(0, iso),
        "shutterNs", Math.max(0, shutterNs),
        "aperture", Math.max(0, aperture),
        "focus", Math.max(0, focus),
        "focusState", focusState,
        "zoom", Math.max(0.0001, zoom),
        "rotation", rotation);
    return Json.object("event", "measured", "measured", measured);
  }

  public static Map<String, Object> photoEvent(int id, int index, int of, Map<String, Object> photo) {
    return Json.object("event", "photo", "id", id, "index", index, "of", of, "photo", photo);
  }

  public static Map<String, Object> photoTaken(
      String format, int width, int height, double iso, long shutterNs, double aperture, double equivalentMm, double ev, int bytes) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("format", format);
    out.put("width", width);
    out.put("height", height);
    out.put("iso", Math.max(0, iso));
    out.put("shutterNs", Math.max(0, shutterNs));
    out.put("aperture", Math.max(0, aperture));
    out.put("equivalentMm", Math.max(0, equivalentMm));
    out.put("ev", ev);
    out.put("bytes", Math.max(1, bytes));
    return out;
  }

  private static String requireLensId(Object value) {
    if (!(value instanceof String text) || !LENS_ID.matcher(text).matches()) {
      throw new IllegalArgumentException("lens must look like 0 or 0:2.");
    }
    return text;
  }

  private static String requireChoice(Object value, String field, List<String> allowed) {
    if (value instanceof String text && allowed.contains(text)) return text;
    throw new IllegalArgumentException(field + " must be one of " + String.join(", ", allowed) + ".");
  }

  private static boolean requireBoolean(Object value, String field) {
    if (value instanceof Boolean bool) return bool;
    throw new IllegalArgumentException(field + " must be true or false.");
  }

  private static double requireNumber(Object value, String field) {
    if (!(value instanceof Number number)) throw new IllegalArgumentException(field + " must be a number.");
    double result = number.doubleValue();
    if (Double.isNaN(result) || Double.isInfinite(result)) throw new IllegalArgumentException(field + " must be a finite number.");
    return result;
  }

  private static int requireInt(Object value, String field) {
    if (value instanceof Long || value instanceof Integer || value instanceof Short || value instanceof Byte) {
      long number = ((Number) value).longValue();
      if (number < Integer.MIN_VALUE || number > Integer.MAX_VALUE) throw new IllegalArgumentException(field + " is out of range.");
      return (int) number;
    }
    if (value instanceof Number number) {
      double result = number.doubleValue();
      if (Double.isFinite(result) && result == Math.rint(result)
          && result >= Integer.MIN_VALUE && result <= Integer.MAX_VALUE) {
        return (int) result;
      }
    }
    throw new IllegalArgumentException(field + " must be a whole number.");
  }

  private static long requireLong(Object value, String field) {
    if (value instanceof Long || value instanceof Integer || value instanceof Short || value instanceof Byte) {
      return ((Number) value).longValue();
    }
    if (value instanceof Number number) {
      double result = number.doubleValue();
      if (Double.isFinite(result) && result == Math.rint(result)
          && result >= Long.MIN_VALUE && result <= Long.MAX_VALUE) {
        return (long) result;
      }
    }
    throw new IllegalArgumentException(field + " must be a whole number.");
  }
}
