---
title: Camera, mic and speaker
description: "Camera and audio mode for Ghosthands on Windows 10, Windows 11 and Linux: phone cameras as a virtual camera, the phone mic as a PC microphone, and audio routing."
sidebar:
  order: 5
  label: Camera, mic and speaker
---

:::caution
Status: **Built, not yet tested on hardware.** The camera core and both virtual camera backends are built. Front and
back camera live at the same time are tested on a Pixel 7 Pro and a Nothing Phone (A059). The Windows virtual camera
does not work yet: other programs cannot use the phone as a webcam. Sound has not been tested on real hardware. If the helper, DLL or registration
is missing, the **Virtual camera** card says so and links to this page.
:::

## What it does

- Shows a live preview of your phone's front or back camera in the Camera and audio mode. Pick the phone, camera,
  resolution, frame rate, microphone and phone speaker options.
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

The mode always shows two status cards: **Virtual camera** and **Virtual mic**. Each says whether the backend is
available, why it is unavailable when it is not, and links to this guide.

## Agents and scripts

Agents get three MCP tools and the script API has matching endpoints:

| MCP tool         | Script API endpoint        | What it does                                                        |
| ---------------- | -------------------------- | ------------------------------------------------------------------- |
| `camera_status`  | `GET /api/v1/camera-status`  | Reports the running camera or audio-only session and backend availability. |
| `start_camera`   | `POST /api/v1/start-camera`  | Starts the camera, audio-only mode or both, with resolution, fps and audio options. |
| `stop_camera`    | `POST /api/v1/stop-camera`   | Stops the running camera or audio-only session.                     |

Camera and audio each ask for permission first: front camera, back camera, microphone or device audio. The live badge
on the tile and in this mode names the caller that started the session. These tools and endpoints are built, not yet
tested on hardware.

## Platforms and backends

The same features are built for Windows 10, Windows 11 and Linux (x64), but they have not been tested on real
hardware yet. The virtual camera backend depends on the operating system:

- **Windows 11 (Media Foundation):** the native helper registers a virtual camera with the built-in virtual camera API
  (`MFCreateVirtualCamera`) and serves frames through a Media Foundation media source, so there is no third-party camera
  driver. The helper and its COM DLL are included in the Windows packaging, and the installer is configured to register
  them once with administrator rights. Apps seeing the camera has not been verified on hardware yet. If the helper or
  registration is missing, the **Virtual camera** card says so.
- **Windows 10 (DirectShow):** a DirectShow virtual camera filter (OBS-style), configured to register once with
  administrator rights at install. Media Foundation-only apps such as the Windows Camera app will not see it. The helper
  and its DLL are included in the Windows packaging; apps seeing the camera has not been verified on hardware yet. If the
  helper or registration is missing, the **Virtual camera** card says so.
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

The Windows virtual cameras use a native helper executable and COM DLL (`ghosthands-camera-helper.exe` and
`ghosthands_camera_helper.dll`) that speak a small stdin/stdout protocol: JSON control lines and length-prefixed raw
NV12 frames. The protocol is specified in `docs/camera-helper.md` in the repository. Ghosthands starts the helper with
`--backend mf` on Windows 11 or `--backend directshow` on Windows 10. The helper writes frames into a named
shared-memory ring that the Media Foundation media source or the DirectShow filter reads.

The Windows installer is configured to register the camera once with administrator rights. To register it by hand,
run `ghosthands-camera-helper register` from an administrator command prompt; `unregister` removes it again. The
helper compiles and its protocol and frame ring are unit-tested. Apps seeing the camera, the Frame Server path, the
DirectShow path and the registration run by the installer have not been verified on hardware yet. If the helper or
registration is missing, the **Virtual camera** card says so and links to this page.

If VB-Cable, v4l2loopback, ffmpeg or the PipeWire tools are missing, the mode shows a notice with a link to this
page.
