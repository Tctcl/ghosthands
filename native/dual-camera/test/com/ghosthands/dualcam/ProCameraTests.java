package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/** Plain Java tests for the calculations of ProCameraServer. Run with: node native/dual-camera/build.ts --test */
public final class ProCameraTests {
  private static int passed;

  public static void main(String[] args) {
    testJson();
    testSettingsFit();
    testProtocol();
    testLensMath();
    testMediaMath();
    testExposureMath();
    testFocusMath();
    testUprightPoint();
    testKeepsUp();
    testBitrateControl();
    testKelvinMath();
    testAvcMath();
    testCaptureMath();
    System.out.println("All " + passed + " dual camera tests passed.");
  }

  private static void testJson() {
    Object parsed = Json.parse("{\"a\":[1,2.5,\"x\\n\",true,false,null],\"b\":{\"c\":-3}}");
    Map<String, Object> map = Json.asObject(parsed, "root");
    List<Object> list = Json.asArray(map.get("a"), "a");
    eq(list.get(0), 1L, "json integer");
    eq(list.get(1), 2.5, "json decimal");
    eq(list.get(2), "x\n", "json escaped string");
    eq(list.get(3), Boolean.TRUE, "json true");
    eq(list.get(4), Boolean.FALSE, "json false");
    eq(list.get(5), null, "json null");
    eq(Json.asObject(map.get("b"), "b").get("c"), -3L, "json negative");
    eq(Json.stringify(Json.object("x", 1, "y", "a\"b", "z", Json.list(true, null, 2.5))),
        "{\"x\":1,\"y\":\"a\\\"b\",\"z\":[true,null,2.5]}", "json stringify");
    eq(Json.stringify(Json.object("whole", 30.0)), "{\"whole\":30}", "whole double prints as integer");
    fails(() -> Json.parse("{\"a\":}"), "invalid json rejected");
    fails(() -> Json.parse("{} trailing"), "trailing json rejected");
  }

  private static LensModel mainLens() {
    LensModel lens = new LensModel();
    lens.id = "0";
    lens.facing = "back";
    lens.automatic = true;
    lens.equivalentMm = 24;
    lens.aperture = 1.85;
    lens.zoomMin = 0.55;
    lens.zoomMax = 30;
    lens.hasManualSensor = true;
    lens.isoMin = 48;
    lens.isoMax = 1142;
    lens.shutterMinNs = 26_503;
    lens.shutterMaxNs = 8_310_343_667L;
    lens.hasEv = true;
    lens.evMin = -4;
    lens.evMax = 4;
    lens.evStep = 1.0 / 6.0;
    lens.nearestFocus = 9.5;
    lens.focusPoint = true;
    lens.whiteBalance.addAll(List.of("auto", "daylight"));
    lens.kelvin = true;
    lens.stabilization.addAll(List.of("off", "optical"));
    lens.processing.addAll(List.of("fast", "high"));
    lens.torchLevels = 1;
    lens.raw = true;
    lens.video.add(new LensModel.Video(3840, 2160, 60));
    lens.video.add(new LensModel.Video(1920, 1080, 60));
    lens.photo.add(new LensModel.Size(4080, 3072));
    return lens;
  }

  private static LensModel simpleLens() {
    LensModel lens = mainLens();
    lens.id = "0:3";
    lens.automatic = false;
    lens.equivalentMm = 13;
    lens.hasManualSensor = false;
    lens.hasEv = false;
    lens.nearestFocus = 0;
    lens.focusPoint = false;
    lens.kelvin = false;
    lens.torchLevels = 0;
    return lens;
  }

  private static void testSettingsFit() {
    LensModel main = mainLens();
    SettingsModel defaults = new SettingsModel();
    SettingsModel out = new SettingsModel();
    out.width = 1234;
    out.fps = 120;
    out.isoAuto = false;
    out.iso = 99_999;
    out.shutterAuto = false;
    out.shutterNs = 1_000;
    out.ev = 2;
    out.zoom = 90;
    out.focusKind = "distance";
    out.focusDistance = 50;
    out.torch = 9;
    out.stabilization = "strong";
    out.noiseReduction = "off";
    SettingsModel fitted = out.fit(main);
    eq(fitted.width, 3840, "fit falls back to largest video width");
    eq(fitted.height, 2160, "fit falls back to largest video height");
    eq(fitted.fps, 60, "fit limits fps");
    eq(fitted.iso, 1142, "fit limits iso");
    eq(fitted.shutterNs, 26_503L, "fit limits shutter");
    eq(fitted.ev, 0.0, "manual exposure clears ev");
    eq(fitted.zoom, 30.0, "fit limits zoom");
    eq(fitted.focusDistance, 9.5, "fit limits focus distance");
    eq(fitted.torch, 1, "fit limits torch");
    eq(fitted.stabilization, "off", "fit picks off for unsupported stabilization");
    eq(fitted.noiseReduction, "fast", "fit picks fast for unsupported noise reduction");
    eq(fitted.sharpening, "fast", "fit keeps default sharpening");

    SettingsModel simple = new SettingsModel();
    simple.lens = "0:3";
    simple.isoAuto = false;
    simple.iso = 200;
    simple.shutterAuto = false;
    simple.shutterNs = 1_000_000;
    simple.focusKind = "point";
    simple.whiteBalanceKelvin = true;
    simple.kelvin = 5600;
    SettingsModel simpleFit = simple.fit(simpleLens());
    eq(simpleFit.lens, "0:3", "fit keeps lens id");
    eq(simpleFit.isoAuto, true, "lens without manual sensor forces auto iso");
    eq(simpleFit.shutterAuto, true, "lens without manual sensor forces auto shutter");
    eq(simpleFit.focusKind, "auto", "lens without focus point forces auto focus");
    eq(simpleFit.whiteBalanceKelvin, false, "lens without kelvin forces auto white balance");
    eq(simpleFit.whiteBalance, "auto", "white balance falls back to auto");

    SettingsModel half = new SettingsModel();
    half.isoAuto = false;
    half.iso = 100;
    half.ev = 1.5;
    eq(half.fit(main).ev, 1.5, "half manual keeps ev");

    SettingsModel highEv = new SettingsModel();
    highEv.ev = 9;
    eq(highEv.fit(main).ev, 4.0, "ev clamps to lens range");

    SettingsModel focusPoint = new SettingsModel();
    focusPoint.focusKind = "point";
    focusPoint.focusX = 1.5;
    focusPoint.focusY = -0.2;
    SettingsModel pointFit = focusPoint.fit(main);
    eq(pointFit.focusX, 1.0, "focus x clamps");
    eq(pointFit.focusY, 0.0, "focus y clamps");

    eq(defaults.bitRate, 16_000_000, "default bitrate");

    Map<String, Object> simpleJson = simpleLens().toJson();
    check(!simpleJson.containsKey("iso"), "lens without manual sensor has no iso range");
    check(!simpleJson.containsKey("shutterNs"), "lens without manual sensor has no shutter range");
    check(!simpleJson.containsKey("ev"), "lens without ev has no ev range");
    check(simpleJson.containsKey("video") && simpleJson.containsKey("photo"), "lens json has video and photo lists");
    eq(simpleJson.get("id"), "0:3", "lens json id");
    eq(((Map<?, ?>) ((List<?>) simpleJson.get("video")).get(0)).get("width"), 3840, "video json width");
    Map<String, Object> settingsJson = defaults.fit(main).toJson();
    eq(settingsJson.get("iso"), "auto", "settings json auto iso");
    eq(settingsJson.get("shutterNs"), "auto", "settings json auto shutter");
    eq(settingsJson.get("focus"), "auto", "settings json auto focus");
    eq(settingsJson.get("whiteBalance"), "auto", "settings json auto white balance");
    eq(settingsJson.get("lens"), "0", "settings json lens");
  }

  private static void testProtocol() {
    SettingsModel initial = ProProtocol.parseInitialSettings(
        "{\"lens\":\"0:5\",\"width\":800,\"height\":600,\"fps\":24,\"bitRate\":2000000,\"zoom\":2,"
            + "\"iso\":400,\"shutterNs\":1000000,\"ev\":1,\"focus\":{\"x\":0.25,\"y\":0.75},"
            + "\"whiteBalance\":4300,\"torch\":0,\"stabilization\":\"video\",\"lockExposure\":true,"
            + "\"lockWhiteBalance\":false,\"noiseReduction\":\"high\",\"sharpening\":\"off\"}");
    eq(initial.lens, "0:5", "initial lens");
    eq(initial.width, 800, "initial width");
    eq(initial.isoAuto, false, "initial iso manual");
    eq(initial.iso, 400, "initial iso");
    eq(initial.shutterNs, 1_000_000L, "initial shutter");
    eq(initial.focusKind, "point", "initial focus point");
    eq(initial.focusX, 0.25, "initial focus x");
    eq(initial.whiteBalanceKelvin, true, "initial kelvin");
    eq(initial.kelvin, 4300, "initial kelvin value");
    eq(initial.lockExposure, true, "initial lock exposure");
    eq(initial.noiseReduction, "high", "initial noise");
    eq(initial.sharpening, "off", "initial sharpening");

    Map<String, Object> changeMap = Json.asObject(Json.parse(
        "{\"iso\":\"auto\",\"focus\":2.5,\"whiteBalance\":\"daylight\",\"torch\":3,\"zoom\":1.5}"), "change");
    SettingsChange change = ProProtocol.parseChange(changeMap);
    SettingsModel changed = change.applyTo(initial).fit(mainLens());
    eq(changed.isoAuto, true, "change iso auto");
    eq(changed.focusKind, "distance", "change focus distance");
    eq(changed.focusDistance, 2.5, "change focus value");
    eq(changed.whiteBalance, "daylight", "change white balance preset");
    eq(changed.whiteBalanceKelvin, false, "preset clears kelvin");
    eq(changed.torch, 1, "change torch fitted");
    eq(changed.zoom, 1.5, "change zoom");

    fails(() -> ProProtocol.parseChange(Json.asObject(Json.parse("{\"magic\":1}"), "x")), "unknown change key rejected");
    fails(() -> ProProtocol.parseChange(Json.asObject(Json.parse("{\"lens\":\"0:5; rm\"}"), "x")), "bad lens rejected");
    fails(() -> ProProtocol.parseChange(Json.asObject(Json.parse("{\"iso\":true}"), "x")), "bad iso type rejected");
    fails(() -> ProProtocol.parseChange(Json.asObject(Json.parse("{\"whiteBalance\":\"purple\"}"), "x")), "bad preset rejected");
    fails(() -> ProProtocol.parseChange(Json.asObject(Json.parse("{\"focus\":{\"x\":0.5}}"), "x")), "incomplete focus point rejected");

    PhotoRequest photo = ProProtocol.parsePhoto(Json.asObject(Json.parse("{}"), "photo"));
    eq(photo.format, "jpeg", "photo default format");
    eq(photo.quality, 95, "photo default quality");
    eq(photo.count, 1, "photo default count");
    eq(photo.bracket, null, "photo default no bracket");
    eq(photo.flash, false, "photo default no flash");
    PhotoRequest bracket = ProProtocol.parsePhoto(Json.asObject(
        Json.parse("{\"format\":\"both\",\"quality\":120,\"bracket\":[-7,0,7],\"flash\":true}"), "photo"));
    eq(bracket.format, "both", "photo format");
    eq(bracket.quality, 100, "photo quality clamps");
    eq(bracket.bracket.size(), 3, "photo bracket length");
    eq(bracket.bracket.get(0), -6.0, "photo bracket clamps low");
    eq(bracket.bracket.get(2), 6.0, "photo bracket clamps high");
    eq(bracket.flash, true, "photo flash");
    eq(bracket.totalPictures(), 6, "photo both counts two pictures per shot");
    fails(() -> ProProtocol.parsePhoto(Json.asObject(Json.parse("{\"count\":3,\"bracket\":[-1,1]}"), "x")),
        "photo count and bracket rejected");
    fails(() -> ProProtocol.parsePhoto(Json.asObject(Json.parse("{\"format\":\"png\"}"), "x")), "photo bad format rejected");
    fails(() -> ProProtocol.parsePhoto(Json.asObject(Json.parse("{\"bracket\":[1]}"), "x")), "photo short bracket rejected");
    fails(() -> ProProtocol.parsePhoto(Json.asObject(Json.parse("{\"magic\":1}"), "x")), "photo unknown key rejected");

    Map<String, Object> ok = ProProtocol.okAnswer(7, initial);
    eq(ok.get("id"), 7, "answer id");
    eq(ok.get("ok"), true, "answer ok");
    check(ok.containsKey("settings"), "set answer carries settings");
    eq(ProProtocol.okAnswer(8, null).containsKey("settings"), false, "photo answer has no settings");
    Map<String, Object> error = ProProtocol.errorAnswer(9, "x".repeat(600));
    eq(error.get("ok"), false, "error answer ok false");
    eq(((String) error.get("error")).length(), 500, "error answer truncates to 500");
    eq(Json.asObject(ProProtocol.measuredEvent("0", 100, 1000, 1.8, 0.2, "idle", 1, 270).get("measured"), "m").get("rotation"),
        270, "measured tells how the picture stands");
    Map<String, Object> measured = ProProtocol.measuredEvent("0:5", 100, 1000, 1.8, 0.2, "focused", 2, 90);
    eq(Json.asObject(measured.get("measured"), "measured").get("lens"), "0:5", "measured lens");
    eq(Json.asObject(measured.get("measured"), "measured").get("focusState"), "focused", "measured focus state");
    Map<String, Object> photoEvent = ProProtocol.photoEvent(3, 1, 4, ProProtocol.photoTaken(
        "jpeg", 4000, 3000, 100, 5000, 1.8, 24, -1, 12345));
    eq(photoEvent.get("event"), "photo", "photo event");
    eq(photoEvent.get("of"), 4, "photo event total");
    eq(Json.asObject(photoEvent.get("photo"), "photo").get("format"), "jpeg", "photo event format");
    eq(Json.asObject(photoEvent.get("photo"), "photo").get("bytes"), 12345, "photo event bytes");
    eq(Json.asObject(photoEvent.get("photo"), "photo").get("equivalentMm"), 24.0, "photo event equivalent mm");
    eq(Json.asObject(ProProtocol.measuredEvent("0", 100, 1000, 1.8, 0.2, "idle", 1, 0).get("measured"), "m")
        .get("shutterNs"), 1000L, "measured shutter ns");
  }

  private static void testLensMath() {
    eq(LensMath.equivalentMm(4.2, 5.6, 4.2), 26, "equivalent mm rounds");
    eq(LensMath.equivalentMm(0, 5.6, 4.2), 0, "equivalent mm zero focal");
    eq(LensMath.equivalentMm(4.2, 0, 4.2), 0, "equivalent mm zero sensor");
    eq(LensMath.equivalentMm(6.9, 9.6, 7.2), 25, "equivalent mm diagonal");

    List<LensMath.PhysicalLens> physicals = new ArrayList<>();
    physicals.add(new LensMath.PhysicalLens(0, "0:2", 2.0, 5.6, 4.2, 1, 8, false));
    physicals.add(new LensMath.PhysicalLens(1, "0:5", 6.9, 9.6, 7.2, 1, 4, false));
    physicals.add(new LensMath.PhysicalLens(2, "0:3", 2.0, 5.6, 4.2, 1, 2, false));
    physicals.add(new LensMath.PhysicalLens(3, "0:6", 6.9, 9.6, 7.2, 1, 2, true));
    List<LensMath.PhysicalLens> kept = LensMath.filterDuplicatePhysicals(physicals);
    eq(kept.size(), 2, "duplicate physical lenses removed");
    eq(kept.get(0).id, "0:2", "wider zoom kept over duplicate");
    eq(kept.get(1).id, "0:6", "raw kept over duplicate");
    List<LensMath.PhysicalLens> zoomOnly = new ArrayList<>();
    zoomOnly.add(new LensMath.PhysicalLens(0, "0:4", 6.9, 9.6, 7.2, 1, 4, false));
    zoomOnly.add(new LensMath.PhysicalLens(1, "0:5", 6.9, 9.6, 7.2, 1, 10, false));
    eq(LensMath.filterDuplicatePhysicals(zoomOnly).get(0).id, "0:5", "wider zoom range kept");

    eq(LensMath.activeLensId("0", "0", "5"), "0:5", "active physical lens id");
    eq(LensMath.activeLensId("0", "0:3", "5"), "0:3", "a picked lens stays the picked lens");
    eq(LensMath.activeLensId("0", "0:3", null), "0:3", "requested physical lens id");
    eq(LensMath.activeLensId("0", "0", null), "0", "logical lens id");
    eq(LensMath.activeLensId("0", "0", "not-a-number"), "0", "invalid active id ignored");

    eq(LensMath.focusState(0), "idle", "af inactive");
    eq(LensMath.focusState(null), "idle", "af unknown");
    eq(LensMath.focusState(1), "searching", "af passive scan");
    eq(LensMath.focusState(3), "searching", "af active scan");
    eq(LensMath.focusState(2), "focused", "af passive focused");
    eq(LensMath.focusState(4), "focused", "af focused locked");
    eq(LensMath.focusState(5), "failed", "af not focused");
    eq(LensMath.focusState(6), "failed", "af passive unfocused");

    eq(LensMath.torchLevels(false, 0, true), 1, "torch one level with flash");
    eq(LensMath.torchLevels(false, 0, false), 0, "torch no flash");
    eq(LensMath.torchLevels(true, 7, true), 7, "torch maximum level");
    eq(LensMath.torchLevels(true, 0, false), 0, "torch zero maximum");

    eq(LensMath.stabilization(true, true, true).toString(), "[off, optical, video, strong]", "all stabilization");
    eq(LensMath.stabilization(false, false, false).toString(), "[off]", "no stabilization");
    eq(LensMath.stabilization(true, false, false).toString(), "[off, optical]", "optical stabilization");

    eq(LensMath.processing(new LinkedHashSet<>(List.of(0, 1, 2)), new LinkedHashSet<>(List.of(0, 1))).toString(),
        "[off, fast]", "processing intersection");
    eq(LensMath.processing(new LinkedHashSet<>(), new LinkedHashSet<>()).toString(), "[fast]", "processing fallback");
  }

  private static void testMediaMath() {
    List<MediaMath.VideoInput> inputs = new ArrayList<>();
    inputs.add(new MediaMath.VideoInput(1920, 1080, true, 16_666_667L, 60, 60));
    inputs.add(new MediaMath.VideoInput(3840, 2160, true, 0, 30, 60));
    inputs.add(new MediaMath.VideoInput(2560, 1440, false, 0, 30, 60));
    inputs.add(new MediaMath.VideoInput(1280, 720, true, 0, 30, 30));
    inputs.add(new MediaMath.VideoInput(640, 480, true, 0, 30, 0));
    inputs.add(new MediaMath.VideoInput(1080, 1080, true, 0, 30, 30));
    inputs.add(new MediaMath.VideoInput(720, 1280, true, 0, 30, 30));
    inputs.add(new MediaMath.VideoInput(1920, 1080, true, 0, 30, 30));
    List<LensModel.Video> video = MediaMath.videoSizes(inputs);
    eq(video.size(), 5, "only common supported video sizes");
    eq(video.get(0).width + "x" + video.get(0).height, "3840x2160", "largest video first");
    eq(video.get(0).maxFps, 30.0, "encoder and range limit fps");
    eq(video.get(1).width + "x" + video.get(1).height, "1920x1080", "second video size");
    eq(video.get(1).maxFps, 60.0, "min frame duration allows 60 fps");
    eq(video.get(2).width + "x" + video.get(2).height, "1080x1080", "square 1080 included");
    eq(video.get(3).width + "x" + video.get(3).height, "1280x720", "720p included");
    eq(video.get(3).maxFps, 30.0, "encoder max fps caps 720p");
    eq(video.get(4).width + "x" + video.get(4).height, "640x480", "480p included");
    eq(MediaMath.maxFps(60, 33_333_333L, 30), 30, "max fps min of all limits");
    eq(MediaMath.maxFps(60, 40_000_000L, 60), 25, "min frame duration limits fps");
    eq(MediaMath.maxFps(60, 0, 0), 60, "max fps ignores missing limits");
    eq(MediaMath.isCommonVideoSize(720, 1280), false, "portrait common size not listed");

    List<LensModel.Size> sizes = new ArrayList<>();
    sizes.add(new LensModel.Size(4080, 3072));
    sizes.add(new LensModel.Size(1920, 1080));
    sizes.add(new LensModel.Size(4080, 3072));
    sizes.add(new LensModel.Size(8000, 6000));
    sizes.add(new LensModel.Size(4000, 3000));
    sizes.add(new LensModel.Size(1280, 720));
    List<LensModel.Size> largest = MediaMath.largestPhotoSizes(sizes, 3);
    eq(largest.size(), 3, "three photo sizes");
    eq(largest.get(0).width, 8000, "largest photo first");
    eq(largest.get(1).width, 4080, "second photo size");
    eq(largest.get(2).width, 4000, "third photo size");
  }

  private static void testExposureMath() {
    LensModel lens = mainLens();
    ExposureMath.Exposure auto = ExposureMath.follow(true, 0, true, 0, 100, 10_000_000, 0, lens);
    check(auto == null, "both auto uses phone AE");
    ExposureMath.Exposure manual = ExposureMath.follow(false, 200, false, 5_000_000, 100, 10_000_000, 0, lens);
    check(manual != null, "manual pair returned");
    eq(manual.iso, 200.0, "manual iso");
    eq(manual.shutterNs, 5_000_000L, "manual shutter");
    ExposureMath.Exposure isoFixed = ExposureMath.follow(false, 200, true, 0, 100, 10_000_000, 0, lens);
    eq(isoFixed.iso, 200.0, "iso fixed stays");
    eq(isoFixed.shutterNs, 5_000_000L, "shutter follows iso");
    ExposureMath.Exposure shutterFixed = ExposureMath.follow(true, 0, false, 20_000_000, 100, 10_000_000, 0, lens);
    eq(shutterFixed.iso, 50.0, "iso follows shutter");
    eq(shutterFixed.shutterNs, 20_000_000L, "shutter fixed stays");
    ExposureMath.Exposure brighter = ExposureMath.follow(false, 200, true, 0, 100, 10_000_000, 1, lens);
    eq(brighter.shutterNs, 10_000_000L, "positive ev doubles exposure");
    ExposureMath.Exposure clamped = ExposureMath.follow(false, 1142, true, 0, 48, 26_503, 4, lens);
    eq(clamped.shutterNs, 26_503L, "follow clamps to shutter range");
    check(ExposureMath.follow(false, 200, true, 0, 0, 0, 0, lens) == null, "no measurement waits");
    ExposureMath.Exposure missing = ExposureMath.follow(false, 200, true, 0, 100, 10_000_000, 0, simpleLens());
    check(missing == null, "lens without manual sensor does not follow");

    eq(ExposureMath.compensationSteps(1.0, lens), 6, "ev to steps");
    eq(ExposureMath.compensationSteps(-9, lens), -24, "ev steps clamp low");
    eq(ExposureMath.compensationSteps(10, lens), 24, "ev steps clamp high");
    eq(ExposureMath.compensationSteps(1, simpleLens()), 0, "no ev range gives zero steps");

    ExposureMath.Exposure up = ExposureMath.bracketManual(100, 10_000_000, 1, lens);
    eq(up.iso, 100.0, "bracket +1 keeps iso");
    eq(up.shutterNs, 20_000_000L, "bracket +1 doubles shutter");
    ExposureMath.Exposure down = ExposureMath.bracketManual(100, 10_000_000, -1, lens);
    eq(down.shutterNs, 5_000_000L, "bracket -1 halves shutter");
    LensModel limited = mainLens();
    limited.shutterMaxNs = 15_000_000;
    ExposureMath.Exposure raised = ExposureMath.bracketManual(100, 10_000_000, 1, limited);
    eq(raised.shutterNs, 15_000_000L, "bracket clamps shutter first");
    eq(raised.iso, 133.0, "bracket raises iso for the rest");
    LensModel limitedLow = mainLens();
    limitedLow.shutterMinNs = 5_000_000;
    ExposureMath.Exposure lowered = ExposureMath.bracketManual(100, 10_000_000, -1, limitedLow);
    eq(lowered.shutterNs, 5_000_000L, "bracket clamps shutter low");
    eq(lowered.iso, 100.0, "bracket low target needs no iso change");
    check(ExposureMath.bracketManual(100, 10_000_000, 1, simpleLens()) == null, "no manual bracket without manual sensor");

    eq(ExposureMath.frameDurationNs(30, 10_000_000L), 33_333_333L, "frame duration fits fps");
    eq(ExposureMath.frameDurationNs(30, 500_000_000L), 500_000_000L, "long shutter lowers frame rate");
    check(ExposureMath.bothAuto(true, true), "both auto");
    check(ExposureMath.bothManual(false, false), "both manual");
  }

  private static void testFocusMath() {
    double[] crop = FocusMath.visibleCrop(0, 0, 4000, 3000, 1920, 1080, 1);
    close(crop[0], 0, 0.001, "16:9 crop left");
    close(crop[1], 375, 0.001, "16:9 crop top");
    close(crop[2], 4000, 0.001, "16:9 crop right");
    close(crop[3], 2625, 0.001, "16:9 crop bottom");
    double[] zoomed = FocusMath.visibleCrop(0, 0, 4000, 3000, 1920, 1080, 2);
    close(zoomed[0], 1000, 0.001, "zoom crop left");
    close(zoomed[2], 3000, 0.001, "zoom crop right");
    close(zoomed[1], 937.5, 0.001, "zoom crop top");
    close(zoomed[3], 2062.5, 0.001, "zoom crop bottom");
    double[] zoomBelowOne = FocusMath.visibleCrop(0, 0, 4000, 3000, 1920, 1080, 0.55);
    close(zoomBelowOne[0], 0, 0.001, "zoom below one uses active array");

    FocusMath.Rect center = FocusMath.focusRegion(0.5, 0.5, 0, 0, 4000, 3000, 1920, 1080, 1, false, false);
    eq((center.left + center.right) / 2, 2000, "center focus x");
    eq((center.top + center.bottom) / 2, 1500, "center focus y");
    check(center.width() > 0 && center.height() > 0, "focus region has size");
    check(center.left >= 0 && center.right <= 4000, "focus region inside video crop x");
    check(center.top >= 375 && center.bottom <= 2625, "focus region inside video crop y");

    FocusMath.Rect right = FocusMath.focusRegion(0.75, 0.25, 0, 0, 4000, 3000, 1920, 1080, 1, false, false);
    check((right.left + right.right) / 2 > 2600 && (right.left + right.right) / 2 < 3100, "point maps right x");
    check((right.top + right.bottom) / 2 > 800 && (right.top + right.bottom) / 2 < 1100, "point maps upper y");

    FocusMath.Rect zoomedPoint = FocusMath.focusRegion(0.5, 0.5, 0, 0, 4000, 3000, 1920, 1080, 2, false, false);
    eq((zoomedPoint.left + zoomedPoint.right) / 2, 2000, "zoom keeps point centered x");
    eq((zoomedPoint.top + zoomedPoint.bottom) / 2, 1500, "zoom keeps point centered y");
    check(zoomedPoint.width() < center.width(), "zoom shrinks focus region");

    FocusMath.Rect frontNoMirror = FocusMath.focusRegion(0.2, 0.5, 0, 0, 4000, 3000, 1920, 1080, 1, true, false);
    FocusMath.Rect back = FocusMath.focusRegion(0.2, 0.5, 0, 0, 4000, 3000, 1920, 1080, 1, false, false);
    eq(frontNoMirror.left, back.left, "front camera not mirrored");
    FocusMath.Rect mirrored = FocusMath.focusRegion(0.2, 0.5, 0, 0, 4000, 3000, 1920, 1080, 1, true, true);
    FocusMath.Rect rightSide = FocusMath.focusRegion(0.8, 0.5, 0, 0, 4000, 3000, 1920, 1080, 1, false, false);
    eq(mirrored.left, rightSide.left, "mirrored front flips x");

    FocusMath.Rect corner = FocusMath.focusRegion(0, 0, 100, 50, 4000, 3000, 1920, 1080, 1, false, false);
    check(corner.left >= 100 && corner.top >= 50, "corner region clamped to active array");
    check(corner.right <= 4100 && corner.bottom <= 3050, "corner region right clamped");
    FocusMath.Rect otherCorner = FocusMath.focusRegion(1, 1, 100, 50, 4000, 3000, 1920, 1080, 1, false, false);
    check(otherCorner.right <= 4100 && otherCorner.bottom <= 3050, "far corner region clamped");
  }

  private static void testUprightPoint() {
    // Turned a quarter clockwise, the sensor's top left corner ends up at the top right.
    double[] corner = FocusMath.uprightToSensor(1, 0, 90);
    close(corner[0], 0, 1e-9, "quarter turn x");
    close(corner[1], 0, 1e-9, "quarter turn y");
    double[] low = FocusMath.uprightToSensor(0.2, 0.7, 90);
    close(low[0], 0.7, 1e-9, "quarter turn inner x");
    close(low[1], 0.8, 1e-9, "quarter turn inner y");
    double[] half = FocusMath.uprightToSensor(0.2, 0.7, 180);
    close(half[0], 0.8, 1e-9, "half turn x");
    close(half[1], 0.3, 1e-9, "half turn y");
    double[] back = FocusMath.uprightToSensor(0, 0, 270);
    close(back[0], 1, 1e-9, "three quarter turn x");
    close(back[1], 0, 1e-9, "three quarter turn y");
    double[] same = FocusMath.uprightToSensor(0.2, 0.7, 0);
    close(same[0], 0.2, 1e-9, "no turn x");
  }

  private static void testKeepsUp() {
    check(CaptureMath.keepsUp(33_333_333, 30), "a 33 ms photo output is fine at 30 fps");
    check(!CaptureMath.keepsUp(33_333_333, 60), "a 33 ms photo output is too slow at 60 fps");
    check(CaptureMath.keepsUp(16_666_667, 60), "a 17 ms photo output is fine at 60 fps");
    check(CaptureMath.keepsUp(0, 60), "an unknown time doesn't stop photos while filming");
    check(!CaptureMath.photoFitsVideo(true, 0, 30), "a full-resolution photo never shares the video session");
    check(CaptureMath.photoFitsVideo(false, 33_333_333, 30), "a normal photo shares the video session");
    check(!CaptureMath.photoFitsVideo(false, 33_333_333, 60), "a slow photo output gets its own session");
    check(CaptureMath.photoInMaxResolution(true, false, false, true), "a plain photo uses the full resolution");
    check(!CaptureMath.photoInMaxResolution(true, true, false, true), "flash and automatic brackets need metering");
    check(!CaptureMath.photoInMaxResolution(true, false, true, true), "a refused full resolution isn't tried again");
    check(CaptureMath.photoInMaxResolution(true, true, true, false), "without a normal size only the full resolution is left");
    check(!CaptureMath.photoInMaxResolution(false, false, false, true), "a normal lens needs no full resolution");
  }

  private static void testBitrateControl() {
    BitrateControl control = new BitrateControl(80_000_000, 0);
    int changes = 0;
    long waiting = 0;
    // The connection carries 40 Mbit/s: 5000 bytes a millisecond.
    for (long now = 33; now < 20_000; now += 33) {
      waiting += control.current() / 8 * 33 / 1000;
      long sent = Math.min(waiting, 5_000 * 33);
      waiting -= sent;
      if (control.update(now, waiting, sent) > 0) changes++;
    }
    check(control.current() <= 46_000_000 && control.current() > 20_000_000, "settles near what the connection carries");
    check(waiting * 8_000.0 / control.current() < 600, "the picture doesn't lag behind for long");
    check(changes < 14, "the bit rate doesn't jump around");
    for (long now = 20_000; now < 80_000; now += 33) control.update(now, 0, control.current() / 8 * 33 / 1000);
    eq(control.current(), 80_000_000, "goes back up when there is room");
    BitrateControl calm = new BitrateControl(16_000_000, 0);
    for (long now = 33; now < 10_000; now += 33) eq(calm.update(now, 2_000, 66_000), 0, "a good connection is left alone");
  }

  private static void testKelvinMath() {
    double[] xy = KelvinMath.blackbodyXy(6500);
    close(xy[0], 0.313, 0.01, "6500K x near D65");
    close(xy[1], 0.329, 0.01, "6500K y near D65");
    double[] warming = KelvinMath.blackbodyXy(2800);
    check(warming[0] > xy[0], "warmer temperature has larger x");
    check(warming[1] > xy[1], "warmer temperature has larger y");
    double[] xyz = KelvinMath.xyzForKelvin(6500);
    close(xyz[1], 1.0, 1e-9, "XYZ Y is one");
    check(xyz[0] > 0.9 && xyz[0] < 1.0, "D65 X near one");

    double[] daylight = KelvinMath.rggbGains(6500, null);
    close(daylight[0], 1.0, 0.08, "daylight red gain near one");
    close(daylight[1], 1.0, 1e-9, "green gain one");
    close(daylight[2], 1.0, 1e-9, "second green gain one");
    close(daylight[3], 1.0, 0.08, "daylight blue gain near one");
    double[] warm = KelvinMath.rggbGains(2800, null);
    check(warm[0] < warm[3], "warm light lowers red and raises blue");
    double[] cool = KelvinMath.rggbGains(9000, null);
    check(cool[0] > warm[0], "cool light raises red gain");
    check(cool[3] < warm[3], "cool light lowers blue gain");
    double[] sensor = {
        1.0, 0.2, 0.1,
        0.3, 0.8, 0.2,
        0.1, 0.3, 1.2
    };
    double[] calibrated = KelvinMath.rggbGains(4000, sensor);
    check(calibrated[0] > 0 && calibrated[3] > 0, "calibrated gains positive");
    double[] clamped = KelvinMath.rggbGains(1000, sensor);
    check(clamped[0] >= 0.1 && clamped[0] <= 8.0, "gains clamp");

    double[] identity = KelvinMath.colorTransform(null, null);
    eq(identity[0], 1.0, "identity transform");
    eq(identity[4], 1.0, "identity transform middle");
    double[] product = KelvinMath.multiply3x3(KelvinMath.XYZ_FROM_LINEAR_SRGB, KelvinMath.LINEAR_SRGB_FROM_XYZ_D65);
    close(product[0], 1.0, 1e-6, "sRGB transform inverse top left");
    close(product[4], 1.0, 1e-6, "sRGB transform inverse middle");
    close(product[1], 0.0, 1e-6, "sRGB transform inverse off diagonal");
    double[] inverted = KelvinMath.multiply3x3(KelvinMath.invert3x3(sensor), sensor);
    close(inverted[0], 1.0, 1e-6, "matrix inverse");
    close(inverted[1], 0.0, 1e-6, "matrix inverse off diagonal");
    double[] transform = KelvinMath.colorTransform(sensor, KelvinMath.LINEAR_SRGB_FROM_XYZ_D50);
    eq(transform.length, 9, "color transform has nine values");
    double[] white = KelvinMath.multiply3x3Vector(KelvinMath.LINEAR_SRGB_FROM_XYZ_D50, new double[] {0.9642, 1.0, 0.8249});
    for (int row = 0; row < 3; row++) {
      close(white[row], 1.0, 0.002, "D50 white is neutral in sRGB, channel " + row);
      close(transform[row * 3] + transform[row * 3 + 1] + transform[row * 3 + 2], 1.0, 1e-9, "white stays white, channel " + row);
    }
    double[] a = {2, 0, 0, 0, 2, 0, 0, 0, 2};
    double[] b = {4, 0, 0, 0, 4, 0, 0, 0, 4};
    close(KelvinMath.between(a, b, 2000)[0], 2, 1e-9, "warm light uses the warm matrix");
    close(KelvinMath.between(a, b, 9000)[0], 4, 1e-9, "blue light uses the daylight matrix");
    double middle = KelvinMath.between(a, b, 4000)[0];
    check(middle > 2 && middle < 4, "between both lights the matrices are mixed");
    check(KelvinMath.between(null, b, 2000) == b, "one matrix is enough");
    check(KelvinMath.isAlmostIdentity(new double[] {0.99, 0, 0, 0, 1, 0, 0, 0.01, 1}), "placeholder matrix is recognised");
    check(!KelvinMath.isAlmostIdentity(transform), "a real matrix is not a placeholder");

    LightColors lights = new LightColors();
    lights.learn(2856, 1.4368, 1, 2.138, transform);
    check(!lights.ready(), "one light is not enough");
    lights.learn(5500, 2.266, 1, 1.4678, transform);
    lights.learn(7500, 2.6908, 1, 1.2744, transform);
    lights.learn(0, 1, 1, 1, transform);
    check(lights.ready(), "learned lights are ready");
    close(lights.gains(5500)[0], 2.266, 1e-9, "a learned light keeps its red gain");
    close(lights.gains(2856)[3], 2.138, 1e-9, "a learned light keeps its blue gain");
    double[] between = lights.gains(4000);
    check(between[0] > 1.4368 && between[0] < 2.266 && between[3] < 2.138 && between[3] > 1.4678, "gains between two lights");
    check(lights.gains(9500)[0] > 2.6908 && lights.gains(9500)[3] < 1.2744, "bluer light than learned continues the line");
    check(lights.gains(2200)[0] < 1.4368 && lights.gains(2200)[3] > 2.138, "warmer light than learned continues the line");
    eq(LightPreset.nearest(3000), LightPreset.INCANDESCENT, "nearest preset for warm light");
    eq(LightPreset.nearest(9000), LightPreset.SHADE, "nearest preset for blue light");

    ExposureMath.Gain low = ExposureMath.gain(400, 1142, 1599);
    eq(low.sensorIso, 400, "a low ISO needs only the sensor");
    eq(low.boost, 100, "a low ISO is not brightened");
    ExposureMath.Gain high = ExposureMath.gain(3200, 1142, 1599);
    eq(high.sensorIso, 1142, "a high ISO uses all of the sensor");
    eq(high.boost, 280, "the rest is brightened");
    eq(ExposureMath.gain(5000, 1142, 100).boost, 100, "no brightening where the phone has none");
    eq(ExposureMath.highestIso(1142, 1599), 12800.0, "highest ISO is capped");
    eq(ExposureMath.highestIso(1142, 100), 1142.0, "highest ISO without brightening");
    eq(ExposureMath.highestIso(25600, 100), 25600.0, "the sensor's own range is never cut");
  }

  private static void testAvcMath() {
    eq(AvcMath.chooseLevel(1920, 1080, 30, new int[0]), AvcMath.LEVEL_4, "1080p30 level 4");
    eq(AvcMath.chooseLevel(1920, 1080, 60, new int[0]), AvcMath.LEVEL_42, "1080p60 level 4.2");
    eq(AvcMath.chooseLevel(3840, 2160, 30, new int[0]), AvcMath.LEVEL_51, "4k30 level 5.1");
    eq(AvcMath.chooseLevel(3840, 2160, 60, new int[0]), AvcMath.LEVEL_52, "4k60 level 5.2");
    eq(AvcMath.chooseLevel(1280, 720, 30, new int[0]), AvcMath.LEVEL_31, "720p30 level 3.1");
    eq(AvcMath.chooseLevel(640, 480, 30, new int[0]), AvcMath.LEVEL_3, "480p30 level 3");
    eq(AvcMath.chooseLevel(1920, 1080, 30, new int[] {AvcMath.LEVEL_41, AvcMath.LEVEL_42}),
        AvcMath.LEVEL_41, "choose lowest supported fitting level");
    eq(AvcMath.chooseLevel(3840, 2160, 60, new int[] {AvcMath.LEVEL_4}), AvcMath.LEVEL_4,
        "fall back to highest supported level when none fit");
    eq(AvcMath.PROFILES_TO_TRY[0], AvcMath.PROFILE_HIGH, "high profile first");
    eq(AvcMath.PROFILES_TO_TRY[1], AvcMath.PROFILE_MAIN, "main profile second");
    eq(AvcMath.PROFILES_TO_TRY[2], AvcMath.PROFILE_BASELINE, "baseline profile third");
  }

  private static void testCaptureMath() {
    int[][] ranges = {{15, 15}, {15, 30}, {30, 30}, {30, 60}, {60, 60}};
    eq(Arrays.toString(CaptureMath.chooseFpsRange(30, ranges)), "[30, 30]", "fps picks exact range");
    eq(Arrays.toString(CaptureMath.chooseFpsRange(60, ranges)), "[60, 60]", "fps picks high range");
    eq(Arrays.toString(CaptureMath.chooseFpsRange(24, ranges)), "[15, 30]", "fps picks containing range");
    eq(Arrays.toString(CaptureMath.chooseFpsRange(30, new int[][] {{15, 60}})), "[15, 60]", "fps picks only range");
    check(CaptureMath.chooseFpsRange(30, new int[0][]) == null, "no fps ranges");

    eq(CaptureMath.jpegOrientation(90, 0, false), 90, "back portrait orientation");
    eq(CaptureMath.jpegOrientation(90, 90, false), 0, "back landscape orientation");
    eq(CaptureMath.jpegOrientation(270, 90, true), 0, "front landscape orientation");
    eq(CaptureMath.jpegOrientation(270, 0, true), 270, "front portrait orientation");
    eq(CaptureMath.jpegOrientation(90, -90, false), 180, "negative rotation normalizes");
    eq(CaptureMath.exifOrientation(0), 1, "exif 0");
    eq(CaptureMath.exifOrientation(90), 6, "exif 90");
    eq(CaptureMath.exifOrientation(180), 3, "exif 180");
    eq(CaptureMath.exifOrientation(270), 8, "exif 270");

    SettingsModel before = new SettingsModel();
    SettingsModel other = before.copy();
    eq(CaptureMath.needsRestart(before, other), false, "same settings no restart");
    other.lens = "0:5";
    eq(CaptureMath.needsRestart(before, other), true, "lens needs restart");
    other = before.copy();
    other.width = 1280;
    eq(CaptureMath.needsRestart(before, other), true, "width needs restart");
    other = before.copy();
    other.height = 720;
    eq(CaptureMath.needsRestart(before, other), true, "height needs restart");
    other = before.copy();
    other.fps = 60;
    eq(CaptureMath.needsRestart(before, other), true, "fps needs restart");
    other = before.copy();
    other.bitRate = 20_000_000;
    eq(CaptureMath.needsRestart(before, other), true, "bitrate needs restart");
    other = before.copy();
    other.iso = 200;
    other.isoAuto = false;
    eq(CaptureMath.needsRestart(before, other), false, "iso changes without restart");
    other = before.copy();
    other.focusKind = "point";
    eq(CaptureMath.needsRestart(before, other), false, "focus changes without restart");
  }

  private interface ThrowingRunnable {
    void run() throws Exception;
  }

  private static void fails(ThrowingRunnable action, String message) {
    try {
      action.run();
    } catch (Exception expected) {
      passed++;
      return;
    }
    throw new AssertionError("Test failed: " + message + " (expected an error)");
  }

  private static void check(boolean condition, String message) {
    if (!condition) throw new AssertionError("Test failed: " + message);
    passed++;
  }

  private static void eq(Object actual, Object expected, String message) {
    if (actual == null ? expected != null : !actual.equals(expected)) {
      throw new AssertionError("Test failed: " + message + " (expected " + expected + ", got " + actual + ")");
    }
    passed++;
  }

  private static void close(double actual, double expected, double tolerance, String message) {
    if (Math.abs(actual - expected) > tolerance) {
      throw new AssertionError("Test failed: " + message + " (expected " + expected + " +/- " + tolerance + ", got " + actual + ")");
    }
    passed++;
  }
}
