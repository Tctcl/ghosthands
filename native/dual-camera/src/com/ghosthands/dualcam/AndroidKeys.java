package com.ghosthands.dualcam;

import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.CaptureResult;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** Reads newer Camera2 keys by name so the program still runs on older phones. */
final class AndroidKeys {
  private AndroidKeys() {}

  static Object staticField(Class<?> owner, String name) {
    try {
      Field field = owner.getField(name);
      return field.get(null);
    } catch (Throwable ignored) {
      return null;
    }
  }

  static Integer metadataInt(String name) {
    Object value = staticField(CameraMetadata.class, name);
    return value instanceof Integer number ? number : null;
  }

  static CameraCharacteristics.Key<?> characteristicsKey(String name) {
    Object value = staticField(CameraCharacteristics.class, name);
    return value instanceof CameraCharacteristics.Key<?> key ? key : null;
  }

  static CaptureRequest.Key<?> requestKey(String name) {
    Object value = staticField(CaptureRequest.class, name);
    return value instanceof CaptureRequest.Key<?> key ? key : null;
  }

  @SuppressWarnings("unchecked")
  static Object characteristic(CameraCharacteristics characteristics, String fieldName) {
    Object key = staticField(CameraCharacteristics.class, fieldName);
    if (!(key instanceof CameraCharacteristics.Key<?>)) return null;
    try {
      Method get = CameraCharacteristics.class.getMethod("get", CameraCharacteristics.Key.class);
      return get.invoke(characteristics, key);
    } catch (Throwable ignored) {
      return null;
    }
  }

  static boolean hasRequestKey(CameraCharacteristics characteristics, String fieldName) {
    Object key = staticField(CaptureRequest.class, fieldName);
    if (!(key instanceof CaptureRequest.Key<?>)) return false;
    try {
      return characteristics.getAvailableCaptureRequestKeys().contains(key);
    } catch (Throwable ignored) {
      return false;
    }
  }

  @SuppressWarnings("unchecked")
  static boolean setRequest(CaptureRequest.Builder builder, String fieldName, Object value) {
    Object key = staticField(CaptureRequest.class, fieldName);
    if (!(key instanceof CaptureRequest.Key<?>)) return false;
    try {
      builder.set((CaptureRequest.Key<Object>) key, value);
      return true;
    } catch (Throwable ignored) {
      return false;
    }
  }

  @SuppressWarnings("unchecked")
  static boolean setRequest(CaptureRequest.Builder builder, CaptureRequest.Key<?> key, Object value) {
    if (key == null) return false;
    try {
      builder.set((CaptureRequest.Key<Object>) key, value);
      return true;
    } catch (Throwable ignored) {
      return false;
    }
  }

  @SuppressWarnings("unchecked")
  static <T> T resultValue(CaptureResult result, CaptureResult.Key<T> key) {
    try {
      return result.get(key);
    } catch (Throwable ignored) {
      return null;
    }
  }

  @SuppressWarnings("unchecked")
  static <T> T resultValue(CaptureResult result, String fieldName) {
    Object key = staticField(CaptureResult.class, fieldName);
    if (!(key instanceof CaptureResult.Key<?>)) return null;
    try {
      return result.get((CaptureResult.Key<T>) key);
    } catch (Throwable ignored) {
      return null;
    }
  }

  static <T> T physicalResultValue(TotalCaptureResult result, String physicalId, CaptureResult.Key<T> key) {
    if (result == null || physicalId == null) return null;
    try {
      CaptureResult physical = result.getPhysicalCameraResults().get(physicalId);
      if (physical == null) return null;
      return physical.get(key);
    } catch (Throwable ignored) {
      return null;
    }
  }
}
