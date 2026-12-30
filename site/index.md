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

Ghosthands is a desktop app and platform to use, automate and play your Android phone from your PC. AI agents over
MCP are one part of it. The rule behind all of it: nothing acts on your phone unseen.

For the overview and screenshots, see the [Ghosthands website](https://ghosthands.top).

:::caution
Alpha, Android only: things break, and the API and app change without notice.
:::

## Documentation

- [Install](./docs/install/): downloads, requirements and running from source.
- [Getting started](./docs/getting-started/): your first phone on screen, step by step.
- [Connect an agent](./docs/agents/): attach an MCP client, grant permissions and follow what it does.
- [How agents learn your apps](./docs/apps/): adapters, saved knowledge and helpers, so agents need fewer screenshots.
- [Architecture](./docs/architecture/): the parts of the app and how they talk to each other.
- [Camera, mic and speaker](./docs/camera-and-audio/): phone cameras as a virtual camera, the phone mic as a PC microphone, and audio routing.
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
| **Tested** | Live screen, touch, scroll, typing and clipboard | Pixel 7 Pro and Android emulator, 2026-12-21 |
| **Tested** | Agents: reading and waiting for notifications, reading and copying files, pausing one agent, limiting it to chosen phones and disconnecting it | Pixel 7 Pro, 2026-12-23 |
| **Tested** | MCP agent connection, permission prompt and pending flow | Android emulator, 2026-12-21 |
| **Built, not yet tested on hardware** | The Back, Home and Recents buttons | |
| **Built, not yet tested on hardware** | Agents: screenshots, UI tree, input tools, QA tools, install and clear, logcat, phone clipboard behind its own permission, named tokens, always-allow permissions, cursors, activity list, the chat sidebar, pause, action log and stdio bridge | |
| **Built, not yet tested on hardware** | Script API, typed TypeScript and Python SDKs in the repository (not published), and the SDK test runner with JUnit output | |
| **Tested** | Macros in browsers: saving an agent's last steps, recording with a password, Stop, taking over, a schedule. Tried by hand in the real app on 2026-12-30 | |
| **Built, not yet tested by hand** | Macros in programs and on phones with the new macros | |
| **Built, not yet tested on hardware** | Several phones on one canvas, saved rooms, virtual displays for agents, own shortcuts, and one macro or your input on several screens | |
| **Built, not yet tested on hardware** | Connection check with next steps, per-device health (connection, screen and battery), and remembered Wi-Fi devices with automatic reconnect | |
| **Built, not yet tested on hardware** | One-click adb download (Windows) | |
| **Built, not yet tested on hardware** | Camera and audio mode: live preview, audio-only mode, device names, sample rate, channel and buffer options, driver checklist, Linux virtual camera, and VB-Cable or PipeWire audio | |
| **Built, not yet tested on hardware** | Camera and audio control for agents and scripts: status, start and stop, including audio-only mode | |
| **Built, partly tested** | Windows virtual camera (works in OBS on Windows 11; Windows 10 and other programs have not been tried yet) | |
| **Built, not yet tested on hardware** | Games: key, mouse and gamepad mapping with profiles per app, for you, agents and macros (works on the Android emulator) | |
| **Built, not yet tested on hardware** | Rescue: Wi-Fi pairing, fastboot identify, emulator twin, rehearsal with speech, unlock with a saved PIN and file copy | |
| **Built, partly tested** | Alpha installers: the Windows installer works on Windows 11. Windows 10 and the Linux AppImage, deb and rpm have not been tried yet. Packages for winget, Scoop and AUR come with 1.0. | |
| **Built, not yet tested on hardware** | Camera pictures and sound clips for agents (works on the Android emulator) | |
| **Built, not yet tested on hardware** | Read-only phones: agents can look, not touch | |
| **Built, not yet tested on hardware** | Video for OBS and the combined camera (tested in OBS on Windows 11 with the Android emulator) | |
| **Planned** | Drop files on the live screen | |

Everything under **Built, not yet tested on hardware** exists in the code but has not been checked on a real phone or
a real desktop app yet. Installers for Windows and Linux (x64) are on
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases); package manager packages come with 1.0. Ghosthands is Android only, free and open source; iPhone is
not supported.


Support Ghosthands: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)
