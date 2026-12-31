---
title: Architecture
description: The parts of Ghosthands and how they talk to each other.
sidebar:
  order: 4
  label: Architecture
---

Ghosthands is one Electron desktop app. There is no backend or cloud service: everything runs on your PC, on the phone
and in your own browser. This page describes what the code does today. The full design, including the planned agent
features, is in [docs/architecture.md](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) on GitHub.

```
 phone ──adb──▶ scrcpy-server ──video socket──▶ main process ──IPC──▶ window
   ▲                         ◀──control socket──      │                 │
   └──────────── adb: devices, push, forward ─────────┘                 │
                                                          clicks, keys ◀┘
```

## The parts

**Main process** ([`src/main/`](https://github.com/Tctcl/ghosthands/blob/main/src/main/index.ts)). The hub, and
the only part that runs adb, starts browsers or opens sockets.

- Finds adb and lists devices with `adb devices -l` every 2 seconds.
- Runs one scrcpy session per phone screen that is open: it pushes the server to the phone, opens an adb port
  forward, starts the server with `adb shell`, and connects a video socket and a control socket.
- Runs camera sessions, including the pro camera program on the phone, and keeps photos and recordings in the Videos
  folder.
- Parses the video stream (scrcpy 5.1's format) into H.264 frames and sends them to the window.
- Turns your clicks and keys into scrcpy control messages.
- Runs the shared driver host for phones, browsers and programs. Managed browsers run Chrome, Edge or Chromium with a
  local gate; your own tabs go through the extension in `extension/`; programs use `native/desktop-helper/`.
- Runs the MCP server on `127.0.0.1` and the agent hub: a shared token and named tokens, permissions, levels, pause,
  action log, and a lock so only one agent action runs on a device at a time.
- Reads the PC clipboard when you press Ctrl+V, and writes it when the phone answers a Ctrl+C or Ctrl+X.
- Checks every message from the window (device serials, input shapes and ranges) before acting on it.
- Serves the script API on `127.0.0.1` next to MCP, runs macros from the app, agents and scripts, and handles the
  one-click platform-tools download.
- Runs the tray icon, the small live window for agents and the question window.

**Preload bridge** ([`src/preload/`](https://github.com/Tctcl/ghosthands/blob/main/src/preload/index.ts)). A small
typed API, `window.ghosthands`: list devices, start and stop a screen, send input, receive screen events, and reach
browsers, programs, the camera and agents. It's the window's only way to reach the main process.

**Window** ([`src/renderer/`](https://github.com/Tctcl/ghosthands/blob/main/src/renderer/src/App.tsx)). React. It
decodes the video with WebCodecs (on the GPU where available), draws it on a canvas, and turns mouse and keyboard
events into input messages. It runs sandboxed, with context isolation and no Node access.

**scrcpy-server.** The small Java program from [scrcpy](https://github.com/Genymobile/scrcpy) (Apache-2.0) that
runs on the phone, captures the screen and injects input. Ghosthands pins version 5.1 and checks its SHA-256 before
use.

## What happens when you open a screen

1. The window asks the main process to start the device's screen.
2. Main pushes `scrcpy-server` to the phone and opens `adb forward` from a free local port.
3. Main starts the server through `adb shell` and connects to it, retrying until the server is ready.
4. The server sends the video: a header with the screen size, then H.264 frames.
5. Main forwards the frames to the window, which decodes and draws them.
6. Your input goes the other way: window, then main, then the control socket.
7. On close, main stops the server and removes the port forward.

## Agents and MCP

The MCP server runs in the main process as stateful Streamable HTTP on `127.0.0.1`, by default at
`http://127.0.0.1:47110/mcp` (`GHOSTHANDS_MCP_PORT` changes the port). A token protects the server: one shared token or a
named token for an outside agent. Each MCP session is named by the client: an agent starts with the client's name and
can change it with `set_nickname`. On each request the server checks the token, the Host header and that no browser
Origin sent it.

The hub handles the rest around those sessions: permissions per agent and phone, website or program, for view,
control, files, clipboard, notifications, camera and audio; levels Ask, YOLO light and YOLO per token; Ctrl+Alt+P pause;
agent cursors and the activity list in the window; and the action log at `logs/actions.jsonl` in the app data folder. A
per-device action lock makes sure only one agent action runs on a device at a time.

Phone screenshots come from the window's decoded video, not from adb: the window keeps decoding while it is minimised,
and main scales the latest frame so its longest side is at most 1280 pixels. Browser and program steps use the shared
driver host. See [Connect an agent](../agents/) for the tools and the setup.

## Built beyond screens and MCP

- Status: **Built, not yet tested on hardware**, unless noted below or marked **Tested** in the [status table on the docs
  home](../../). Tested: live screen, touch, scroll, typing and clipboard on a Pixel 7 Pro, a Nothing Phone (A059) and
  the Android emulator (2026-12-21); MCP connection and permission prompt on the Android emulator (2026-12-21); cursors
  on a Pixel 7 Pro and Windows 11, `phone_act` and the chat sidebar with OpenCode on a Pixel 7 Pro, and questions,
  notifications, files and per-agent controls on a Pixel 7 Pro; taking over, the tray with its live window, a browser
  Ghosthands starts, and programs on Windows with a small test program on Windows 11 (2026-12-30); an own tab in
  Firefox on Windows 11 (2026-12-30); macros on phones, browsers and programs, macros saved from an agent on a Pixel 7
  Pro and Windows 11, and schedules in a browser (2026-12-30); the pro camera on a Pixel 7 Pro (2026-12-30); front and
  back cameras and the webcam in OBS on both phones; and the Windows installer on Windows 11.
- Browsers and desktop programs: the shared driver host, managed Chrome, Edge and Chromium, your own tabs through the
  extension in `extension/`, and programs on Windows through `native/desktop-helper/`. Browsers and programs are off
  until you turn them on.
- Script API: a local HTTP API next to MCP on `127.0.0.1` for scripts, with the same token, permissions, cursors,
  pause and action log. TypeScript and Python SDKs live in `packages/` and are not published yet. The TypeScript
  package includes `ghosthands-run`, a test runner for saved macros and SDK test files that writes JUnit XML for CI.
- Macros: record, edit and run steps on phones, browsers and programs from the **Macros** side panel, also over several
  devices in one macro, with JSON export and import and daily or interval schedules while the app is open. MCP tools
  and script API endpoints serve agents and scripts. See [Macros](../macros/). Tested on a Pixel 7 Pro and on Windows 11,
  in a browser and in a small test program; schedules are tested in a browser. Macros on several phones at once are
  built, not yet tested on hardware.
- The canvas: screens, extra screens and cameras of several phones side by side, saved as rooms. Front and back cameras,
  both at once, and the pro camera are tested on the phones above. The rest of the camera and audio mode (audio-only
  mode, device names, sample rate, channel and buffer options, Linux virtual camera, VB-Cable/PipeWire audio) is built,
  not yet tested on hardware. The Windows virtual camera works in OBS on Windows 11; Windows 10 and other programs have
  not been tried yet.
- Many phones: one macro or the user's input on several screens, each through its own lock, cursor and action log line.
- Game controls: key, mouse and gamepad mapping per app, also for agents and as macro steps. Tested on the Android
  emulator (2026-12-24).
- Video for OBS: a local page per screen or camera behind a secret address, and a combined camera. Video only. Tested in
  OBS on Windows 11 with the Android emulator (2026-12-24).
- Camera pictures and short sound clips for agents, and read-only phones, which agents and scripts can only look at.
  Camera pictures and sound clips were tested on the Android emulator (2026-12-24); read-only phones are built, not yet
  tested on hardware.
- Device page: Doctor checks with fixes, health (connection, screen and battery), files and Rescue. Remembered Wi-Fi
  phones are in the Connect window and were tested on a Nothing Phone (A059) for finding them again after an address
  change; Doctor, health and the rest are built, not yet tested on hardware.
- Camera and audio control for agents and scripts: check status, list lenses, change pro camera settings, take pictures
  and record video, start and stop a camera or audio-only session, listen and write down speech, with permission
  prompts. Built; pictures and 30 seconds of sound were tested on the Android emulator (2026-12-24), the pro camera
  tools are not yet tested on hardware.
- Rescue: seven guided steps with fastboot identify, an emulator twin, speech, pairing and file copy, plus unlock and
  backup on the phone's page. Built, not yet tested on hardware.
- Named tokens, always-allow permissions, QA tools, agent clipboard access and the stdio bridge are built, not yet
  tested on hardware.
- One-click adb download on Windows is built, not yet tested on hardware.

## Planned

- Packages for winget, Scoop and AUR with 1.0.
- Sound for OBS sources, and dropping files on the live screen.

The full design is in the [design document](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md).
