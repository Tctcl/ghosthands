<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/ghosthands-mark-on-dark.svg">
    <img src="docs/brand/ghosthands-mark-on-light.svg" alt="" width="72">
  </picture>
</p>

<h1 align="center">Ghosthands</h1>

<p align="center"><strong>Your phone, on your PC.</strong></p>
<p align="center">Use, automate and play your Android phone from your PC.</p>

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

Docs: <https://tctcl.de/apps/ghosthands/> · Website: <https://ghosthands.top>

## What it does today

- **Agents mode.** See every open device's screen, each agent's cursor, presence badges, the activity list and permission prompts. Agents connect over MCP on `127.0.0.1` with one token, and Ctrl+Alt+P pauses them.
- **Use mode.** One large screen for using the phone yourself, with touch, scroll, keyboard, clipboard and Back, Home and Recents. Agent cursors and presence badges still show when an agent acts.
- **Mode switch.** Pick Agents, Use, Camera and audio or Games from the top bar. The window remembers the last mode. Camera and audio and Games are placeholder pages for now.
- **Screens.** Live tiles, device list and status, with screens starting only when you pick a device or an agent needs one.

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

## Connect an agent

Open Ghosthands and look at **Agents**. It shows the MCP server URL
(`http://127.0.0.1:47110/mcp` by default) and the one token every agent uses.
Use **Show** and **Copy** to get the token, and give both to your MCP client.
For Claude Code:

```sh
claude mcp add --transport http ghosthands http://127.0.0.1:47110/mcp --header "Authorization: Bearer <token>"
```

The token is created on first start and kept in Ghosthands' app data folder,
encrypted with the operating system's secure storage when it is available. If
it isn't, the Agents panel says so and the token is saved in a plain file that
only your user can read. **Regenerate** replaces the token; the old one stops
working right away.

Each connection is its own agent. It starts with its MCP client's name and can
rename itself with `set_nickname`. Ghosthands shows the nickname in the
activity list, permission prompts and cursors, and gives each agent a colour.
The first time an agent looks at or controls a device, Ghosthands asks you.
Ctrl+Alt+P pauses all agents.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

## Credits

Ghosthands builds on [scrcpy](https://github.com/Genymobile/scrcpy) by
Genymobile and Romain Vimont (Apache-2.0). Third-party notices are in
[NOTICE](NOTICE).

## Licence

[MIT](LICENSE) © 2026 Luke Hohlin (tctcl)
