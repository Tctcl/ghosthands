package com.ghosthands.dualcam;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.AttributionSource;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.Process;
import android.view.Surface;

import java.io.DataOutputStream;
import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Concurrent front and back camera server. Each socket writes big-endian packets:
 * int32 MediaCodec flags, int64 presentation timestamp in microseconds, int32 payload
 * length, then H.264 bytes. CODEC_CONFIG marks the SPS/PPS packet and KEY_FRAME marks
 * keyframes. This is intentionally a small private wire format, parsed by Ghosthands.
 */
public final class DualCameraServer {
  private static final String SHELL_PACKAGE = "com.android.shell";
  private static final int BUFFER_TIMEOUT_US = 100_000;
  private static final AtomicBoolean STOPPING = new AtomicBoolean(false);

  private DualCameraServer() {}

  public static void main(String[] args) {
    if (args.length != 6) {
      fail("Expected back socket, front socket, width, height, bitrate and fps.");
      return;
    }

    LocalServerSocket backServer = null;
    LocalServerSocket frontServer = null;
    LocalSocket backClient = null;
    LocalSocket frontClient = null;
    CameraState back = null;
    CameraState front = null;
    try {
      Looper.prepareMainLooper();
      avoidDesktopModeSettingsLookup();
      Context context = shellContext(systemContext());
      CameraManager manager = cameraManager(context);
      if (manager == null) throw new IllegalStateException("Android camera service is unavailable.");

      String backId = null;
      String frontId = null;
      for (String id : manager.getCameraIdList()) {
        CameraCharacteristics characteristics = manager.getCameraCharacteristics(id);
        Integer facing = characteristics.get(CameraCharacteristics.LENS_FACING);
        if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK && backId == null) {
          backId = id;
        } else if (facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT && frontId == null) {
          frontId = id;
        }
      }
      if (backId == null || frontId == null) {
        fail("This device does not report both a front and a back camera.");
        return;
      }
      if (!hasConcurrentPair(manager.getConcurrentCameraIds(), backId, frontId)) {
        System.err.println("Ghosthands dual camera unsupported: the phone does not allow its front and back cameras at once.");
        Runtime.getRuntime().halt(2);
      }

      int width = Integer.parseInt(args[2]);
      int height = Integer.parseInt(args[3]);
      int bitrate = Integer.parseInt(args[4]);
      int fps = Integer.parseInt(args[5]);

      backServer = new LocalServerSocket(args[0]);
      frontServer = new LocalServerSocket(args[1]);
      System.out.println("Ghosthands dual camera listening");
      backClient = backServer.accept();
      frontClient = frontServer.accept();
      back = new CameraState(backId, backClient, width, height, bitrate, fps);
      front = new CameraState(frontId, frontClient, width, height, bitrate, fps);

      // Camera2's concurrent API permits both opens only for a pair returned above.
      back.prepareEncoder();
      front.prepareEncoder();
      back.open(manager);
      front.open(manager);
      back.configure();
      front.configure();
      back.startRepeating();
      front.startRepeating();
      System.out.println("Ghosthands dual camera running");
      CameraState backOutput = back;
      CameraState frontOutput = front;
      Thread backDrain = new Thread(() -> drain(backOutput), "dual-back-output");
      Thread frontDrain = new Thread(() -> drain(frontOutput), "dual-front-output");
      backDrain.start();
      frontDrain.start();
      backDrain.join();
      frontDrain.join();
      STOPPING.set(true);
    } catch (Throwable error) {
      System.err.println("Ghosthands dual camera failed: " + error);
      error.printStackTrace(System.err);
      STOPPING.set(true);
    } finally {
      close(front);
      close(back);
      close(frontClient);
      close(backClient);
      close(frontServer);
      close(backServer);
      Runtime.getRuntime().halt(0);
    }
  }

  private static Context systemContext() throws Exception {
    Class<?> activityThread = Class.forName("android.app.ActivityThread");
    Method systemMain = activityThread.getMethod("systemMain");
    Object thread = systemMain.invoke(null);
    return (Context) activityThread.getMethod("getSystemContext").invoke(thread);
  }

  private static Context shellContext(Context base) throws Exception {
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

  private static void avoidDesktopModeSettingsLookup() {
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

  private static CameraManager cameraManager(Context context) throws Exception {
    try {
      Constructor<CameraManager> constructor = CameraManager.class.getDeclaredConstructor(Context.class);
      constructor.setAccessible(true);
      return constructor.newInstance(context);
    } catch (NoSuchMethodException ignored) {
      return (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
    }
  }

  private static boolean hasConcurrentPair(Set<Set<String>> combinations, String backId, String frontId) {
    if (combinations == null) return false;
    for (Set<String> combination : combinations) {
      if (combination.contains(backId) && combination.contains(frontId)) return true;
    }
    return false;
  }

  private static void close(CameraState state) {
    if (state == null) return;
    state.close();
  }

  private static void drain(CameraState state) {
    try {
      state.drain();
    } catch (Throwable error) {
      if (!STOPPING.get()) {
        System.err.println("Ghosthands dual camera stream failed: " + error);
        STOPPING.set(true);
      }
    }
  }

  private static void close(AutoCloseable closeable) {
    if (closeable == null) return;
    try {
      closeable.close();
    } catch (Exception ignored) {
      // Best-effort cleanup; the process is halted immediately after.
    }
  }

  private static void fail(String message) {
    System.err.println("Ghosthands dual camera failed: " + message);
    Runtime.getRuntime().halt(2);
  }

  private static final class CameraState {
    private final String cameraId;
    private final LocalSocket socket;
    private final int width;
    private final int height;
    private final int bitrate;
    private final int fps;
    private final HandlerThread cameraThread;
    private final Handler cameraHandler;
    private final HandlerThread encoderThread;
    private final Handler encoderHandler;
    private MediaCodec encoder;
    private Surface encoderSurface;
    private CameraDevice camera;
    private CameraCaptureSession session;

    CameraState(String cameraId, LocalSocket socket, int width, int height, int bitrate, int fps) {
      this.cameraId = cameraId;
      this.socket = socket;
      this.width = width;
      this.height = height;
      this.bitrate = bitrate;
      this.fps = fps;
      cameraThread = new HandlerThread("dual-camera-" + cameraId);
      cameraThread.start();
      cameraHandler = new Handler(cameraThread.getLooper());
      encoderThread = new HandlerThread("dual-encoder-" + cameraId);
      encoderThread.start();
      encoderHandler = new Handler(encoderThread.getLooper());
    }

    void prepareEncoder() throws IOException {
      MediaFormat format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height);
      format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
      format.setInteger(MediaFormat.KEY_BIT_RATE, bitrate);
      format.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
      format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
      format.setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
      format.setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel31);
      encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
      encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
      encoderSurface = encoder.createInputSurface();
      encoder.start();
    }

    void open(CameraManager manager) throws Exception {
      CountDownLatch opened = new CountDownLatch(1);
      final CameraDevice[] result = new CameraDevice[1];
      final String[] error = new String[1];
      manager.openCamera(cameraId, new CameraDevice.StateCallback() {
        @Override
        public void onOpened(CameraDevice device) {
          result[0] = device;
          opened.countDown();
        }

        @Override
        public void onDisconnected(CameraDevice device) {
          device.close();
          error[0] = "Camera " + cameraId + " disconnected.";
          opened.countDown();
        }

        @Override
        public void onError(CameraDevice device, int code) {
          device.close();
          error[0] = "Camera " + cameraId + " failed to open (error " + code + ").";
          opened.countDown();
        }
      }, cameraHandler);
      if (!opened.await(15, TimeUnit.SECONDS)) throw new IOException("Timed out opening camera " + cameraId + ".");
      if (error[0] != null) throw new IOException(error[0]);
      camera = result[0];
      if (camera == null) throw new IOException("Camera " + cameraId + " did not open.");
    }

    void configure() throws Exception {
      CountDownLatch configured = new CountDownLatch(1);
      final String[] error = new String[1];
      List<Surface> outputs = new ArrayList<>();
      outputs.add(encoderSurface);
      camera.createCaptureSession(outputs, new CameraCaptureSession.StateCallback() {
        @Override
        public void onConfigured(CameraCaptureSession captureSession) {
          session = captureSession;
          configured.countDown();
        }

        @Override
        public void onConfigureFailed(CameraCaptureSession captureSession) {
          error[0] = "Camera " + cameraId + " could not configure an encoder surface.";
          configured.countDown();
        }
      }, cameraHandler);
      if (!configured.await(15, TimeUnit.SECONDS)) throw new IOException("Timed out configuring camera " + cameraId + ".");
      if (error[0] != null) throw new IOException(error[0]);
      if (session == null) throw new IOException("Camera " + cameraId + " did not configure.");
    }

    void startRepeating() throws CameraAccessException {
      CaptureRequest.Builder request = camera.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
      request.addTarget(encoderSurface);
      request.set(CaptureRequest.CONTROL_MODE, CameraMetadataCompat.AUTO);
      session.setRepeatingRequest(
          request.build(),
          new CameraCaptureSession.CaptureCallback() {
            private boolean reportedCapture;

            @Override
            public void onCaptureCompleted(
                CameraCaptureSession captureSession,
                CaptureRequest captureRequest,
                android.hardware.camera2.TotalCaptureResult result) {
              if (!reportedCapture) {
                System.out.println("Ghosthands dual camera capture active for camera " + cameraId);
                reportedCapture = true;
              }
            }

            @Override
            public void onCaptureFailed(
                CameraCaptureSession captureSession,
                CaptureRequest captureRequest,
                android.hardware.camera2.CaptureFailure failure) {
              System.err.println(
                  "Ghosthands dual camera capture failed for camera " + cameraId
                      + ": reason=" + failure.getReason());
            }
          },
          cameraHandler);
    }

    void drain() throws IOException {
      DataOutputStream output = new DataOutputStream(socket.getOutputStream());
      MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
      boolean reportedOutput = false;
      while (!STOPPING.get() && !Thread.currentThread().isInterrupted()) {
        int index = encoder.dequeueOutputBuffer(info, BUFFER_TIMEOUT_US);
        if (index == MediaCodec.INFO_TRY_AGAIN_LATER) continue;
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          System.out.println("Ghosthands dual camera encoder format changed for camera " + cameraId);
          continue;
        }
        if (index < 0) continue;
        ByteBuffer buffer = encoder.getOutputBuffer(index);
        if (buffer != null && info.size > 0) {
          if (!reportedOutput) {
            System.out.println(
                "Ghosthands dual camera encoder output for camera " + cameraId
                    + ": flags=" + info.flags + " bytes=" + info.size);
            reportedOutput = true;
          }
          buffer.position(info.offset);
          buffer.limit(info.offset + info.size);
          byte[] bytes = new byte[info.size];
          buffer.get(bytes);
          output.writeInt(info.flags);
          output.writeLong(info.presentationTimeUs);
          output.writeInt(bytes.length);
          output.write(bytes);
          output.flush();
        }
        encoder.releaseOutputBuffer(index, false);
      }
    }

    void close() {
      STOPPING.set(true);
      try {
        if (session != null) session.stopRepeating();
      } catch (Exception ignored) {
        // Session may already be stopped.
      }
      try {
        if (session != null) session.close();
      } catch (Exception ignored) {
        // Session may already be closed.
      }
      try {
        if (camera != null) camera.close();
      } catch (Exception ignored) {
        // Camera may already be closed.
      }
      try {
        if (encoder != null) {
          encoder.stop();
          encoder.release();
        }
      } catch (Exception ignored) {
        // Encoder may not have started.
      }
      try {
        if (encoderSurface != null) encoderSurface.release();
      } catch (Exception ignored) {
        // Surface may already be released.
      }
      cameraThread.quitSafely();
      encoderThread.quitSafely();
    }
  }

  /** CameraMetadata.CONTROL_MODE_AUTO without pulling in another helper class. */
  private static final class CameraMetadataCompat {
    static final int AUTO = 1;
  }
}
