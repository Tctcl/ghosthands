<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/ghosthands-mark-on-dark.svg">
    <img src="docs/brand/ghosthands-mark-on-light.svg" alt="" width="72">
  </picture>
</p>

<h1 align="center">Ghosthands</h1>

<p align="center"><strong>Hands for AI agents on your phone, browser and PC.</strong></p>
<p align="center">Use your Android phone from your PC, take its camera into OBS, and let AI agents work on phones, browsers and desktop apps while you watch.</p>

<p align="center">
  <a href="https://ghosthands.top/download/">Download</a> ·
  <a href="https://ghosthands.top">Website</a> ·
  <a href="https://ghosthands.top/docs/">Docs</a> ·
  <a href="https://ghosthands.top/compare/">Compared with scrcpy and others</a> ·
  <a href="https://ghosthands.top/testers/">Become a tester</a>
</p>

<p align="center">
  <a href="https://github.com/Tctcl/ghosthands/actions/workflows/gates.yml"><img src="https://github.com/Tctcl/ghosthands/actions/workflows/gates.yml/badge.svg" alt="gates"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7cf2c4?labelColor=0f1115" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/status-alpha-ffc65c?labelColor=0f1115" alt="status: alpha">
</p>

<p align="center">
  <img src="docs/media/webcam.gif" alt="Animation: the Ghosthands ghost is the phone camera picture in a voice chat, a streaming program, a meeting and a browser call" width="720">
  <br><sub>Animated demo of the phone camera on the PC. It works in OBS on Windows 11; other programs haven't been tried yet.</sub>
</p>

- **Use it.** The live screen in a window, your keyboard, copy and paste, files, extra screens.
- **Phone as a webcam.** Front or back camera in OBS on Windows 11. Free and without a watermark.
- **Agents you can watch.** Claude Code, Codex, OpenCode or any other MCP client. Each one asks before it touches a phone, website or app, and Ctrl+Alt+P pauses all of them. They read screens as text and can use helpers and fast rules, so they need fewer screenshots.
- **Yours.** Free, MIT licence, no account, no cloud. It shares how you use it only if you say yes. Phones are the tested core; browsers and desktop apps are early. Works on Windows 11; the Windows 10 and Linux builds still need testers.

> **Alpha, early.** Things break, and the API and app change without notice.
> Browser control and desktop apps are early and off by default. See the
> [status](#status) and the [known issues](#known-issues).

## Testers wanted

Ghosthands has run on **two phones**. Yours would be the third, and you don't need to write code.
We know least about other phone makers, Windows 10, Linux, and the webcam outside OBS.

[Get the alpha](https://ghosthands.top/download/), try one thing, and
[report your phone](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml), whether it worked or
not. [What to try](https://ghosthands.top/testers/).

## Status

Tested on a Pixel 7 Pro and a Nothing Phone (A059). See the [device support matrix](docs/device-support.md).

<details>
<summary>Every feature, and whether it was tested</summary>

| Status | Features | Device and date |
| ------ | -------- | --------------- |
| **Tested** | Live screen, touch, scroll, typing and clipboard | Pixel 7 Pro and Android emulator, 2026-12-21 |
| **Tested** | File browser with copying both ways, and extra (virtual) screens | Pixel 7 Pro and Nothing Phone A059 |
| **Tested** | Agents: screenshots, waiting for the screen to change or settle, asking the user, and showing what an agent saw | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Remembered Wi-Fi phones: found again by serial, listed once | Nothing Phone A059, 2026-12-23 |
| **Tested** | Agents: reading and waiting for notifications, reading and copying files, pausing one agent, limiting it to chosen phones and disconnecting it | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: reading the screen as text, named actions through adapters and helpers, saved knowledge, and chess against the computer in Lichess | Pixel 7 Pro, 2026-12-25 |
| **Tested** | Recording videos: the screen, with cursors, only the cursors, or the whole app | Pixel 7 Pro, 2026-12-25 |
| **Tested** | App log, recovery after a window crash, and a problem report you can read before sharing it | Windows 11, 2026-12-23 |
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
| **Built, partly tested** | Windows virtual camera (works in OBS on Windows 11; Windows 10 and other programs not tried yet) | |
| **Built, not yet tested on hardware** | Games: key, mouse and gamepad mapping with profiles per app (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Rescue: Wi-Fi pairing, fastboot identify, emulator twin, rehearsal with speech, unlock with a saved PIN and file copy | |
| **Built, partly tested** | Alpha installers: the Windows installer works on Windows 11. Windows 10 and the Linux AppImage, deb and rpm have not been tried yet. Packages for winget, Scoop and AUR come with 1.0. | |
| **Built, not yet tested on hardware** | Video for OBS: every phone screen and camera as its own browser source (tested in OBS on Windows 11 with the Android emulator) | |
| **Built, not yet tested on hardware** | Combined camera: several screens and cameras in one picture, for OBS or as the webcam | |
| **Built, not yet tested on hardware** | Agents play with your game controls, also as macro steps (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Camera pictures and sound clips for agents (tested on the Android emulator) | |
| **Tested** | Real app names, read from the phone | Pixel 7 Pro, 2026-12-25 |
| **Built, not yet tested on hardware** | Writing down speech from the phone's sound or microphone, on the PC | |
| **Built, not yet tested on hardware** | Read-only phones: agents can look, not touch | |
| **Built, automated tests only** | Browsers: managed Chrome, Edge or Chromium with tabs, saved sessions, downloads and uploads; own Chrome, Edge or Firefox tab through the extension; page reading and website helpers | Real Chrome and Edge on Windows 11, and the real extension in headless Chrome and Firefox; not tried by hand in full |
| **Built, automated tests only** | Desktop apps on Windows: list, read, click, type, scroll and press keys, with panels, pictures and program helpers | Unit tests with a fake helper and the native helper's Rust tests; not tried by hand |
| **Built, automated tests only** | Helpers on websites and desktop programs, their scopes, and fast rules with rule replay for games | Unit tests; not tried by hand |

Everything under **Built, not yet tested on hardware**, **Built, not yet tested by hand**
or **Built, automated tests only** exists in the code but has not been checked by hand in full. Installers for
Windows and Linux (x64) are on GitHub Releases; package manager packages come with 1.0.

</details>

## Known issues

- Windows shows a SmartScreen warning, because the installers are not signed yet.
- Wireless debugging turns off when the phone restarts. Turn it back on and Ghosthands reconnects.
- Apps that block screenshots, such as banking apps, show as a black screen.
- The virtual camera on Windows has been tried with OBS on Windows 11, not yet with other programs or on Windows 10.
- Only two phones have been tested. If yours has a problem,
  [report it](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml).

## What is built

<details>
<summary>The features in detail</summary>

- **Agents.** Press **Agent** to chat with an agent installed on your PC, or connect one from outside over MCP on `127.0.0.1` with a token. Each agent has its own cursor, an activity list shows what it did, and Ctrl+Alt+P pauses them all. They work on phones, and on browsers and desktop apps when those early features are on. Tested: the MCP connection, permission prompt and pending flow on the Android emulator (2026-12-21). Built, not yet tested on hardware: the chat sidebar and cursors.
- **Apps agents know.** Agents read an app's values and use named actions where an adapter or a helper exists, save what they learned for the next one, and write new adapters and helpers themselves. Helpers work for Android apps, websites and desktop programs; each belongs to a scope, runs locked away and waits for your OK unless you allow helpers for YOLO agents. Adapters can use fast rules for games and replay changed rules against kept moments. **Settings**, **Apps** shows all of it, and the sidebar shows what a helper does in the background. Tested on a Pixel 7 Pro (2026-12-25) for phone helpers; website and desktop helpers are built and tested in code. [How it works](https://ghosthands.top/docs/apps/).
- **Few tokens.** An agent starts with a short list of tools for most jobs; `more_tools` lists the rest, so every request pays for less. The Agents page shows what each agent used.
- **The canvas.** Put screens, extra screens and cameras of several phones side by side. Rooms save the layouts. Live screen, touch, scroll, typing and clipboard are tested on a Pixel 7 Pro and the Android emulator (2026-12-21). When the phone's screen turns off, Ghosthands says so and brings the picture back; tested on a Pixel 7 Pro.
- **Screens and input.** Live tiles, device list and status, with screens starting only when you pick a device or an agent needs one. Live screen, touch, scroll and typing are tested on a Pixel 7 Pro and the Android emulator (2026-12-21).
- **Macros.** Record, edit and run steps on phones, browsers and programs from the **Macros** side panel, also over several devices in one macro. Passwords become blanks, a recording starts on the page or app it began on, and the last steps on a device can be saved as a draft. Agents and scripts can list, run and save macros, with the same permissions, cursor, pause and action log. Macros are JSON files, can be imported and exported, and can be scheduled daily or every set number of minutes on phones and in browsers while the app is open. Built; see the [status table](#status) and [how macros work](https://ghosthands.top/docs/macros/).
- **Script API and SDKs.** A local HTTP API next to MCP for scripts, plus typed TypeScript and Python clients in `packages/sdk-ts` and `packages/sdk-python`. The TypeScript package includes `ghosthands-run`, a test runner for saved macros and SDK test files that writes JUnit XML for CI. Built, not yet tested on hardware. The SDKs are not published to npm or PyPI.
- **Device page.** Doctor checks the connection and the phone's settings and offers fixes. Overview shows the connection, screen and battery. Remembered Wi-Fi phones are in the Connect window and reconnect by themselves unless you turn that off. Built, not yet tested on hardware.
- **One-click adb.** If Ghosthands finds no adb, it can download Google's platform-tools into its app data folder after showing Google's terms. Built, not yet tested on hardware.
- **Shortcuts.** Change or remove them in the settings, or add your own to run a macro, type a text or ask the agent. Built, not yet tested on hardware.
- **Game controls.** Map keys, mouse and a gamepad to touches on the phone screen with per-app profiles, from a phone panel's menu or in the pop-out window. Agents can use the same controls by name, several at once, and save them as macro steps. Tested on the Android emulator (2026-12-24), not yet on a real phone.
- **Many phones.** Tick several screens to run one macro on all of them, or to send your taps, keys and text to each. Agents can get a virtual display of their own, with the main screen as fallback. Built, not yet tested on hardware.
- **Camera and audio mode.** Preview the phone's camera or use audio-only mode, with device names in the virtual camera and microphone names, sample rate, channel and buffer options, and a driver checklist for the current platform. The camera core includes the Linux virtual camera (v4l2loopback with ffmpeg) and VB-Cable or PipeWire audio. Built, not yet tested on hardware. The Windows virtual camera works in OBS on Windows 11.
- **Camera control for agents and scripts.** Agents and scripts can check camera status, start a camera or audio-only session and stop it. They can take a picture from a running camera and record up to 30 seconds of the microphone or the phone's sound. Each capability asks for permission first, and the top bar names the caller and what it uses. Tested on the Android emulator (2026-12-24), not yet on a real phone.
- **Video for OBS and the combined camera.** A panel's Share menu copies an address for its screen or camera, which OBS adds as a browser source. Several phones work at once, without a driver. The combined camera puts several of them in one picture, side by side, as a grid or with one in the corner, for OBS or as the webcam in other programs. Video only. Tested in OBS on Windows 11 with the Android emulator (2026-12-24); the combined camera as a webcam has not been tried yet.
- **Read-only phones.** Mark a phone read-only in the control menu, and agents and scripts can look at its screen but not touch it, use its camera or microphone, or change its clipboard and files.
- **Rescue and Wi-Fi.** Pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an emulator twin with speech, unlock with a saved PIN, and copy files off the phone. Named tokens, always-allow permissions, QA tools and the stdio bridge are built, not yet tested on hardware.
- **Browsers (early, off by default).** Turn it on under **Settings**, **Agents and permissions** (or in **Connect**, **Browser**) and restart Ghosthands, or set `GHOSTHANDS_BROWSER=1`. Agents can use a browser Ghosthands starts (empty or a saved session that keeps sign-ins), with up to 8 tabs, downloads saved under Downloads/Ghosthands, and uploads after you agree. They can also use a tab in your own Chrome, Edge or Firefox through the browser extension in `extension/`, which ships with the app and isn't in a store yet: Chrome and Edge load it unpacked, and Firefox forgets it when it closes. In managed browsers and Chrome or Edge they can read the console and requests; they can read up to 10 pages in one call with `browser_read`, and use website helpers. `browser_read` can also return search results, offers and used goods as a list with name, address and short details, and read the page behind a cookie dialog without answering it. A `compare_products` prompt gives agents a short guide to compare tests and prices with sources and dates. Tested automatically on Windows 11 with real Chrome and Edge, and with the real extension in Chrome and Firefox; the newer parts have not been tried by hand. [How it works](docs/design/browser-driver.md).
- **Desktop apps (early, off by default, Windows only).** Turn it on under **Settings**, **Agents and permissions** (or in **Connect**, **This computer**) and restart Ghosthands, or set `GHOSTHANDS_DESKTOP=1`. Agents can list open apps, read the front window of an app you allow, and click, type, scroll and press keys there with the real mouse and keyboard, or use a program's helper. Terminals, password managers, browsers, administrator apps and Ghosthands itself are closed. The helper's source is in `native/desktop-helper/` with its own Rust tests; the app's unit tests use a fake helper, and it has not been tried by hand with the app. [How it works](docs/design/desktop-driver.md).

</details>

## Browser and desktop control (early)

Both are off by default. Turn them on in **Connect**, in the **Browser** and **This computer** tabs, or in **Settings**, **Agents and permissions** under **Browser and desktop control (early)**, then click **Restart Ghosthands**. The choices count after a restart. The desktop is Windows only.

After the switches, you can also use an environment variable before the app starts. `GHOSTHANDS_BROWSER=1` or `GHOSTHANDS_DESKTOP=1` turns one on, and `=0` keeps it off whatever the settings file says. When a variable decides, the switch in Settings is fixed and says why.

```sh
GHOSTHANDS_BROWSER=1 pnpm dev                 # Git Bash, macOS, Linux
$env:GHOSTHANDS_BROWSER=1; pnpm dev           # PowerShell

GHOSTHANDS_DESKTOP=1 pnpm dev                 # Windows only, Git Bash
$env:GHOSTHANDS_DESKTOP=1; pnpm dev           # Windows only, PowerShell
```

- **Browser.** Tools: `browser_open`, `browser_look`, `browser_log`, `browser_read`, `browser_act` and `browser_close`, plus `browser_state` and `browser_do` for a website's helper. `browser_read` reads up to 10 pages in one call: text, product data, links or matching parts. Agents can use an empty browser, a saved session that keeps sign-ins, or a tab in your own Chrome, Edge or Firefox through the extension in `extension/`, paired under Settings, Agents and permissions or in the Connect dialog. In Firefox a page can tell that clicks come from a program, so some websites ignore them; console, requests, dialogs, tabs and uploads don't work there. [How it works](docs/design/browser-driver.md).
- **Desktop (Windows only).** Tools: `desktop_apps`, `desktop_look` and `desktop_act`, plus `desktop_state` and `desktop_do` for a program's helper. Agents use the real mouse and keyboard in an app you allow, and let go as soon as you move the mouse or type. A permission for an app covers everything that app can do. The helper's source is in `native/desktop-helper/`. [How it works](docs/design/desktop-driver.md).

Both are early: the browser driver is tested with real Chrome and Edge, and the extension in real Chrome and Firefox, in automated tests. The desktop driver has unit tests with a fake helper and the helper's own Rust tests. Neither has been tried by hand in full.

## Planned

- Packages for winget, Scoop and AUR with 1.0. The manifests are in the repository.
- Sound for OBS sources. They carry video only for now.

## How it works

Ghosthands runs [scrcpy](https://github.com/Genymobile/scrcpy)'s small server
on the phone and talks to it over adb. One process owns every stream, decodes
video with the GPU, and serves agents an [MCP](https://modelcontextprotocol.io)
server on `localhost`. Phones, browsers and desktop apps share one driver
contract; the design is in [docs/architecture.md](docs/architecture.md).

## Install

Ghosthands is free and open source. It is an alpha: things break and change
without notice. Phones are the tested core; browser control and desktop apps are early and off
by default. Download it from [GitHub Releases](https://github.com/Tctcl/ghosthands/releases), or
[run it from source](#run-from-source). Packages for winget, Scoop and AUR are not published before 1.0.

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

Ghosthands checks for new versions by itself. Only 0.1.0-alpha.1 does not find newer alphas until you choose
**Preview** in Settings under Updates.

The Windows installers are not code signed yet, so SmartScreen may say
**Windows protected your PC** on first run. Click **More info**, then **Run anyway**. Signing with SignPath
Foundation is planned.

Ghosthands targets the same features on Windows 10, Windows 11 and Linux (x64), except desktop app control,
which is Windows only and early, and not all of them have been tested yet. In Camera and audio mode, the camera
core is built, not yet tested on hardware: live preview, the Linux virtual camera through v4l2loopback and ffmpeg,
and audio through VB-Cable on Windows and PipeWire virtual devices on Linux. The Windows virtual camera works in
OBS on Windows 11. Windows 10 and other programs have not been tried yet. It uses a DirectShow camera filter,
needs no administrator rights, and programs that only use Media Foundation, such as the Windows Camera app, do
not see it.

## Requirements

- Windows 10, Windows 11 or Linux (x64). Desktop app control is Windows only and early.
- An Android phone with USB debugging on, or an Android emulator, for phones. iPhone and iPad aren't supported. Browsers and desktop apps work without a phone.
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

## Support

Ghosthands is free. If it helps you, you can [buy me a coffee on Ko-fi](https://ko-fi.com/tctcl).

## Credits

Ghosthands builds on [scrcpy](https://github.com/Genymobile/scrcpy) by
Genymobile and Romain Vimont (Apache-2.0). Third-party notices are in
[NOTICE](NOTICE).

## Licence

[MIT](LICENSE) © 2026 Luke Hohlin (tctcl)
