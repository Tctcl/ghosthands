package com.ghosthands.dualcam;

import android.media.MediaCodec;
import android.net.LocalSocket;
import android.os.SystemClock;

import java.io.DataOutputStream;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Iterator;

/** One bounded writer thread for the H.264 socket. When the PC is slow, frames are dropped until the next key frame. */
final class VideoSender {
  interface StopHandler {
    void stop(String message, int exitCode);
  }

  interface RateListener {
    void rate(int bitsPerSecond);
  }

  private static final class Packet {
    final int flags;
    final long ptsUs;
    final byte[] bytes;

    Packet(int flags, long ptsUs, byte[] bytes) {
      this.flags = flags;
      this.ptsUs = ptsUs;
      this.bytes = bytes;
    }
  }

  private static final int MAX_PACKETS = 120;
  private static final long MAX_BYTES = 8L * 1024 * 1024;

  private final LocalSocket socket;
  private final StopHandler stopHandler;
  private final DataOutputStream output;
  private final Thread writer;
  private final ArrayDeque<Packet> queue = new ArrayDeque<>();
  private long queuedBytes;
  private int generation;
  private boolean dropping;
  private Packet pendingConfig;
  private boolean closed;
  private BitrateControl control;
  private RateListener rateListener;
  private long sentSinceUpdate;

  VideoSender(LocalSocket socket, StopHandler stopHandler) throws IOException {
    this.socket = socket;
    this.stopHandler = stopHandler;
    this.output = new DataOutputStream(socket.getOutputStream());
    this.writer = new Thread(this::writeLoop, "pro-video-writer");
    this.writer.setDaemon(true);
    this.writer.start();
  }

  /** A new encoder starts: old frames are dropped and the next packets carry the new config and key frame. */
  void startStream(int newGeneration, int bitRate, RateListener listener) {
    synchronized (this) {
      control = new BitrateControl(bitRate, SystemClock.uptimeMillis());
      rateListener = listener;
      sentSinceUpdate = 0;
      generation = newGeneration;
      queue.clear();
      queuedBytes = 0;
      dropping = false;
      pendingConfig = null;
      notifyAll();
    }
  }

  /** Called by the encoder drain thread; never blocks on the PC. */
  void enqueue(int packetGeneration, int flags, long ptsUs, byte[] bytes) {
    boolean keyFrame = (flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0;
    boolean config = (flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0;
    int rate = 0;
    RateListener listener = null;
    synchronized (this) {
      if (!closed && packetGeneration == generation && control != null) {
        rate = control.update(SystemClock.uptimeMillis(), queuedBytes, sentSinceUpdate);
        sentSinceUpdate = 0;
        listener = rateListener;
      }
    }
    if (rate > 0 && listener != null) listener.rate(rate);
    synchronized (this) {
      if (closed || packetGeneration != generation) return;
      Packet packet = new Packet(flags, ptsUs, bytes);
      if (dropping) {
        if (config) pendingConfig = packet;
        if (!keyFrame) {
          notifyAll();
          return;
        }
        addAfterPending(packet);
        dropping = false;
        notifyAll();
        return;
      }
      if (queue.size() >= MAX_PACKETS || queuedBytes + bytes.length > MAX_BYTES) {
        queue.clear();
        queuedBytes = 0;
        dropping = true;
        if (config) pendingConfig = packet;
        if (keyFrame) {
          addAfterPending(packet);
          dropping = false;
        }
        notifyAll();
        return;
      }
      queue.addLast(packet);
      queuedBytes += bytes.length;
      notifyAll();
    }
  }

  private void addAfterPending(Packet keyFrame) {
    if (pendingConfig != null) {
      queue.addLast(pendingConfig);
      queuedBytes += pendingConfig.bytes.length;
      pendingConfig = null;
    }
    queue.addLast(keyFrame);
    queuedBytes += keyFrame.bytes.length;
  }

  void close() {
    synchronized (this) {
      closed = true;
      queue.clear();
      queuedBytes = 0;
      pendingConfig = null;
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
        Packet packet;
        synchronized (this) {
          while (!closed && queue.isEmpty()) {
            try {
              wait(200);
            } catch (InterruptedException interrupted) {
              if (closed) return;
            }
          }
          if (closed) return;
          packet = queue.pollFirst();
          if (packet == null) continue;
          queuedBytes -= packet.bytes.length;
          notifyAll();
        }
        output.writeInt(packet.flags);
        output.writeLong(packet.ptsUs);
        output.writeInt(packet.bytes.length);
        output.write(packet.bytes);
        output.flush();
        synchronized (this) {
          sentSinceUpdate += packet.bytes.length;
        }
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
