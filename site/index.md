---
title: Ghosthands
description: Documentation for Ghosthands: use, automate and play your Android phone from your PC, with AI agents over MCP in plain sight.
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
- [Camera, mic and speaker](./docs/camera-and-audio/): planned camera and audio mode for Windows 11.
- [Script API](./docs/script-api/): call Ghosthands from scripts over HTTP on localhost.
- [adb](./docs/adb/): how Ghosthands finds adb, and how to download platform-tools from the app.

## Status

| Phase | What                                                                                          | State          |
| ----- | --------------------------------------------------------------------------------------------- | -------------- |
| 1     | App shell, device list                                                                        | done           |
| 2     | Live screens, using the phone from the app, clipboard                                         | done           |
| 3     | Agents over MCP, permissions, cursors, pause, action log                                      | built, testing |
| 4     | Macros: record and replay, for you and for agents                                             | next           |
| 5     | Rooms                                                                                         | planned        |
| 6     | Cameras, microphone, device audio                                                             | planned        |
| 7     | Installers, OBS output                                                                        | planned        |
| later | Script API and SDKs                                                                           | planned        |
| later | Modes: Use, Camera/mic/speaker, Games                                                         | planned        |
