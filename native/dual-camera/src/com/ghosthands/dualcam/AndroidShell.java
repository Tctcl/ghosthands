package com.ghosthands.dualcam;

import android.content.AttributionSource;
import android.content.Context;
import android.content.ContextWrapper;
import android.hardware.camera2.CameraManager;
import android.os.Looper;
import android.os.Process;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** The shell context and CameraManager that both camera servers run with through app_process. */
final class AndroidShell {
  private static final String SHELL_PACKAGE = "com.android.shell";

  private AndroidShell() {}

  static void prepare() throws Exception {
    Looper.prepareMainLooper();
    avoidDesktopModeSettingsLookup();
  }

  static Context shellContext() throws Exception {
    return shellContext(systemContext());
  }

  static Context systemContext() throws Exception {
    Class<?> activityThread = Class.forName("android.app.ActivityThread");
    Method systemMain = activityThread.getMethod("systemMain");
    Object thread = systemMain.invoke(null);
    return (Context) activityThread.getMethod("getSystemContext").invoke(thread);
  }

  static Context shellContext(Context base) throws Exception {
    AttributionSource shellAttribution =
        new AttributionSource.Builder(Process.myUid()).setPackageName(SHELL_PACKAGE).build();
    Context fakeContext = new ContextWrapper(base) {
      @Override
      public String getOpPackageName() {
        return SHELL_PACKAGE;
      }

      @Override
      public String getPackageName() {
        return SHELL_PACKAGE;
      }

      @Override
      public android.content.pm.PackageManager getPackageManager() {
        return base.getPackageManager();
      }

      @Override
      public AttributionSource getAttributionSource() {
        return shellAttribution;
      }
    };
    return fakeContext;
  }

  static void avoidDesktopModeSettingsLookup() {
    try {
      Class<?> flagsClass = Class.forName("android.window.DesktopModeFlags");
      Field cachedOverride = flagsClass.getDeclaredField("sCachedToggleOverride");
      Class<?> overrideType = Class.forName("android.window.DesktopModeFlags$ToggleOverride");
      Object unset = overrideType.getField("OVERRIDE_UNSET").get(null);
      cachedOverride.setAccessible(true);
      cachedOverride.set(null, unset);
    } catch (Throwable ignored) {
      // Older Android versions do not have this desktop-mode compatibility setting.
    }
  }

  static CameraManager cameraManager(Context context) throws Exception {
    try {
      Constructor<CameraManager> constructor = CameraManager.class.getDeclaredConstructor(Context.class);
      constructor.setAccessible(true);
      return constructor.newInstance(context);
    } catch (NoSuchMethodException ignored) {
      return (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
    }
  }
}
