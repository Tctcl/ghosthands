---
title: Camera, mic and speaker
description: Planned camera and audio mode for Ghosthands on Windows 10, Windows 11 and Linux: phone cameras as a virtual camera, the phone mic as a PC microphone, and audio routing.
sidebar:
  order: 5
  label: Camera, mic and speaker
---

:::caution
This mode is planned and not built yet.
:::

## What it will do

- Use your phone's cameras as a virtual camera, so Discord, Teams, OBS and browsers can pick them.
- Use your phone's microphone as a PC microphone.
- Route audio between the phone and the PC.

## Platforms and backends

The mode has full feature parity on Windows 10, Windows 11 and Linux (x64). The virtual camera backend depends on the
OS:

- **Windows 11:** the built-in virtual camera API (Media Foundation, `MFCreateVirtualCamera`), so there is no
  third-party camera driver.
- **Windows 10:** a DirectShow virtual camera filter (OBS-style), registered with admin rights once at install.
  Media Foundation-only apps such as the Windows Camera app will not see it.
- **Linux:** v4l2loopback. You install it; the app shows a notice and links this guide when it is missing.

Audio uses VB-Cable by VB-Audio on Windows and PipeWire virtual devices on Linux. Ghosthands never bundles or installs
a driver. If the backend is missing, the mode shows a notice with a link to this page.

## Install VB-Cable on Windows

VB-Cable is donationware: free to use. Its licence does not allow other apps to bundle it, so Ghosthands never bundles
or installs a driver. You install it yourself.

1. Download the **VB-CABLE Driver Pack** from the official page: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Extract the zip file.
3. Right-click `VBCABLE_Setup_x64.exe` and run it as administrator.
4. Click **Install Driver**.
5. Restart Windows.

Afterwards **CABLE Input** (playback) and **CABLE Output** (recording) appear in Windows sound settings. In other
apps, pick **CABLE Output** as the microphone.

## Install v4l2loopback and PipeWire virtual devices on Linux

Install v4l2loopback from your distribution's packages (for example `v4l2loopback-dkms` on Debian and Ubuntu or
`v4l2loopback` on Arch), then load the module. For audio, create the PipeWire virtual devices you need in your PipeWire
configuration. Ghosthands checks for them and shows a notice with a link to this page if they are missing.

If VB-Cable, v4l2loopback or the PipeWire virtual devices are missing, the mode shows a notice with a link to this
page.
