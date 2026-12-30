# Architecture

Status: design for Ghosthands. The **Phase** column in section 13 says what is
built. Everything else is the plan, and it will change as I learn.

Ghosthands is a desktop app that gives AI agents hands on phones, browsers and
apps on this computer, while you watch. One process owns every device connection
and every stream. It shows you, live, what each agent is doing, and it hands the
streams to agents over MCP and to other programs such as OBS.

```
 phone(s) ──adb + scrcpy-server──▶  main process (the hub)  ──IPC──▶  window (UI)
                                     │  device manager                 live tiles, cursors,
                                     │  sessions per stream            presence, prompts
                                     │  MCP server (localhost)
                                     ▼
                              agents (Claude Code, Codex, ...)       OBS, virtual camera
```

---

## 1. Stack

### Options

- **Electron** with TypeScript and React. Chromium on every platform, so
  WebCodecs (hardware H.264 decoding) behaves the same everywhere. Node in
  the main process runs adb and the MCP server. Large download (~100 MB).
- **Tauri** (Rust core, system webview). Small download, but the webview
  differs by OS: WebView2 on Windows, WebKit on macOS and Linux, where
  WebCodecs support is incomplete. The device and MCP code would be Rust.
- **Native** (Qt or similar), as QtScrcpy does. Most control, slowest to
  build, and no reuse of the TypeScript MCP ecosystem.

### Recommendation

**Electron + React, built with electron-vite.** The app's core job is decoding
several video streams and drawing over them, and one Chromium everywhere makes
that predictable. Everything stays TypeScript, including the MCP SDK and any
code worth borrowing from JuanCF/scrcpy-mcp (MIT, with attribution in NOTICE).

---

## 2. Processes and security

- **Main process (the hub):** device manager, scrcpy sessions, the MCP
  server, permissions and the audit log. The only place that runs adb or
  opens sockets.
  - **Core** (`src/main/core/create.ts`): `createCore` wires up everything that
    works without a window. It never imports Electron, which
    `boundary.test.ts` checks, and gets what it needs from `index.ts`.
  - **App** (`src/main/index.ts`): windows, IPC, tray, updates and the agent chat.
- **Renderer (the window):** UI only. `contextIsolation: true`,
  `sandbox: true`, `nodeIntegration: false`, a strict CSP. It reaches the hub
  only through the small typed API the preload script exposes
  (`window.ghosthands`). Every IPC message is validated in main.
- **Decoder:** decoding happens in Chromium (WebCodecs). Agents need frames
  even when the window is minimised, so the plan is a hidden window with
  `backgroundThrottling: false` that decodes and produces screenshots. The
  visible window only draws.

---

**Drivers.** `src/main/drivers` holds the contract from
[ADR 0002](adr/0002-device-driver-contract.md), the host that checks, draws and
writes down each action before a driver sends it, and the conformance suite.
Phones, browsers and desktop apps share it: `src/main/drivers/android` wraps
adb and the phone, `src/main/drivers/browser` talks to managed browsers and,
through the extension in `extension/` (`src/main/extension/` on the app side),
to the user's own tabs, and `src/main/drivers/desktop` uses the Windows helper in
`native/desktop-helper/`. Browser and desktop control are early features, off by
default and turned on in Settings or with `GHOSTHANDS_BROWSER=1` /
`GHOSTHANDS_DESKTOP=1`; browsers also reach the network only through `gate.ts`,
which checks where each name leads. `src/main/core/browsers.ts` and
`src/main/core/desktops.ts` add permissions, panels, cursors, logs and helpers,
and `src/main/mcp/*-tools.ts` gives agents the tools. The user can take a browser
or an app over while an agent uses it. See the [browser](design/browser-driver.md)
and [desktop](design/desktop-driver.md) designs.

## 3. scrcpy-server and adb

### scrcpy-server: bundle a pinned version

Ghosthands bundles `scrcpy-server` (the small Java program pushed to the
phone), pinned to one release. A build step downloads it from the scrcpy
GitHub release and checks it against a SHA-256 hash in the repo. scrcpy is
Apache-2.0, so NOTICE credits it and the release includes its licence.

**Why:** a desktop app should be one download that works. Pinning also fixes
the protocol version, which has to match exactly, so there is one version to
support and test. The user's own scrcpy install isn't needed.

### adb: open question

Options:

- **Use an adb the user already has.** Built: `ADB_PATH`, then
  `ANDROID_HOME` / `ANDROID_SDK_ROOT`, then Android Studio's default SDK
  folder on each OS, then `adb` on PATH.
- **Download platform-tools on first run** from Google, after showing
  Google's licence terms, into the app's data folder. This is what Android
  Studio does. It's one click, not one download.
- **Bundle adb in the installer.** scrcpy's own Windows release does this,
  but Google's platform-tools terms restrict redistribution.

Lean: use an existing adb when there is one, otherwise offer the first-run
download. Still open: see [QUESTIONS.md](../QUESTIONS.md).

---

## 4. Devices

- The device manager follows `adb track-devices` (phases 1 and 2 poll
  `adb devices -l` every 2 s) and keeps a list: serial, state, model,
  connection (USB, Wi-Fi, emulator).
- The UI lists every device. Ready devices get a live tile. Unauthorized or
  offline devices say what to do next.
- Wireless pairing (`adb pair` / `adb connect`) is built in Connect and
  on the rescue page, along with Wi-Fi serials in the device list. Untested on
  hardware.

---

## 5. Sessions, streams and rooms

scrcpy-server runs as one process per session, and each carries at most one
video stream, one audio stream and one control socket. Several sessions can
run on one phone at the same time, each with its own `scid`. So Ghosthands
runs one session per stream it needs, and starts each only when something
uses it:

| Stream          | scrcpy options (sketch)                              | Used by                     |
| --------------- | ---------------------------------------------------- | --------------------------- |
| Main screen     | `video_source=display`, control on                   | UI tile, agents, the user   |
| Room *n*        | `new_display=WxH/dpi`, control on                    | one agent, watched in the UI |
| Front camera    | `video_source=camera camera_facing=front`, no control | agents, OBS                 |
| Back camera     | `video_source=camera camera_facing=back`, no control  | agents, OBS                 |
| Microphone      | `audio_source=mic`, no video                         | agents, OBS                 |
| Device audio    | `audio_source=playback` (Android 13+) or `output`    | agents, the user            |

**Rooms.** A room is a virtual display scrcpy creates for one agent, so the
agent can work without taking over the phone. An app is started into the room.
Some apps refuse virtual displays (secure windows, some games, DRM video).
Then the agent works on the **main screen** instead, and the UI says so.

**Limits to handle:**
- Front and back cameras at once only work on phones that support running
  two cameras together. The UI shows which ones fail, and why.
- Only one app may record the mic at a time. If another app takes it, the
  stream reports that it lost the mic.
- Each session is started lazily. When adb drops, its sessions are torn down,
  and the next use rebuilds them. When Ghosthands quits, every session is
  closed and every device-side process killed.

---

## 6. Video pipeline

1. A session's video socket delivers H.264 (scrcpy 5.1: a dummy byte, the
   device name, the codec id, then 12-byte headers that are either a
   *session* header with the frame size or a frame header with its size).
   Main parses it and prepends SPS/PPS to the next frame after each config.
2. Main forwards frames to the window over IPC. (Phase 2 copies them; at
   a few MB/s that's fine. A transferred `MessagePort` comes with the
   hidden decoder window.)
3. WebCodecs `VideoDecoder` decodes them (hardware where available).
4. Frames go to the visible tiles, and the decoder keeps the latest frame of
   each stream for agents.
5. An agent's screenshot is the latest frame, scaled so its longest side is
   at most a set size, and encoded as JPEG or WebP. That's about 30 ms, with
   no adb `screencap` and no ffmpeg.

---

## 7. Agents and MCP

- The hub runs an **MCP server on `127.0.0.1`** (Streamable HTTP). Each agent
  connects with its **own token**, created in the UI ("Add agent"), which
  gives it a name, a colour (`agent-1` … `agent-4`) and permissions.
- Agents the app sets up start a small **relay** (`src/main/bridge`) over stdio.
  It forwards to the app on `127.0.0.1` and starts the app when it is closed.
  Other clients connect to the address by hand.
- **Built in phase 3:** `list_devices`, `screenshot`, `ui_tree`,
  `list_packages`, `tap`, `long_press`, `swipe` (slow swipes drag),
  `type_text`, `key`, `launch_app`. No raw shell tool.
- **Game controls:** `list_game_profiles` names the controls the user placed
  for each app, `play_game` uses them by label, up to five fingers at once and
  30 seconds a call (`src/shared/game-play.ts`). It refuses when another app is
  in front, draws every control it uses, and lifts all fingers on a pause or
  hold. Macros have the same as a `game` step.
- **Camera and sound:** `camera_picture` returns a JPEG of a running camera and
  never starts one. `listen` returns 1 to 30 seconds as a 16 kHz mono WAV. It
  uses a running session with that sound, or starts audio-only mode and stops
  it again, and never touches the PC's virtual microphone.

### As built (phase 3)

- **Endpoint:** `http://127.0.0.1:47110/mcp` (`GHOSTHANDS_MCP_PORT` changes
  the port). Stateful Streamable HTTP: `initialize` creates a session bound to
  the token's identity; later requests carry `Mcp-Session-Id`; idle sessions
  end after two hours; at most 64 sessions stay open (the longest idle is
  evicted first). Before that, the request must name `127.0.0.1` or `localhost`
  as its Host (DNS rebinding), carry no `Origin` header (no web pages) and carry
  a known bearer token.
- **Tokens:** "Add an agent" creates `gh_` + 32 random bytes, shows it once
  with a ready Claude Code command and JSON, and stores only its SHA-256 in
  `agents.json` in the app's data folder.
- **Named tokens:** Settings, Agents and permissions can create named tokens with their own
  colour and creation date, stored encrypted with safeStorage like the shared
  token. Requests with a named token use that fixed name and are shown as
  verified. They can be revoked at any time.
- **Coordinates:** agents only see screenshot pixels. Screenshots are the
  video scaled so the longest side is at most 1280 px, `ui_tree` gives each
  element's centre in the same pixels, and input tools map them back to the
  video. Points outside the screenshot are refused.
- **Never hidden:** an agent can only act on a device whose screen is open in
  the window. When it needs one, the screen opens by itself. Screenshots come
  from that window (it keeps decoding when minimised).
- **Relay and live view:** the relay is the app's own program run as plain Node
  (`ELECTRON_RUN_AS_NODE`), so nothing is downloaded. While the app is closed it
  answers `initialize` and `tools/list` from `agent-tools.json`, which the app
  writes at every start. The first tool call starts the app with `--live`: the
  full window stays hidden and keeps decoding, and a small window
  (`src/main/live-view.ts`, `LiveView.tsx`) shows whichever device the agent
  uses now: a phone screen, a browser page or a program's window, with the
  agent's cursor, its latest step, Pause and permission questions. Event
  subscriptions for browsers and programs share the same picture and cursor
  components as the canvas panels, and watching from the live window does not
  stop the hidden full window's watch, or the other way round. When the device
  closes it says so in one line, or shows the next device still in use. The
  live view hides after two quiet minutes, closing it pauses every agent, and
  the app ends five minutes after the last agent left. Opening the full app
  replaces it. An agent that was connected can't start an app the user closed.
  An AppImage has no fixed place, so agents there use the address and the app
  must be open.
- **Risky taps** (`src/main/agents/risky.ts`): before a tap, the words under the
  finger are compared with a short list for paying, deleting an account and
  erasing the phone. A match needs a click from the user for that one tap.
- **App adapters** (`src/shared/adapters`, `src/main/adapters`): one JSON file
  per app that says how to recognise its screens, where its values are and what
  its named actions do. While someone waits or a rule runs, the window cuts
  those boxes out of the live picture, ten times a second or on every new frame
  with a fast adapter and rules, and main reads them without a model. A value
  counts after two equal readings (or one with `looks: 1` while rules run), and
  what can't be read for certain is unknown, which never makes a condition true.
  Rules act by themselves, so they show a badge with a Stop button, end on pause,
  disconnect or after their time, and never act on a screen marked `stop`.
  `rules_replay` tries changed rules against the last kept moments in memory
  without touching the phone. See [app adapters](design/app-adapters.md) for fast
  rules, waits, timing lines and replay.
- **Maps of normal apps** (`src/main/adapters/maps.ts`): while agents use
  `ui_tree` and tap, Ghosthands notes which tap leads to which screen, and
  `go_to` walks there again, checking every step. Maps hold ids, element kinds
  and salted fingerprints, never text from the screen. Entries that send,
  delete, buy or answer a question are never learned. They stay on this PC and
  can be forgotten under Settings, Apps.
- **Text and speech** (`src/main/recognition`): `read_text` and the adapter
  reader `text` use two PaddleOCR models through onnxruntime-node, in a utility
  process of its own that ends after a minute without work. `transcribe`
  records like `listen` and runs whisper.cpp once per recording. The
  recording is a temporary file and is deleted right after. Models (13 MB for text,
  69 MB for speech on Windows) are downloaded when an agent first needs them,
  from fixed versions with a checksum. Settings, Apps shows, downloads
  and removes them. What was read or said is never logged. On Linux,
  `transcribe` uses an installed `whisper-cli`.
- **Reading elements:** a small helper (`native/screen-reader`, started through
  adb like scrcpy-server, nothing installed) stays running while it is needed
  and answers in milliseconds. It ends after 45 s without a read, because
  Android allows only one reader at a time. Where it can't start, Ghosthands
  uses `uiautomator dump`, which takes about 2.6 s.
- **QA and clipboard tools:** `find_element`, `wait_for_element`, selector
  `tap_element`, `install_apk`, `clear_app_data`, bounded `logcat`, and phone
  clipboard get/set behind the separate clipboard permission.

---

## 8. Permissions and presence

- Permissions are **per agent, per device, per capability**: see the screen,
  send input, front camera, back camera, mic, device audio. The first use
  asks in the app ("claude-code wants to use the microphone of Pixel 8"),
  with Allow once, Allow for this session and Deny.
- **Presence is always visible.** Each tile shows a badge for every agent and
  what it is using, and a `live` badge for any mic, camera or recording. The
  window title and the tray icon show when an agent uses the mic or a camera,
  and the top bar names the agent and what it uses; a click there stops it.
- A **pause-all hotkey** stops every agent's input at once.
- An **audit log** records every action with agent, device, time and
  arguments (text input is redacted unless the user turns that off).
- A device can be marked **read-only** in the control menu: agents and scripts
  can look but not act. Screen, notifications and file lists stay readable;
  input, clipboard, camera, microphone and file changes are refused. It is
  kept per phone in `read-only-phones.json` (`src/main/agents/read-only.ts`).
- **As built (phase 3, extended):** capabilities are *view* (screenshot,
  ui_tree, find_element, wait_for_element, list_packages, logcat), *control*
  (input, launch_app, install_apk, clear_app_data), *clipboard* (phone
  clipboard only), plus camera and audio. Control implies view. Answers last
  until the app quits, or can be remembered for a device with "Always allow
  for this device" and revoked in Settings, Agents and permissions. A call waits up to 50 s
  for the prompt, then tells the agent to retry; the prompt stays open.
  Ctrl+Alt+P (or the Pause button) pauses all agents, including remembered
  permissions. The action log
  is `logs/actions.jsonl` in the app's data folder, and never contains typed
  text or clipboard contents, only their lengths. Presence badges show agents
  active in the last two minutes.
- **As built (tray, title and notifications):** the tray icon uses the app's
  brand icon (shipped in `extraResources` as `tray-icon.png`) and lists
  connected agents, open requests, Pause all agents / Resume, Open Ghosthands
  and Quit. Clicking it opens the window. Closing the window keeps the existing
  behaviour: it is not close-to-tray. When a permission request opens while no
  Ghosthands window is focused, one system notification says
  "<agent> wants to use <device>" (at most one per request and at most one
  every 5 s; further requests are combined as "3 requests are waiting") and
  the taskbar button flashes until a window gets focus. Clicking the
  notification only brings the window forward; it never allows anything. While
  an agent uses a camera or microphone, the window title is
  "● <agent> is using the camera — Ghosthands" (or microphone); otherwise it
  is "Ghosthands". On Linux without a tray, the tray is skipped without error.

---

## 9. Watching agents

- Every input action emits an event with agent, device, display and
  coordinates. The renderer draws that agent's **cursor** on the right tile:
  a ripple for taps, a fading trail for swipes. Several agents can act at
  once, each in its own colour.
- When an agent starts using a device or opens a room, its tile **opens
  automatically**. Tiles of idle devices can be minimised.
- The user can take over at any time by clicking into a tile. That pauses
  the agents on that display until the user lets go.

---

## 10. Macros

A macro is a saved list of steps with a name, run on a phone, browser or program, or on several devices in one run.
It runs without a model, aims at elements by role and name, and stops with a clear reason when something looks
different. The schema is `src/shared/macros.ts`, version 2; version 1 files load as version 2. The built design,
and what changed from the first plan, is in [design/macros.md](design/macros.md).

### How it runs

One runner (`src/main/macros/runner.ts`) works over `MacroDevice`: phones through the hub, browsers and programs over
the driver host. Permissions, questions, cursor, pause, holds, limits and the action log are the same as for an
agent's steps. Devices are chosen when a macro starts: a phone serial, an open browser id, `new` for an empty browser,
`saved:<name>` for a saved session, or a program id. Each device runs one macro at a time. Every run has an id and
sends a step event, so the window shows progress and can stop it; the last 20 finished runs stay in memory.

- **Steps.** Tap, fill, press, scroll, open, wait, wait_for_element, assert, checkpoint, helper and macro steps work
  on all three device kinds. Select works in browsers and programs only. Type, key, swipe, voice, game, goal, go_to,
  photo and launch_app work on phones only. `stepProblem` holds the table; a macro with a step its device cannot do is
  not saved. No shell commands, no file access and no clipboard reads.
- **Who asks.** A macro the user made and last changed, with only the user in `changedBy` and the same true of every
  nested macro, needs no question before risky steps when the user starts or schedules it. `macroTreeIsUsersOwn`
  decides this. A macro made or changed by an agent asks, and a file import is marked `createdBy: "file"` with
  `changedBy` cleared so it asks too. An agent runs with its own level: Ask and YOLO light ask before risky steps,
  YOLO never asks. Agents still need permission for the device and follow pause, cursor and log.
- **Never twice.** A step whose result is unknown is not repeated, whatever `retries` says. A press or click with
  retries repeats only when nothing was sent.
- **Stopping.** Stop ends a run in the window, and the devices are released after their current call ends. Pause and
  Ctrl+Alt+P stop macros too. Using a device yourself stops its macro and gives the device back to you; on a phone
  that means input through its panel.

### Making macros

- **Record.** The user presses Record in the Macros side panel and works in the panels of any device. A recording over
  several devices becomes one macro with a slot per device. Password and card fields, and typing in a field
  Ghosthands cannot identify, become blanks; touches on the phone's own keyboard are left out with a note. The
  recording starts with the page or app it began on: a browser opens its address, a phone opens its app or presses
  Home from the launcher. A program must already be open. Steps a macro cannot do are left out with a note.
- **From the last steps.** Ghosthands keeps the last 100 steps that worked per device in memory only. "Use the last
  steps" makes a draft from the selected panel's device; an agent gets only its own steps with `save_macro` and
  `last`. Agent-typed text and passwords become blanks.
- **By hand.** The panel editor changes steps, order and description and adds steps to existing slots; agent tools or
  a JSON file can change device slots too.

### Agents, storage and schedules

Agents and scripts have `list_macros`, `run_macro`, `save_macro`, `update_macro`, `delete_macro`, `export_macro` and
`import_macro`. `run_macro` takes `devices` with one entry per slot and `params`; a single-phone macro can also take
a serial. `save_macro` takes steps or `last` for the agent's own steps on a device. A failed run names the step and
reason, with a screenshot for a phone.

One JSON file per macro lives in the `macros` folder of the app's data folder. Export and import use the same JSON,
and an imported id that already exists gets a new id. Schedules live in `schedules.json`: daily at a local time or
every 1 to 1440 minutes, while Ghosthands is open, skipped while paused. Phones are ticked, several can be chosen;
browsers allow only Empty browser and saved sessions; programs are left out because their ids change when they close
and open again. Combinations over several slots become separate schedules, up to 32. The panel shows schedules under
an opened macro.

---

## 11. Outputs for other programs

- **OBS:** a local page per screen and camera that OBS adds as a Browser
  Source, `http://127.0.0.1:47110/obs/<key>/<source>`. No driver needed. The
  page decodes the phone's own H.264, so nothing is encoded again, and it
  waits while a source is off. Video only.
  - The random key is what lets OBS in, since a browser source can't send a
    token. It opens video only, never the tools. "Renew addresses" on the Audio
    routing page replaces it and closes open streams.
  - `MediaRelay` (`src/main/media/relay.ts`) hands video to every viewer and
    keeps it from the last key frame on, so a late viewer has a picture at
    once. It never starts a screen or camera. Addresses use the phone's
    lasting id, so they survive a new Wi-Fi address. Panels show "In OBS".
- **Combined camera:** the window draws several sources into one 1280 × 720
  picture (`src/renderer/src/media/combined.ts`), encodes it and sends it to
  the relay, so it is an OBS source and can be the webcam.
- **Several cameras:** each phone has its own camera session
  (`src/main/camera/fleet.ts`). The PC has one virtual camera: the first to
  start keeps it until another is chosen with "Use as webcam".
- **Virtual camera** for Discord, Teams, OBS and browsers, with full feature
  parity on Windows 10, Windows 11 and Linux:
  - **Windows 10 and 11:** a DirectShow camera filter (OBS-style) that runs
    inside the receiving program, added for the current Windows account without
    administrator rights. Programs that only use Media Foundation, such as the
    Windows Camera app, do not see it.
  - **Linux:** uses v4l2loopback. The user installs it; if it is missing, the
    app shows a notice and links the guide at
    https://tctcl.de/apps/ghosthands/docs/camera-and-audio/.
- **Virtual microphone and audio routing** (phone microphone as a PC
  microphone, audio between the PC and the phone): uses VB-Cable by VB-Audio
  on Windows and PipeWire virtual devices on Linux, installed by the user.
  Ghosthands never bundles or installs a driver. If the backend is missing,
  the mode shows a notice with a link to
  https://tctcl.de/apps/ghosthands/docs/camera-and-audio/.
- **Using the phone from the PC** (keyboard and mouse, game key mapping)
  comes after the agent features.

---

## 12. Packaging and releases

- electron-builder makes the installers (config in `electron-builder.yml`):
  Windows 10 and 11 (NSIS x64, per-user, directory chooser, plus a portable
  zip) and Linux x64 (AppImage, deb and rpm, category Utility). The bundled
  scrcpy-server, the tray icon and the built browser extension
  (`browser-extension/chrome` and `browser-extension/firefox`) go into
  `extraResources`; on Windows the camera and desktop helpers go there too. macOS is not built; it is possible
  and contributions are welcome.
- Icons come from the brand app icon in `docs/brand/` via
  `scripts/make-icons.ts`.
- release-please keeps the changelog and version. A tagged release builds the
  installers in CI on Windows and Linux and attaches them, with checksums, to
  the GitHub release.
- Package manager manifests live in `packaging/`: winget templates and a
  release workflow step, a Scoop manifest, and an AUR PKGBUILD for
  `ghosthands-bin`. `packaging/README.md` explains how they are published.
- Code signing (Windows, macOS notarisation) is an open question: see
  QUESTIONS.md. Windows builds are unsigned for now; SignPath Foundation
  signing is planned.

---

## 13. Phases

| Phase | Scope                                                                                   | Status      |
| ----- | --------------------------------------------------------------------------------------- | ----------- |
| 1     | App shell in the brand's style, device list from adb, CI                                | built       |
| 2     | Bundled scrcpy-server, main-screen sessions, live tiles (WebCodecs), user input         | built       |
| 3     | MCP server, agent tokens, screenshot/ui_tree/input tools, agent cursors, permissions, action log | built, testing |
| 4     | Macros: record, edit, run and schedule on phones, browsers and programs, several devices in one macro; MCP and script API tools | built; browsers tried by hand in the real app 2026-12-30; programs and phones with the new macros not tried by hand |
| 5     | Rooms (virtual displays) with main-screen fallback, auto-opening tiles                  | built, untested on real hardware |
| 6     | Cameras, mic, device audio for agents; presence badges                                  | camera and audio mode built, untested on real hardware; Windows virtual camera built, tested with OBS on Windows 11 |
| 7     | Installers and releases (unsigned); OBS output                                          | alphas released; OBS output built, tested with OBS on Windows 11 and the emulator |
| later | Script API and typed SDKs (unpublished), game controls                           | built; game controls untested on real hardware |
| later | Multi-phone grid and bulk macro runs                                                     | built, untested on real hardware |
| later | Rescue: Wi-Fi pairing and devices, fastboot identify, emulator twin, rehearsal with speech, file rescue | built, untested on hardware |
| later | Named tokens, always-allow permissions, QA tools, agent clipboard, stdio bridge         | built, untested on hardware |
| later | Windows virtual camera (DirectShow filter on Windows 10 and 11) | built, tested with OBS on Windows 11 |
| later | Game tools for agents                                                                    | built, untested on real hardware |
| 1.1   | Bootloader and recovery wizard for Pixels                                                | planned       |
| later | Browser control: managed browsers, tabs, sessions, downloads, uploads and own Chrome/Edge/Firefox | built as an early off-by-default feature; automated tests with real browsers, not tried by hand in full |
| later | Desktop apps on Windows through the native helper | built as an early off-by-default feature; unit tests with a fake helper and Rust tests, not tried by hand |
| later | Flows: checked format, runner, recorded runs and viewer | built in part; see [flows](design/flows.md) |
| after 1.0 | Nintendo Switch, then more device kinds via drivers | planned       |
| post-1.0 | Rescue extras and Ghosthands for Android on-device app                                | planned       |

### Roadmap

- **1.1: bootloader and recovery wizard for Pixels.** Checks bootloader
  state; unlocks with a typed confirmation and a full-wipe warning; downloads
  factory images after showing Google's terms; installs Magisk from official
  releases; restores stock; re-roots after an OTA. Repair path: `adb sideload`
  of a signed OTA on locked phones keeping data, and factory flash without
  wipe on unlocked phones. Agents read state only. Every flash, unlock or wipe
  needs a user click every time, never always-allow.
- **After 1.0: Nintendo Switch, then more device kinds via drivers.** Browser
  and desktop drivers are already early and share the contract. More devices:
  - adb devices: Android TV, Meta Quest, retro handhelds.
  - PCs via a small device agent.
  - PlayStation via chiaki-ng as a separate process (AGPL).
  - Xbox via Greenlight.
  - Nintendo Switch on Atmosphere using sys-botbase and SysDVR, with
    automatic install and update of Atmosphere and Hekate from official
    releases; never sigpatches, key handling or game installers.
  - Nintendo 3DS, PlayStation Vita, and HDMI capture plus an RP2040 HID kit.
  - Online-play automation carries a ban warning.
- **Post-1.0 rescue extras:** Pico HID playback and microphone speech-to-text
  feedback.
- **Ghosthands for Android:** an on-device app using an accessibility
  service, post-1.0. There is no iOS app.

---

## 14. App shell

The window is one canvas of live panels, with tools and pages around it. Agent
cursors, presence and permission prompts stay visible everywhere, and opening
a tool or page never pauses, stops or grants anything. The full UI model lives
in [docs/design/ui-model.md](design/ui-model.md).

### Shell

- **Top bar (56 px).** Wordmark; room picker; command bar; audio routing;
  per-device control switch (You only, Shared, Agents); request chip; global
  Pause; Connect; theme.
- **Left rail (72 px).** One button per device, phone, browser or app, then two
  groups. **Panels** (Macros, Activity, Agent) sit together in one tray as
  switches that stay lit while open. **Pages** (Settings) stand below, apart.
  Clicking a device pops out its screens (main, virtual, cameras) or opens its
  panel, each one click from the canvas, and links to its files and device
  page.
- **Canvas.** A grid of panels per room (`src/renderer/src/canvas/`). A panel
  shows a phone screen, a virtual screen or a camera, can be moved and resized,
  and has its own menu. A saved panel waits for a click before it starts.
- **Right sidebar (360 px).** One at a time: the agent chat, Game controls,
  Many phones, Combined camera or Macros (`src/renderer/src/tools/` and
  `src/renderer/src/macros/`).
- **Activity (collapses to one line).** One newest-first list for you, agents
  and scripts. Filters run across All, You, Agents and Scripts, and held or
  paused rows say so.

### Control, takeover and pause

- **Shared** is the default for each device. The user and permitted agents may
  act. User input in Shared holds agents on that device until the user stops
  for 2 s. Reads continue and other devices are unaffected.
- **You only** holds agents on that device until the user releases it. Take
  over sets You only without touching the phone; Release returns to Shared.
- **Agents** allows agents on that device. User input still wins.
- **Pause** is global and separate: Pause or Ctrl+Alt+P stops all agent, macro
  and script input on every device, even with remembered permissions. The
  user can still use every device. Hold and pause use text, not colour alone.
- Control state uses IPC channels `control:set` and `control:state` with zod
  schemas in `src/shared/control.ts`. The Shared hold is a pure reducer tested
  without a device.

### Tools and pages

| Tool or page | What it holds | Opened from |
| --- | --- | --- |
| **Game controls** | Profiles per app, mapping editor, input tester and saved versions. Plays on the selected phone's main screen, with the mapped controls drawn on it, also in the pop-out window. Agents use the same profiles. | A panel's menu, command bar |
| **Many phones** | Tick screens by hand or by connection, run a macro on them, send your input to all of them; warnings for warm phones and low batteries. From four screens the picture gets lighter while it is open. | Button on the canvas, command bar |
| **Combined camera** | Which screens and cameras are in the picture, the layout, use as webcam, address for OBS. | A panel's Share menu, command bar |
| **Camera options** | Lens, resolution, frame rate, sound and live numbers, kept for the next start. | A camera panel's menu |
| **Broken screen or touch** | Seven rescue steps: check, fastboot identify, emulator twin, rehearse, run on the phone, pair, copy files (`src/renderer/src/rescue/`). | Connect, a device's Rescue page, command bar |
| **Connect** | One dialog with tabs for Phone, Browser and This computer. | Top bar, `Ctrl+Alt+N` |
| **Device page** | Overview, doctor, files, mods, backups, rescue. | Left rail |
| **Macros** | Side panel. Record on any panel, edit, run, schedule, import and export. | Left rail, command bar, shortcut, Many phones, setup |
| **Audio routing** | Links between phones and this PC's audio devices, setup of the virtual camera and mic, and the key for OBS addresses. | Top bar, a panel's menu |

While input is linked to several phones or mapped to a game, that panel has a
dashed border and says so.

### Settings and shortcuts

Settings is a page with its own sections. Every
shortcut can be changed or removed in Settings, Shortcuts, except that pausing
always keeps a key. People can add their own to run a macro, type a text or
ask the agent. The defaults:

| Keys | Action |
| --- | --- |
| Ctrl+K | Open the command bar. |
| Ctrl+Alt+A | Show or hide the agent sidebar. |
| Ctrl+Alt+P | Pause or resume agents, macros, scripts. |
| Ctrl+Alt+T | Take over the selected device, or release it. |
| Ctrl+, | Open settings. |
| Ctrl+Alt+N | Open Connect. |
| F11 | Enter or leave fullscreen. |
| Esc | Close a menu or dialog; otherwise goes to the phone. |

Arrow keys move within tabs, filters, menus and steps. Shortcuts
work from anywhere in the window, also while typing or using a phone.

**Rule for every tool and page:** the "agent is never hidden" guarantees always
hold. An agent acting while you play or use many phones still shows its cursor,
its presence badge and its permission prompts, and Ctrl+Alt+P still pauses it.

**Platform rule:** full feature parity on Windows 10, Windows 11 and Linux
(x64). Windows 10 is not limited to a notice in camera mode: its virtual
camera uses the DirectShow filter backend, and its audio uses VB-Cable. Linux
uses v4l2loopback and PipeWire, with the app showing a notice and linking the
guide when either is missing.
