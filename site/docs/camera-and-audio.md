---
title: Camera, mic and speaker
description: Camera and audio mode for Ghosthands on Windows 10, Windows 11 and Linux: phone cameras as a virtual camera, the phone mic as a PC microphone, and audio routing.
sidebar:
  order: 5
  label: Camera, mic and speaker
---

:::caution
The Windows virtual camera is coming with the native helper. Ghosthands does not ship it yet, so the mode shows
**Virtual camera** as unavailable on Windows 10 and Windows 11.
:::

## What it does

- Shows a live preview of your phone's front or back camera in the Camera and audio mode. Pick the phone, camera,
  resolution, frame rate, microphone and phone speaker options.
- Uses the phone's microphone as a virtual microphone, and can route the phone speaker to the PC.
- Uses the phone's camera as a virtual camera that Discord, Teams, OBS and browsers can pick, when the platform backend
  is available.

The mode always shows two status cards: **Virtual camera** and **Virtual mic**. Each says whether the backend is
available, why it is unavailable when it is not, and links to this guide.

## Platforms and backends

The mode has full feature parity on Windows 10, Windows 11 and Linux (x64). The virtual camera backend depends on the
operating system:

- **Windows 11 (Media Foundation, coming with the native helper):** the built-in virtual camera API
  (`MFCreateVirtualCamera`), so there is no third-party camera driver. The native helper is not in Ghosthands yet. When
  it ships, Windows 11 will expose the virtual camera through Media Foundation. Until then the **Virtual camera** card
  says it is unavailable.
- **Windows 10 (DirectShow, coming with the native helper):** a DirectShow virtual camera filter (OBS-style),
  registered with admin rights once at install. Media Foundation-only apps such as the Windows Camera app will not see
  it. The native helper is not in Ghosthands yet, so the **Virtual camera** card says it is unavailable on Windows 10
  too.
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

The Windows virtual cameras use a native helper process that speaks a small stdin/stdout protocol: JSON control lines
and length-prefixed raw NV12 frames. The protocol is specified in `docs/camera-helper.md` in the repository. The helper
is not part of Ghosthands yet; the mode marks the Windows virtual camera as unavailable until it ships.

If VB-Cable, v4l2loopback, ffmpeg or the PipeWire tools are missing, the mode shows a notice with a link to this
page.
