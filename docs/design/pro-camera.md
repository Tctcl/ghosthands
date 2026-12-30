# Camera with lenses and manual settings

Phone cameras as real cameras: pick a lens, set exposure, focus and colour by hand, take full size photos (also RAW)
and film, for the user and for agents. The types and limits are in `src/shared/pro-camera.ts`.

## The program on the phone

`com.ghosthands.dualcam.ProCameraServer` lives next to `DualCameraServer` in `resources/dual-camera.dex` and runs through
`adb shell app_process`. Nothing is installed.

- `ProCameraServer list` prints `GHOSTHANDS_LENSES ` and one JSON array of `Lens`, then ends. Main lens first on each side.
- `ProCameraServer run <video socket> <control socket> <base64 of the JSON settings>` opens the camera and listens on two
  abstract local sockets. The PC connects to video first, then control. It ends when either socket closes.

**Video socket:** the packets of `DualCameraServer`: int32 codec flags, int64 time in microseconds, int32 length, H.264 bytes.
When a change needs a new stream (`RESTART_SETTINGS`), the sockets stay open: a new CODEC_CONFIG packet and a key frame follow.

**Control socket:** both ways, one byte type, int32 length (big endian), then the bytes. `J` (0x4a) is one JSON object, at most
64 KiB. `P` (0x50) is a picture and only follows a `photo` event, at most 128 MiB. The PC sends `ProCommand`, the phone answers
with `ProAnswer`. Every command gets exactly one answer with its id; a photo command is answered after its last picture.

## Rules

- The phone limits every value to its lens and reports the settings in use. It never fails because of a value out of range.
- ISO and shutter: with both `auto` the phone exposes by itself and `ev` corrects it. With one set, the program computes the
  other from the last measured exposure and keeps following it, so the picture stays equally bright. With both set it is manual.
- A shutter longer than a frame lowers the frame rate while it is set.
- An older phone or a refused lens falls back to the camera as before (scrcpy), without these settings.
- A sound source runs in its own scrcpy session without video.

## Safety

Every use asks for the same front or back camera permission as before, and the same badge shows while a camera is on. Agents
can save photos and videos only into the user's Ghosthands folder. Photos carry no place.
