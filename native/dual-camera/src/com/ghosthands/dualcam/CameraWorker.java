package com.ghosthands.dualcam;

import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureFailure;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.ColorSpaceTransform;
import android.hardware.camera2.params.MeteringRectangle;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.RggbChannelVector;
import android.hardware.camera2.params.SessionConfiguration;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.hardware.display.DisplayManager;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Range;
import android.util.Rational;
import android.util.Size;
import android.view.Display;
import android.view.Surface;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

/** Owns the camera, its sessions, encoder, capture requests and still photo pipeline. */
final class CameraWorker {
  interface StopHandler {
    void stop(String message, int exitCode);
  }

  private static final Object PRECAPTURE_TAG = new Object();
  private static final Object AF_TRIGGER_TAG = new Object();
  private static final long RESULT_TIMEOUT_MS = 15_000;

  private final Context context;
  private final CameraManager manager;
  private final LensScanner.Catalog catalog;
  private final VideoSender videoSender;
  private final ControlSender controlSender;
  private final StopHandler stopHandler;
  private final HandlerThread cameraThread;
  private final Handler cameraHandler;
  private final HandlerThread imageThread;
  private final Handler imageHandler;
  private final Object requestLock = new Object();
  private final ResultStore resultStore = new ResultStore();
  private final Object measurementLock = new Object();
  private final Object settleLock = new Object();

  private volatile boolean closing;
  private volatile boolean stopRequested;
  private volatile LensHandle handle;
  private volatile SettingsModel settings;
  private volatile CameraDevice camera;
  private volatile CameraCaptureSession captureSession;
  private volatile Surface encoderSurface;
  private volatile boolean haveMeasurement;
  private volatile LensHandle learningLens;
  /** While a flash photo is taken the video meters for the flash too, or the phone would forget its measurement. */
  private volatile boolean flashing;
  private volatile double lastMeasuredIso;
  private volatile double lastMeasuredShutterNs;
  private volatile boolean halfPending;
  private volatile PhotoJob activeJob;
  private volatile PrecaptureState activePrecapture;

  private ImageReader streamJpegReader;
  private ImageReader streamRawReader;
  private boolean jpegInSession;
  private boolean rawInSession;
  private EncoderState encoderState;
  private int encoderGeneration;
  private long lastMeasuredSentMs;

  // Written and read on the camera thread, except the command thread sets them before photo commands.
  private boolean settleArmed;
  private String settleExposureKey;
  private int settleStableFrames;
  private long settleStartMs;

  CameraWorker(
      Context context, CameraManager manager, LensScanner.Catalog catalog, SettingsModel initial,
      VideoSender videoSender, ControlSender controlSender, StopHandler stopHandler) {
    this.context = context;
    this.manager = manager;
    this.catalog = catalog;
    this.videoSender = videoSender;
    this.controlSender = controlSender;
    this.stopHandler = stopHandler;
    this.cameraThread = new HandlerThread("pro-camera-callbacks");
    this.cameraThread.start();
    this.cameraHandler = new Handler(cameraThread.getLooper());
    this.imageThread = new HandlerThread("pro-camera-images");
    this.imageThread.start();
    this.imageHandler = new Handler(imageThread.getLooper());
    LensHandle first = catalog.find(initial.lens);
    if (first == null) throw new IllegalArgumentException("Unknown lens " + initial.lens + ".");
    this.handle = first;
    this.settings = initial.fit(first.model);
  }

  SettingsModel settings() {
    return settings;
  }

  void start() throws Exception {
    if (closing) throw new IOException("The camera worker is closed.");
    openCamera(handle.cameraId);
    configureStream();
    pushRepeatingWith(settings, handle, "point".equals(settings.focusKind));
    System.out.println("Ghosthands pro camera running on lens " + handle.lensId);
  }

  void abort() {
    stopRequested = true;
    PhotoJob job = activeJob;
    if (job != null) job.fail("The connection closed.");
    PrecaptureState precapture = activePrecapture;
    if (precapture != null) precapture.abort();
    synchronized (settleLock) {
      settleArmed = false;
      settleLock.notifyAll();
    }
    synchronized (measurementLock) {
      measurementLock.notifyAll();
    }
  }

  SettingsModel applyChange(SettingsChange change) throws Exception {
    checkUsable();
    SettingsModel previous = settings;
    LensHandle previousHandle = handle;
    String targetLensId = change.hasLens ? change.lens : previous.lens;
    LensHandle wanted = catalog.find(targetLensId);
    if (wanted == null) throw new IOException("Unknown lens " + targetLensId + ".");
    SettingsModel candidate = change.applyTo(previous).fit(wanted.model);
    boolean restart = CaptureMath.needsRestart(previous, candidate);
    boolean triggerFocus = change.hasFocus && "point".equals(candidate.focusKind);
    if (restart) {
      try {
        restartCamera(candidate, wanted);
      } catch (Exception error) {
        try {
          restartCamera(previous, previousHandle);
        } catch (Exception ignored) {
          stopHandler.stop("Could not restore the camera after a failed setting change: " + error.getMessage(), 2);
        }
        throw new IOException(error.getMessage() == null ? "Could not reopen the camera." : error.getMessage(), error);
      }
    } else {
      settings = candidate;
      handle = wanted;
      pushRepeatingWith(candidate, wanted, triggerFocus);
    }
    return candidate;
  }

  private void checkUsable() throws IOException {
    if (closing || stopRequested) throw new IOException("The camera is closing.");
  }

  private void restartCamera(SettingsModel next, LensHandle nextHandle) throws Exception {
    checkUsable();
    boolean cameraChanged = !handle.cameraId.equals(nextHandle.cameraId);
    boolean lensChanged = !handle.lensId.equals(nextHandle.lensId);
    stopStreamResources();
    if (cameraChanged) {
      closeCamera();
    }
    handle = nextHandle;
    settings = next;
    if (cameraChanged || lensChanged) resetMeasurement();
    if (camera == null) openCamera(nextHandle.cameraId);
    configureStream();
    pushRepeatingWith(next, nextHandle, "point".equals(next.focusKind));
  }

  private void resetMeasurement() {
    haveMeasurement = false;
    lastMeasuredIso = 0;
    lastMeasuredShutterNs = 0;
    synchronized (measurementLock) {
      measurementLock.notifyAll();
    }
  }

  // ---------------------------------------------------------------- camera setup

  private void openCamera(String cameraId) throws Exception {
    final CountDownLatch opened = new CountDownLatch(1);
    final CameraDevice[] result = new CameraDevice[1];
    final String[] error = new String[1];
    final AtomicBoolean opening = new AtomicBoolean(true);
    CameraDevice.StateCallback callback = new CameraDevice.StateCallback() {
      @Override
      public void onOpened(CameraDevice device) {
        if (closing || stopRequested) {
          device.close();
          error[0] = "The camera closed while opening.";
        } else {
          result[0] = device;
        }
        opening.set(false);
        opened.countDown();
      }

      @Override
      public void onDisconnected(CameraDevice device) {
        device.close();
        String message = "Camera " + cameraId + " was closed by the phone, for example because another app or a call needs it.";
        if (opening.getAndSet(false)) {
          error[0] = message;
          opened.countDown();
        } else if (!closing) {
          stopHandler.stop(message, 2);
        }
      }

      @Override
      public void onError(CameraDevice device, int code) {
        device.close();
        String message = cameraErrorMessage(cameraId, code);
        if (opening.getAndSet(false)) {
          error[0] = message;
          opened.countDown();
        } else if (!closing) {
          stopHandler.stop(message, 2);
        }
      }
    };
    try {
      manager.openCamera(cameraId, callback, cameraHandler);
    } catch (CameraAccessException errorAccess) {
      throw new IOException(cameraErrorMessage(cameraId, errorAccess.getReason()), errorAccess);
    } catch (SecurityException errorSecurity) {
      throw new IOException("The camera permission was refused for camera " + cameraId + ".", errorSecurity);
    }
    if (!opened.await(15, TimeUnit.SECONDS)) {
      throw new IOException("Timed out opening camera " + cameraId + ".");
    }
    if (!opening.get() && error[0] != null) throw new IOException(error[0]);
    if (result[0] == null) throw new IOException("Camera " + cameraId + " did not open.");
    camera = result[0];
  }

  private static String cameraErrorMessage(String cameraId, int code) {
    if (code == CameraDevice.StateCallback.ERROR_CAMERA_IN_USE || code == CameraDevice.StateCallback.ERROR_MAX_CAMERAS_IN_USE) {
      return "Camera " + cameraId + " is already in use by another app. Close the other camera app and try again.";
    }
    if (code == CameraDevice.StateCallback.ERROR_CAMERA_DISABLED) {
      return "Camera " + cameraId + " is switched off by the phone.";
    }
    if (code == CameraDevice.StateCallback.ERROR_CAMERA_SERVICE) {
      return "The phone's camera service stopped while using camera " + cameraId + ".";
    }
    return "Camera " + cameraId + " could not be used (error " + code + ").";
  }

  private void closeCamera() {
    CameraDevice device = camera;
    camera = null;
    if (device != null) {
      try {
        device.close();
      } catch (Throwable ignored) {
        // Already closed.
      }
    }
  }

  private void configureStream() throws Exception {
    stopStreamResources();
    EncoderState created = createEncoder(settings);
    encoderState = created;
    encoderSurface = created.surface;
    // A slow photo output slows the video down even while no photo is taken. Then photos get a session of their own.
    if (handle.photoSize != null
        && CaptureMath.photoFitsVideo(handle.photoNeedsMaxResolution, handle.photoFrameNs, settings.fps)) {
      boolean raw = handle.rawAvailable && CaptureMath.keepsUp(handle.rawFrameNs, settings.fps);
      if (tryConfigureStreamSession(true, raw)) return;
      if (raw && tryConfigureStreamSession(true, false)) return;
    }
    if (tryConfigureStreamSession(false, false)) return;
    stopStreamResources();
    throw new IOException("Camera " + handle.cameraId + " could not start the video stream.");
  }

  private void stopStreamResources() {
    CameraCaptureSession session = captureSession;
    captureSession = null;
    if (session != null) {
      try {
        session.stopRepeating();
      } catch (Throwable ignored) {
        // Session may already be stopped.
      }
      try {
        session.close();
      } catch (Throwable ignored) {
        // Already closed.
      }
    }
    closeReader(streamJpegReader);
    closeReader(streamRawReader);
    streamJpegReader = null;
    streamRawReader = null;
    stopEncoder();
    encoderSurface = null;
    jpegInSession = false;
    rawInSession = false;
  }

  private boolean tryConfigureStreamSession(boolean withJpeg, boolean withRaw) {
    ImageReader jpeg = null;
    ImageReader raw = null;
    List<OutputConfiguration> configurations = new ArrayList<>();
    try {
      if (withJpeg) {
        if (handle.photoSize == null) return false;
        jpeg = ImageReader.newInstance(handle.photoSize.getWidth(), handle.photoSize.getHeight(), ImageFormat.JPEG, 4);
        jpeg.setOnImageAvailableListener(this::onImageAvailable, imageHandler);
        configurations.add(outputConfiguration(jpeg.getSurface()));
      }
      if (withRaw) {
        if (handle.rawSize == null) return false;
        raw = ImageReader.newInstance(handle.rawSize.getWidth(), handle.rawSize.getHeight(), ImageFormat.RAW_SENSOR, 2);
        raw.setOnImageAvailableListener(this::onImageAvailable, imageHandler);
        configurations.add(outputConfiguration(raw.getSurface()));
      }
      configurations.add(outputConfiguration(encoderSurface));
      CameraCaptureSession configured = createSession(configurations, "the video stream");
      if (configured == null) {
        closeReader(jpeg);
        closeReader(raw);
        return false;
      }
      captureSession = configured;
      streamJpegReader = jpeg;
      streamRawReader = raw;
      jpegInSession = withJpeg;
      rawInSession = withRaw;
      return true;
    } catch (Throwable error) {
      closeReader(jpeg);
      closeReader(raw);
      return false;
    }
  }

  private OutputConfiguration outputConfiguration(Surface surface) {
    OutputConfiguration configuration = new OutputConfiguration(surface);
    if (handle.physical()) configuration.setPhysicalCameraId(handle.physicalId);
    return configuration;
  }

  private CameraCaptureSession createSession(List<OutputConfiguration> configurations, String what) throws Exception {
    final CountDownLatch done = new CountDownLatch(1);
    final CameraCaptureSession[] result = new CameraCaptureSession[1];
    final String[] error = new String[1];
    CameraDevice device = camera;
    if (device == null) throw new IOException("The camera is not open.");
    CameraCaptureSession.StateCallback callback = new CameraCaptureSession.StateCallback() {
      @Override
      public void onConfigured(CameraCaptureSession session) {
        result[0] = session;
        done.countDown();
      }

      @Override
      public void onConfigureFailed(CameraCaptureSession session) {
        if (session != null) {
          try {
            session.close();
          } catch (Throwable ignored) {
            // Failed sessions are closed best-effort.
          }
        }
        error[0] = "The camera refused the session for " + what + ".";
        done.countDown();
      }
    };
    try {
      SessionConfiguration wanted = new SessionConfiguration(
          SessionConfiguration.SESSION_REGULAR, configurations, cameraHandler::post, callback);
      // Phones choose the sensor's speed when the session starts, so 60 pictures a second must be asked for here.
      CaptureRequest.Builder first = newBuilder(device, handle, CameraDevice.TEMPLATE_RECORD);
      int[] range = CaptureMath.chooseFpsRange(settings.fps, handle.fpsRanges);
      if (range != null) first.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, new Range<>(range[0], range[1]));
      wanted.setSessionParameters(first.build());
      device.createCaptureSession(wanted);
    } catch (Throwable errorCreate) {
      throw new IOException("Could not configure " + what + ": " + errorCreate.getMessage(), errorCreate);
    }
    if (!done.await(15, TimeUnit.SECONDS)) throw new IOException("Timed out configuring " + what + ".");
    if (error[0] != null) throw new IOException(error[0]);
    if (result[0] == null) throw new IOException("The camera did not configure " + what + ".");
    return result[0];
  }

  private void closeReader(ImageReader reader) {
    if (reader == null) return;
    try {
      reader.setOnImageAvailableListener(null, null);
      reader.close();
    } catch (Throwable ignored) {
      // Already closed.
    }
  }

  // ---------------------------------------------------------------- encoder

  private static final class EncoderState {
    MediaCodec codec;
    Surface surface;
    Thread drainThread;
    volatile boolean running = true;
  }

  private EncoderState createEncoder(SettingsModel model) throws IOException {
    List<MediaCodecInfo> encoders = avcEncodersForSize(model.width, model.height);
    for (MediaCodecInfo info : encoders) {
      MediaCodecInfo.CodecCapabilities capabilities;
      try {
        capabilities = info.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC);
      } catch (Throwable ignored) {
        continue;
      }
      boolean triedReported = false;
      for (int profile : AvcMath.PROFILES_TO_TRY) {
        int[] levels = levelsForProfile(capabilities, profile);
        if (levels.length == 0) continue;
        triedReported = true;
        int level = AvcMath.chooseLevel(model.width, model.height, model.fps, levels);
        EncoderState state = tryStartEncoder(info.getName(), profile, level, model);
        if (state != null) return state;
      }
      if (!triedReported) {
        for (int profile : AvcMath.PROFILES_TO_TRY) {
          int level = AvcMath.chooseLevel(model.width, model.height, model.fps, new int[0]);
          EncoderState state = tryStartEncoder(info.getName(), profile, level, model);
          if (state != null) return state;
        }
      }
    }
    int fallbackLevel = AvcMath.chooseLevel(model.width, model.height, model.fps, new int[0]);
    for (int profile : AvcMath.PROFILES_TO_TRY) {
      EncoderState state = tryStartEncoder(null, profile, fallbackLevel, model);
      if (state != null) return state;
    }
    throw new IOException("No H.264 encoder on this phone could encode " + model.width + "x" + model.height + ".");
  }

  private List<MediaCodecInfo> avcEncodersForSize(int width, int height) {
    List<MediaCodecInfo> out = new ArrayList<>();
    try {
      MediaCodecInfo[] infos = new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
      for (MediaCodecInfo info : infos) {
        if (info == null || !info.isEncoder()) continue;
        if (!Arrays.asList(info.getSupportedTypes()).contains(MediaFormat.MIMETYPE_VIDEO_AVC)) continue;
        try {
          MediaCodecInfo.VideoCapabilities video = info.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC).getVideoCapabilities();
          if (video == null || !video.isSizeSupported(width, height)) continue;
          out.add(info);
        } catch (Throwable ignored) {
          // Skip codecs whose capabilities cannot be read.
        }
      }
    } catch (Throwable ignored) {
      // Fall back to the default encoder below.
    }
    return out;
  }

  private static int[] levelsForProfile(MediaCodecInfo.CodecCapabilities capabilities, int profile) {
    List<Integer> levels = new ArrayList<>();
    if (capabilities == null || capabilities.profileLevels == null) return new int[0];
    for (MediaCodecInfo.CodecProfileLevel entry : capabilities.profileLevels) {
      if (entry == null) continue;
      boolean matches = entry.profile == profile
          || (profile == AvcMath.PROFILE_BASELINE && entry.profile == MediaCodecInfo.CodecProfileLevel.AVCProfileConstrainedBaseline);
      if (matches) levels.add(entry.level);
    }
    int[] out = new int[levels.size()];
    for (int index = 0; index < levels.size(); index++) out[index] = levels.get(index);
    return out;
  }

  private EncoderState tryStartEncoder(String codecName, int profile, int level, SettingsModel model) {
    MediaCodec codec = null;
    Surface surface = null;
    try {
      codec = codecName != null
          ? MediaCodec.createByCodecName(codecName)
          : MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
      MediaFormat format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, model.width, model.height);
      format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
      format.setInteger(MediaFormat.KEY_BIT_RATE, model.bitRate);
      format.setInteger(MediaFormat.KEY_FRAME_RATE, model.fps);
      format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
      format.setInteger(MediaFormat.KEY_PROFILE, profile);
      format.setInteger(MediaFormat.KEY_LEVEL, level);
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
      surface = codec.createInputSurface();
      codec.start();
      int generation = ++encoderGeneration;
      final MediaCodec ratedCodec = codec;
      videoSender.startStream(generation, model.bitRate, (rate) -> {
        try {
          Bundle params = new Bundle();
          params.putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, rate);
          ratedCodec.setParameters(params);
          System.out.println("Ghosthands pro camera video now at " + rate / 1000 + " kbit/s");
        } catch (Throwable ignored) {
          // The encoder is stopping, or keeps its rate.
        }
      });
      EncoderState state = new EncoderState();
      state.codec = codec;
      state.surface = surface;
      final MediaCodec drainCodec = codec;
      final int drainGeneration = generation;
      final EncoderState drainState = state;
      Thread drain = new Thread(() -> drainEncoder(drainCodec, drainGeneration, drainState), "pro-encoder-drain");
      drain.setDaemon(true);
      state.drainThread = drain;
      drain.start();
      return state;
    } catch (Throwable error) {
      if (surface != null) {
        try {
          surface.release();
        } catch (Throwable ignored) {
          // Best effort.
        }
      }
      if (codec != null) {
        try {
          codec.release();
        } catch (Throwable ignored) {
          // Best effort.
        }
      }
      return null;
    }
  }

  private void drainEncoder(MediaCodec codec, int generation, EncoderState state) {
    MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    while (state.running && !closing) {
      int index;
      try {
        index = codec.dequeueOutputBuffer(info, 100_000);
      } catch (Throwable error) {
        return;
      }
      if (index == MediaCodec.INFO_TRY_AGAIN_LATER) continue;
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue;
      if (index < 0) continue;
      try {
        ByteBuffer buffer = codec.getOutputBuffer(index);
        if (buffer != null && info.size > 0) {
          buffer.position(info.offset);
          buffer.limit(info.offset + info.size);
          byte[] bytes = new byte[info.size];
          buffer.get(bytes);
          videoSender.enqueue(generation, info.flags, info.presentationTimeUs, bytes);
        }
      } catch (Throwable ignored) {
        // Skip a malformed output buffer.
      } finally {
        try {
          codec.releaseOutputBuffer(index, false);
        } catch (Throwable ignored) {
          // Codec may be stopping.
        }
      }
    }
  }

  private void stopEncoder() {
    EncoderState state = encoderState;
    encoderState = null;
    if (state == null) return;
    state.running = false;
    Thread drain = state.drainThread;
    if (drain != null) drain.interrupt();
    if (drain != null) {
      try {
        drain.join(1000);
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
      }
    }
    if (state.codec != null) {
      try {
        state.codec.stop();
      } catch (Throwable ignored) {
        // Encoder may not have started.
      }
      try {
        state.codec.release();
      } catch (Throwable ignored) {
        // Already released.
      }
    }
    if (state.surface != null) {
      try {
        state.surface.release();
      } catch (Throwable ignored) {
        // Already released.
      }
    }
  }

  private void requestKeyFrame() {
    EncoderState state = encoderState;
    if (state == null || state.codec == null) return;
    try {
      Bundle params = new Bundle();
      params.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
      state.codec.setParameters(params);
    } catch (Throwable ignored) {
      // Next key frame interval will recover the stream.
    }
  }

  // ---------------------------------------------------------------- requests

  private CaptureRequest.Builder newBuilder(CameraDevice device, LensHandle lens, int template) throws CameraAccessException {
    if (lens.physical()) return device.createCaptureRequest(template, Collections.singleton(lens.physicalId));
    return device.createCaptureRequest(template);
  }

  private void pushRepeatingWith(SettingsModel model, LensHandle lens, boolean triggerFocus) {
    halfPending = needsHalfMeasurement(model, lens);
    CameraCaptureSession session = captureSession;
    CameraDevice device = camera;
    Surface target = encoderSurface;
    if (session == null || device == null || target == null) return;
    try {
      CaptureRequest.Builder builder = newBuilder(device, lens, CameraDevice.TEMPLATE_RECORD);
      populateRequest(builder, model, lens, false);
      builder.addTarget(target);
      CaptureRequest request = builder.build();
      synchronized (requestLock) {
        session.setRepeatingRequest(request, repeatingCallback, cameraHandler);
      }
      if (triggerFocus) triggerAutofocus(session, device, lens, model, target);
      if (model.whiteBalanceKelvin && lens.model.kelvin && !lens.supportsCct && !lens.lights.ready() && lens.needsLightColors()) {
        learnLightColors(session, device, lens, model, target);
      }
    } catch (Throwable error) {
      if (!closing && !stopRequested) {
        System.err.println("Ghosthands pro camera could not apply the settings: " + error.getMessage());
      }
    }
  }

  /** Asks for a few frames with the phone's own presets and reads the color gains it used. */
  private void learnLightColors(
      CameraCaptureSession session, CameraDevice device, LensHandle lens, SettingsModel model, Surface target) throws CameraAccessException {
    if (learningLens == lens) return;
    learningLens = lens;
    List<CaptureRequest> requests = new ArrayList<>();
    for (LightPreset light : LightPreset.values()) {
      if (!contains(lens.availableAwbModes, awbMode(light.preset))) continue;
      for (int frame = 0; frame < LightPreset.FRAMES; frame++) {
        CaptureRequest.Builder builder = newBuilder(device, lens, CameraDevice.TEMPLATE_RECORD);
        populateRequest(builder, model, lens, false);
        builder.set(CaptureRequest.CONTROL_AWB_MODE, awbMode(light.preset));
        builder.addTarget(target);
        builder.setTag(light);
        requests.add(builder.build());
      }
    }
    if (requests.isEmpty()) return;
    synchronized (requestLock) {
      session.captureBurst(requests, new CameraCaptureSession.CaptureCallback() {
        @Override
        public void onCaptureCompleted(CameraCaptureSession ignored, CaptureRequest request, TotalCaptureResult result) {
          RggbChannelVector gains = readResult(result, CaptureResult.COLOR_CORRECTION_GAINS);
          ColorSpaceTransform transform = readResult(result, CaptureResult.COLOR_CORRECTION_TRANSFORM);
          if (request.getTag() instanceof LightPreset light && gains != null && transform != null) {
            lens.lights.learn(light.kelvin, gains.getRed(), (gains.getGreenEven() + gains.getGreenOdd()) / 2.0, gains.getBlue(),
                LensScanner.toMatrix(transform));
          }
        }

        @Override
        public void onCaptureSequenceCompleted(CameraCaptureSession ignored, int sequence, long frame) {
          learningLens = null;
          if (closing || stopRequested || handle != lens || !lens.lights.ready()) return;
          pushRepeatingWith(settings, lens, false);
        }

        @Override
        public void onCaptureSequenceAborted(CameraCaptureSession ignored, int sequence) {
          learningLens = null;
        }
      }, cameraHandler);
    }
  }

  private boolean needsHalfMeasurement(SettingsModel model, LensHandle lens) {
    if (!lens.model.manualSensor()) return false;
    if (model.isoAuto == model.shutterAuto) return false;
    return !haveMeasurement;
  }

  private void triggerAutofocus(CameraCaptureSession session, CameraDevice device, LensHandle lens, SettingsModel model, Surface target) {
    if (!"point".equals(model.focusKind)) return;
    try {
      CaptureRequest.Builder builder = newBuilder(device, lens, CameraDevice.TEMPLATE_RECORD);
      populateRequest(builder, model, lens, false);
      builder.addTarget(target);
      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_START);
      builder.setTag(AF_TRIGGER_TAG);
      synchronized (requestLock) {
        session.capture(builder.build(), repeatingCallback, cameraHandler);
      }
    } catch (Throwable error) {
      System.err.println("Ghosthands pro camera could not start autofocus: " + error.getMessage());
    }
  }

  private void populateRequest(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens, boolean pixelModeMax) {
    builder.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
    if (lens.supportsZoomRatio) {
      builder.set(CaptureRequest.CONTROL_ZOOM_RATIO, (float) model.zoom);
    } else {
      builder.set(CaptureRequest.SCALER_CROP_REGION, cropRegion(lens.activeArray, Math.max(1.0, model.zoom)));
    }
    boolean isoAuto = model.isoAuto;
    boolean shutterAuto = model.shutterAuto;
    ExposureMath.Exposure exposure = null;
    if (!isoAuto || !shutterAuto) {
      if (!isoAuto && !shutterAuto) {
        exposure = ExposureMath.follow(false, model.iso, false, model.shutterNs, 0, 0, 0, lens.model);
      } else if (haveMeasurement) {
        exposure = ExposureMath.follow(
            isoAuto, model.iso, shutterAuto, model.shutterNs, lastMeasuredIso, lastMeasuredShutterNs, model.ev, lens.model);
      }
    }
    if (exposure != null && lens.model.manualSensor()) {
      applyManualExposure(builder, model, lens, exposure);
    } else {
      builder.set(CaptureRequest.CONTROL_AE_MODE,
          flashing ? CameraMetadata.CONTROL_AE_MODE_ON_ALWAYS_FLASH : CameraMetadata.CONTROL_AE_MODE_ON);
      builder.set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, ExposureMath.compensationSteps(model.ev, lens.model));
      builder.set(CaptureRequest.CONTROL_AE_LOCK, model.lockExposure);
      int[] range = CaptureMath.chooseFpsRange(model.fps, lens.fpsRanges);
      if (range != null) builder.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, new Range<>(range[0], range[1]));
    }
    if ("distance".equals(model.focusKind)) {
      builder.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF);
      builder.set(CaptureRequest.LENS_FOCUS_DISTANCE, (float) model.focusDistance);
    } else if ("point".equals(model.focusKind)) {
      applyPointFocus(builder, model, lens);
    } else {
      int afMode = chooseContinuousAfMode(lens.availableAfModes);
      if (afMode >= 0) builder.set(CaptureRequest.CONTROL_AF_MODE, afMode);
      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_IDLE);
    }
    applyWhiteBalance(builder, model, lens);
    applyTorch(builder, model, lens);
    applyStabilization(builder, model, lens);
    applyProcessing(builder, model, lens);
    addressLens(builder, lens);
    if (pixelModeMax) {
      Integer maxMode = AndroidKeys.metadataInt("SENSOR_PIXEL_MODE_MAXIMUM_RESOLUTION");
      AndroidKeys.setRequest(builder, "SENSOR_PIXEL_MODE", maxMode != null ? maxMode : 2);
    }
  }

  private void applyManualExposure(
      CaptureRequest.Builder builder, SettingsModel model, LensHandle lens, ExposureMath.Exposure exposure) {
    builder.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF);
    ExposureMath.Gain gain = ExposureMath.gain(exposure.iso, lens.sensorIsoMax, lens.boostMax);
    builder.set(CaptureRequest.SENSOR_SENSITIVITY, gain.sensorIso);
    if (lens.boostMax > 100) builder.set(CaptureRequest.CONTROL_POST_RAW_SENSITIVITY_BOOST, gain.boost);
    builder.set(CaptureRequest.SENSOR_EXPOSURE_TIME, Math.max(1, exposure.shutterNs));
    builder.set(CaptureRequest.SENSOR_FRAME_DURATION, ExposureMath.frameDurationNs(model.fps, exposure.shutterNs));
    builder.set(CaptureRequest.CONTROL_AE_LOCK, model.lockExposure);
    builder.set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, 0);
  }

  /** A single lens of a camera group only follows manual values that are addressed to it by its own id. */
  private static void addressLens(CaptureRequest.Builder builder, LensHandle lens) {
    if (!lens.physical()) return;
    List<CaptureRequest.Key<?>> keys = lens.logicalCharacteristics.getAvailablePhysicalCameraRequestKeys();
    if (keys == null) return;
    for (CaptureRequest.Key<?> key : keys) copyToLens(builder, key, lens.physicalId);
  }

  private static <T> void copyToLens(CaptureRequest.Builder builder, CaptureRequest.Key<T> key, String physicalId) {
    T value = builder.get(key);
    if (value != null) builder.setPhysicalCameraKey(key, value, physicalId);
  }

  private void applyPointFocus(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens) {
    double[] point = FocusMath.uprightToSensor(model.focusX, model.focusY, uprightTurn(lens));
    FocusMath.Rect region = FocusMath.focusRegion(
        point[0], point[1], lens.activeArray.left, lens.activeArray.top,
        lens.activeArray.width(), lens.activeArray.height(), model.width, model.height,
        model.zoom, lens.front, false);
    MeteringRectangle[] regions = new MeteringRectangle[] {
        new MeteringRectangle(new Rect(region.left, region.top, region.right, region.bottom), MeteringRectangle.METERING_WEIGHT_MAX)
    };
    if (lens.maxAfRegions > 0) {
      builder.set(CaptureRequest.CONTROL_AF_REGIONS, regions);
      int afMode = chooseSingleAfMode(lens.availableAfModes);
      if (afMode >= 0) builder.set(CaptureRequest.CONTROL_AF_MODE, afMode);
      builder.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_IDLE);
    }
    if (lens.maxAeRegions > 0) builder.set(CaptureRequest.CONTROL_AE_REGIONS, regions);
    if (lens.maxAwbRegions > 0) builder.set(CaptureRequest.CONTROL_AWB_REGIONS, regions);
  }

  private static int chooseContinuousAfMode(int[] available) {
    int[] order = {
        CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_VIDEO,
        CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE,
        CameraMetadata.CONTROL_AF_MODE_AUTO,
        CameraMetadata.CONTROL_AF_MODE_MACRO,
        CameraMetadata.CONTROL_AF_MODE_EDOF,
        CameraMetadata.CONTROL_AF_MODE_OFF
    };
    for (int candidate : order) {
      if (contains(available, candidate)) return candidate;
    }
    return -1;
  }

  private static int chooseSingleAfMode(int[] available) {
    int[] order = {
        CameraMetadata.CONTROL_AF_MODE_AUTO,
        CameraMetadata.CONTROL_AF_MODE_MACRO,
        CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE,
        CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_VIDEO
    };
    for (int candidate : order) {
      if (contains(available, candidate)) return candidate;
    }
    return -1;
  }

  private void applyWhiteBalance(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens) {
    if (model.whiteBalanceKelvin && lens.model.kelvin) {
      builder.set(CaptureRequest.CONTROL_AWB_MODE, CameraMetadata.CONTROL_AWB_MODE_OFF);
      boolean usedCct = false;
      if (lens.supportsCct && lens.cctRange != null) {
        Integer cctMode = AndroidKeys.metadataInt("COLOR_CORRECTION_MODE_CCT");
        int temperature = (int) Math.round(SettingsModel.clamp(model.kelvin, lens.cctRange.getLower(), lens.cctRange.getUpper()));
        boolean modeSet = AndroidKeys.setRequest(builder, "COLOR_CORRECTION_MODE", cctMode != null ? cctMode : 3);
        boolean temperatureSet = AndroidKeys.setRequest(builder, "COLOR_CORRECTION_COLOR_TEMPERATURE", temperature);
        usedCct = modeSet && temperatureSet;
      }
      if (!usedCct) {
        boolean learned = lens.lights.ready();
        if (!learned && lens.needsLightColors()) {
          // Close enough until the phone's own colors are learned, a few frames later.
          builder.set(CaptureRequest.CONTROL_AWB_MODE, awbMode(LightPreset.nearest(model.kelvin).preset));
          return;
        }
        double[] gains = learned ? lens.lights.gains(model.kelvin) : KelvinMath.rggbGains(model.kelvin, lens.xyzToSensor(model.kelvin));
        builder.set(CaptureRequest.COLOR_CORRECTION_MODE, CameraMetadata.COLOR_CORRECTION_MODE_TRANSFORM_MATRIX);
        builder.set(CaptureRequest.COLOR_CORRECTION_GAINS, new RggbChannelVector(
            (float) gains[0], (float) gains[1], (float) gains[2], (float) gains[3]));
        builder.set(CaptureRequest.COLOR_CORRECTION_TRANSFORM, toColorSpaceTransform(
            learned ? lens.lights.transform() : lens.sensorToSrgb(model.kelvin)));
      }
      builder.set(CaptureRequest.CONTROL_AWB_LOCK, model.lockWhiteBalance);
    } else {
      builder.set(CaptureRequest.CONTROL_AWB_MODE, awbMode(model.whiteBalance));
      builder.set(CaptureRequest.CONTROL_AWB_LOCK, model.lockWhiteBalance);
      AndroidKeys.setRequest(builder, "COLOR_CORRECTION_MODE", CameraMetadata.COLOR_CORRECTION_MODE_FAST);
    }
  }

  private static int awbMode(String preset) {
    return switch (preset) {
      case "incandescent" -> CameraMetadata.CONTROL_AWB_MODE_INCANDESCENT;
      case "fluorescent" -> CameraMetadata.CONTROL_AWB_MODE_FLUORESCENT;
      case "warm-fluorescent" -> CameraMetadata.CONTROL_AWB_MODE_WARM_FLUORESCENT;
      case "daylight" -> CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT;
      case "cloudy" -> CameraMetadata.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT;
      case "twilight" -> CameraMetadata.CONTROL_AWB_MODE_TWILIGHT;
      case "shade" -> CameraMetadata.CONTROL_AWB_MODE_SHADE;
      default -> CameraMetadata.CONTROL_AWB_MODE_AUTO;
    };
  }

  private static ColorSpaceTransform toColorSpaceTransform(double[] matrix) {
    Rational[] values = new Rational[9];
    for (int index = 0; index < 9; index++) {
      double value = Double.isFinite(matrix[index]) ? SettingsModel.clamp(matrix[index], -3.0, 3.0) : 0;
      int numerator = (int) Math.round(value * 10000.0);
      values[index] = numerator == 0 ? Rational.ZERO : new Rational(numerator, 10000);
    }
    return new ColorSpaceTransform(values);
  }

  private void applyTorch(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens) {
    if (model.torch > 0 && lens.model.torchLevels > 0) {
      builder.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_TORCH);
      int strength = Math.max(1, Math.min(model.torch, lens.model.torchLevels));
      AndroidKeys.setRequest(builder, "FLASH_STRENGTH_LEVEL", strength);
    } else {
      builder.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF);
    }
  }

  private void applyStabilization(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens) {
    boolean optical = "optical".equals(model.stabilization)
        && contains(lens.availableOpticalStabilization, CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON);
    boolean video = "video".equals(model.stabilization)
        && contains(lens.availableVideoStabilization, CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_ON);
    boolean strong = "strong".equals(model.stabilization)
        && contains(lens.availableVideoStabilization, CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION);
    if (lens.availableOpticalStabilization.length > 0) {
      builder.set(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE,
          optical ? CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON : CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_OFF);
    }
    if (lens.availableVideoStabilization.length > 0) {
      int mode = strong ? CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION
          : video ? CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_ON : CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_OFF;
      builder.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE, mode);
    }
  }

  private void applyProcessing(CaptureRequest.Builder builder, SettingsModel model, LensHandle lens) {
    int noise = processingCode(model.noiseReduction);
    if (contains(lens.availableNoiseReductionModes, noise)) builder.set(CaptureRequest.NOISE_REDUCTION_MODE, noise);
    int edge = processingCode(model.sharpening);
    if (contains(lens.availableEdgeModes, edge)) builder.set(CaptureRequest.EDGE_MODE, edge);
  }

  private static int processingCode(String name) {
    if ("off".equals(name)) return 0;
    if ("high".equals(name)) return 2;
    return 1;
  }

  private Rect cropRegion(Rect active, double zoom) {
    int width = Math.min(active.width(), Math.max(1, (int) Math.round(active.width() / zoom)));
    int height = Math.min(active.height(), Math.max(1, (int) Math.round(active.height() / zoom)));
    int left = active.left + (active.width() - width) / 2;
    int top = active.top + (active.height() - height) / 2;
    return new Rect(left, top, left + width, top + height);
  }

  private static boolean contains(int[] values, int wanted) {
    if (values == null) return false;
    for (int value : values) {
      if (value == wanted) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- capture callbacks

  private final CameraCaptureSession.CaptureCallback repeatingCallback = new CameraCaptureSession.CaptureCallback() {
    @Override
    public void onCaptureCompleted(CameraCaptureSession session, CaptureRequest request, TotalCaptureResult result) {
      handleResult(request, result);
    }

    @Override
    public void onCaptureFailed(CameraCaptureSession session, CaptureRequest request, CaptureFailure failure) {
      if (!closing && !stopRequested) {
        System.err.println("Ghosthands pro camera capture failed: reason " + failure.getReason());
      }
    }
  };

  private final CameraCaptureSession.CaptureCallback photoCallback = new CameraCaptureSession.CaptureCallback() {
    @Override
    public void onCaptureCompleted(CameraCaptureSession session, CaptureRequest request, TotalCaptureResult result) {
      handleResult(request, result);
    }

    @Override
    public void onCaptureFailed(CameraCaptureSession session, CaptureRequest request, CaptureFailure failure) {
      Object tag = request.getTag();
      if (tag instanceof StillTag still) {
        still.job.fail("The camera could not take the picture (failure " + failure.getReason() + ").");
      }
    }
  };

  private void handleResult(CaptureRequest request, TotalCaptureResult result) {
    Object tag = request.getTag();
    updateMeasurement(result);
    if (tag instanceof StillTag still) {
      long timestamp = resultTimestamp(result);
      resultStore.put(timestamp, new ResultStore.Pending(result, still.reportedEv));
    }
    PrecaptureState precapture = activePrecapture;
    if (precapture != null) precapture.noteResult(tag == PRECAPTURE_TAG, result, this);
    settleNote(result);
    if (halfPending && haveMeasurement) {
      halfPending = false;
      SettingsModel current = settings;
      LensHandle currentHandle = handle;
      if (current != null && currentHandle != null) {
        pushRepeatingWith(current, currentHandle, false);
      }
    }
    maybeSendMeasured(result);
  }

  private long resultTimestamp(TotalCaptureResult result) {
    Long timestamp = result.get(CaptureResult.SENSOR_TIMESTAMP);
    return timestamp != null ? timestamp : result.getFrameNumber();
  }

  private void updateMeasurement(TotalCaptureResult result) {
    Double iso = readIso(result);
    Long shutter = readResult(result, CaptureResult.SENSOR_EXPOSURE_TIME);
    if (iso != null && shutter != null && iso > 0 && shutter > 0) {
      synchronized (measurementLock) {
        lastMeasuredIso = iso;
        lastMeasuredShutterNs = shutter;
        haveMeasurement = true;
        measurementLock.notifyAll();
      }
    }
  }

  private void maybeSendMeasured(TotalCaptureResult result) {
    long now = SystemClock.uptimeMillis();
    if (now - lastMeasuredSentMs < 250) return;
    lastMeasuredSentMs = now;
    LensHandle lens = handle;
    SettingsModel model = settings;
    if (lens == null || model == null) return;
    Double isoValue = readIso(result);
    Long shutterValue = readResult(result, CaptureResult.SENSOR_EXPOSURE_TIME);
    Float apertureValue = readResult(result, CaptureResult.LENS_APERTURE);
    Float focusValue = readResult(result, CaptureResult.LENS_FOCUS_DISTANCE);
    Integer afState = readResult(result, CaptureResult.CONTROL_AF_STATE);
    double zoom = model.zoom;
    Float zoomRatio = readResult(result, CaptureResult.CONTROL_ZOOM_RATIO);
    if (zoomRatio != null && zoomRatio > 0) {
      zoom = zoomRatio;
    } else {
      Rect crop = readResult(result, CaptureResult.SCALER_CROP_REGION);
      if (crop != null && crop.width() > 0) zoom = (double) lens.activeArray.width() / crop.width();
    }
    String activePhysical = readResult(result, CaptureResult.LOGICAL_MULTI_CAMERA_ACTIVE_PHYSICAL_ID);
    String lensId = LensMath.activeLensId(lens.cameraId, lens.lensId, activePhysical);
    double iso = isoValue != null ? isoValue : lastMeasuredIso;
    long shutter = shutterValue != null ? shutterValue : Math.round(lastMeasuredShutterNs);
    double aperture = apertureValue != null ? apertureValue : lens.model.aperture;
    double focus = focusValue != null && Float.isFinite(focusValue) && focusValue >= 0 ? focusValue : 0;
    String focusState = LensMath.focusState(afState);
    String json = Json.stringify(ProProtocol.measuredEvent(
        lensId, iso, shutter, aperture, focus, focusState, zoom, uprightTurn(lens)));
    controlSender.sendJson(json, true);
  }

  /** ISO as photographers mean it: the sensor's own plus what the phone brightens afterwards. */
  private Double readIso(TotalCaptureResult result) {
    Integer sensor = readResult(result, CaptureResult.SENSOR_SENSITIVITY);
    if (sensor == null) return null;
    Integer boost = readResult(result, CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST);
    return (double) Math.round(sensor * (boost == null || boost < 100 ? 1.0 : boost / 100.0));
  }

  private <T> T readResult(TotalCaptureResult result, CaptureResult.Key<T> key) {
    if (result == null) return null;
    LensHandle lens = handle;
    if (lens != null && lens.physical()) {
      // The group's own values can belong to another lens.
      T own = AndroidKeys.physicalResultValue(result, lens.physicalId, key);
      if (own != null) return own;
    }
    T value = AndroidKeys.resultValue(result, key);
    if (value != null) return value;
    try {
      for (CaptureResult physical : result.getPhysicalCameraResults().values()) {
        if (physical != null) {
          value = physical.get(key);
          if (value != null) return value;
        }
      }
    } catch (Throwable ignored) {
      // No physical results.
    }
    return null;
  }

  // ---------------------------------------------------------------- photo pipeline

  private static final class StillTag {
    final PhotoJob job;
    final double reportedEv;

    StillTag(PhotoJob job, double reportedEv) {
      this.job = job;
      this.reportedEv = reportedEv;
    }
  }

  private static final class PrecaptureState {
    final CountDownLatch done = new CountDownLatch(1);
    boolean triggered;
    boolean aborted;

    synchronized void noteResult(boolean fromTriggerRequest, TotalCaptureResult result, CameraWorker worker) {
      if (aborted) return;
      if (fromTriggerRequest) triggered = true;
      if (!triggered) return;
      Integer state = worker.readResult(result, CaptureResult.CONTROL_AE_STATE);
      if (state == null || (state != CameraMetadata.CONTROL_AE_STATE_SEARCHING
          && state != CameraMetadata.CONTROL_AE_STATE_PRECAPTURE)) {
        done.countDown();
      }
    }

    void abort() {
      synchronized (this) {
        aborted = true;
        done.countDown();
      }
    }

    boolean await(long timeoutMs) {
      try {
        return done.await(timeoutMs, TimeUnit.MILLISECONDS);
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        return false;
      }
    }
  }

  void takePhoto(int commandId, PhotoRequest request) throws Exception {
    checkUsable();
    LensHandle lens = handle;
    SettingsModel model = settings;
    if (request.wantsRaw() && !lens.model.raw) throw new IOException("This lens does not support RAW photos.");
    if (request.bracket != null) {
      boolean manual = lens.model.manualSensor();
      boolean ev = lens.model.hasEv;
      if (!manual && !ev) throw new IOException("This lens cannot bracket exposures.");
    }
    boolean inSession;
    if ("jpeg".equals(request.format)) {
      inSession = jpegInSession;
    } else if ("raw".equals(request.format)) {
      inSession = rawInSession;
    } else {
      inSession = jpegInSession && rawInSession;
    }
    if (inSession) {
      takePhotoInSession(commandId, request);
    } else {
      takePhotoSeparate(commandId, request);
    }
  }

  private ExposureMath.Exposure manualBracketBase(SettingsModel model) {
    if (!model.isoAuto && !model.shutterAuto) {
      return new ExposureMath.Exposure(model.iso, model.shutterNs);
    }
    synchronized (measurementLock) {
      if (!haveMeasurement) {
        long deadline = System.currentTimeMillis() + 1500;
        while (!haveMeasurement && !stopRequested && !closing) {
          long left = deadline - System.currentTimeMillis();
          if (left <= 0) break;
          try {
            measurementLock.wait(Math.min(left, 100));
          } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            break;
          }
        }
      }
      if (!haveMeasurement) return null;
      return new ExposureMath.Exposure(lastMeasuredIso, Math.round(lastMeasuredShutterNs));
    }
  }

  private boolean canManualBracket(SettingsModel model, LensHandle lens) {
    if (!lens.model.manualSensor()) return false;
    if (!model.isoAuto && !model.shutterAuto) return true;
    return manualBracketBase(model) != null;
  }

  private void takePhotoInSession(int commandId, PhotoRequest request) throws Exception {
    LensHandle lens = handle;
    SettingsModel model = settings;
    PhotoJob job = new PhotoJob(commandId, request);
    job.jpegOrientationDegrees = uprightTurn(lens);
    resultStore.clear();
    activeJob = job;
    boolean manualBracket = request.bracket != null && canManualBracket(model, lens);
    try {
      checkUsable();
      if (request.flash) {
        flashing = true;
        pushRepeatingWith(model, lens, false);
        runPrecapture(true, encoderSurface, null, false);
      }
      Surface jpegSurface = streamJpegReader != null ? streamJpegReader.getSurface() : null;
      Surface rawSurface = streamRawReader != null ? streamRawReader.getSurface() : null;
      if (request.bracket != null && !manualBracket) {
        if (!lens.model.hasEv) throw new IOException("This lens cannot bracket exposures right now.");
        job.acceptingImages = true;
        int sentTarget = 0;
        int perShot = request.formats();
        for (double offset : request.bracket) {
          checkUsable();
          int steps = ExposureMath.compensationSteps(model.ev + offset, lens.model);
          double actualEv = steps * lens.model.evStep;
          SettingsModel shotBase = model.copy();
          shotBase.ev = actualEv;
          pushRepeatingWith(shotBase, lens, false);
          beginSettle();
          awaitSettle(3500);
          checkUsable();
          CaptureRequest still = buildStillRequest(job, shotBase, lens, null, request.flash, actualEv, false, jpegSurface, rawSurface);
          submitStill(Collections.singletonList(still));
          sentTarget += perShot;
          if (!job.awaitDelivered(sentTarget, 20_000)) {
            throw new IOException(job.error != null ? job.error : "Timed out waiting for the picture.");
          }
          if (job.error != null) throw new IOException(job.error);
        }
        pushRepeatingWith(model, lens, false);
      } else {
        job.acceptingImages = true;
        List<CaptureRequest> requests = new ArrayList<>();
        List<Double> offsets = request.offsets();
        ExposureMath.Exposure base = manualBracket ? manualBracketBase(model) : null;
        for (int index = 0; index < offsets.size(); index++) {
          double offset = offsets.get(index);
          ExposureMath.Exposure manualExposure = null;
          double reportedEv = model.ev;
          if (request.bracket != null) {
            manualExposure = ExposureMath.bracketManual(base.iso, base.shutterNs, offset, lens.model);
            if (manualExposure == null) throw new IOException("This lens cannot bracket exposures by hand.");
            reportedEv = model.ev + offset;
          }
          requests.add(buildStillRequest(job, model, lens, manualExposure, request.flash, reportedEv, false, jpegSurface, rawSurface));
        }
        submitStill(requests);
        waitForJob(job, 20_000 + 5_000L * requests.size());
      }
    } finally {
      job.acceptingImages = false;
      if (activeJob == job) activeJob = null;
      if (flashing) {
        flashing = false;
        if (!closing && !stopRequested) pushRepeatingWith(settings, handle, false);
      }
    }
    if (job.error != null) throw new IOException(job.error);
    job.finish();
  }

  private void takePhotoSeparate(int commandId, PhotoRequest request) throws Exception {
    LensHandle lens = handle;
    PhotoJob job = new PhotoJob(commandId, request);
    try {
      takePhotoSeparate(job, request);
    } catch (Exception error) {
      boolean canRetry = lens.photoNeedsMaxResolution && !lens.maxResolutionRefused && lens.normalMaxJpegSize != null
          && request.wantsJpeg() && !request.flash && !job.startedSending() && !closing && !stopRequested;
      if (!canRetry) throw error;
      System.err.println("The full-resolution photo failed, using the normal size: " + error.getMessage());
      lens.maxResolutionRefused = true;
      takePhotoSeparate(new PhotoJob(commandId, request), request);
    }
  }

  private void takePhotoSeparate(PhotoJob job, PhotoRequest request) throws Exception {
    LensHandle lens = handle;
    SettingsModel model = settings;
    job.jpegOrientationDegrees = uprightTurn(lens);
    boolean manualBracket = request.bracket != null && canManualBracket(model, lens);
    boolean autoBracket = request.bracket != null && !manualBracket;
    if (autoBracket && !lens.model.hasEv) throw new IOException("This lens cannot bracket exposures.");
    boolean needsMeter = request.flash || autoBracket;
    PhotoResources resources = null;
    boolean streamStopped = false;
    try {
      checkUsable();
      stopStreamResources();
      streamStopped = true;
      resources = openPhotoResources(job, request, model, lens, needsMeter);
      CameraCaptureSession photoSession = resources.session;
      captureSession = photoSession;
      resultStore.clear();
      activeJob = job;
      Surface jpegSurface = resources.jpegReader != null ? resources.jpegReader.getSurface() : null;
      Surface rawSurface = resources.rawReader != null ? resources.rawReader.getSurface() : null;
      Surface meterSurface = resources.meterReader != null ? resources.meterReader.getSurface() : null;
      Surface triggerSurface = meterSurface != null ? meterSurface : (jpegSurface != null ? jpegSurface : rawSurface);
      ImageReader triggerReader = meterSurface != null ? resources.meterReader
          : (jpegSurface != null ? resources.jpegReader : resources.rawReader);
      if (request.flash) {
        runPrecapture(false, triggerSurface, triggerReader, resources.pixelModeMax);
      }
      job.acceptingImages = true;
      if (autoBracket) {
        Surface repeatTarget = meterSurface;
        if (repeatTarget == null) throw new IOException("This phone cannot bracket exposures while filming in a separate session.");
        int sentTarget = 0;
        int perShot = request.formats();
        for (double offset : request.bracket) {
          checkUsable();
          int steps = ExposureMath.compensationSteps(model.ev + offset, lens.model);
          double actualEv = steps * lens.model.evStep;
          SettingsModel shotBase = model.copy();
          shotBase.ev = actualEv;
          setPhotoRepeating(photoSession, shotBase, lens, repeatTarget, resources.pixelModeMax);
          beginSettle();
          awaitSettle(3500);
          checkUsable();
          CaptureRequest still = buildStillRequest(
              job, shotBase, lens, null, request.flash, actualEv, resources.pixelModeMax, jpegSurface, rawSurface);
          submitStill(Collections.singletonList(still));
          sentTarget += perShot;
          if (!job.awaitDelivered(sentTarget, 20_000)) {
            throw new IOException(job.error != null ? job.error : "Timed out waiting for the picture.");
          }
          if (job.error != null) throw new IOException(job.error);
        }
      } else {
        List<CaptureRequest> requests = new ArrayList<>();
        List<Double> offsets = request.offsets();
        ExposureMath.Exposure base = manualBracket ? manualBracketBase(model) : null;
        for (double offset : offsets) {
          checkUsable();
          ExposureMath.Exposure manualExposure = null;
          double reportedEv = model.ev;
          if (request.bracket != null) {
            manualExposure = ExposureMath.bracketManual(base.iso, base.shutterNs, offset, lens.model);
            if (manualExposure == null) throw new IOException("This lens cannot bracket exposures by hand.");
            reportedEv = model.ev + offset;
          }
          requests.add(buildStillRequest(
              job, model, lens, manualExposure, request.flash, reportedEv, resources.pixelModeMax, jpegSurface, rawSurface));
        }
        submitStill(requests);
        waitForJob(job, 20_000 + 5_000L * requests.size());
      }
    } finally {
      job.acceptingImages = false;
      if (activeJob == job) activeJob = null;
      captureSession = null;
      if (resources != null) resources.close();
      if (streamStopped && !closing && !stopRequested) {
        try {
          configureStream();
          pushRepeatingWith(settings, handle, false);
        } catch (Throwable error) {
          stopHandler.stop("Could not restart the camera stream after the photo: " + error.getMessage(), 2);
        }
      }
    }
    if (job.error != null) throw new IOException(job.error);
    job.finish();
  }

  private static final class PhotoResources {
    CameraCaptureSession session;
    ImageReader jpegReader;
    ImageReader rawReader;
    ImageReader meterReader;
    boolean pixelModeMax;

    void close() {
      try {
        if (session != null) session.close();
      } catch (Throwable ignored) {
        // Already closed.
      }
      for (ImageReader reader : new ImageReader[] {jpegReader, rawReader, meterReader}) {
        if (reader == null) continue;
        try {
          reader.setOnImageAvailableListener(null, null);
          reader.close();
        } catch (Throwable ignored) {
          // Already closed.
        }
      }
    }
  }

  private PhotoResources openPhotoResources(
      PhotoJob job, PhotoRequest request, SettingsModel model, LensHandle lens, boolean needsMeter) throws Exception {
    boolean wantsJpeg = request.wantsJpeg();
    boolean wantsRaw = request.wantsRaw();
    Size jpegSize = null;
    Size rawSize = null;
    if (wantsJpeg) {
      jpegSize = lens.photoSize;
      if (jpegSize == null) throw new IOException("This lens has no JPEG output size.");
      boolean maxResolution = CaptureMath.photoInMaxResolution(
          lens.photoNeedsMaxResolution, needsMeter, lens.maxResolutionRefused, lens.normalMaxJpegSize != null);
      boolean rawIsSmaller = wantsRaw && lens.maxResolutionRawSize == null;
      if (lens.photoNeedsMaxResolution && lens.normalMaxJpegSize != null && (!maxResolution || rawIsSmaller)) {
        jpegSize = lens.normalMaxJpegSize;
      }
    }
    if (wantsRaw) {
      rawSize = lens.rawSize;
      if (rawSize == null) throw new IOException("This lens has no RAW output size.");
    }
    boolean pixelModeMax = false;
    if (jpegSize != null) {
      String key = jpegSize.getWidth() + "x" + jpegSize.getHeight();
      pixelModeMax = !lens.defaultJpegSizeKeys.contains(key);
      if (pixelModeMax && wantsRaw && lens.maxResolutionRawSize != null) rawSize = lens.maxResolutionRawSize;
    }
    if (pixelModeMax) needsMeter = false;
    PhotoResources resources = new PhotoResources();
    resources.pixelModeMax = pixelModeMax;
    ImageReader jpeg = null;
    ImageReader raw = null;
    ImageReader meter = null;
    try {
      if (wantsJpeg) {
        jpeg = ImageReader.newInstance(jpegSize.getWidth(), jpegSize.getHeight(), ImageFormat.JPEG, 4);
        jpeg.setOnImageAvailableListener(this::onImageAvailable, imageHandler);
      }
      if (wantsRaw) {
        raw = ImageReader.newInstance(rawSize.getWidth(), rawSize.getHeight(), ImageFormat.RAW_SENSOR, 2);
        raw.setOnImageAvailableListener(this::onImageAvailable, imageHandler);
      }
      Size meterSize = needsMeter ? chooseMeterSize() : null;
      if (meterSize != null) {
        meter = ImageReader.newInstance(meterSize.getWidth(), meterSize.getHeight(), ImageFormat.YUV_420_888, 2);
        meter.setOnImageAvailableListener(this::onImageAvailable, imageHandler);
      }
      CameraCaptureSession session = null;
      try {
        session = configurePhotoSession(jpeg, raw, meter);
      } catch (Exception firstError) {
        if (meter != null) {
          closeReader(meter);
          meter = null;
          session = configurePhotoSession(jpeg, raw, null);
        } else {
          throw firstError;
        }
      }
      if (session == null) throw new IOException("The camera refused the photo session.");
      resources.session = session;
      resources.jpegReader = jpeg;
      resources.rawReader = raw;
      resources.meterReader = meter;
      return resources;
    } catch (Exception error) {
      closeReader(jpeg);
      closeReader(raw);
      closeReader(meter);
      throw error;
    }
  }

  private CameraCaptureSession configurePhotoSession(ImageReader jpeg, ImageReader raw, ImageReader meter) throws Exception {
    List<OutputConfiguration> configurations = new ArrayList<>();
    if (jpeg != null) configurations.add(outputConfiguration(jpeg.getSurface()));
    if (raw != null) configurations.add(outputConfiguration(raw.getSurface()));
    if (meter != null) configurations.add(outputConfiguration(meter.getSurface()));
    return createSession(configurations, "the photo");
  }

  private Size chooseMeterSize() {
    StreamConfigurationMap map = handle.characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    if (map == null) map = handle.logicalCharacteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    if (map == null) return null;
    Size[] sizes = map.getOutputSizes(ImageFormat.YUV_420_888);
    if (sizes == null || sizes.length == 0) return null;
    Size best = null;
    long bestArea = Long.MAX_VALUE;
    for (Size size : sizes) {
      long area = (long) size.getWidth() * size.getHeight();
      boolean preferred = size.getWidth() == 640 && size.getHeight() == 480;
      if (preferred) return size;
      if (area < bestArea && size.getWidth() >= 160 && size.getHeight() >= 120) {
        bestArea = area;
        best = size;
      }
    }
    return best != null ? best : sizes[0];
  }

  private void setPhotoRepeating(
      CameraCaptureSession session, SettingsModel model, LensHandle lens, Surface target, boolean pixelModeMax) {
    try {
      halfPending = false;
      CaptureRequest.Builder builder = newBuilder(camera, lens, CameraDevice.TEMPLATE_PREVIEW);
      populateRequest(builder, model, lens, pixelModeMax);
      builder.addTarget(target);
      synchronized (requestLock) {
        session.setRepeatingRequest(builder.build(), photoCallback, cameraHandler);
      }
    } catch (Throwable error) {
      throw new IllegalStateException("Could not set the metering request: " + error.getMessage(), error);
    }
  }

  private void runPrecapture(boolean inSession, Surface triggerSurface, ImageReader readerToDrain, boolean pixelModeMax) {
    if (triggerSurface == null) return;
    CameraCaptureSession session = captureSession;
    CameraDevice device = camera;
    LensHandle lens = handle;
    SettingsModel model = settings;
    if (session == null || device == null || lens == null || model == null) return;
    PrecaptureState state = new PrecaptureState();
    activePrecapture = state;
    CountDownLatch idleLatch = new CountDownLatch(1);
    try {
      CaptureRequest trigger = buildPrecaptureRequest(
          device, lens, model, triggerSurface, true, PRECAPTURE_TAG, pixelModeMax);
      synchronized (requestLock) {
        session.capture(trigger, photoCallback, cameraHandler);
      }
      state.await(2000);
      activePrecapture = null;
      CaptureRequest idle = buildPrecaptureRequest(
          device, lens, model, triggerSurface, false, null, pixelModeMax);
      synchronized (requestLock) {
        session.capture(idle, new CameraCaptureSession.CaptureCallback() {
          @Override
          public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest r, TotalCaptureResult result) {
            idleLatch.countDown();
          }

          @Override
          public void onCaptureFailed(CameraCaptureSession s, CaptureRequest r, CaptureFailure failure) {
            idleLatch.countDown();
          }
        }, cameraHandler);
      }
      idleLatch.await(1000, TimeUnit.MILLISECONDS);
    } catch (Throwable error) {
      // Flash precapture is best effort; the still capture still goes ahead.
    } finally {
      if (activePrecapture == state) activePrecapture = null;
      if (readerToDrain != null) {
        try {
          Thread.sleep(80);
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
        }
        drainReader(readerToDrain);
      }
    }
  }

  private void drainReader(ImageReader reader) {
    if (reader == null) return;
    Image image;
    while ((image = reader.acquireNextImage()) != null) {
      try {
        image.close();
      } catch (Throwable ignored) {
        // Already closed.
      }
    }
  }

  private CaptureRequest buildPrecaptureRequest(
      CameraDevice device, LensHandle lens, SettingsModel model, Surface target, boolean start, Object tag,
      boolean pixelModeMax) throws Exception {
    CaptureRequest.Builder builder = newBuilder(device, lens, CameraDevice.TEMPLATE_PREVIEW);
    populateRequest(builder, model, lens, pixelModeMax);
    builder.addTarget(target);
    builder.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF);
    Integer aeMode = builder.get(CaptureRequest.CONTROL_AE_MODE);
    if (aeMode != null && aeMode == CameraMetadata.CONTROL_AE_MODE_ON) {
      builder.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON_ALWAYS_FLASH);
    }
    builder.set(CaptureRequest.CONTROL_AE_PRECAPTURE_TRIGGER,
        start ? CameraMetadata.CONTROL_AE_PRECAPTURE_TRIGGER_START : CameraMetadata.CONTROL_AE_PRECAPTURE_TRIGGER_IDLE);
    builder.setTag(tag);
    return builder.build();
  }

  private CaptureRequest buildStillRequest(
      PhotoJob job, SettingsModel model, LensHandle lens, ExposureMath.Exposure manualExposure,
      boolean flash, double reportedEv, boolean pixelModeMax, Surface jpegSurface, Surface rawSurface) throws Exception {
    CameraDevice device = camera;
    if (device == null) throw new IOException("The camera is not open.");
    CaptureRequest.Builder builder = newBuilder(device, lens, CameraDevice.TEMPLATE_STILL_CAPTURE);
    populateRequest(builder, model, lens, pixelModeMax);
    if (job.request.wantsJpeg()) {
      if (jpegSurface == null) throw new IOException("No JPEG output is configured.");
      builder.addTarget(jpegSurface);
      builder.set(CaptureRequest.JPEG_QUALITY, (byte) job.request.quality);
      builder.set(CaptureRequest.JPEG_ORIENTATION, job.jpegOrientationDegrees);
    }
    if (job.request.wantsRaw()) {
      if (rawSurface == null) throw new IOException("No RAW output is configured.");
      builder.addTarget(rawSurface);
    }
    if (manualExposure != null) {
      applyManualExposure(builder, model, lens, manualExposure);
      addressLens(builder, lens);
    }
    if (flash) {
      builder.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_SINGLE);
      Integer aeMode = builder.get(CaptureRequest.CONTROL_AE_MODE);
      if (aeMode != null && aeMode == CameraMetadata.CONTROL_AE_MODE_ON) {
        builder.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON_ALWAYS_FLASH);
      }
    }
    builder.setTag(new StillTag(job, reportedEv));
    return builder.build();
  }

  private void submitStill(List<CaptureRequest> requests) throws Exception {
    CameraCaptureSession session = captureSession;
    if (session == null) throw new IOException("The camera session is not ready.");
    if (requests.size() == 1) {
      synchronized (requestLock) {
        session.capture(requests.get(0), photoCallback, cameraHandler);
      }
    } else {
      synchronized (requestLock) {
        session.captureBurst(requests, photoCallback, cameraHandler);
      }
    }
  }

  private void waitForJob(PhotoJob job, long timeoutMs) throws IOException {
    boolean finished = job.awaitFinished(timeoutMs);
    if (!finished && job.error == null) {
      job.fail("Timed out waiting for the picture.");
    }
    if (job.error != null) throw new IOException(job.error);
  }

  // ---------------------------------------------------------------- settle for bracket compensation

  private void beginSettle() {
    synchronized (settleLock) {
      settleArmed = true;
      settleExposureKey = null;
      settleStableFrames = 0;
      settleStartMs = SystemClock.uptimeMillis();
      settleLock.notifyAll();
    }
  }

  private void settleNote(TotalCaptureResult result) {
    synchronized (settleLock) {
      if (!settleArmed) return;
      Integer aeState = readResult(result, CaptureResult.CONTROL_AE_STATE);
      Double iso = readIso(result);
      Long shutter = readResult(result, CaptureResult.SENSOR_EXPOSURE_TIME);
      boolean converged = aeState != null && (aeState == CameraMetadata.CONTROL_AE_STATE_CONVERGED
          || aeState == CameraMetadata.CONTROL_AE_STATE_LOCKED);
      if (!converged || iso == null || shutter == null) {
        settleExposureKey = null;
        settleStableFrames = 0;
        return;
      }
      String key = iso + "/" + shutter;
      if (key.equals(settleExposureKey)) {
        settleStableFrames++;
      } else {
        settleExposureKey = key;
        settleStableFrames = 0;
      }
      if (settleStableFrames >= 2 && SystemClock.uptimeMillis() - settleStartMs >= 120) {
        settleArmed = false;
        settleLock.notifyAll();
      } else {
        settleLock.notifyAll();
      }
    }
  }

  private void awaitSettle(long timeoutMs) {
    long deadline = SystemClock.uptimeMillis() + timeoutMs;
    synchronized (settleLock) {
      while (settleArmed) {
        long left = deadline - SystemClock.uptimeMillis();
        if (left <= 0) {
          settleArmed = false;
          break;
        }
        try {
          settleLock.wait(Math.min(left, 100));
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------- images

  private void onImageAvailable(ImageReader reader) {
    Image image;
    while ((image = reader.acquireNextImage()) != null) {
      try {
        processImage(reader, image);
      } catch (Throwable error) {
        PhotoJob job = activeJob;
        if (job != null) job.fail(error.getMessage() == null ? "Could not process the picture." : error.getMessage());
      } finally {
        try {
          image.close();
        } catch (Throwable ignored) {
          // Already closed.
        }
      }
    }
  }

  private void processImage(ImageReader reader, Image image) {
    int format = image.getFormat();
    if (format != ImageFormat.JPEG && format != ImageFormat.RAW_SENSOR) {
      return; // YUV metering frames are only to wake the camera and are discarded.
    }
    PhotoJob job = activeJob;
    if (job == null || !job.acceptingImages) return;
    if (format == ImageFormat.JPEG && !job.request.wantsJpeg()) return;
    if (format == ImageFormat.RAW_SENSOR && !job.request.wantsRaw()) return;
    LensHandle lens = handle;
    SettingsModel model = settings;
    if (lens == null || model == null) return;
    ResultStore.Pending pending = resultStore.await(image.getTimestamp(), 1500);
    if (pending == null) return; // A frame from a metering or precapture request, not a still.
    byte[] bytes;
    String formatName;
    if (format == ImageFormat.JPEG) {
      formatName = "jpeg";
      ByteBuffer buffer = image.getPlanes()[0].getBuffer();
      bytes = new byte[buffer.remaining()];
      buffer.get(bytes);
    } else {
      formatName = "raw";
      ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(1024, image.getWidth() * image.getHeight()));
      try {
        android.hardware.camera2.DngCreator creator = new android.hardware.camera2.DngCreator(lens.characteristics, pending.result);
        try {
          creator.setOrientation(CaptureMath.exifOrientation(job.jpegOrientationDegrees));
          creator.writeImage(out, image);
        } finally {
          creator.close();
        }
        bytes = out.toByteArray();
      } catch (Throwable error) {
        job.fail("Could not write the RAW picture: " + error.getMessage());
        return;
      }
    }
    if (bytes.length == 0 || bytes.length > ProProtocol.MAX_PHOTO_BYTES) {
      job.fail("The picture is empty or larger than 128 MiB.");
      return;
    }
    Double isoValue = readIso(pending.result);
    Long shutterValue = readResult(pending.result, CaptureResult.SENSOR_EXPOSURE_TIME);
    Float apertureValue = readResult(pending.result, CaptureResult.LENS_APERTURE);
    double iso = isoValue != null ? isoValue : lastMeasuredIso;
    long shutter = shutterValue != null ? shutterValue : Math.round(lastMeasuredShutterNs);
    double aperture = apertureValue != null ? apertureValue : lens.model.aperture;
    if (iso <= 0 && !model.isoAuto) iso = model.iso;
    if (shutter <= 0 && !model.shutterAuto) shutter = model.shutterNs;
    int index = job.index.getAndIncrement();
    Map<String, Object> photo = ProProtocol.photoTaken(
        formatName, image.getWidth(), image.getHeight(), iso, shutter, aperture,
        lens.model.equivalentMm, pending.reportedEv, bytes.length);
    String json = Json.stringify(ProProtocol.photoEvent(job.commandId, index, job.totalPictures, photo));
    boolean sent = controlSender.sendPhoto(json, bytes);
    if (!sent) {
      job.fail("The control connection closed while sending the picture.");
      return;
    }
    job.pictureSent();
    if (job.index.get() >= job.totalPictures) {
      job.acceptingImages = false;
      job.finish();
    }
  }

  /** How far the picture has to be turned clockwise to stand upright, in degrees. */
  private int uprightTurn(LensHandle lens) {
    return CaptureMath.jpegOrientation(lens.sensorOrientation, deviceRotationDegrees(), lens.front);
  }

  private int deviceRotationDegrees() {
    try {
      DisplayManager displayManager = (DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE);
      if (displayManager != null) {
        Display display = displayManager.getDisplay(Display.DEFAULT_DISPLAY);
        if (display != null) {
          return switch (display.getRotation()) {
            case Surface.ROTATION_90 -> 90;
            case Surface.ROTATION_180 -> 180;
            case Surface.ROTATION_270 -> 270;
            default -> 0;
          };
        }
      }
    } catch (Throwable ignored) {
      // No display information available.
    }
    return 0;
  }

  // ---------------------------------------------------------------- shutdown

  void close() {
    closing = true;
    PhotoJob job = activeJob;
    if (job != null) job.fail("The camera closed.");
    stopRequested = true;
    PrecaptureState precapture = activePrecapture;
    if (precapture != null) precapture.abort();
    synchronized (settleLock) {
      settleArmed = false;
      settleLock.notifyAll();
    }
    synchronized (measurementLock) {
      measurementLock.notifyAll();
    }
    try {
      stopStreamResources();
    } catch (Throwable ignored) {
      // Best effort.
    }
    closeCamera();
    cameraThread.quitSafely();
    imageThread.quitSafely();
  }
}
