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

- **Use it.** The live screen in a window, your keyboard, copy and paste, files, extra screens, and a pro camera with RAW photos and 4K video at 60 fps.
- **Phone as a webcam.** Front or back camera in OBS on Windows 11. Free and without a watermark.
- **Agents you can watch.** Claude Code, Codex, OpenCode or any other MCP client. Each one works on phones, a browser of its own or one tab of yours, and programs on Windows, asks before it touches something new, and Ctrl+Alt+P pauses all of them. They read screens as text, do up to 20 phone steps in one call, save what they did as a macro, and keep working in the tray with a small live window.
- **Yours.** Free, MIT licence, no account, no cloud. It shares how you use it only if you say yes. Phones are the tested core; browsers and desktop apps are early and off until you turn them on. Works on Windows 11; the Windows 10 and Linux builds still need testers.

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
| **Tested** | Live screen, touch, scroll and typing | Pixel 7 Pro, Nothing Phone (A059) and Android emulator, 2026-12-21 |
| **Tested** | Clipboard between PC and phone | Pixel 7 Pro and Android emulator, 2026-12-21 |
| **Tested** | Two-pane file browser with drag and drop, and extra (virtual) screens | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Remembered Wi-Fi phones: found again by serial, listed once | Nothing Phone (A059), 2026-12-23 |
| **Tested** | Says when the phone's screen is off, and brings the picture back | Pixel 7 Pro |
| **Tested** | Agent connection over MCP, with a permission prompt | Android emulator, 2026-12-21 |
| **Tested** | Agents: a cursor for each agent and a list of everything it did | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Agents: up to 20 taps, texts and keys on a phone in one call (`phone_act`) | Pixel 7 Pro, 2026-12-30 |
| **Tested** | Agents: take over in the middle of a task, and the agent stops | Windows 11, 2026-12-30 |
| **Tested** | Agents: ask a question and wait, and the picture behind each step | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: pause one agent, limit it to chosen phones or disconnect it | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: read phone notifications and wait for one, and list, read and copy phone files | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: wait until the screen changes or settles | Pixel 7 Pro, 2026-12-23 |
| **Tested** | Agents: read the screen as text, named actions through adapters and helpers, saved knowledge, and chess against the computer in Lichess | Pixel 7 Pro, 2026-12-25 |
| **Tested** | Chat with OpenCode, Claude Code, Gemini or Codex in a sidebar | Pixel 7 Pro, with OpenCode, 2026-12-30 |
| **Tested** | Keeps working in the tray, with a small live window that shows the work and asks you | Windows 11, 2026-12-30 |
| **Tested** | Agents use a browser that Ghosthands starts: open, read, click, type and fill in forms | Windows 11, 2026-12-30 |
| **Tested** | Agents read up to ten pages at once and compare tests and prices, with sources | Windows 11, 2026-12-30 |
| **Tested** | Hand an agent one tab of your own Firefox, Chrome or Edge, with your sign-ins | Firefox on Windows 11, 2026-12-30 |
| **Tested** | Agents use programs on your PC with the mouse and keyboard, on Windows | Windows 11, with a small test program, 2026-12-30 |
| **Tested** | Macros on phones, in browsers and in programs: record, edit and replay | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Save what an agent just did as a macro, and replay it without AI | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Tested** | Run macros on a schedule on phones and in browsers | Windows 11, in a browser, 2026-12-30 |
| **Tested** | Front and back camera live at the same time | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Pro camera: every back lens, manual ISO, shutter, focus and white balance, RAW photos, bursts, brackets and video in 4K at 60 fps | Pixel 7 Pro, 2026-12-30 |
| **Tested** | Phone camera as a webcam in OBS on Windows 11, one camera at a time | Pixel 7 Pro and Nothing Phone (A059) |
| **Tested** | Recording videos: the screen, with cursors, only the cursors, or the whole app | Pixel 7 Pro, 2026-12-25 |
| **Tested** | App log, recovery after a window crash, and a problem report you can read before sharing it | Windows 11, 2026-12-23 |
| **Tested** | Real app names, read from the phone | Pixel 7 Pro, 2026-12-25 |
| **Tested** | Windows installer | Windows 11 |
| **Built, not yet tested on hardware** | The Back, Home and Recents buttons | |
| **Built, not yet tested on hardware** | Canvas of panels, with pop-out windows, saved layouts and a command bar | |
| **Built, not yet tested on hardware** | Wi-Fi pairing by QR code, and one-click switch from USB to Wi-Fi | |
| **Built, not yet tested on hardware** | Unlock button with an encrypted, saved PIN | |
| **Built, not yet tested on hardware** | Several phones side by side, with one macro or your own input on every screen you tick | |
| **Built, not yet tested on hardware** | Change the shortcuts, or add your own for macros, texts and agent requests | |
| **Built, not yet tested on hardware** | Read-only phones: agents and scripts can look, not touch | |
| **Built, not yet tested on hardware** | One shortcut that pauses every agent, and an action log | |
| **Built, not yet tested on hardware** | Agents take camera pictures and record up to 30 seconds of sound (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Script API, typed TypeScript and Python SDKs in the repository (not published), and the SDK test runner with JUnit output | |
| **Built, automated tests only** | Helpers on websites and desktop programs, their scopes, and fast rules with rule replay for games | Unit tests and the helper's own Rust tests |
| **Built, not yet tested on hardware** | Games: key, mouse and gamepad mapping with profiles per app (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Agents play with your game controls, also as macro steps (tested on the Android emulator) | |
| **Built, not yet tested on hardware** | Rescue: seven guided steps, Wi-Fi pairing, fastboot identify, emulator twin, rehearsal with speech, unlock with a saved PIN and file copy | |
| **Built, not yet tested on hardware** | Device doctor: connection check with next steps, per-device health (connection, screen and battery), and remembered Wi-Fi devices with automatic reconnect | |
| **Built, not yet tested on hardware** | One-click adb download (Windows) | |
| **Built, not yet tested on hardware** | Camera and audio mode: live preview, audio-only mode, device names, sample rate, channel and buffer options, driver checklist, Linux virtual camera, and VB-Cable or PipeWire audio | |
| **Built, not yet tested on hardware** | Camera and audio control for agents and scripts: status, start and stop, including audio-only mode | |
| **Built, not yet tested on hardware** | Virtual microphone, phone as speaker, and audio patch panel with levels and mute | |
| **Built, partly tested** | Phone camera as a webcam in other programs and on Windows 10 (works in OBS on Windows 11) | |
| **Built, not yet tested on hardware** | Video for OBS: every phone screen and camera as its own browser source (tested in OBS on Windows 11 with the Android emulator) | |
| **Built, not yet tested on hardware** | Combined camera: several screens and cameras in one picture, for OBS or as the webcam | |
| **Built, not yet tested on hardware** | Writing down speech from the phone's sound or microphone, on the PC | |
| **Built, not yet tested on hardware** | AppImage, deb and rpm for Linux (x64) | |
| **Planned** | winget, Scoop and AUR packages | |

Everything under **Built, not yet tested on hardware** or **Built, automated tests only** exists in the
code but has not been checked by hand on the device named, unless the row says where it was tested.
Installers for Windows and Linux (x64) are on GitHub Releases; package manager packages come with 1.0.

</details>

## Known issues

- Windows shows a SmartScreen warning, because the installers are not signed yet.
- Wireless debugging turns off when the phone restarts. Turn it back on and Ghosthands reconnects.
- Apps that block screenshots, such as banking apps, show as a black screen.
- The virtual camera on Windows has been tried with OBS on Windows 11, not yet with other programs or on Windows 10.
- Browser control and desktop programs are early. The browser extension is not in a browser store yet: Chrome and Edge load it unpacked, and Firefox forgets it when it closes. Desktop programs work on Windows only, and they were tried by hand with a small test program.
- Sound routing and the Linux virtual camera have not been tried on a real phone yet.
- Only two phones have been tested. If yours has a problem,
  [report it](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml).

## What is built

<details>
<summary>The features in detail</summary>

- **Agents.** Press **Agent** to chat with an agent installed on your PC, or connect one from outside over MCP on `127.0.0.1` with a token. Each agent has its own cursor, an activity list shows what it did, Ctrl+Alt+P pauses them all, and you can take over at any time. They work on phones, and on a browser Ghosthands starts, one tab of your own browser, and programs on Windows when those early features are on. **phone_act** sends up to 20 taps, texts, keys and other steps on a phone in one call. Tested: MCP connection and permission prompt on the Android emulator (2026-12-21); cursors on a Pixel 7 Pro and Windows 11, `phone_act` on a Pixel 7 Pro, taking over and the tray with its live window on Windows 11, and the chat sidebar on a Pixel 7 Pro with OpenCode (2026-12-30). Built, not yet tested on hardware: pausing all agents at once.
- **Apps agents know.** Agents read an app's values and use named actions where an adapter or a helper exists, save what they learned for the next one, and write new adapters and helpers themselves. Helpers work for Android apps, websites and desktop programs; each belongs to a scope, runs locked away and waits for your OK unless you allow helpers for YOLO agents. Adapters can use fast rules for games and replay changed rules against kept moments. **Settings**, **Apps and websites** shows all of it, and the sidebar shows what a helper does in the background. Tested on a Pixel 7 Pro (2026-12-25) for phone helpers; website and desktop helpers are built and tested in code. [How it works](https://ghosthands.top/docs/apps/).
- **Few tokens.** An agent starts with a short list of tools for most jobs; `more_tools` lists the rest, so every request pays for less. **Settings**, **Agents and permissions** shows what each agent used.
- **The canvas.** Put screens, extra screens and cameras of several phones side by side. Rooms save the layouts; pop-out windows, saved layouts and a command bar are built, not yet tested on hardware. Live screen, touch, scroll and typing are tested on a Pixel 7 Pro, a Nothing Phone (A059) and the Android emulator (2026-12-21), and clipboard on the Pixel 7 Pro and the Android emulator. When the phone's screen turns off, Ghosthands says so and brings the picture back; tested on a Pixel 7 Pro.
- **Screens and input.** Live tiles, device list and status, with screens starting only when you pick a device or an agent needs one. Live screen, touch, scroll and typing are tested on a Pixel 7 Pro, a Nothing Phone (A059) and the Android emulator (2026-12-21).
- **Macros.** Record, edit and run steps on phones, browsers and programs from the **Macros** side panel, also over several devices in one macro. Passwords become blanks, a recording starts on the page or app it began on, and the last steps on a device can be saved as a draft. Agents and scripts can list, run and save macros, with the same permissions, cursor, pause and action log. Macros are JSON files, can be imported and exported, and can be scheduled daily or every set number of minutes on phones and in browsers while the app is open. Tested on a Pixel 7 Pro and on Windows 11, in a browser and with a small test program (2026-12-30): recording, editing and replaying, saving an agent's last steps, recording with a password, Stop, taking over, and schedules in a browser. Built, not yet tested on hardware: macros on several phones at once. See [how macros work](https://ghosthands.top/docs/macros/).
- **Script API and SDKs.** A local HTTP API next to MCP for scripts, plus typed TypeScript and Python clients in `packages/sdk-ts` and `packages/sdk-python`. The TypeScript package includes `ghosthands-run`, a test runner for saved macros and SDK test files that writes JUnit XML for CI. Built, not yet tested on hardware. The SDKs are not published to npm or PyPI.
- **Device page.** Doctor checks the connection and the phone's settings and offers fixes. Overview shows the connection, screen and battery. Remembered Wi-Fi phones are in the Connect window and reconnect by themselves unless you turn that off; finding a remembered Wi-Fi phone again when its address changes is tested on a Nothing Phone (A059) (2026-12-23). Doctor and overview are built, not yet tested on hardware.
- **One-click adb.** If Ghosthands finds no adb, it can download Google's platform-tools into its app data folder after showing Google's terms. Built, not yet tested on hardware.
- **Shortcuts.** Change or remove them in the settings, or add your own to run a macro, type a text or ask the agent. Built, not yet tested on hardware.
- **Game controls.** Map keys, mouse and a gamepad to touches on the phone screen with per-app profiles, from a phone panel's menu or in the pop-out window. Agents can use the same controls by name, several at once, and save them as macro steps. Tested on the Android emulator (2026-12-24), not yet on a real phone.
- **Many phones.** Tick several screens to run one macro on all of them, or to send your taps, keys and text to each. Agents can get a virtual display of their own, with the main screen as fallback. Built, not yet tested on hardware.
- **Camera and audio mode.** Preview the phone's camera or use audio-only mode, with device names in the virtual camera and microphone names, sample rate, channel and buffer options, and a driver checklist for the current platform. The pro camera offers every back lens, manual ISO, shutter, focus and white balance, RAW photos, bursts, exposure brackets and video up to 4K at 60 fps; tested on a Pixel 7 Pro (2026-12-30). What the phone offers decides what you can pick. The Linux virtual camera (v4l2loopback with ffmpeg), the virtual microphone, phone as speaker and audio patch panel (VB-Cable or PipeWire) are built, not yet tested on hardware. The Windows virtual camera works in OBS on Windows 11.
- **Camera control for agents and scripts.** Agents and scripts can check camera status, list lenses, change camera settings, take pictures and RAW photos, record video, start a camera or audio-only session and stop it. They can record up to 30 seconds of the microphone or the phone's sound, and write down speech. Each capability asks for permission first, and the top bar names the caller and what it uses. Tested on the Android emulator (2026-12-24): camera pictures and sound clips. Built, not yet tested on hardware: the pro camera tools and speech transcription.
- **Video for OBS and the combined camera.** A panel's Share menu copies an address for its screen or camera, which OBS adds as a browser source. Several phones work at once, without a driver. The combined camera puts several of them in one picture, side by side, as a grid or with one in the corner, for OBS or as the webcam in other programs. Video only. Tested in OBS on Windows 11 with the Android emulator (2026-12-24); the combined camera as a webcam has not been tried yet.
- **Read-only phones.** Mark a phone read-only in the control menu, and agents and scripts can look at its screen but not touch it, use its camera or microphone, or change its clipboard and files.
- **Rescue and Wi-Fi.** Pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an emulator twin with speech, unlock with a saved PIN, and copy files off the phone. Named tokens, always-allow permissions, QA tools and the stdio bridge are built, not yet tested on hardware.
- **Browsers (early, off by default).** Turn it on under **Settings**, **Agents and permissions** (or in **Connect**, **Browser**) and restart Ghosthands, or set `GHOSTHANDS_BROWSER=1`. Agents can use a browser Ghosthands starts (empty or a saved session that keeps sign-ins), with up to 8 tabs, downloads saved under Downloads/Ghosthands, and uploads after you agree. They can also use a tab in your own Chrome, Edge or Firefox through the browser extension in `extension/`, which ships with the app and isn't in a store yet: Chrome and Edge load it unpacked, and Firefox forgets it when it closes. In managed browsers and Chrome or Edge they can read the console and requests; they can read up to 10 pages in one call with `browser_read`, and use website helpers. `browser_read` can also return search results, offers and used goods as a list with name, address and short details, and read the page behind a cookie dialog without answering it. A `compare_products` prompt gives agents a short guide to compare tests and prices with sources and dates. Tested by hand on Windows 11 (2026-12-30): a browser Ghosthands starts, filling in a form and comparing shops; an own tab in Firefox. Automated tests cover real Chrome and Edge, and the real extension in headless Chrome and Firefox. [How it works](docs/design/browser-driver.md).
- **Desktop apps (early, off by default, Windows only).** Turn it on under **Settings**, **Agents and permissions** (or in **Connect**, **This computer**) and restart Ghosthands, or set `GHOSTHANDS_DESKTOP=1`. Agents can list open apps, read the front window of an app you allow, and click, type, scroll and press keys there with the real mouse and keyboard, or use a program's helper. Terminals, password managers, browsers, administrator apps and Ghosthands itself are closed. The helper's source is in `native/desktop-helper/` with its own Rust tests; the app's unit tests use a fake helper. Tested by hand on Windows 11 with a small test program (2026-12-30). [How it works](docs/design/desktop-driver.md).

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

Both are early. The browser driver and the desktop driver were tried by hand on Windows 11 (2026-12-30): the browser with a browser Ghosthands starts and with an own tab in Firefox, the desktop driver with a small test program. Automated tests also cover real Chrome and Edge, and the real extension in headless Chrome and Firefox.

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
which is Windows only and early, and not all of them have been tested yet. In Camera and audio mode, front and
back cameras, both at once, are tested on a Pixel 7 Pro and a Nothing Phone (A059), and the pro camera is tested
on a Pixel 7 Pro. The Windows virtual camera works in OBS on Windows 11; Windows 10 and other programs have not
been tried yet. It uses a DirectShow camera filter, needs no administrator rights, and programs that only use
Media Foundation, such as the Windows Camera app, do not see it. The Linux virtual camera through v4l2loopback
and ffmpeg, the virtual microphone, phone as speaker and audio through VB-Cable on Windows and PipeWire virtual
devices on Linux are built, not yet tested on hardware.

## Requirements

- Windows 10, Windows 11 or Linux (x64). Desktop app control is Windows only and early.
- An Android phone with USB debugging on, or an Android emulator, for phones. iPhone and iPad aren't supported. Browsers and desktop apps work without a phone. A browser Ghosthands starts needs Chrome, Edge or Chromium on the PC; your own tab needs Chrome, Edge or Firefox with the extension. Desktop programs are Windows only.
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
The first time an agent looks at or controls a device, a website or a program, Ghosthands asks you.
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
