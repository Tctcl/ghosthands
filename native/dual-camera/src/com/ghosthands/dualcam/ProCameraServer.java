package com.ghosthands.dualcam;

import android.content.Context;
import android.hardware.camera2.CameraManager;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

/**
 * Camera program with lenses and manual settings. `list` prints the lenses and ends; `run` opens one lens,
 * streams H.264 on the video socket and takes commands and photos on the control socket.
 */
public final class ProCameraServer {
  private ProCameraServer() {}

  public static void main(String[] args) {
    try {
      AndroidShell.prepare();
      if (args.length == 1 && "list".equals(args[0])) {
        list();
        System.out.flush();
        Runtime.getRuntime().halt(0);
        return;
      }
      if (args.length == 4 && "run".equals(args[0])) {
        int code = run(args);
        Runtime.getRuntime().halt(code);
        return;
      }
      throw new IllegalArgumentException(
          "Usage: ProCameraServer list, or ProCameraServer run <video socket> <control socket> <base64 settings>.");
    } catch (Throwable error) {
      String message = error.getMessage() == null ? error.toString() : error.getMessage();
      System.err.println("Ghosthands pro camera failed: " + message);
      if (!(error instanceof IllegalArgumentException)) error.printStackTrace(System.err);
      Runtime.getRuntime().halt(2);
    }
  }

  private static void list() throws Exception {
    Context context = AndroidShell.shellContext();
    CameraManager manager = AndroidShell.cameraManager(context);
    LensScanner.Catalog catalog = LensScanner.scan(manager);
    List<Object> lenses = new ArrayList<>();
    for (LensModel model : catalog.models) lenses.add(model.toJson());
    System.out.println("GHOSTHANDS_LENSES " + Json.stringify(lenses));
  }

  private static int run(String[] args) throws Exception {
    Context context = AndroidShell.shellContext();
    CameraManager manager = AndroidShell.cameraManager(context);
    String encoded = args[3];
    String json = new String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8);
    SettingsModel initial = ProProtocol.parseInitialSettings(json);
    LensScanner.Catalog catalog = LensScanner.scan(manager);
    if (catalog.find(initial.lens) == null) {
      throw new IllegalArgumentException("Unknown lens " + initial.lens + ".");
    }
    ProSession session = new ProSession(args[1], args[2], initial, context, manager, catalog);
    return session.run();
  }
}
