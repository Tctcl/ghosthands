---
title: Ghosthands
description: Watch your agents use your phone. A desktop app to see and use Android phones from your PC, built so AI agents can use them in plain sight. Early, agents come next.
hero:
  tagline: Watch your agents use your phone.
  image:
    file: ./assets/ghosthands-app-icon.svg
  actions:
    - text: Get started
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Source on GitHub
      link: https://github.com/Tctcl/ghosthands
      icon: github
      variant: minimal
---

AI agents can already tap, swipe and read Android phones. Usually you can't see them do it. Ghosthands is a desktop
app that sits between your phones and your agents. The goal: a live view of every device an agent is using, each
agent's cursor in its own colour, and a clear view of what each agent has access to.

:::caution
Early: the API and app change without notice. Right now you can see and use your phones from Ghosthands. Agents
come next. There are no installers yet: you run it from source.
:::

## What it does today

- Lists every Android phone and emulator adb can reach, with its state (connected over USB, Wi-Fi or as an
  emulator, unauthorized, offline).
- Shows a phone's screen live when you click it. Video is decoded on the GPU.
- Lets you use the phone from the PC: click to tap, drag to swipe, the mouse wheel to scroll, the keyboard to type,
  and buttons for Back, Home and Recents.
- Copy and paste between PC and phone: Ctrl+V pastes your PC clipboard on the phone, Ctrl+C and Ctrl+X copy the
  phone's selection to the PC. Nothing is synced unless you press those keys.
- Finds adb in the Android SDK by itself, and downloads scrcpy's device server on first run (checked against a
  pinned SHA-256). You don't need scrcpy installed.

A screen only starts when you click a device. Plugging in a phone doesn't start anything.

## What it doesn't do yet

- **Agents.** There is no MCP server yet, so agents can't connect.
- **Agent cursors and permissions.** Each agent will get a cursor and a colour, and has to ask before it uses a
  device, a camera or the microphone.
- **Macros.** Record a sequence once and replay it, with parameters like `{{query}}`. Agents will be able to run a
  macro instead of spending a screenshot on every tap of a task they've done before.
- **Rooms.** An agent will work in its own virtual display while you keep using the phone. Apps that refuse virtual
  displays will run on the main screen.
- **Cameras, microphone and device audio** for agents.
- **Installers.** Later also: the phone as a camera or microphone for OBS.

## Why I'm building it

There are already several MCP servers that let an agent drive a phone. What I was missing was seeing it: which agent
is doing what, on which device, with which permissions. Ghosthands is built around one rule: the agent is never
hidden.

## Documentation

- [Install](./docs/install/): requirements and running from source.
- [Getting started](./docs/getting-started/): your first phone on screen, step by step.
- [Architecture](./docs/architecture/): the parts of the app and how they talk to each other.

## Status

| Phase | What                                                              | State   |
| ----- | ----------------------------------------------------------------- | ------- |
| 1     | App shell, device list                                            | done    |
| 2     | Live screens, using the phone from the app, clipboard             | done    |
| 3     | Agents over MCP, cursors, permissions                             | next    |
| 4     | Macros: record and replay, for you and for agents                 | planned |
| 5     | Rooms                                                             | planned |
| 6     | Cameras, microphone, device audio                                 | planned |
| 7     | Installers, OBS output                                            | planned |
