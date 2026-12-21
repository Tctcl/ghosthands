<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/ghosthands-mark-on-dark.svg">
    <img src="docs/brand/ghosthands-mark-on-light.svg" alt="" width="72">
  </picture>
</p>

<h1 align="center">Ghosthands</h1>

<p align="center"><strong>Watch your agents use your phone.</strong></p>

<p align="center">
  <a href="https://github.com/Tctcl/ghosthands/actions/workflows/gates.yml"><img src="https://github.com/Tctcl/ghosthands/actions/workflows/gates.yml/badge.svg" alt="gates"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7cf2c4?labelColor=0f1115" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/status-early-ffc65c?labelColor=0f1115" alt="status: early">
</p>

---

AI agents can already tap, swipe and read Android phones. You usually can't see
them do it. Ghosthands is a desktop app that sits between your phones and your
agents. The goal: a live view of every device an agent is using, each agent's
cursor in its own colour, and a clear view of what it has access to (screen,
cameras, microphone, device audio).

> **Early: the API and app change without notice.** Right now you can see and
> use your phones from Ghosthands: live screen, touch, scroll, keyboard,
> clipboard, and Back, Home and Recents. Agents come next. See the
> [phases](docs/architecture.md#13-phases).

Project page and docs: <https://tctcl.de/apps/ghosthands/>

## What it will do

- **See every touch.** Each agent gets a cursor and a colour. Taps ripple,
  swipes leave a trail, and several agents can work at once.
- **Rooms.** An agent can work in its own virtual display while you keep using
  the phone. Apps that refuse virtual displays run on the main screen.
- **Screen, cameras, microphone, device audio** for agents, over MCP, with a
  permission prompt the first time and a visible badge while in use.
- **Macros.** Record a sequence once and replay it, with parameters. Agents can
  run a macro instead of spending a screenshot on every tap of a task they've
  done before. The macro's cursor shows while it runs.
- **Live tiles open by themselves** when an agent starts working on a device.
- **One download.** scrcpy's device server is bundled. You need adb for now.
- Later: your phone as a camera or mic for OBS, and playing phone games from
  your PC.

## How it works

Ghosthands runs [scrcpy](https://github.com/Genymobile/scrcpy)'s small server
on the phone and talks to it over adb. One process owns every stream, decodes
video with the GPU, and serves agents an [MCP](https://modelcontextprotocol.io)
server on `localhost`. The design is in [docs/architecture.md](docs/architecture.md).

## Requirements

- Windows. It's an Electron app and should run on macOS and Linux too, but so
  far I've only run it on Windows (CI builds on Linux).
- An Android phone with USB debugging on, or an emulator
- `adb` (Android platform tools). Ghosthands finds it in the Android SDK
  (`ANDROID_HOME` or Android Studio's default folder) or on your `PATH`; set
  `ADB_PATH` to use another one.

There are no installers yet. To try it, run it from source.

## Run from source

You need Node.js 26.15.0 and pnpm 12.29.0.

```sh
git clone https://github.com/Tctcl/ghosthands.git
cd ghosthands
pnpm install
pnpm dev
```

The first `pnpm dev` downloads Electron's binary (about 100 MB) and the pinned
scrcpy-server (about 700 KB, SHA-256 checked).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

## Credits

Ghosthands builds on [scrcpy](https://github.com/Genymobile/scrcpy) by
Genymobile and Romain Vimont (Apache-2.0). Third-party notices are in
[NOTICE](NOTICE).

## Licence

[MIT](LICENSE) © 2026 Luke Hohlin (tctcl)
