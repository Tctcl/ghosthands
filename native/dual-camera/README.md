# Dual camera helpers

`resources/dual-camera.dex` holds two programs that run through `adb shell app_process`:

- `DualCameraServer` opens the front and back cameras together for the side-by-side view.
- `ProCameraServer` lists the phone's lenses (`list`) and runs one lens with manual settings, full size JPEG/RAW
  photos and an H.264 stream (`run`). The wire format and limits are in `docs/design/pro-camera.md` and
  `src/shared/pro-camera.ts`.

Both use `AndroidShell` for the shell context and `CameraManager` setup. The `src/` package also holds pure Java
classes for JSON, settings limits, exposure following, focus regions, colour temperature, video/photo size
choices, H.264 levels and capture choices. The Android classes `LensScanner`, `CameraWorker`, `VideoSender` and
`ControlSender` build on them.

## Build

```sh
pnpm build:dual-camera          # compile all sources into resources/dual-camera.dex
node native/dual-camera/build.ts --test   # compile and run the plain Java tests
```

The build uses the Android SDK platform `android.jar` and `d8` from build-tools, with `--min-api 30`.
Tests need only a JDK and compile the pure classes plus `test/` without Android types.

## Runtime choices

- `LensScanner` reads every logical camera and its physical lenses from Camera2. Physical duplicates on the
  same focal length and sensor are reduced to the wider zoom or RAW-capable one.
- Video sizes are limited to common sizes that are in the `MediaCodec` stream map and that an AVC encoder on the
  phone reports as supported. H.264 tries High, Main and Baseline profiles with the smallest fitting level.
- The first session tries the encoder plus JPEG and RAW. If refused it drops RAW, and if still refused it streams
  video alone and opens a separate photo session (stopping the stream for the picture, then restarting it).
- Settings limit to the lens before capture. Half-manual exposure follows the last measured exposure so brightness
  stays the same while one value is fixed; a shutter longer than one frame lowers the frame rate with
  `SENSOR_FRAME_DURATION`.
- Kelvin white balance uses the Android 16 CCT capture keys when present; otherwise it computes RGGB gains and a
  colour matrix from the sensor's `SENSOR_COLOR_TRANSFORM1`, `SENSOR_CALIBRATION_TRANSFORM1` and
  `SENSOR_FORWARD_MATRIX1`.
- The video writer drops frames until the next key frame when the PC is slow. The control writer never drops
  photos and keeps a photo event next to its picture bytes.
- Newer keys (CCT, torch strength, maximum resolution maps and mandatory stream combinations) are read by
  reflection so the same dex runs on older phones.
