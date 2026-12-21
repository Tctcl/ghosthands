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
Early: the API and app change without notice.
:::

## Documentation

- [Install](./docs/install/): requirements and running from source.
- [Getting started](./docs/getting-started/): your first phone on screen, step by step.
- [Connect an agent](./docs/agents/): attach an MCP client, grant permissions and follow what it does.
- [Architecture](./docs/architecture/): the parts of the app and how they talk to each other.
- [Camera, mic and speaker](./docs/camera-and-audio/): phone cameras as a virtual camera, the phone mic as a PC microphone, and audio routing.
- [Games](./docs/games/): key, mouse and gamepad mapping with a profile per app.
- [Rooms and many phones](./docs/rooms-and-many-phones/): virtual displays, the Grid view and bulk macro runs.
- [Security](./docs/security/): what keeps agents in view and data on your PC.
- [Compared with scrcpy](./docs/compared-with-scrcpy/): how Ghosthands differs from other tools.
- [FAQ](./docs/faq/): common questions answered.
- [Script API](./docs/script-api/): call Ghosthands from scripts over HTTP on localhost.
- [SDKs](./docs/sdks/): typed TypeScript and Python clients for the script API.
- [Macros](./docs/macros/): record, edit and replay steps, for you and for agents.
- [adb](./docs/adb/): how Ghosthands finds adb, and how to download platform-tools from the app.
- [Rescue a phone with a dead screen](./docs/rescue/): pair over Wi-Fi, identify the phone in fastboot, rehearse on an emulator twin and copy files off.

## Status

| Works today | Not yet |
| ----------- | ------- |
| Screens, input and clipboard | Installers (configured, first release pending) |
| Agents over MCP and permissions | Game macros and MCP tools for game-playing agents |
| Named tokens and always-allow permissions (untested on hardware) | Camera, microphone and device audio streams for agents |
| QA tools and agent clipboard (untested on hardware) | |
| Script API | |
| SDKs (unpublished) | |
| Macros | |
| Use mode | |
| One-click adb | |
| Stdio bridge (untested on hardware) | |
| Rescue tools and Wi-Fi devices (untested on hardware) | |
| Windows virtual camera (compiles, unit tests; untested with real apps) | |
| Games mode (untested on real hardware) | |
| Rooms and the many-phone grid (untested on real hardware) | |
| Camera core: live preview, Linux virtual camera and VB-Cable/PipeWire audio (untested on real hardware) | |

Rescue, Wi-Fi devices, named tokens, QA tools and the stdio bridge are built and untested on hardware. The Windows
virtual camera is built (it compiles and has unit tests) and untested with real apps. Games mode, rooms and the
many-phone grid, and the camera core (Linux virtual camera, VB-Cable/PipeWire audio) work today but are untested on
real hardware.
