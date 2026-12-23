---
title: Architecture
description: The parts of Ghosthands and how they talk to each other.
sidebar:
  order: 4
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
- Runs the MCP server on `127.0.0.1` and the agent hub: one token, permissions, pause, action log, and a lock so only
  one agent action runs on a device at a time.
- Reads the PC clipboard when you press Ctrl+V, and writes it when the phone answers a Ctrl+C or Ctrl+X.
- Checks every message from the window (device serials, input shapes and ranges) before acting on it.
- Serves the script API on `127.0.0.1` next to MCP, runs macros from the app, agents and scripts, and handles the
  one-click platform-tools download.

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

## Agents and MCP

The MCP server runs in the main process as stateful Streamable HTTP on `127.0.0.1`, by default at
`http://127.0.0.1:47110/mcp` (`GHOSTHANDS_MCP_PORT` changes the port). One token protects the server. Each MCP session
is named by the client: an agent starts with the client's name and can change it with `set_nickname`. On each request
the server checks the token, the Host header and that no browser Origin sent it.

The hub handles the rest around those sessions: permissions per agent and device (view and control), Ctrl+Alt+P pause,
agent cursors and presence badges in the window, and the action log at `logs/actions.jsonl` in the app data folder. A
per-device action lock makes sure only one agent action runs on a device at a time.

Screenshots come from the window's decoded video, not from adb: the window keeps decoding while it is minimised, and
main scales the latest frame so its longest side is at most 1280 pixels. See [Connect an agent](../agents/) for the
tools and the setup.

## Built beyond screens and MCP

- Status: **Built, not yet tested on hardware**, unless noted below. Tested today: live screen, touch, scroll, typing
  and clipboard on a Pixel 7 Pro and the Android emulator (2026-12-21), and MCP agent connection, permission prompt
  and pending flow on the Android emulator (2026-12-21).
- Script API: a local HTTP API next to MCP on `127.0.0.1` for scripts, with the same token, permissions, cursors,
  pause and action log. TypeScript and Python SDKs live in `packages/` and are not published yet. The TypeScript
  package includes `ghosthands-run`, a test runner for saved macros and SDK test files that writes JUnit XML for CI.
- Macros: record, edit and replay steps, with MCP tools and script API endpoints for agents and scripts, including
  retries, step timeouts, `wait_for_element` and `assert` steps, JSON export and import, and daily or interval
  schedules on chosen devices while the app is open.
- Modes: Agents, Grid, Use, Camera and audio, and Games are built. Games mode, rooms and the multi-phone grid, and
  the camera core (live preview, audio-only mode, device names, sample rate, channel and buffer options, the driver
  checklist, Linux virtual camera, VB-Cable/PipeWire audio) are built, not yet tested on hardware. The Windows
  virtual camera works in OBS on Windows 11; Windows 10 and other programs have not been tried yet.
- Grid view: bulk macro runs and broadcast input that sends your taps, keys and text to every selected screen, each
  through its own lock, cursor and action log line. The Grid also shows per-device health warnings for low battery
  or high temperature.
- Connection check and health: connection diagnostics with next steps, per-device health (connection, screen
  wakefulness and battery), and remembered Wi-Fi devices with automatic reconnect that can be turned off or
  forgotten. Built, not yet tested on hardware.
- Camera and audio control for agents and scripts: check status, start a camera or audio-only session, and stop it,
  with permission prompts and a live badge naming the caller. Built, not yet tested on hardware.
- Rescue mode: pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an
  emulator twin with speech, and copy files off. Built, not yet tested on hardware.
- Named tokens, always-allow permissions, QA tools, agent clipboard access and the stdio bridge are built, not yet
  tested on hardware.
- One-click adb download on Windows is built, not yet tested on hardware.

## Planned

- First alpha: installers for Windows 10, Windows 11 and Linux (x64). Packaging and package manifests are
  configured; installers come with the first alpha and packages with 1.0.
- Game macros and MCP tools for game-playing agents.
- Live camera, microphone and device audio streams for agents.
- OBS browser source output, sending files in Use mode, and per-device read-only mode.

The full design is in the [design document](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md).
