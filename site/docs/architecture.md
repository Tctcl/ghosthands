---
title: Architecture
description: The parts of Ghosthands and how they talk to each other.
sidebar:
  order: 3
  label: Architecture
---

Ghosthands is one Electron desktop app. There is no backend or cloud service: everything runs on your PC and on
the phone. This page describes what the code does today. The full design, including the planned agent features,
is in [docs/architecture.md](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) on GitHub.

```
 phone ──adb──▶ scrcpy-server ──video socket──▶ main process ──IPC──▶ window
   ▲                         ◀──control socket──      │                 │
   └──────────── adb: devices, push, forward ─────────┘                 │
                                                          clicks, keys ◀┘
```

## The parts

**Main process** ([`src/main/`](https://github.com/Tctcl/ghosthands/blob/main/src/main/index.ts)). The hub, and
the only part that runs adb or opens sockets.

- Finds adb and lists devices with `adb devices -l` every 2 seconds.
- Runs one scrcpy session per device whose screen is open: it pushes the server to the phone, opens an adb port
  forward, starts the server with `adb shell`, and connects a video socket and a control socket.
- Parses the video stream (scrcpy 5.1's format) into H.264 frames and sends them to the window.
- Turns your clicks and keys into scrcpy control messages.
- Reads the PC clipboard when you press Ctrl+V, and writes it when the phone answers a Ctrl+C or Ctrl+X.
- Checks every message from the window (device serials, input shapes and ranges) before acting on it.

**Preload bridge** ([`src/preload/`](https://github.com/Tctcl/ghosthands/blob/main/src/preload/index.ts)). A small
typed API, `window.ghosthands`: list devices, start and stop a screen, send input, receive screen events. It's the
window's only way to reach the main process.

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

## Not built yet

The design has an MCP server inside the main process, on `127.0.0.1` only, with a token and permissions per agent,
and agent cursors drawn in the window. None of that exists yet. See the
[design document](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) for the plan.
