package com.ghosthands.dualcam;

import android.content.Context;
import android.hardware.camera2.CameraManager;
import android.net.LocalServerSocket;
import android.net.LocalSocket;

import java.io.DataInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The two sockets of a running camera session and the command loop between them. */
final class ProSession {
  private static final int MAX_COMMANDS = 32;
  /** The program ignores the hang-up of adb so it can close the camera, so it has to notice by itself that nobody comes. */
  private static final long CONNECT_LIMIT_MS = 30_000;
  private static final long CLEANUP_LIMIT_MS = 8_000;

  private final String videoSocketName;
  private final String controlSocketName;
  private final SettingsModel initial;
  private final Context context;
  private final CameraManager manager;
  private final LensScanner.Catalog catalog;
  private final ArrayBlockingQueue<Map<String, Object>> commands = new ArrayBlockingQueue<>(MAX_COMMANDS);
  private final CountDownLatch stopped = new CountDownLatch(1);

  private LocalServerSocket videoServer;
  private LocalServerSocket controlServer;
  private LocalSocket videoSocket;
  private volatile LocalSocket controlSocket;
  private VideoSender videoSender;
  private ControlSender controlSender;
  private CameraWorker worker;
  private Thread videoReader;
  private Thread controlReader;
  private Thread commandWorker;
  private volatile boolean stopping;
  private volatile int exitCode;
  private boolean cleaned;

  ProSession(
      String videoSocketName, String controlSocketName, SettingsModel initial,
      Context context, CameraManager manager, LensScanner.Catalog catalog) {
    this.videoSocketName = videoSocketName;
    this.controlSocketName = controlSocketName;
    this.initial = initial;
    this.context = context;
    this.manager = manager;
    this.catalog = catalog;
  }

  int run() throws Exception {
    try {
      videoServer = new LocalServerSocket(videoSocketName);
      controlServer = new LocalServerSocket(controlSocketName);
      System.out.println("Ghosthands pro camera listening");
      System.out.flush();
      endUnless(CONNECT_LIMIT_MS, () -> controlSocket != null);
      videoSocket = videoServer.accept();
      controlSocket = controlServer.accept();
      videoSender = new VideoSender(videoSocket, this::requestStop);
      controlSender = new ControlSender(controlSocket, this::requestStop);
      worker = new CameraWorker(context, manager, catalog, initial, videoSender, controlSender, this::requestStop);
      worker.start();
      startThreads();
      stopped.await();
    } catch (Throwable error) {
      requestStop(null, 2);
      cleanup();
      if (error instanceof Exception exception) throw exception;
      throw new IOException(error);
    }
    cleanup();
    return exitCode;
  }

  /** Ends the whole program after a while, so a stuck camera service never leaves it running on the phone. */
  private void endUnless(long afterMs, java.util.function.BooleanSupplier fine) {
    Thread guard = new Thread(() -> {
      try {
        Thread.sleep(afterMs);
      } catch (InterruptedException interrupted) {
        return;
      }
      if (!fine.getAsBoolean()) Runtime.getRuntime().halt(exitCode == 0 ? 2 : exitCode);
    }, "pro-guard");
    guard.setDaemon(true);
    guard.start();
  }

  private void startThreads() {
    videoReader = new Thread(this::watchVideoSocket, "pro-video-reader");
    videoReader.setDaemon(true);
    controlReader = new Thread(this::readControlSocket, "pro-control-reader");
    controlReader.setDaemon(true);
    commandWorker = new Thread(this::runCommands, "pro-command-worker");
    commandWorker.setDaemon(true);
    videoReader.start();
    controlReader.start();
    commandWorker.start();
  }

  /** The PC never sends on the video socket, so anything except stay-open means the socket closed. */
  private void watchVideoSocket() {
    LocalSocket socket = videoSocket;
    if (socket == null) return;
    try {
      java.io.InputStream input = socket.getInputStream();
      byte[] scratch = new byte[64];
      while (!stopping) {
        int read = input.read(scratch);
        if (read < 0) break;
      }
    } catch (Throwable ignored) {
      // Socket closed.
    }
    if (!stopping) requestStop(null, 0);
  }

  private void readControlSocket() {
    LocalSocket socket = controlSocket;
    if (socket == null) return;
    try {
      DataInputStream input = new DataInputStream(socket.getInputStream());
      while (!stopping) {
        int type;
        try {
          type = input.readUnsignedByte();
        } catch (java.io.EOFException end) {
          break;
        }
        int length = input.readInt();
        if (type != ProProtocol.TYPE_JSON) {
          requestStop("Ghosthands pro camera: the PC sent an unknown control message.", 2);
          return;
        }
        if (length <= 0 || length > ProProtocol.MAX_JSON_BYTES) {
          requestStop("Ghosthands pro camera: the PC sent a control message of the wrong size.", 2);
          return;
        }
        byte[] bytes = new byte[length];
        input.readFully(bytes);
        String text = new String(bytes, StandardCharsets.UTF_8);
        try {
          Map<String, Object> command = Json.asObject(Json.parse(text), "Command");
          commands.put(command);
        } catch (Throwable error) {
          if (!stopping) {
            String message = error.getMessage() == null ? "Bad command." : error.getMessage();
            controlSender.sendJson(Json.stringify(ProProtocol.errorAnswer(0, message)), false);
          }
        }
      }
    } catch (Throwable ignored) {
      // Socket closed or malformed framing.
    }
    if (!stopping) requestStop(null, 0);
  }

  private void runCommands() {
    while (!stopping) {
      Map<String, Object> command;
      try {
        command = commands.poll(200, TimeUnit.MILLISECONDS);
      } catch (InterruptedException interrupted) {
        return;
      }
      if (command == null) continue;
      int id = 0;
      try {
        id = ProProtocol.extractId(command);
        String action = ProProtocol.extractDo(command);
        if ("set".equals(action)) {
          if (!command.containsKey("change")) throw new IllegalArgumentException("A set command needs change.");
          Map<String, Object> changeMap = Json.asObject(command.get("change"), "change");
          SettingsChange change = ProProtocol.parseChange(changeMap);
          SettingsModel applied = worker.applyChange(change);
          controlSender.sendJson(Json.stringify(ProProtocol.okAnswer(id, applied)), false);
        } else if ("photo".equals(action)) {
          if (!command.containsKey("photo")) throw new IllegalArgumentException("A photo command needs photo.");
          Map<String, Object> photoMap = Json.asObject(command.get("photo"), "photo");
          PhotoRequest request = ProProtocol.parsePhoto(photoMap);
          worker.takePhoto(id, request);
          controlSender.sendJson(Json.stringify(ProProtocol.okAnswer(id, null)), false);
        } else {
          throw new IllegalArgumentException("Unknown command: " + action);
        }
      } catch (Throwable error) {
        if (!stopping) {
          String message = error.getMessage() == null ? error.toString() : error.getMessage();
          try {
            controlSender.sendJson(Json.stringify(ProProtocol.errorAnswer(id, message)), false);
          } catch (Throwable ignored) {
            // The socket is gone.
          }
        }
      }
    }
  }

  private void requestStop(String message, int code) {
    if (message != null && !message.isEmpty()) System.err.println(message);
    if (stopping) return;
    stopping = true;
    exitCode = code;
    endUnless(CLEANUP_LIMIT_MS, () -> false);
    stopped.countDown();
    closeQuietly(videoSocket);
    closeQuietly(controlSocket);
    closeQuietly(videoServer);
    closeQuietly(controlServer);
    CameraWorker currentWorker = worker;
    if (currentWorker != null) currentWorker.abort();
  }

  private void cleanup() {
    if (cleaned) return;
    cleaned = true;
    stopping = true;
    closeQuietly(videoSocket);
    closeQuietly(controlSocket);
    closeQuietly(videoServer);
    closeQuietly(controlServer);
    CameraWorker currentWorker = worker;
    if (currentWorker != null) currentWorker.abort();
    if (controlSender != null) controlSender.close();
    if (videoSender != null) videoSender.close();
    if (videoReader != null) videoReader.interrupt();
    if (controlReader != null) controlReader.interrupt();
    if (commandWorker != null) {
      commandWorker.interrupt();
      try {
        commandWorker.join(5000);
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
      }
    }
    if (currentWorker != null) currentWorker.close();
  }

  private static void closeQuietly(AutoCloseable closeable) {
    if (closeable == null) return;
    try {
      closeable.close();
    } catch (Throwable ignored) {
      // Already closed.
    }
  }
}
