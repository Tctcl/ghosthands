---
title: Compared with other tools
description: An honest comparison of Ghosthands with scrcpy, Escrcpy, QtScrcpy, Pinky, Vysor, Microsoft Phone Link, DroidCam, KDE Connect, Appium and mobile-mcp, based on their official documentation.
sidebar:
  order: 13
  label: Compared with other tools
---

Ghosthands is not a replacement for the scrcpy desktop app, and it is not a fork of it. Ghosthands bundles
[scrcpy's device server](https://github.com/Genymobile/scrcpy) (version 5.1) and runs it on the phone. That server is
the part that captures the screen and injects touch and key events. Ghosthands adds the desktop app, the agent and
script layer and the safety rules around them.

scrcpy is by Genymobile and Romain Vimont, licensed under Apache-2.0. Ghosthands credits it in its NOTICE file and
includes its licence with releases. The pinned server is checked against a SHA-256 hash before use.

## What scrcpy does better

- **It is lighter.** scrcpy is a small native program. Ghosthands is an Electron app, so the download is larger and
  it uses more memory. If you only need a mirror and do not need a graphical agent hub, scrcpy is the smaller tool.
- **It has more video options.** scrcpy exposes many flags for video size, bit rate, codec, cropping, recording and
  more. Ghosthands shows the screen in its own window with a simpler set of controls. It records screen videos in the
  app and films through the phone camera, but scrcpy still has more video settings.
- **It is a mature command-line and desktop tool.** That is useful if you prefer flags, scripts around scrcpy or a
  minimal window.

## What Ghosthands adds

| Feature | Status | What it means |
| ------- | ------ | ------------- |
| Using a phone from the PC | Tested in part | Live screen, touch, scroll and typing are tested on a Pixel 7 Pro, a Nothing Phone (A059) and the Android emulator, and the clipboard on the Pixel and the emulator (2026-12-21). The Back, Home and Recents buttons are built, not yet tested on hardware. |
| Agents over MCP | Tested in part | MCP on `127.0.0.1`, with agent names, colours, cursors, permission prompts, pause and the action log. Tested on the Android emulator (2026-12-21): connection and permission prompt. Tested on a Pixel 7 Pro: cursors, `phone_act`, questions, the chat sidebar and per-agent controls. Tested on Windows 11: taking over and the tray with its live window. A browser Ghosthands starts and programs on Windows are tested too. Pausing all agents at once, the action log and many agent tools are built, not yet tested on hardware. |
| No shell tool | Built, not yet tested on hardware | Agents get fixed tools, not raw shell access. |
| Macros | Tested in part | Tested on a Pixel 7 Pro and on Windows 11 (2026-12-30), in a browser and in a small test program: record, edit and run steps on phones, browsers and programs from the **Macros** side panel, saving an agent's last steps, password blanks, Stop and taking over. Schedules tested in a browser. Macros on several phones at once are built, not yet tested on hardware. |
| Script API | Built, not yet tested on hardware | Local HTTP API on `127.0.0.1` for cron jobs, scripts and CI. |
| TypeScript and Python SDKs | Built, not yet tested on hardware, not published | Typed clients for the script API. Both include macro methods. The TypeScript package includes `ghosthands-run` to run saved macros and SDK test files and write JUnit XML. Install from the repository until they reach npm and PyPI. |
| Games | Built, not yet tested on hardware | Key, mouse and gamepad mapping for phone games, with a profile per app. Agents can use the same controls. Tested on the Android emulator (2026-12-24). |
| Camera, mic and speaker mode | Tested in part | Front and back cameras live at once and the phone camera as a webcam in OBS on Windows 11 are tested on a Pixel 7 Pro and a Nothing Phone (A059). The pro camera (every back lens, manual ISO, shutter, focus and white balance, RAW photos, bursts, brackets and video in 4K at 60 fps) is tested on a Pixel 7 Pro. Live preview, audio-only mode, device names, sample rate, channel and buffer options, the driver checklist, the Linux virtual camera (v4l2loopback with ffmpeg), the virtual microphone, phone as speaker, audio patch panel and audio through VB-Cable on Windows and PipeWire on Linux are built, not yet tested on hardware. The Windows virtual camera works in OBS on Windows 11; Windows 10 and other programs have not been tried yet. |
| Camera and audio control for agents and scripts | Built, not yet tested on hardware | `camera_status`, `start_camera`, `stop_camera`, `camera_picture`, `camera_lenses`, `set_camera`, `take_photo`, `record_camera`, `listen` and `transcribe` MCP tools and script API endpoints, including audio-only mode, with permission prompts. Camera pictures and 30 seconds of sound were tested on the Android emulator (2026-12-24). |
| Many phones | Built, not yet tested on hardware | Several phones side by side on one canvas, one macro or your own input on every screen you tick, and rooms, where an agent gets a virtual display instead of the main screen. |
| Connection check, device health and remembered Wi-Fi | Tested in part | Remembered Wi-Fi phones are found again when their address changes, tested on a Nothing Phone (A059). Connection diagnostics with next steps, connection, screen and battery health per device and automatic reconnect are built, not yet tested on hardware. |
| Rescue and Wi-Fi | Built, not yet tested on hardware | Pair and connect over Wi-Fi, identify a phone in fastboot, rehearse the dead-screen route on an emulator twin, unlock with a saved PIN, and copy files off. |
| Named tokens, always-allow permissions, QA tools and agent clipboard | Built, not yet tested on hardware | Named tokens with their own colour and verified status, remembered per-device grants that can be revoked, element search and wait tools, install and clear tools, bounded logcat, and phone clipboard access behind its own permission. |
| Camera pictures and sound for agents | Built, not yet tested on hardware | One picture from a running camera, or up to 30 seconds of sound, after you allow it. Tested on the Android emulator (2026-12-24). |
| OBS output | Built, not yet tested on hardware | A browser source for each phone screen and camera, and a combined camera, with no driver needed. Video only. Tested in OBS on Windows 11 with the Android emulator (2026-12-24). |
| Stdio bridge | Built, not yet tested on hardware | Lets MCP clients that only start local commands connect to the running app. |

The short version: scrcpy is lighter and has more video options. Ghosthands adds agents on phones, browsers and
Windows programs, permissions, macros, scripts, the script API, a canvas for several phones, camera and sound, game
controls and rescue. iPhone is not supported: Ghosthands works with Android phones and Android emulators only.

## Full comparison

The table was compiled on 2026-12-21 from each tool's official documentation. Escrcpy, QtScrcpy and
Pinky were added on 2026-12-23. Ghosthands' own answers were updated on 2026-12-30. Sources are listed below.

- **Yes:** available in the free or standard version.
- **Partial:** limited, platform-specific, built but untested on real hardware, or not yet published.
- **Paid:** available only in a paid tier.
- **No:** not offered, or not found in the official sources reviewed.

For Ghosthands, **Partial** counts built-but-untested features as partial, as well as features that are only partly
available or not yet published.

| Feature | Ghosthands | scrcpy | Escrcpy | QtScrcpy | Pinky | Vysor | Microsoft Phone Link | DroidCam | KDE Connect | Appium | mobile-mcp |
| ------- | ---------- | ------ | --- | --- | --- | ----- | -------------------- | -------- | ----------- | ------- | ---------- |
| Price and licence | Yes. Free, MIT licence. Alpha installers are on GitHub Releases; packages come with 1.0. | Yes. Free, Apache-2.0. | Partial. Free, Apache-2.0; some advanced features are in the paid EscrcpyX extension. | Yes. Free, Apache-2.0. | Yes. Free, Apache-2.0. Pre-alpha. | Partial. Free tier; Pro is paid (monthly, annual or lifetime). Proprietary. | Yes. Free with Windows 10 or 11. Proprietary. | Partial. Free standard definition; HD and Pro are paid. Proprietary. | Yes. Free and open source, GPL-2.0-or-later. | Yes. Free, Apache-2.0. | Yes. Free, Apache-2.0. Optional paid cloud service. |
| Open source | Yes. MIT. | Yes. Apache-2.0. | Partial. Apache-2.0; the EscrcpyX extension is private. | Yes. Apache-2.0. | Yes. Apache-2.0. | No. Proprietary. | No. Proprietary. | No. Proprietary. | Yes. GPL-2.0-or-later. | Yes. Apache-2.0. | Yes. Apache-2.0. |
| Windows, Linux and macOS | Partial. Windows 10, 11 and Linux (x64). macOS not built yet. | Yes. Linux, Windows and macOS. | Yes. Windows, macOS and Linux. | Yes. Windows, macOS and Linux. | Yes. Windows, macOS and Linux. | Yes. Windows, macOS, Linux and web. | Partial. Windows 10 and 11 only. | Partial. Windows 10, 11 and Linux client. No macOS client. | Yes. Desktop apps for Windows, macOS and Linux, and phone apps for Android and iOS. | Yes. Cross-platform server. iOS driver needs macOS and Xcode. | Partial. Android on Windows, Linux and macOS. iOS needs macOS and Xcode. |
| Screen mirroring and control | Yes. Live screen, mouse and keyboard. Tested on a Pixel 7 Pro, a Nothing Phone (A059) and the Android emulator, 2026-12-21. | Yes. Mirrors and controls Android over USB or TCP/IP. | Yes. Mirrors and controls Android, built on scrcpy. | Yes. Mirrors and controls Android, built on scrcpy. | Yes. Android 10 to 17 and iPhones on iOS 16 or later. | Yes. Mirrors and controls Android and iOS. | Partial. Phone screen on supported Android 10+ devices with Link to Windows. | No. Camera feed only; no screen mirroring. | No. Not offered; no screen mirroring documented. | No. Automation framework; no live mirror window. | Partial. Screenshots, accessibility tree and input tools. Live pane through a Claude Code plugin, not a desktop mirror. |
| Keyboard and clipboard | Yes. Keyboard and mouse; explicit Ctrl+C, Ctrl+V and Ctrl+X clipboard. Tested on a Pixel 7 Pro and the Android emulator, 2026-12-21. | Yes. Keyboard and mouse; copy and paste both ways. | Yes. Keyboard and mouse; its docs describe scrcpy's copy and paste. | Yes. Keyboard and mouse; copy and paste both ways. | Partial. Keyboard and mouse; no copying from the phone to the PC found. | Yes. Keyboard and mouse; copy and paste both ways. | Partial. Mouse and keyboard control; cross-device copy and paste on select devices only. | No. Not offered. | Partial. Clipboard sharing plugin; on Android 10+ automatic reading is restricted, so sending is manual or needs root. Virtual input controls the PC from the phone, not the reverse. | Partial. Text input and clipboard commands through WebDriver; no interactive mirror keyboard. | Yes. Types text, presses buttons and reads or replaces the device clipboard. |
| Audio forwarding | Partial. Built, not yet tested on hardware. Phone mic and device audio routing through VB-Cable on Windows or PipeWire on Linux. | Yes. Android 11+ by default. Microphone source available. | Yes. Android 11+, through scrcpy. | Partial. Through sndcpy, Android 10+. | No. Not documented. | Paid. Audio mirroring in Vysor Pro. Android 10+ or iOS. | Partial. Audio player for linked device media; no general screen audio stream documented. | Partial. Phone microphone audio capture; not device audio playback. | No. Media controls and volume, not audio forwarding. | No. Not offered. | No. Not offered. |
| Phone camera as webcam | Partial. The Windows virtual camera works in OBS on Windows 11, one camera at a time, tested with a Pixel 7 Pro and a Nothing Phone (A059); Windows 10 and other programs have not been tried yet. The pro camera is tested on a Pixel 7 Pro. Linux virtual camera built, not yet tested on hardware. | Partial. Camera mirroring on Android 12+. Webcam through V4L2 on Linux only. | Partial. Shows the phone camera in a window; no virtual webcam of its own documented. | No. Not documented. | No. Not documented. | No. Not offered. | Yes. Windows 11 connected camera. Android 10+ and Link to Windows 1.24022+. | Yes. Main feature. Standard definition free; HD paid. | No. Not offered. | No. Not offered. | No. Not offered. |
| Phone mic as PC mic | Partial. Built, not yet tested on hardware. Needs VB-Cable on Windows or PipeWire on Linux, installed by you. | Partial. Captures the phone mic with `--audio-source=mic`; no virtual mic device built in. | No. The mic can be picked as audio source; no virtual mic device documented. | No. Not documented. | No. Not documented. | No. Not documented. | No. Not offered. | Yes. Audio capture from the phone microphone. | No. Not offered. | No. Not offered. | No. Not offered. |
| Game key mapping and gamepad | Partial. Keys, mouse and gamepad with a profile per app. Works on the Android emulator, not yet tested on a real phone. | Partial. Gamepad simulation and keyboard or mouse input; no game key-mapping profiles. | Yes. Key mapping for touch, joystick and swipes, and a gamepad setting. | Yes. Key mapping through script files. | No. Not documented. | No. Not documented. | No. Mouse and keyboard only; some games may not respond. | No. Not offered. | No. Not offered. | No. Not offered. | No. Not offered. |
| Macros | Partial. Tested on a Pixel 7 Pro and on Windows 11 (2026-12-30), in a browser and in a small test program; schedules tested in a browser. Record, edit and run steps on phones, browsers and programs from the **Macros** side panel, over MCP or through the script API. | No. Not offered. | Yes. Visual step-by-step automation with image recognition, and scheduled tasks. | No. Not documented. | Partial. Scheduled tasks carried out by an AI model; no macro recorder documented. | No. Not documented. | No. Not offered. | No. Not offered. | No. Run Commands runs predefined commands on the PC only. | No. No macro recorder; tests are code. | Partial. Batch tool sequences in one call; no saved macro library. |
| Scripting API and SDKs | Partial. Local HTTP script API built, not yet tested on hardware. TypeScript and Python SDKs are in the repository, not published to npm or PyPI. | No. Command-line flags only; no API or SDK. | No. Runs scripts on devices; control from the command line is marked as in progress. | No. Not documented. | Partial. Scripts can connect over MCP; no SDK documented. | No. MCP and embedded viewer only; no scripting API or SDK documented. | No. Not offered. | No. Windows client command-line options only; no SDK. | No. No scripting API or SDK documented. | Yes. W3C WebDriver API and official Java, Python, Ruby and .NET clients. | Partial. MCP server plus companion mobilecli CLI and JSON-RPC API and mobilewright test library. |
| AI agent support (MCP) | Partial. Tested on the Android emulator (2026-12-21): connection and permission prompt. Tested on Windows 11 (2026-12-30): browser control, an own tab in Firefox and programs with a small test program. MCP server on 127.0.0.1:47110 with a token; many tools, named tokens and the stdio bridge built, not yet tested on hardware. | No. No built-in MCP server. | Partial. Built-in AI assistant based on MCP; connecting other agents not found. | No. Not documented. | Yes. MCP server for Claude Code, Codex, Cursor and others. | Paid. MCP server in the desktop app, Vysor Pro only. One secret URL for all devices. | No. Not offered. | No. Not offered. | No. No built-in MCP server. | Yes. Official Appium MCP server maintained by the Appium team. | Yes. MCP server for Android and iOS. Optional bearer token on the HTTP mode. |
| Visible agent actions and permissions | Partial. Tested: permission prompt on the Android emulator (2026-12-21); agent cursors and activity list on a Pixel 7 Pro and Windows 11, taking over and the tray with its live window on Windows 11 (2026-12-30). Pause all with Ctrl+Alt+P and an action log are built, not yet tested on hardware. No shell tool. | No. Not offered. | No. Not documented. | No. Not offered. | Yes. Live view, approval for risky steps, take over, stop all, and a record of each step. | No. No on-screen cursors or per-action approval documented. | No. Not offered. | No. Not offered. | No. Not offered. | No. No built-in cursors or approval prompts. | No. No on-screen cursors or approval prompts; optional bearer token in HTTP mode. |
| Many phones at once | Partial. Several phones side by side on one canvas, with one macro or your own input on every screen you tick. Built, not yet tested on hardware. | Partial. One phone per window; run more instances with `--serial`. | Yes. Several devices in one window, with shared input. | Yes. Group control. | Yes. View of all connected phones. | Partial. One MCP server lists all connected devices; Pro shows all Android displays. | Partial. Links several Android devices and switches between them; not side by side. | Yes. Windows client connects up to 3 phones at once. | Partial. Can pair several devices and switch between them; no grid or parallel control documented. | Yes. Parallel server processes and driver sessions. | Partial. Lists multiple devices; no grid or parallel control documented. |
| Virtual displays | Partial. Rooms built, not yet tested on hardware. Falls back to the main screen if an app refuses. | Yes. With `--new-display`. | Yes. Through scrcpy's virtual display. | No. Not documented. | Partial. Hidden second screen for agents on Android 13+. | Partial. Pro mirrors all Android displays; no virtual display creation documented. | No. Not offered. | No. Not offered. | No. Not offered. | No. Not offered. | No. Not offered. |
| Works offline and no account | Yes. Local app, no account. On Windows, one-click adb download is built, not yet tested on hardware; Linux uses your installed adb. | Yes. No account, no ads, no internet required. | Yes. Works over USB or the local network; no account found. | Yes. Works over USB or the local network; no account found. | Partial. No account. Anonymous usage statistics on by default, can be turned off. | Partial. Free USB mirroring runs locally; Pro licence is tied to a Vysor account. | No. Needs a Microsoft account on both devices and the same Wi-Fi network. | Yes. Local Wi-Fi or USB; no account for the free version. Pro bought through the app store. | Yes. Works over the local network, no account. | Yes. Runs locally; no account. Cloud services optional. | Partial. Runs locally, no account. Anonymous telemetry on by default, can be turned off; cloud service optional. |
| Data rescue for broken screens | Partial. Built, not yet tested on hardware. Seven guided steps: fastboot identify, a rehearsal on an emulator twin, Wi-Fi pairing and file copy off, without bypassing the lock screen. | No. No rescue mode. Needs USB debugging and authorization; OTG mode controls without USB debugging but does not mirror. | No. Not documented. | No. Not documented. | No. Can unlock a phone with a saved PIN; no rescue for broken screens documented. | No. No rescue mode. Needs USB debugging or Developer Mode and approval on the phone. | No. No rescue mode. Pairing needs the phone screen on and a QR scan or code. | No. Camera stream only. | No. Needs the phone app and a working screen to pair; no rescue or mirroring feature documented. | No. No rescue feature; needs a working, authorized device. | No. No rescue feature; needs adb or Xcode and an authorized device. |

## Sources

Facts were taken from these official pages and documentation on 2026-12-21 and 2026-12-23. Absence of a feature in the table means
it was not found in these sources, not that no third-party add-on exists.

- **Ghosthands:** [Architecture](../architecture/) and the pages in these docs. The [website](https://ghosthands.top/compare/)
  shows the same table.
- **Escrcpy:** [README](https://github.com/viarotel-org/escrcpy) and
  [guide](https://github.com/viarotel-org/escrcpy/tree/main/docs/en/guide).
- **QtScrcpy:** [README](https://github.com/barry-ran/QtScrcpy).
- **Pinky:** [README](https://github.com/DIYgod/pinky) and [MCP](https://github.com/DIYgod/pinky/blob/main/docs/mcp.md).
- **KDE Connect:** [KDE UserBase wiki](https://userbase.kde.org/KDEConnect), [official site](https://kdeconnect.kde.org/)
  and [Android repository](https://invent.kde.org/network/kdeconnect-android).
- **scrcpy:** [README](https://github.com/Genymobile/scrcpy),
  [audio](https://github.com/Genymobile/scrcpy/blob/master/doc/audio.md),
  [camera](https://github.com/Genymobile/scrcpy/blob/master/doc/camera.md),
  [V4L2](https://github.com/Genymobile/scrcpy/blob/master/doc/v4l2.md),
  [gamepad](https://github.com/Genymobile/scrcpy/blob/master/doc/gamepad.md),
  [virtual display](https://github.com/Genymobile/scrcpy/blob/master/doc/virtual-display.md) and
  [FAQ](https://github.com/Genymobile/scrcpy/blob/master/FAQ.md).
- **Vysor:** [product page](https://www.vysor.io/), [docs](https://docs.vysor.io/),
  [Vysor Pro](https://docs.vysor.io/pro.html), [FAQ](https://docs.vysor.io/faq.html),
  [audio](https://docs.vysor.io/manual/audio.html),
  [copy and paste](https://docs.vysor.io/manual/copy-paste.html) and
  [MCP](https://docs.vysor.io/manual/mcp.html).
- **Microsoft Phone Link:** [sync page](https://www.microsoft.com/en-us/windows/sync-across-your-devices),
  [requirements](https://support.microsoft.com/en-us/windows/apps/phonelink/phone-link-requirements-and-setup),
  [supported devices](https://support.microsoft.com/en-us/windows/apps/phonelink/supported-devices-for-phone-link-experiences),
  [phone screen](https://support.microsoft.com/en-us/windows/apps/phonelink/setting-up-and-using-phone-screen-in-the-phone-link),
  [phone camera as webcam](https://support.microsoft.com/en-us/windows/apps/phonelink/use-your-mobile-device-s-camera),
  [FAQ](https://support.microsoft.com/en-us/windows/apps/phonelink/frequently-asked-questions-about-the-phone-link) and
  [copy and paste](https://support.microsoft.com/en-us/windows/apps/phonelink/seamlessly-transfer-content-between-your-devices).
- **DroidCam:** [classic page](https://www.dev47apps.com/), [current app](https://droidcam.app/),
  [help and FAQ](https://www.dev47apps.com/droidcam/help/),
  [HD mode](https://www.dev47apps.com/droidcam/hd-mode/) and
  [connect](https://www.dev47apps.com/droidcam/connect/).
- **Appium:** [docs](https://appium.io/docs/en/latest/), [repository](https://github.com/appium/appium),
  [tools](https://appium.io/docs/en/latest/ecosystem/tools/),
  [Appium MCP](https://github.com/appium/appium-mcp),
  [set clipboard](https://appium.github.io/appium.io/docs/en/commands/device/clipboard/set-clipboard/) and
  [UiAutomator2 endpoints](https://appium.github.io/appium-uiautomator2-driver/latest/reference/endpoints/).
- **mobile-mcp:** [repository](https://github.com/mobile-next/mobile-mcp).

## Same base, different goals

Both tools need adb and USB debugging on the Android phone, and neither needs root. Both use scrcpy-server on the
phone, so Ghosthands still does not need scrcpy installed on your PC.

scrcpy aims to be a small, focused mirroring and control tool. Ghosthands aims to be a hub where you use the phone
yourself, run macros and scripts, and let agents act while you watch. That extra layer is why Ghosthands is heavier.

## Which should I use?

Use **scrcpy** if you mostly want a lightweight mirror with many video options and no agent features. Use
**Ghosthands** if you want a Windows or Linux desktop app with a live screen, agents over MCP, permissions, cursors,
macros and the script API, and you are comfortable with an Electron app. You can keep scrcpy installed for other
work; Ghosthands does not use your scrcpy installation.

Next: [FAQ](../faq/). See also [Connect an agent](../agents/) and [Security](../security/).
