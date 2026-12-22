package com.ghosthands.audio;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.net.LocalServerSocket;
import android.net.LocalSocket;

import java.io.InputStream;

/**
 * Tiny on-device player for Ghosthands' Phone speaker mode.
 *
 * It runs through `adb shell CLASSPATH=/data/local/tmp/ghosthands-phone-audio.dex app_process`
 * and accepts one connection on an abstract local socket that `adb forward` reaches.
 * The PC sends raw PCM: 48 kHz, stereo, signed 16-bit little endian. AudioTrack
 * uses the media usage so Android routes it like music (to Bluetooth A2DP when a
 * headset is connected).
 */
public final class PhoneAudioServer {
  private static final int SAMPLE_RATE = 48_000;
  private static final int CHANNELS = 2;
  private static final int BYTES_PER_FRAME = CHANNELS * 2;
  private static final int BUFFER_FRAMES = 1024;

  private PhoneAudioServer() {}

  public static void main(String[] args) {
    String socketName = args.length > 0 ? args[0] : "ghosthands_audio";
    LocalServerSocket server = null;
    AudioTrack track = null;
    try {
      server = new LocalServerSocket(socketName);
      System.out.println("Ghosthands phone audio listening on " + socketName);
      track = buildTrack();
      track.play();
      LocalSocket client = server.accept();
      System.out.println("Ghosthands phone audio connected");
      InputStream input = client.getInputStream();
      byte[] buffer = new byte[BYTES_PER_FRAME * BUFFER_FRAMES];
      int read;
      while ((read = input.read(buffer)) != -1) {
        if (read == 0) continue;
        int offset = 0;
        while (offset < read) {
          int written = track.write(buffer, offset, read - offset, AudioTrack.WRITE_BLOCKING);
          if (written <= 0) {
            System.out.println("Ghosthands phone audio stopped writing: " + written);
            return;
          }
          offset += written;
        }
      }
      System.out.println("Ghosthands phone audio stream ended");
    } catch (Throwable error) {
      System.err.println("Ghosthands phone audio failed: " + error);
      error.printStackTrace(System.err);
    } finally {
      if (track != null) {
        try {
          track.stop();
        } catch (Throwable ignored) {
          // The track may not have started if AudioTrack construction failed.
        }
        track.release();
      }
      if (server != null) {
        try {
          server.close();
        } catch (Throwable ignored) {
          // Closing the listener is best effort.
        }
      }
    }
  }

  private static AudioTrack buildTrack() {
    AudioAttributes attributes =
        new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
    AudioFormat format =
        new AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build();
    int minBuffer =
        AudioTrack.getMinBufferSize(
            SAMPLE_RATE, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT);
    int bufferBytes = Math.max(minBuffer > 0 ? minBuffer : 0, BYTES_PER_FRAME * BUFFER_FRAMES) * 2;
    return new AudioTrack.Builder()
        .setAudioAttributes(attributes)
        .setAudioFormat(format)
        .setBufferSizeInBytes(bufferBytes)
        .setTransferMode(AudioTrack.MODE_STREAM)
        .build();
  }
}
