package com.ghosthands.dualcam;

import android.net.LocalSocket;

import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

/** One bounded writer thread for the control socket. Pictures are never dropped; measured events may be. */
final class ControlSender {
  interface StopHandler {
    void stop(String message, int exitCode);
  }

  private static final class Message {
    final byte[] json;
    final byte[] photo;

    Message(byte[] json, byte[] photo) {
      this.json = json;
      this.photo = photo;
    }
  }

  private static final int MAX_MESSAGES = 64;
  private static final long MAX_BYTES = 256L * 1024 * 1024;

  private final StopHandler stopHandler;
  private final DataOutputStream output;
  private final Thread writer;
  private final ArrayDeque<Message> queue = new ArrayDeque<>();
  private long queuedBytes;
  private boolean closed;

  ControlSender(LocalSocket socket, StopHandler stopHandler) throws IOException {
    this.stopHandler = stopHandler;
    this.output = new DataOutputStream(socket.getOutputStream());
    this.writer = new Thread(this::writeLoop, "pro-control-writer");
    this.writer.setDaemon(true);
    this.writer.start();
  }

  /** Sends one JSON object. Droppable messages (measured) return false instead of waiting when the PC is slow. */
  boolean sendJson(String json, boolean droppable) {
    byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > ProProtocol.MAX_JSON_BYTES) {
      throw new IllegalArgumentException("Control JSON message is too large.");
    }
    return enqueue(new Message(bytes, null), bytes.length, droppable);
  }

  /** Sends a photo event JSON immediately followed by the picture bytes, with nothing in between. */
  boolean sendPhoto(String json, byte[] photo) {
    byte[] jsonBytes = json.getBytes(StandardCharsets.UTF_8);
    if (jsonBytes.length > ProProtocol.MAX_JSON_BYTES) throw new IllegalArgumentException("Photo event JSON is too large.");
    if (photo == null || photo.length == 0 || photo.length > ProProtocol.MAX_PHOTO_BYTES) {
      throw new IllegalArgumentException("Picture is empty or larger than 128 MiB.");
    }
    return enqueue(new Message(jsonBytes, photo), jsonBytes.length + (long) photo.length, false);
  }

  private boolean enqueue(Message message, long bytes, boolean droppable) {
    synchronized (this) {
      if (closed) return false;
      if (droppable && (queue.size() >= MAX_MESSAGES || queuedBytes + bytes > MAX_BYTES)) return false;
      while (!closed && (queue.size() >= MAX_MESSAGES || queuedBytes + bytes > MAX_BYTES)) {
        try {
          wait(200);
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          return false;
        }
      }
      if (closed) return false;
      queue.addLast(message);
      queuedBytes += bytes;
      notifyAll();
      return true;
    }
  }

  void close() {
    synchronized (this) {
      closed = true;
      queue.clear();
      queuedBytes = 0;
      notifyAll();
    }
    writer.interrupt();
    try {
      writer.join(1000);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
    }
  }

  private void writeLoop() {
    try {
      while (true) {
        Message message;
        synchronized (this) {
          while (!closed && queue.isEmpty()) {
            try {
              wait(200);
            } catch (InterruptedException interrupted) {
              if (closed) return;
            }
          }
          if (closed) return;
          message = queue.pollFirst();
          if (message == null) continue;
          queuedBytes -= message.json.length + (message.photo == null ? 0 : message.photo.length);
          notifyAll();
        }
        output.writeByte(ProProtocol.TYPE_JSON);
        output.writeInt(message.json.length);
        output.write(message.json);
        if (message.photo != null) {
          output.writeByte(ProProtocol.TYPE_PHOTO);
          output.writeInt(message.photo.length);
          output.write(message.photo);
        }
        output.flush();
      }
    } catch (IOException error) {
      synchronized (this) {
        if (closed) return;
        closed = true;
        queue.clear();
        queuedBytes = 0;
        notifyAll();
      }
      stopHandler.stop(null, 0);
    }
  }
}
