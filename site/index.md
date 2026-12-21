---
title: Ghosthands
description: Watch your agents use your phone. A desktop app that lets AI agents see and control Android devices, and shows you everything they do.
hero:
  tagline: Watch your agents use your phone.
  image:
    file: ./assets/ghosthands-app-icon.svg
  actions:
    - text: Source on GitHub
      link: https://github.com/Tctcl/ghosthands
      icon: github
---

AI agents can already tap, swipe and read Android phones. Usually you can't see them do it. Ghosthands is a desktop
app that sits between your phones and your agents. It opens a live view of every device an agent is using, draws
each agent's cursor in its own colour, and shows exactly what each agent has access to.

:::caution
This is early. Right now you can see and use your phones from Ghosthands. Agents come next.
:::

## What it will do

- **See every touch.** Each agent gets a cursor and a colour. Taps ripple, swipes leave a short trail, and several
  agents can work at the same time.
- **Rooms.** An agent can work in its own virtual display while you keep using the phone. Apps that refuse virtual
  displays run on the main screen, and the app says so.
- **Screen, cameras, microphone and device audio** for agents over MCP. The first use asks you, and a badge stays
  visible while it's in use.
- **Macros.** Record a sequence once and replay it, with parameters like `{{query}}`. Agents can run a macro instead
  of spending a screenshot on every tap of a task they've done before, and the macro's cursor shows while it runs.
- **Live tiles open by themselves** when an agent starts working on a device.
- **One download.** I bundle scrcpy's device server, so you don't need scrcpy installed. adb is still needed.
- Later: your phone as a camera or microphone for OBS, and phone games on your PC.

## Why I'm building it

There are already several MCP servers that let an agent drive a phone. What I was missing was seeing it: which agent
is doing what, on which device, with which permissions. Ghosthands is built around one rule: the agent is never
hidden.

## How it works

Ghosthands runs [scrcpy](https://github.com/Genymobile/scrcpy)'s small server on the phone and talks to it over adb.
One process owns every stream, decodes video on the GPU, and offers agents an MCP server on `localhost`, with a token
and permissions per agent. The details are in the
[architecture notes](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md).

## Status

| Phase | What                                                              | State   |
| ----- | ----------------------------------------------------------------- | ------- |
| 1     | App shell, device list                                            | done    |
| 2     | Live screens, using the phone from the app                        | done    |
| 3     | Agents over MCP, cursors, permissions                             | next    |
| 4     | Macros: record and replay, for you and for agents                 | planned |
| 5     | Rooms                                                             | planned |
| 6     | Cameras, microphone, device audio                                 | planned |
| 7     | Installers, OBS output                                            | planned |
