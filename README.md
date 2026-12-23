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
  <img src="https://img.shields.io/badge/status-alpha-ffc65c?labelColor=0f1115" alt="status: alpha">
</p>

---

AI agents can already tap, swipe and read Android phones. You usually can't see
them do it. Ghosthands is a desktop app that sits between your phones and your
agents. The goal: a live view of every device an agent is using, each agent's
cursor in its own colour, and a clear view of what it has access to (screen,
cameras, microphone, device audio).

> **Alpha, Android only.** Things break, and the API and app change without
> notice. See the [status](#status) and the [known issues](#known-issues).

Docs: <https://tctcl.de/apps/ghosthands/> · Website: <https://ghosthands.top>

Support Ghosthands: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)

## Status

Ghosthands has been tested on two phones so far (a Pixel 7 Pro and a Nothing
Phone A059). See the [device support matrix](docs/device-support.md), and
[report your phone](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml)
— working or not — so we can grow it.

| Status | Features | Device and date |
| ------ | -------- | --------------- |
| **Tested** | Live screen, touch, scroll, typing and clipboard | Pixel 7 Pro and Android emulator, 2026-12-21 |
| **Tested** | Agents: screenshots, waiting for the screen to change or settle, asking the user, and showing what an agent saw | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Remembered Wi-Fi phones: found again by serial, listed once | Nothing Phone A059, 2026-12-23 |
| **Tested** | Agents: reading and waiting for notifications, reading and copying files, pausing one agent, limiting it to chosen phones and disconnecting it | Pixel 7 Pro, 2026-12-23 |
| **Tested** | App log, recovery after a window crash, and a problem report you can read before sharing it | Windows 11, 2026-12-23 |
| **Tested** | MCP agent connection, permission prompt and pending flow | Android emulator, 2026-12-21 |
| **Built, not yet tested on hardware** | Use mode: one large screen and the Back, Home and Recents buttons | |
| **Built, not yet tested on hardware** | Agents: screenshots, UI tree, input tools, QA tools, install and clear, logcat, phone clipboard behind its own permission, named tokens, always-allow permissions, cursors, presence badges, pause, action log and stdio bridge | |
| **Built, not yet tested on hardware** | Script API, typed TypeScript and Python SDKs in the repository (not published), and the SDK test runner with JUnit output | |
| **Built, not yet tested on hardware** | Macros: record, edit, replay, parameters, agent-saved macros, retries, asserts, wait_for_element, export and import, and schedules | |
| **Built, not yet tested on hardware** | Rooms, many-phone grid, bulk macro runs and broadcast input | |
| **Built, not yet tested on hardware** | Connection check with next steps, per-device health (connection, screen and battery), and remembered Wi-Fi devices with automatic reconnect | |
| **Built, not yet tested on hardware** | One-click adb download (Windows) | |
| **Built, not yet tested on hardware** | Camera and audio mode: live preview, audio-only mode, device names, sample rate, channel and buffer options, driver checklist, Linux virtual camera, and VB-Cable or PipeWire audio | |
| **Built, not yet tested on hardware** | Camera and audio control for agents and scripts: status, start and stop, including audio-only mode | |
| **Built, not yet tested on hardware** | Windows virtual camera (compiles and has unit tests; untested with real apps) | |
| **Built, not yet tested on hardware** | Games mode: key, mouse and gamepad mapping with profiles per app | |
| **Built, not yet tested on hardware** | Rescue: Wi-Fi pairing and devices, fastboot identify, emulator twin, rehearsal with speech and file copy | |
| **Planned** | First alpha: installers for Windows 10, Windows 11 and Linux (x64). Packaging and package manifests are configured; installers come with the first alpha and packages with 1.0. | |
| **Planned** | Game macros and MCP tools for game-playing agents | |
| **Planned** | Live camera, microphone and device audio streams for agents | |
| **Planned** | OBS browser source output | |
| **Planned** | Send and receive files in Use mode | |
| **Planned** | Per-device read-only mode | |

Everything under **Built, not yet tested on hardware** exists in the code but has
not been checked on a real phone or a real desktop app yet. Packaging is
configured for Windows 10, Windows 11 and Linux (x64); installers come with the first alpha and
package manager packages with 1.0.

## Known issues

- Windows shows a SmartScreen warning, because the installers are not signed yet.
- Wireless debugging turns off when the phone restarts. Turn it back on and Ghosthands reconnects.
- Apps that block screenshots, such as banking apps, show as a black screen.
- The virtual camera on Windows has not been tried with real apps.
- Only two phones have been tested. If yours has a problem,
  [report it](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml).

## What is built

- **Agents mode.** See every open device's screen, each agent's cursor, presence badges, the activity list and permission prompts. Agents connect over MCP on `127.0.0.1` with one token, and Ctrl+Alt+P pauses them. Tested: the MCP connection, permission prompt and pending flow on the Android emulator (2026-12-21). Built, not yet tested on hardware: agent tools, cursors and the rest of the flow.
- **Use mode.** One large screen for using the phone yourself, with touch, scroll, keyboard, clipboard and Back, Home and Recents. Agent cursors and presence badges still show when an agent acts. Tested: live screen, touch, scroll, typing and clipboard on a Pixel 7 Pro and the Android emulator (2026-12-21). Built, not yet tested on hardware: the one-screen layout and the Back, Home and Recents buttons.
- **Screens and input.** Live tiles, device list and status, with screens starting only when you pick a device or an agent needs one. Live screen, touch, scroll and typing are tested on a Pixel 7 Pro and the Android emulator (2026-12-21).
- **Macros.** Record, edit and replay steps in the app, including retries, step timeouts, `wait_for_element` and `assert` checks. Agents and scripts can list, run and save macros, with the same permissions, cursor, pause and action log. Macros can be exported to and imported from JSON files, and scheduled daily or every set number of minutes on chosen devices while the app is open. Built, not yet tested on hardware.
- **Script API and SDKs.** A local HTTP API next to MCP for scripts, plus typed TypeScript and Python clients in `packages/sdk-ts` and `packages/sdk-python`. The TypeScript package includes `ghosthands-run`, a test runner for saved macros and SDK test files that writes JUnit XML for CI. Built, not yet tested on hardware. The SDKs are not published to npm or PyPI.
- **Connection check and health.** The connection check shows common connection problems with next steps, the health of each device (connection, screen wakefulness and battery) and the Wi-Fi devices Ghosthands remembers. Wi-Fi devices paired in Rescue mode reconnect automatically by default and can be turned off or forgotten. Built, not yet tested on hardware.
- **One-click adb.** If Ghosthands finds no adb, it can download Google's platform-tools into its app data folder after showing Google's terms. Built, not yet tested on hardware.
- **Mode switch.** Pick Agents, Grid, Use, Camera and audio or Games from the top bar. The window remembers the last mode.
- **Games mode.** Map keys, mouse and a gamepad to touches on the phone screen with per-app profiles. Built, not yet tested on hardware.
- **Rooms and the many-phone grid.** Open a virtual display for an agent with main-screen fallback, see open screens in Grid view, run one macro on several selected screens at once, and turn on broadcast input to send your taps, keys and text to every selected screen. Built, not yet tested on hardware.
- **Camera and audio mode.** Preview the phone's camera or use audio-only mode, with device names in the virtual camera and microphone names, sample rate, channel and buffer options, and a driver checklist for the current platform. The camera core includes the Linux virtual camera (v4l2loopback with ffmpeg) and VB-Cable or PipeWire audio. Built, not yet tested on hardware. The Windows virtual camera is built (it compiles and has unit tests) and untested with real apps.
- **Camera control for agents and scripts.** Agents and scripts can check camera status, start a camera or audio-only session and stop it. Each capability asks for permission first and shows a live badge naming the caller. Built, not yet tested on hardware.
- **Rescue and Wi-Fi.** Pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an emulator twin with speech, and copy files off the phone. Named tokens, always-allow permissions, QA tools and the stdio bridge are built, not yet tested on hardware.

## Planned

- First alpha: installers for Windows 10, Windows 11 and Linux (x64). Packaging is configured and package manifests are in the repository; installers come with the first alpha and packages with 1.0.
- Live camera, microphone and device audio streams for agents.
- Macros for game controls and MCP tools for game-playing agents.
- OBS browser source output.
- Send and receive files in Use mode.
- Per-device read-only mode.

## How it works

Ghosthands runs [scrcpy](https://github.com/Genymobile/scrcpy)'s small server
on the phone and talks to it over adb. One process owns every stream, decodes
video with the GPU, and serves agents an [MCP](https://modelcontextprotocol.io)
server on `localhost`. The design is in [docs/architecture.md](docs/architecture.md).

## Install

Ghosthands is Android only, free and open source. Packaging is configured for Windows 10, Windows 11 and Linux
(x64), and the winget, Scoop and AUR manifests are in `packaging/`. Packages are not published before 1.0.
Installers come with the first alpha. Until then, [run from source](#run-from-source).

When the first alpha is published, installers will be on
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases):

- **Windows (x64):** the per-user installer (you can choose the folder) or the portable zip. The winget manifest is
  in `packaging/winget/` and the Scoop manifest is in `packaging/scoop/`; neither package is published yet. Once they
  are published, the commands will be `winget install --id Tctcl.Ghosthands -e` and
  `scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json`.
- **Linux (x64):** the AppImage, deb or rpm. The AUR `ghosthands-bin` manifest is in `packaging/aur/` and is not
  published yet. Install adb from your distribution's packages or use the one-click download in the app on Windows.
  If USB access fails with a permission error, install your distribution's Android udev rules (`android-udev` on
  Arch, `android-sdk-platform-tools-common` on Debian and Ubuntu).
- **macOS** is not supported yet. Ghosthands is an Electron app, so a macOS build is possible, and contributions are
  welcome. There is no iOS app. iPhone is not supported.

When the first alpha is published, Windows installers will not be code signed yet, so SmartScreen may say
**Windows protected your PC** on first run. Click **More info**, then **Run anyway**. Signing with SignPath
Foundation is planned.

Ghosthands targets the same features on Windows 10, Windows 11 and Linux (x64), but not all of them have been
tested yet. In Camera and audio mode, the camera core is built, not yet tested on hardware: live preview, the Linux
virtual camera through v4l2loopback and ffmpeg, and audio through VB-Cable on Windows and PipeWire virtual devices on
Linux. The Windows virtual camera is built (the native helper compiles and has unit tests) and is untested with real
apps: `MFCreateVirtualCamera` on Windows 11, and a DirectShow virtual camera filter on Windows 10 (registered with
admin rights once at install; Media Foundation-only apps such as the Windows Camera app will not see it).

## Requirements

- Windows 10, Windows 11 or Linux (x64).
- An Android phone with USB debugging on, or an Android emulator. Android only; iPhone is not supported.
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
