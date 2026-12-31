---
title: Camera, mic and speaker
description: "Camera and sound in Ghosthands on Windows 10, Windows 11 and Linux: phone cameras as a virtual camera, the pro camera, the phone mic as a PC microphone, and audio routing."
sidebar:
  order: 5
  label: Camera, mic and speaker
---

:::caution
Status: **Built, in part tested.** Front and back camera live at the same time are tested on a Pixel 7 Pro and a Nothing
Phone (A059). The pro camera is tested on a Pixel 7 Pro. The Windows virtual camera works in OBS on Windows 11, one
camera at a time, on both phones. Other programs and Windows 10 have not been tried. The Linux virtual camera, the
virtual microphone, the phone as speaker, the audio patch panel and audio routing are built, not yet tested on
hardware. If the helper, DLL or registration is missing, the **Virtual camera** card says so and links to this page.
:::

:::caution
Sound has not been tested on a real phone. Sound from the phone to the PC, such as the phone mic, needs 0.1.0-alpha.5 or
newer. It never worked before that.
:::

## What it does

- Shows a live preview of your phone's front or back camera as a panel. Click the phone in the left rail and pick a
  camera. Front and back camera can run at the same time on phones that support it.
- Uses the pro camera when the phone offers it. See [Pro camera](#pro-camera) below.
- Has an audio-only mode that uses the phone as a microphone or phone audio source without starting the camera.
  Microphone and phone audio are chosen as one audio source, because scrcpy has one audio stream per session.
- Uses the phone's microphone as a virtual microphone, and can route the phone speaker to the PC.
- Uses the phone's camera as a virtual camera that Discord, Teams, OBS and browsers can pick, when the platform backend
  is available. The virtual camera and microphone names include the phone model, such as
  `Ghosthands Camera (Pixel 7 Pro)` and `Ghosthands Microphone (Pixel 7 Pro)`.
- Converts the phone's 48 kHz stereo audio to the chosen sample rate (48, 44.1, 32 or 16 kHz), channel count (mono or
  stereo) and buffer size (40, 80 or 160 ms). Conversion keeps continuity across uneven packets.
- Shows a driver checklist for the current platform and selected phone, with copyable commands and links. Ghosthands
  never runs those commands for you.

Lens, resolution, frame rate and sound are also in the panel's settings menu. A running camera restarts with the new
choice.

To use the camera as a webcam, start it, press **Share** on its panel and choose **Use as webcam**. Sound is on its own
page: press **Audio routing** in the top bar.

## Pro camera

Ghosthands uses the pro camera when the phone supports it. An older phone or a refused lens falls back to the camera as
before, without the manual controls.

The phone decides what is offered: the lens list, ISO and shutter ranges, focus range, white balance presets, video
sizes and frame rates, and whether RAW works all come from the phone. A value outside the range is limited by the phone,
which reports the settings it really uses.

Press the sliders button on the camera picture to open **Manual settings**:

- **Lens** and **Zoom**.
- **Exposure:** ISO, shutter, exposure correction, focus and **Lock exposure**. ISO can include the phone's brightening
  after the sensor. Focus can use the lens's range or a point: click the picture to focus there, and double-click for
  automatic focus.
- **White balance:** a preset or Kelvin from 2000 to 10000 K, and **Lock white balance**.
- **Light and processing:** **Light**, stabilisation, noise reduction and sharpening, where the lens offers them.
- **Video:** size, frame rate and bitrate from what the lens offers, up to 4K at 60 fps where the phone offers it.
- **Presets:** the ready-made **Product**, **Portrait**, **Night**, **Moving** and **Document** looks, and your own
  saved presets. **Reset** puts everything back to automatic on the current lens.
- **View:** a rule-of-thirds grid and a brightness histogram.

### Photos

Press the shutter button on the camera picture to take a photo. In **Photo** you can choose:

- **Photo format:** JPEG, RAW (DNG) or JPEG and RAW. The RAW choices appear only if the lens offers RAW.
- **Burst:** 1 to 10 photos.
- **Bracket (3 photos):** three photos at -2, 0 and +2 EV instead of a burst.
- **Self-timer:** off, 3 or 10 seconds.

The last photo appears as a small preview. Click it to open the photo folder. Photos and recordings are saved in the
`Ghosthands` folder inside the Videos folder on your PC, in `Camera`. A RAW-only photo shows a DNG badge instead of a
picture. Photos carry no location.

### Recording

Press the record button on the camera picture to start recording the phone's camera video and its sound into an MP4
file. Press it again to stop. The button shows the recording time. Recordings go into the same `Ghosthands Camera`
folder as photos.

The phone's offered size and frame rate decide what you can pick. On the tested Pixel 7 Pro the pro camera records up
to 4K at 60 fps. A slow connection can limit the bitrate you can use.

The pro camera controls, RAW photos, bursts, exposure brackets and 4K 60 fps recording are tested on a Pixel 7 Pro
(2026-12-30). See [Pro camera in the repository](https://github.com/Tctcl/ghosthands/blob/main/docs/design/pro-camera.md).

## Screens and cameras in OBS

Every phone screen and camera can be its own source in OBS, several phones at once and without a driver.

1. Press **Share** on the panel and choose **Copy address for OBS**.
2. In OBS, add a **Browser** source and paste the address as the URL.

The panel says **In OBS** while OBS shows it. The address only works on this PC, and anyone on this PC who has it can watch
while the screen or camera runs. **Renew addresses** on the Audio routing page makes all old ones stop working. The source
carries video only, no sound.

Tested in OBS on Windows 11 with the Android emulator (2026-12-24), not yet with a real phone.

## Combined camera

The combined camera puts several screens and cameras in one picture. Press **Share** on a panel and choose **Add to combined
camera**, or find it in the command bar (Ctrl+K). Tick what belongs in the picture, choose **Side by side**, **Grid** or
**Corner**, and press **Start combined camera**.

Then copy its address for OBS, or turn on **Use as webcam** for other programs. The webcam part has not been tried yet.

## Agents and scripts

Agents get these MCP tools and the script API has matching endpoints:

| MCP tool         | Script API endpoint        | What it does                                                        |
| ---------------- | -------------------------- | ------------------------------------------------------------------- |
| `camera_status`  | `GET /api/v1/camera-status`  | Reports the running camera or audio-only session, its lens and manual settings, and backend availability. |
| `start_camera`   | `POST /api/v1/start-camera`  | Starts the camera, audio-only mode or both, with resolution, fps, lens, manual settings and audio options. |
| `stop_camera`    | `POST /api/v1/stop-camera`   | Stops the running camera or audio-only session.                     |
| `camera_lenses`  | `GET /api/v1/camera/lenses`  | Lists the phone's lenses and what each offers, including whether RAW works. |
| `set_camera`     | `POST /api/v1/camera/change` | Changes lens, zoom, ISO, shutter, exposure, focus, white balance, light, stabilisation, video size, frame rate or bitrate on a running camera. |
| `camera_picture` | `GET /api/v1/camera-picture` | Returns one picture from a running camera.                          |
| `take_photo`     | `POST /api/v1/camera/photo`  | Takes one or more full size photos as JPEG, RAW or both, with a burst or an exposure bracket, and saves them in the Ghosthands Camera folder. |
| `record_camera`  | `POST /api/v1/camera/record` | Starts or stops recording the running camera's video and sound into an MP4 in the Ghosthands Camera folder. |
| `listen`         | `POST /api/v1/listen`        | Records 1 to 30 seconds of the microphone or phone audio.            |
| `transcribe`     | `POST /api/v1/transcribe`    | Listens and writes down the speech on this PC.                       |

Camera and audio each ask for permission first: front camera, back camera, microphone or device audio. The panel and top
bar show a live sign while a camera or microphone is on. Agents can save photos and videos only in the Ghosthands Camera
folder, and photos carry no location.

These tools and endpoints are built. Camera pictures and 30 seconds of sound were tested on the Android emulator
(2026-12-24). The pro camera tools, `transcribe` and the audio tools are built, not yet tested on hardware.

## Platforms and backends

The same features are built for Windows 10, Windows 11 and Linux (x64). Front and back cameras, both at once, and the pro
camera are tested on the phones named above. The Windows virtual camera works in OBS on Windows 11, one camera at a time.
Windows 10, other programs and the Linux virtual camera have not been tried yet. The virtual camera backend depends on
the operating system:

- **Windows 10 and 11 (DirectShow):** Ghosthands Camera appears in the camera list of other programs, the way OBS's own
  virtual camera does. Tick **Add the virtual camera** in the installer, or choose **Add virtual camera** in the app. It
  needs no administrator rights. Restart programs that were already open. It works in OBS on Windows 11; Windows 10 and
  other programs have not been tried yet. The Windows Camera app, 32-bit programs and programs running as administrator
  do not see it.
- **Linux (v4l2loopback and ffmpeg):** Ghosthands runs `ffmpeg` as a child process and writes to a v4l2loopback device.
  You install v4l2loopback and ffmpeg yourself. If either is missing, or no `/dev/videoN` device is labelled
  `Ghosthands`, the **Virtual camera** card says what is missing and links to this guide.

Audio uses VB-Cable by VB-Audio on Windows and PipeWire virtual devices on Linux. Ghosthands never bundles or installs
a driver. If the backend is missing, the **Virtual mic** card says what is missing and links to this page.

## Windows 10 and Windows 11 audio: VB-Cable

VB-Cable is donationware: free to use. Its licence does not allow other apps to bundle it, so Ghosthands never bundles
or installs a driver. You install it yourself. Ghosthands looks for the `CABLE Input` device to check that VB-Cable is
installed.

1. Download the **VB-CABLE Driver Pack** from the official page: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Extract the zip file.
3. Right-click `VBCABLE_Setup_x64.exe` and run it as administrator.
4. Click **Install Driver**.
5. Restart Windows.

Afterwards **CABLE Input** (playback) and **CABLE Output** (recording) appear in Windows sound settings. In other
apps, pick **CABLE Output** as the microphone.

## Linux: v4l2loopback, ffmpeg and PipeWire

Install v4l2loopback from your distribution's packages (for example `v4l2loopback-dkms` on Debian and Ubuntu or
`v4l2loopback` on Arch), then load the module with the `Ghosthands` label:

```sh
sudo modprobe v4l2loopback video_nr=10 card_label=Ghosthands exclusive_caps=1
```

Install `ffmpeg` from your distribution's packages. Ghosthands finds `ffmpeg` on `PATH` and looks for a
`/dev/videoN` device whose label is `Ghosthands`.

For audio, Ghosthands uses PipeWire through `pw-cat`, or falls back to `pactl` with a null sink. Install PipeWire's
tools (for example `pipewire-bin` on Debian and Ubuntu or `pipewire` on Arch; `pactl` comes from `pulseaudio-utils`).
Ghosthands checks for them and shows a notice with a link to this page if they are missing.

## The Windows camera helper

The Windows virtual camera uses a native helper (`ghosthands-camera-helper.exe`) and a camera DLL
(`ghosthands_camera_helper.dll`). The helper decodes the phone's video with the decoder built into Windows and shares the
pictures in memory with the DLL, which runs inside the program that shows the camera. While the phone's camera is off,
that program shows black. Windows N editions need the Media Feature Pack. The protocol is specified in
`docs/camera-helper.md` in the repository.

To add the camera by hand, run `ghosthands-camera-helper register`; `unregister` removes it again. If the helper or the
registration is missing, the **Virtual camera** card says so and links to this page.

If VB-Cable, v4l2loopback, ffmpeg or the PipeWire tools are missing, the mode shows a notice with a link to this
page.
