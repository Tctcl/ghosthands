---
title: Camera, mic and speaker
description: Planned camera and audio mode for Ghosthands: phone cameras as a Windows camera, the phone mic as a PC microphone, and audio routing.
sidebar:
  order: 5
  label: Camera, mic and speaker
---

:::caution
This mode is planned and not built yet.
:::

## What it will do

- Use your phone's cameras as a Windows camera, so Discord, Teams, OBS and browsers can pick them.
- Use your phone's microphone as a PC microphone.
- Route audio between the phone and the PC.

## Requirements

- Windows 11. The virtual camera uses Windows 11's built-in virtual camera API, so Windows 10 is not supported for
  this mode.
- For audio, VB-Cable by VB-Audio, installed by you.

## Install VB-Cable

VB-Cable is donationware: free to use. Its licence does not allow other apps to bundle it, so Ghosthands never bundles
or installs a driver. You install it yourself.

1. Download the **VB-CABLE Driver Pack** from the official page: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Extract the zip file.
3. Right-click `VBCABLE_Setup_x64.exe` and run it as administrator.
4. Click **Install Driver**.
5. Restart Windows.

Afterwards **CABLE Input** (playback) and **CABLE Output** (recording) appear in Windows sound settings. In other
apps, pick **CABLE Output** as the microphone.

If VB-Cable is missing, the mode shows a notice with a link to this page.
