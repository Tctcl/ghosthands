---
title: Ghosthands
description: "Documentation for Ghosthands: use, automate and play your Android phone from your PC, with AI agents over MCP in plain sight."
hero:
  tagline: Watch your agents use your phone.
  image:
    file: ./assets/ghosthands-app-icon.svg
  actions:
    - text: Get started
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Website
      link: https://ghosthands.top
      icon: right-arrow
      variant: minimal
---

Ghosthands is a desktop app to use, automate and play your Android phone from your PC, and to let AI agents work on
phones, browsers and Windows programs while you watch. The rule behind all of it: nothing acts unseen.

For the overview and screenshots, see the [Ghosthands website](https://ghosthands.top).

:::caution
Alpha, early: things break, and the API and app change without notice. Phones are the tested core; browsers and desktop
programs are early and off until you turn them on.
:::

## Documentation

- [Install](./docs/install/): downloads, requirements and running from source.
- [Getting started](./docs/getting-started/): your first phone on screen, step by step.
- [Connect an agent](./docs/agents/): attach an MCP client, grant permissions and follow what it does.
- [How agents learn your apps](./docs/apps/): adapters, saved knowledge and helpers, so agents need fewer screenshots.
- [Architecture](./docs/architecture/): the parts of the app and how they talk to each other.
- [Camera, mic and speaker](./docs/camera-and-audio/): phone cameras as a virtual camera, the pro camera, the phone mic as a PC microphone, and audio routing.
- [Games](./docs/games/): key, mouse and gamepad mapping with a profile per app.
- [Rooms and many phones](./docs/rooms-and-many-phones/): phones side by side, saved layouts and virtual displays.
- [Security](./docs/security/): what keeps agents in view and data on your PC.
- [Compared with scrcpy](./docs/compared-with-scrcpy/): how Ghosthands differs from other tools.
- [FAQ](./docs/faq/): common questions answered.
- [Script API](./docs/script-api/): call Ghosthands from scripts over HTTP on localhost.
- [SDKs](./docs/sdks/): typed TypeScript and Python clients for the script API.
- [Macros](./docs/macros/): record, edit and run steps on phones, browsers and programs, for you and for agents.
- [adb](./docs/adb/): how Ghosthands finds adb, and how to download platform-tools from the app.
- [Rescue a phone with a dead screen](./docs/rescue/): reach it with a keyboard, pair over Wi-Fi and copy files off.
- [Secure screens](./docs/secure-screens/): why banking apps and other FLAG_SECURE windows show black, and what is and is not possible.

## Status

| Status | Features | Device and date |
| ------ | -------- | --------------- |
| **Tested** | Live screen, touch, scroll and typing | Pixel 7 Pro, Nothing Phone (A059) and Android emulator, 2026-12-21 |
| **Tested** | Clipboard between PC and phone | Pixel 7 Pro and Android emulator, 2026-12-21 |
| **Tested** | Two-pane file browser with drag and drop, and extra (virtual) screens | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Remembered Wi-Fi phones: found again by serial, listed once | Nothing Phone (A059), 2026-12-23 |
| **Tested** | Says when the phone's screen is off, and brings the picture back | Pixel 7 Pro |
| **Tested** | Agent connection over MCP, with a permission prompt | Android emulator, 2026-12-21 |
| **Tested** | Agents: a cursor for each agent and a list of everything it did | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Agents: up to 20 taps, texts and keys on a phone in one call (`phone_act`) | Pixel 7 Pro, 2026-12-30 |
| **Tested** | Agents: take over in the middle of a task, and the agent stops | Windows 11, 2026-12-30 |
| **Tested** | Agents: ask a question and wait, and the picture behind each step | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: pause one agent, limit it to chosen phones or disconnect it | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: read phone notifications and wait for one, and list, read and copy phone files | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: wait until the screen changes or settles | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: read the screen as text, named actions through adapters and helpers, saved knowledge, and chess against the computer in Lichess | Pixel 7 Pro, 2026-12-25 |
| **Tested** | Chat with OpenCode, Claude Code, Gemini or Codex in a sidebar | Pixel 7 Pro, with OpenCode, 2026-12-30 |
| **Tested** | Keeps working in the tray, with a small live window that shows the work and asks you | Windows 11, 2026-12-30 |
| **Tested** | Agents use a browser that Ghosthands starts: open, read, click, type and fill in forms | Windows 11, 2026-12-30 |
| **Tested** | Agents read up to ten pages at once and compare tests and prices, with sources | Windows 11, 2026-12-30 |
| **Tested** | Hand an agent one tab of your own Firefox, Chrome or Edge, with your sign-ins | Firefox on Windows 11, 2026-12-30 |
| **Tested** | Agents use programs on your PC with the mouse and keyboard, on Windows | Windows 11, with a small test program, 2026-12-30 |
| **Tested** | Macros on phones, in browsers and in programs: record, edit and replay | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Save what an agent just did as a macro, and replay it without AI | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Run macros on a schedule on phones and in browsers | Windows 11, in a browser, 2026-12-30 |
| **Tested** | Front and back camera live at the same time | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Pro camera: every back lens, manual ISO, shutter, focus and white balance, RAW photos, bursts, brackets and video in 4K at 60 fps | Pixel 7 Pro, 2026-12-30 |
| **Tested** | Phone camera as a webcam in OBS on Windows 11, one camera at a time | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Recording videos: the screen, with cursors, only the cursors, or the whole app | Pixel 7 Pro, 2026-12-25 |
| **Tested** | App log, recovery after a window crash, and a problem report you can read before sharing it | Windows 11, 2026-12-23 |
| **Tested** | Real app names, read from the phone | Pixel 7 Pro, 2026-12-25 |
| **Tested** | Windows installer | Windows 11 |
| **Built, not yet tested on hardware** | The Back, Home and Recents buttons | |
| **Built, not yet tested on hardware** | Canvas of panels, with pop-out windows, saved layouts and a command bar | |
| **Built, not yet tested on hardware** | Wi-Fi pairing by QR code, and one-click switch from USB to Wi-Fi | |
| **Built, not yet tested on hardware** | Unlock button with an encrypted, saved PIN | |
| **Built, not yet tested on hardware** | Several phones side by side, with one macro or your own input on every screen you tick | |
| **Built, not yet tested on hardware** | Change the shortcuts, or add your own for macros, texts and agent requests | |
| **Built, not yet tested on hardware** | Read-only phones: agents and scripts can look, not touch | |
| **Built, not yet tested on hardware** | One shortcut that pauses every agent, and an action log | |
| **Built, not yet tested on hardware** | Agents take camera pictures and record up to 30 seconds of sound (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Script API, typed TypeScript and Python SDKs in the repository (not published), and the SDK test runner with JUnit output | |
| **Built, automated tests only** | Helpers on websites and desktop programs, their scopes, and fast rules with rule replay for games | Unit tests and the helper's own Rust tests |
| **Built, not yet tested on hardware** | Games: key, mouse and gamepad mapping with profiles per app, for you, agents and macros (works on the Android emulator) | |
| **Built, not yet tested on hardware** | Rescue: seven guided steps, Wi-Fi pairing, fastboot identify, emulator twin, rehearsal with speech, unlock with a saved PIN and file copy | |
| **Built, not yet tested on hardware** | Device doctor: connection check with next steps, per-device health (connection, screen and battery), and remembered Wi-Fi devices with automatic reconnect | |
| **Built, not yet tested on hardware** | One-click adb download (Windows) | |
| **Built, not yet tested on hardware** | Camera and audio mode: live preview, audio-only mode, device names, sample rate, channel and buffer options, driver checklist, Linux virtual camera, and VB-Cable or PipeWire audio | |
| **Built, not yet tested on hardware** | Camera and audio control for agents and scripts: status, start and stop, including audio-only mode, lenses, pro settings, photos and recording | |
| **Built, not yet tested on hardware** | Virtual microphone, phone as speaker, and audio patch panel with levels and mute | |
| **Built, partly tested** | Phone camera as a webcam in other programs and on Windows 10 (works in OBS on Windows 11) | |
| **Built, not yet tested on hardware** | Video for OBS: every phone screen and camera as its own browser source, video only (tested in OBS on Windows 11 with the Android emulator) | |
| **Built, not yet tested on hardware** | Combined camera: several screens and cameras in one picture, for OBS or as the webcam | |
| **Built, not yet tested on hardware** | Writing down speech from the phone's sound or microphone, on the PC | |
| **Built, not yet tested on hardware** | AppImage, deb and rpm for Linux (x64) | |
| **Planned** | winget, Scoop and AUR packages | |
| **Planned** | Drop files on the live screen | |

Everything under **Built, not yet tested on hardware** or **Built, automated tests only** exists in the code but has not
been checked by hand on the device named, unless the row says where it was tested. Installers for Windows and Linux
(x64) are on [GitHub Releases](https://github.com/Tctcl/ghosthands/releases); package manager packages come with 1.0.
Ghosthands is Android only, free and open source; iPhone is not supported.


Support Ghosthands: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)
