package com.ghosthands.dualcam;

import java.util.concurrent.atomic.AtomicInteger;

/** One photo command in progress, shared by the camera thread, image thread and command worker. */
final class PhotoJob {
  final int commandId;
  final PhotoRequest request;
  final int totalPictures;
  final AtomicInteger index = new AtomicInteger();
  final Object lock = new Object();
  volatile int jpegOrientationDegrees;
  volatile boolean acceptingImages;
  volatile String error;
  volatile boolean done;
  private int delivered;

  PhotoJob(int commandId, PhotoRequest request) {
    this.commandId = commandId;
    this.request = request;
    this.totalPictures = request.totalPictures();
  }

  void pictureSent() {
    synchronized (lock) {
      delivered++;
      lock.notifyAll();
    }
  }

  boolean startedSending() {
    synchronized (lock) {
      return delivered > 0;
    }
  }

  boolean awaitDelivered(int target, long timeoutMs) {
    long deadline = System.currentTimeMillis() + timeoutMs;
    synchronized (lock) {
      while (delivered < target && error == null && !done) {
        long left = deadline - System.currentTimeMillis();
        if (left <= 0) return false;
        try {
          lock.wait(Math.min(left, 200));
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          return false;
        }
      }
      return delivered >= target;
    }
  }

  boolean awaitFinished(long timeoutMs) {
    long deadline = System.currentTimeMillis() + timeoutMs;
    synchronized (lock) {
      while (!done && error == null) {
        long left = deadline - System.currentTimeMillis();
        if (left <= 0) return false;
        try {
          lock.wait(Math.min(left, 200));
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          return false;
        }
      }
      return true;
    }
  }

  void finish() {
    synchronized (lock) {
      done = true;
      lock.notifyAll();
    }
  }

  void fail(String message) {
    synchronized (lock) {
      if (error == null) error = message;
      done = true;
      lock.notifyAll();
    }
  }
}
