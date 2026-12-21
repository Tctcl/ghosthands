---
title: Compared with scrcpy
description: An honest comparison of Ghosthands and scrcpy: what scrcpy does better, what Ghosthands adds, and which to choose.
sidebar:
  order: 13
  label: Compared with scrcpy
---

Ghosthands is not a replacement for the scrcpy desktop app, and it is not a fork of it. Ghosthands bundles
[scrcpy's device server](https://github.com/Genymobile/scrcpy) (version 5.1) and runs it on the phone. That server is
the part that captures the screen and injects touch and key events. Ghosthands adds the desktop app, the agent and
script layer and the safety rules around them.

scrcpy is by Genymobile and Romain Vimont, licensed under Apache-2.0. Ghosthands credits it in its NOTICE file and
includes its licence with releases. The pinned server is checked against a SHA-256 hash before use.

## What scrcpy does better

- **It is lighter.** scrcpy is a small native program. Ghosthands is an Electron app, so the download is larger and
  it uses more memory. If you only need a mirror and do not need a graphical agent hub, scrcpy is the smaller tool.
- **It has more video options.** scrcpy exposes many flags for video size, bit rate, codec, cropping, recording and
  more. Ghosthands shows the screen in its own window with a simpler set of controls and does not record video yet.
- **It is a mature command-line and desktop tool.** That is useful if you prefer flags, scripts around scrcpy or a
  minimal window.

## What Ghosthands adds

| Feature | Status | What it means |
| ------- | ------ | ------------- |
| Use mode | Works today | One large phone screen in the app, with keyboard, mouse and explicit clipboard keys. |
| Agents over MCP | Works today | MCP on `127.0.0.1`, with agent names, colours, cursors, permission prompts, pause and the action log. |
| No shell tool | Works today | Agents get fixed tools, not raw shell access. |
| Macros | Works today | Record, edit and replay steps in the app, from MCP or from the script API. |
| Script API | Works today | Local HTTP API on `127.0.0.1` for cron jobs, scripts and CI. |
| TypeScript and Python SDKs | In the repository, not published | Typed clients for the script API. Install from the repository until they reach npm and PyPI. |
| Games mode | Works today, untested on real hardware | Key, mouse and gamepad mapping for phone games, with a profile per app. Game tools for agents are coming. |
| Camera, mic and speaker mode | Camera core works today, untested on real hardware | Live phone camera preview, the Linux virtual camera (v4l2loopback with ffmpeg), and audio through VB-Cable on Windows and PipeWire on Linux. Phone camera as a PC camera. The Windows virtual camera comes with the native helper. |
| Many phones | Works today, untested on real hardware | Multi-phone grid and rooms, where one agent gets a virtual display instead of taking over the main screen, plus bulk macro runs. |
| Agent camera, mic and audio streams | Coming | Permission-gated streams for agents, with live presence badges. |
| OBS output | Later | A local browser source per stream, with no driver needed. |
| Stdio bridge | Later | Lets MCP clients that only start local commands connect to the running app. |

The short version: scrcpy is lighter and has more video options. Ghosthands adds agents, permissions, macros,
scripts, the script API, Games mode, rooms and the multi-phone grid, and the camera core, with the Windows virtual
camera and game tools for agents still coming.

## Same base, different goals

Both tools need adb and USB debugging on the Android phone, and neither needs root. Both use scrcpy-server on the
phone, so ghosthands still does not need scrcpy installed on your PC.

scrcpy aims to be a small, focused mirroring and control tool. Ghosthands aims to be a hub where you use the phone
yourself, run macros and scripts, and let agents act while you watch. That extra layer is why Ghosthands is heavier.

## Which should I use?

Use **scrcpy** if you mostly want a lightweight mirror with many video options and no agent features. Use
**Ghosthands** if you want a Windows or Linux desktop app with Use mode, agents over MCP, permissions, cursors,
macros and the script API, and you are comfortable with an Electron app. You can keep scrcpy installed for other
work; Ghosthands does not use your scrcpy installation.

Next: [FAQ](../faq/). See also [Connect an agent](../agents/) and [Security](../security/).
