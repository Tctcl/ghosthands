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

> **Early: the API and app change without notice.** See the
> [status](#status) below and the
> [phases](docs/architecture.md#13-phases).

Docs: <https://tctcl.de/apps/ghosthands/> · Website: <https://ghosthands.top>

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
many-phone grid, and the camera core (Linux virtual camera, VB-Cable/PipeWire audio) work
today but are untested on real hardware.

## What it does today

- **Agents mode.** See every open device's screen, each agent's cursor, presence badges, the activity list and permission prompts. Agents connect over MCP on `127.0.0.1` with one token, and Ctrl+Alt+P pauses them.
- **Use mode.** One large screen for using the phone yourself, with touch, scroll, keyboard, clipboard and Back, Home and Recents. Agent cursors and presence badges still show when an agent acts.
- **Screens and input.** Live tiles, device list and status, with screens starting only when you pick a device or an agent needs one.
- **Macros.** Record, edit and replay steps in the app. Agents and scripts can list, run and save macros, with the same permissions, cursor, pause and action log.
- **Script API and SDKs.** A local HTTP API next to MCP for scripts, plus typed TypeScript and Python clients in `packages/sdk-ts` and `packages/sdk-python`. The SDKs are not published to npm or PyPI yet.
- **One-click adb.** If Ghosthands finds no adb, it can download Google's platform-tools into its app data folder after showing Google's terms.
- **Mode switch.** Pick Agents, Grid, Use, Camera and audio or Games from the top bar. The window remembers the last mode.
- **Games mode.** Map keys, mouse and a gamepad to touches on the phone screen with per-app profiles. Untested on real hardware.
- **Rooms and the many-phone grid.** Open a virtual display for an agent with main-screen fallback, see open screens in Grid view, and run one macro on several selected screens at once. Untested on real hardware.
- **Camera and audio mode.** Preview the phone's camera and use it as a virtual camera, with the phone microphone and audio routing. The camera core includes the Linux virtual camera (v4l2loopback with ffmpeg) and VB-Cable or PipeWire audio. Untested on real hardware. The Windows virtual camera is built (it compiles and has unit tests) and untested with real apps.
- **Rescue and Wi-Fi.** Pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an emulator twin with speech, and copy files off the phone. Named tokens, always-allow permissions, QA tools and the stdio bridge are built. These are untested on hardware.

## Not yet

- Installers are configured for Windows 10, Windows 11 and Linux (x64); the first release is pending.
- Camera, microphone and device audio streams for agents.
- Macros for game controls and MCP tools for game-playing agents.
- Real-app testing of the Windows virtual camera.

## How it works

Ghosthands runs [scrcpy](https://github.com/Genymobile/scrcpy)'s small server
on the phone and talks to it over adb. One process owns every stream, decodes
video with the GPU, and serves agents an [MCP](https://modelcontextprotocol.io)
server on `localhost`. The design is in [docs/architecture.md](docs/architecture.md).

## Install

Installers are configured for Windows 10, Windows 11 and Linux (x64); the first release is pending. Until it is
published, [run from source](#run-from-source).

When the first release is published, installers will be on
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases):

- **Windows (x64):** download the per-user installer (you can choose the folder) or the portable zip, or run
  `winget install --id Tctcl.Ghosthands -e`. To use the Scoop manifest in this repo:
  `scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json`.
- **Linux (x64):** download the AppImage, deb or rpm. On Arch, `yay -S ghosthands-bin`. Install adb from your
  distribution's packages or use the one-click download in the app. If USB access fails with a permission error,
  install your distribution's Android udev rules (`android-udev` on Arch, `android-sdk-platform-tools-common` on
  Debian and Ubuntu).
- **macOS** is not supported yet. Ghosthands is an Electron app, so a macOS build is possible, and contributions are
  welcome. There is no iOS app.

Windows installers are not code signed yet, so SmartScreen may say **Windows protected your PC** on first run. Click
**More info**, then **Run anyway**. Signing with SignPath Foundation is planned.

Ghosthands has full feature parity on Windows 10, Windows 11 and Linux. In Camera and audio mode, the camera core
works today: live preview, the Linux virtual camera through v4l2loopback and ffmpeg, and audio through VB-Cable on
Windows and PipeWire virtual devices on Linux. It is untested on real hardware. The Windows virtual camera is built
(the native helper compiles and has unit tests) and is untested with real apps: `MFCreateVirtualCamera` on Windows 11,
and a DirectShow virtual camera filter on Windows 10 (registered with admin rights once at install; Media
Foundation-only apps such as the Windows Camera app will not see it).

## Requirements

- Windows 10, Windows 11 or Linux (x64).
- An Android phone with USB debugging on, or an emulator.
- `adb` (Android platform tools). Ghosthands finds it in the Android SDK
  (`ANDROID_HOME` or Android Studio's default folder) or on your `PATH`, or downloads
  Google's platform-tools into its app data folder after you accept the terms. Set
  `ADB_PATH` to use another one.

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
