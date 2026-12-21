# Comparison sources

Facts recorded from each tool's official pages and documentation, accessed
2026-12-21. Absence of a feature in these notes means it was not found in the
sources listed for that tool; it does not rule out third-party add-ons.

## Ghosthands

Sources in this repository: `docs/architecture.md`, `QUESTIONS.md`,
`site/docs/compared-with-scrcpy.md`, `site/docs/camera-and-audio.md`,
`site/docs/games.md`, `site/docs/rooms-and-many-phones.md`,
`site/docs/agents.md` and `website/index.html`.

- Free and open source under the MIT licence. Installers are configured;
  the first release is pending.
- Windows 10, Windows 11 and Linux (x64). macOS is not built; contributions
  are welcome.
- Use mode works today: live screen, mouse, keyboard and explicit clipboard
  keys. Clipboard keys were tested on a Pixel 7 Pro.
- Agents over MCP on `127.0.0.1` with a token, agent names and colours,
  visible cursors, presence badges, permission prompts for view and control,
  pause all with Ctrl+Alt+P, and an action log. No raw shell tool. Named
  tokens, always-allow permissions, QA tools, agent clipboard access and the
  stdio bridge are built and untested on hardware.
- Macros work today: record, edit and replay steps in the app, over MCP and
  over the script API.
- Script API works today. TypeScript and Python SDKs are in the repository,
  not published to npm or PyPI.
- Games mode is built, untested on real hardware: key, mouse and gamepad
  mapping with profiles per app. Game tools for agents are planned.
- Rooms (virtual displays) and the multi-phone grid with bulk macro runs are
  built, untested on real hardware.
- Camera, mic and speaker mode: camera core built, untested on real hardware.
  Virtual camera on Linux uses v4l2loopback and ffmpeg; the Windows virtual
  camera is built (compiles, unit tests) and untested with real apps. Audio
  uses VB-Cable on Windows and PipeWire on Linux, installed by the user.
  Camera, microphone and audio streams for agents are coming.
- Local app, no account. On Windows, if no adb is found, it can download
  Google's platform-tools after showing Google's terms. Linux uses the adb
  the user installs.
- Rescue mode is built and untested on hardware: Wi-Fi pairing and devices,
  fastboot identify, emulator twin, speech and file copy off, without
  bypassing the lock screen.

## scrcpy

Sources:

- https://github.com/Genymobile/scrcpy (README, v5.1)
- https://github.com/Genymobile/scrcpy/blob/master/doc/audio.md
- https://github.com/Genymobile/scrcpy/blob/master/doc/camera.md
- https://github.com/Genymobile/scrcpy/blob/master/doc/v4l2.md
- https://github.com/Genymobile/scrcpy/blob/master/doc/gamepad.md
- https://github.com/Genymobile/scrcpy/blob/master/doc/virtual-display.md
- https://github.com/Genymobile/scrcpy/blob/master/FAQ.md

Facts found:

- Free and open source under Apache-2.0.
- Works on Linux, Windows and macOS. No root access or app installed on the
  device.
- Mirrors Android devices over USB or TCP/IP and controls them with the
  computer's keyboard and mouse.
- Audio forwarding on Android 11+ and enabled by default. Device microphone
  or output can be selected as the audio source (`--audio-source=mic` and
  others).
- Copy and paste in both directions.
- Camera mirroring on Android 12+. On Linux, the camera stream can be sent to
  a V4L2 loopback device and used as a webcam. No Windows or macOS webcam
  sink is documented.
- Gamepad support through UHID or AOA simulation. Physical keyboard and mouse
  simulation.
- Virtual display with `--new-display`.
- No account, no ads, no internet required. Records video to a file.
- Several devices: select one with `-s` or `--serial`; multiple instances can
  be started. The FAQ does not document a multi-device grid.
- Needs USB debugging and authorization on the phone. OTG mode controls the
  device without USB debugging but does not mirror the screen.
- No built-in macro recorder, scripting API, SDK, MCP server, agent cursors or
  permission prompts are documented.

## Vysor

Sources:

- https://www.vysor.io/
- https://docs.vysor.io/
- https://docs.vysor.io/pro.html
- https://docs.vysor.io/faq.html
- https://docs.vysor.io/manual/audio.html
- https://docs.vysor.io/manual/copy-paste.html
- https://docs.vysor.io/manual/mcp.html

Facts found:

- Proprietary. Free tier mirrors and controls Android and iOS devices and
  takes screenshots. Vysor Pro is paid (monthly, annual or lifetime) and
  requires a Vysor account login. Licences are per account.
- Desktop apps for Windows, macOS and Linux, plus a browser app and ChromeOS
  support.
- Mirrors and controls Android and iOS. No root or jailbreak required.
  Android needs USB debugging; iOS needs Developer Mode. Android companion
  app is installed automatically.
- Keyboard and mouse input. Copy and paste works both ways between computer
  and Android or iOS devices.
- Audio mirroring is Vysor Pro only. Android 10+ or iOS; device audio plays
  on the computer.
- Vysor Pro includes high quality mirroring, fullscreen, wireless mirroring,
  screen recording, desktop notifications (Android), drag and drop files
  (Android), all displays (Android), Vysor Share and MCP automation.
- One MCP server in the native desktop app, included with Vysor Pro; the web
  app does not expose it. It listens on `127.0.0.1` with a random path as a
  secret, uses Streamable HTTP, rejects requests with an `Origin` header, and
  serves all connected devices.
- No phone-camera-as-webcam, phone-mic-as-PC-mic, game key mapping, gamepad,
  macros, public scripting API or SDK, or on-screen agent cursors and
  permission prompts are documented in these sources.

## Microsoft Phone Link

Sources:

- https://www.microsoft.com/en-us/windows/sync-across-your-devices
- https://support.microsoft.com/en-us/windows/apps/phonelink/phone-link-requirements-and-setup
- https://support.microsoft.com/en-us/windows/apps/phonelink/supported-devices-for-phone-link-experiences
- https://support.microsoft.com/en-us/windows/apps/phonelink/setting-up-and-using-phone-screen-in-the-phone-link
- https://support.microsoft.com/en-us/windows/apps/phonelink/use-your-mobile-device-s-camera
- https://support.microsoft.com/en-us/windows/apps/phonelink/frequently-asked-questions-about-the-phone-link
- https://support.microsoft.com/en-us/windows/apps/phonelink/seamlessly-transfer-content-between-your-devices

Facts found:

- Proprietary, included with Windows 10 (October 2022 update or later) and
  Windows 11. Windows only; no Linux or macOS app.
- Links Android devices running Android 10 or later with the Link to Windows
  app. Phone and PC need to be on the same Wi-Fi network. A Microsoft account
  signed in on both devices is required.
- Phone screen works on select Android 10+ devices with Link to Windows
  installed (for some devices preinstalled; the supported list includes
  Surface Duo, Samsung Galaxy S/Note/Z/Tab models, HONOR, OnePlus, OPPO,
  Realme, ROG, vivo and Xiaomi 14T series in select markets).
- Phone screen control with mouse, trackpad, keyboard or touch screen. Single
  click is a tap, right click goes back, click and hold opens a context menu,
  scroll moves vertically. Some games and apps might not respond to mouse or
  keyboard input.
- Cross-device copy and paste of text and images is only on Surface Duo and
  select Samsung, HONOR, OPPO, ASUS, vivo and Xiaomi devices.
- Calls, texts, notifications, photos, contacts and an audio player for
  linked device media. No general screen audio stream is documented.
- Windows 11 connected camera: use the linked Android device camera as a
  webcam. Requires Windows 11, Android 10+ and Link to Windows 1.24022.0 or
  later.
- Multiple Android devices can be linked to Phone Link and switched in a
  device drop-down. Screens are not shown side by side.
- No phone-mic-as-PC-mic feature, game key mapping, gamepad, macros, scripting
  API or SDK, or MCP server is documented in these sources.
- Pairing needs the phone unlocked or screen on for a QR scan or code, and
  runtime permissions on the phone. Not described as a data rescue tool.

## DroidCam

Sources:

- https://www.dev47apps.com/
- https://droidcam.app/
- https://www.dev47apps.com/droidcam/help/
- https://www.dev47apps.com/droidcam/hd-mode/
- https://www.dev47apps.com/droidcam/connect/

Facts found:

- Proprietary app by DEV47APPS. Free unlimited usage at standard definition;
  HD and Pro upgrades are paid. Pro upgrades are per app variant.
- Android and iOS phone apps. Windows 10 and 11 client; Linux client. The FAQ
  says there is no Mac client; OBS Studio with the DroidCam OBS plugin is
  suggested instead.
- Turns the phone camera into a webcam for chat apps such as Zoom, Discord,
  Microsoft Teams and OBS Studio. Works over local Wi-Fi or USB. Uses a PC
  client that installs webcam drivers.
- Free version is limited to 480p. HD up to 1080p is paid; 4K with OBS is
  supported by the DroidCam OBS plugin. iOS HD video adds a watermark until
  the pro upgrade.
- Audio capture is supported (sound and picture). The FAQ recommends a
  different microphone if the computer has one. No device audio playback
  forwarding is documented.
- Windows client connects up to 3 phones at the same time with Compact View
  off. The FAQ mentions DroidCam OBS as an alternative for multiple cameras
  in OBS.
- Windows client accepts command-line options. Browser access to the camera
  feed over HTTP is documented.
- No screen mirroring or control, keyboard or clipboard, game mapping,
  gamepad, macros, scripting SDK, MCP server or visible agent permissions are
  documented in these sources.

## Appium

Sources:

- https://appium.io/docs/en/latest/
- https://github.com/appium/appium
- https://appium.io/docs/en/latest/ecosystem/tools/
- https://github.com/appium/appium-mcp
- https://appium.github.io/appium.io/docs/en/commands/device/clipboard/set-clipboard/
- https://appium.github.io/appium-uiautomator2-driver/latest/reference/endpoints/

Facts found:

- Free and open source under Apache-2.0. Cross-platform automation framework
  built on the W3C WebDriver protocol.
- Server runs on Windows, macOS and Linux; drivers cover Android, iOS and
  other platforms. iOS work needs macOS and Xcode.
- Automation framework for apps: no live screen mirroring window is
  documented. Appium Inspector is a separate inspection tool.
- Text input and clipboard commands (`mobile: setClipboard` and
  `mobile: getClipboard` on UiAutomator2 for Android) are documented; no
  interactive keyboard or mirror clipboard is documented.
- Official clients for Java, Python, Ruby and .NET C#, with third-party
  clients for other languages.
- Supports parallel server processes and parallel driver sessions within one
  server process.
- Official Appium MCP server maintained by the Appium team, plus AI agent
  skills. Appium MCP connects an MCP client to Android and iOS devices to
  inspect the screen, interact with apps, take screenshots and generate tests.
- Runs locally with no account; cloud services are optional third parties.
- No audio forwarding, phone camera as webcam, phone mic as PC mic, game key
  mapping, gamepad, macro recorder, virtual displays, built-in agent cursors
  or permission prompts are documented in these sources.

## mobile-mcp

Sources:

- https://github.com/mobile-next/mobile-mcp

Facts found:

- Free and open source under Apache-2.0. Optional paid Mobile Next Cloud
  service exists.
- MCP server for Android and iOS: simulators, emulators and real devices.
  Android emulators run on Linux, Windows and macOS; iOS work needs Xcode and
  macOS.
- Accessibility-first automation with structured accessibility snapshots and
  screenshots, taps, swipes, drags, typing, buttons, app management, screen
  recording and logs.
- Tools include `mobile_take_screenshot`, `mobile_list_elements_on_screen`,
  coordinate taps, drags and swipes, `mobile_type_keys`, `mobile_fill_text`,
  `mobile_press_button`, `mobile_open_url` and `mobile_clipboard` (read or
  replace the device clipboard).
- Device mirroring in Claude Code is available through a plugin with the
  `/mobile-mirror` command; no separate desktop mirror window is documented.
- `mobile_batch_commands` runs multiple tools in sequence in one call; no
  saved macro library is documented.
- Streamable HTTP mode with `--listen`; optional Bearer token authorization
  through `MOBILEMCP_AUTH`. Listens on `localhost` by default and enables
  Host-header DNS rebinding protection.
- Runs locally with no account. Anonymous telemetry through PostHog and Scarf
  is on by default and can be disabled with `MOBILEMCP_DISABLE_TELEMETRY=1`
  or `DO_NOT_TRACK=1`.
- Lists available devices; no grid or parallel control UI is documented.
- No audio forwarding, phone camera as webcam, phone mic as PC mic, game
  mapping, gamepad, virtual display creation, on-screen agent cursors or
  per-action permission prompts are documented. Needs adb or Xcode and an
  authorized device.
