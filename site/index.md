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
- [Camera, mic and speaker](./docs/camera-and-audio/): planned camera and audio mode for Windows 10, Windows 11 and Linux.
- [Script API](./docs/script-api/): call Ghosthands from scripts over HTTP on localhost.
- [SDKs](./docs/sdks/): typed TypeScript and Python clients for the script API.
- [Macros](./docs/macros/): record, edit and replay steps, for you and for agents.
- [adb](./docs/adb/): how Ghosthands finds adb, and how to download platform-tools from the app.

## Status

| Works today | Not yet |
| ----------- | ------- |
| Screens, input and clipboard | Installers (configured, first release pending) |
| Agents over MCP and permissions | Camera and audio mode |
| Script API | Games mode |
| SDKs (unpublished) | Rooms and virtual displays |
| Macros | Multi-phone grid |
| Use mode | |
| One-click adb | |
