# Open questions

Decisions still open, and guesses made during setup. Each has the choice taken
for now.

## Open

1. **Bundling adb.** scrcpy's Windows release ships adb, but Google's
   platform-tools terms restrict redistribution. **For now:** use the user's
   adb, found through `ADB_PATH`, the Android SDK or `PATH` (phase 2). **Lean:** if none is found, offer to download
   platform-tools from Google on first run after showing Google's terms, like
   Android Studio does. Worth checking the terms properly before choosing.
2. **Code signing.** Unsigned Windows installers trigger SmartScreen warnings,
   and macOS needs a paid Apple developer account for notarisation. **For
   now:** nothing. Options: unsigned builds with a note, SignPath's free
   signing for open-source projects (Windows), or skipping macOS builds at
   first.
3. **Platforms for 1.0.** **Decided with Luke (see below):** Windows 10,
   Windows 11 and Linux (x64). macOS is not supported yet, but it is possible
   and contributions are welcome; no macOS builds are made. There is no iOS
   app; "Ghosthands for Android", an on-device app using an accessibility
   service, is a post-1.0 idea. **For now:** CI builds on Linux; the code
   avoids platform-specific paths.
4. **MCP transport.** Streamable HTTP on `127.0.0.1` with a token per agent,
   plus a stdio bridge for clients that only start local commands.
   **To check:** which clients (Claude Desktop, Codex, opencode) handle remote
   HTTP servers with custom headers well enough to skip the bridge.
5. **Decoding while minimised.** Plan: a hidden window with
   `backgroundThrottling: false` decodes video for agents. **To check:** how
   reliable that is on each OS, and its CPU and GPU cost with several streams.
6. **Borrowing from JuanCF/scrcpy-mcp.** It's MIT and already solves the
   scrcpy protocol, finding the server version and a Samsung launch bug.
   **Plan:** copy specific modules with attribution in NOTICE, not a fork.
   Maybe open an issue there to say hello and credit them.

## Choices made during setup

7. **UI framework:** React 19 with electron-vite. Alternatives were Svelte or
   Solid. React has the most help available and suits the tile-heavy UI.
8. **Fonts are bundled** (`@fontsource-variable/*`) instead of loaded from
   Google Fonts, so the app works offline and loads no third-party URLs.
9. **Electron's binary.** Electron 45 has no install script any more, and
   electron-vite doesn't download the binary itself. So `pnpm dev` and
   `pnpm preview` run `install-electron` first, which downloads it once
   (about 100 MB) and skips it after that. CI never needs it.
   `pnpm-workspace.yaml` only denies esbuild's install script, which isn't
   needed.
10. **Device list polls** `adb devices -l` every 2 s. Phase 2 kept polling;
    `adb track-devices` can come with phase 3, when agents need instant
    connect and disconnect events.
11. **Release workflow** runs release-please (changelog, tags), then builds
    the Windows and Linux installers on a release and attaches them with
    checksums. The installers are configured; the first release is pending.
12. **Engines:** `"node": ">=26.15.0"` because this is an app, not a library,
    so only contributors need Node.

## Phase 2

13. **scrcpy version.** Pinned to 5.1 (released 2026-12-11), the latest. Its
    protocol has a *session* header (frame size on every encoder restart)
    that older versions don't have, so the parser follows 5.1 exactly.
    Updating scrcpy means updating `scrcpy-server.json` and checking the
    protocol in `src/main/scrcpy/`.
14. **Leftover port forwards after a crash.** On a normal quit every session
    removes its `adb forward`. If the app is killed, the forward stays in the
    adb server (the scrcpy server on the phone still exits). It's harmless,
    but it piles up. Option: remember the ports in the app's data folder and
    remove them on the next start.
15. **Tested so far:** on an Android 17 emulator, the live screen, fitting it
    to the window, Back, Home, Recents, and cleanup on quit. **Not tested by
    me, tested by Luke on a Pixel 7 Pro:** touch, drag, scroll and typing.
    **Not tested yet:** rotation. The
    encoders for those messages are unit-tested against scrcpy 5.1's
    byte layout.
16. **Slow first frame on the emulator.** The emulator took about 20 s to
    show the first frame (software encoding). Real phones are usually
    under a second. If it's slow on phones too, show progress or lower the
    first-frame size.
17. **Your phone was attached during testing** (Pixel 7 Pro). The app no
    longer starts a screen by itself, so it wasn't touched: nothing was
    pushed to it.

## Clipboard and macros

18. **Clipboard is explicit, both ways.** Ctrl+V in a screen reads the PC
    clipboard (in the main process, never the window) and pastes it on the
    phone. Ctrl+C and Ctrl+X copy or cut the phone's selection to the PC.
    Automatic clipboard sync stays off, so nothing on either clipboard moves
    unless the user presses the keys. **Decided:** agents and scripts get
    clipboard access only behind a separate "clipboard" permission with its
    own prompt; the PC clipboard is never exposed to agents. **Tested:** works
    on a Pixel 7 Pro (confirmed by Luke, 2026-12-21).
19. **Macros come after phase 3**, because their reliable form needs
    `ui_tree` (to tap elements by text or id instead of position) and the
    action log (so agents can save what they just did). **Decided:** built
    properly, with steps targeting UI-tree elements and position as fallback.
20. **Agent-saved macros** run at once, clearly marked as made by that agent,
    rather than waiting for a separate approval step.

## Website (site/ for tctcl.de)

21. **Resolved:** Ghosthands is live at https://tctcl.de/apps/ghosthands/ (English and German, all eight pages). Original note: **Not registered on tctcl.de yet.** tctcl.de builds only the projects in
    its `projects.json`, and `TCTCL_LOCAL_PROJECTS` only swaps the source of
    a listed project. Ghosthands isn't listed, so the preview build passed
    but rendered no Ghosthands pages. **To do (in tctcl.de, not here):** add
    `{ "repo": "Tctcl/ghosthands", "ref": "<commit>" }`, then rerun
    `TCTCL_LOCAL_PROJECTS="Tctcl/ghosthands=../ghosthands" pnpm build` to
    check how the pages render.
22. **`order` in project.json** is 10, a placeholder. Which position should
    Ghosthands have among the apps? Only cake is listed as an app today.
23. **Resolved:** both hero buttons and the app icon render on the live site. Original note: **Hero buttons.** The landing page uses Starlight's hero `actions` with
    `icon: right-arrow` and `variant: minimal`. Both are standard Starlight
    options, but I haven't seen them render on tctcl.de (see 21).
24. **Platforms on the pages** say what's known: Windows 10, Windows 11 and
    Linux (x64), with full feature parity. macOS is not supported yet. The
    installers are configured; the first release is pending, so the pages do
    not link downloads until it is published.
25. **"Unlock" is on the banned word list**, so the getting-started page
    says "get past the lock screen" for a phone's lock screen. The app's
    own error text still says "Unlock the phone"; the rule is for the site
    only.
26. **UI labels stay English on German pages** (Back, Home, Recents, Try
    again, Unauthorized), because the app has no German UI.

## Phase 3

27. **Tested without you:** the access checks (no token 401, unknown token
    401, browser Origin 403), tools/list, list_devices, a screenshot call that
    opened the emulator's screen by itself and showed the permission prompt,
    the 50 s "pending" answer, and the UI tree parser on a real dump.
    **Needs you:** click Allow, then check screenshots, ui_tree, tap, swipe,
    type_text, key, launch_app and the cursors drawn on the screen. Your PC was
    locked, and only a click can grant permission.
28. **Pause shortcut** is Ctrl+Alt+P, registered system-wide while the app
    runs. Change it if it clashes with something you use.
29. **MCP port** 47110 by default (`GHOSTHANDS_MCP_PORT`).
30. **New dependency:** `@modelcontextprotocol/sdk` 1.32.3, for the server.
31. **Not built yet:** the stdio bridge for clients that only start local
    commands; per-device read-only; tray icon.
32. **Resolved:** the tctcl.de pages and website describe agents, scripts,
    macros and the current status.

## Modes

33. **Mode switch (Agents, Grid, Use, Camera and audio, Games)** is built for
    all five modes. Grid with rooms and the many-phone grid, Games mode, and the
    camera core (Linux virtual camera, VB-Cable/PipeWire audio) work today but
    are untested on real hardware; the Windows virtual camera comes with the
    native helper. **Open:** what the game tools for agents should be (key
    mapping, macros, maybe a faster frame stream).

## Script API

34. **Built:** a plain HTTP API next to MCP for scripts written by agents or
    users (a cron job, a Python script, a CI test) at
    `http://127.0.0.1:<port>/api/v1/...`, with the same token, one endpoint
    per tool, a caller name in an `X-Ghosthands-Agent` header, and an OpenAPI
    file in `docs/api/openapi.yaml`. Scripts get their own colour, cursor,
    permission prompts, activity entries and action log lines per name.
35. **Built, unpublished:** ready-to-use SDKs for the script API in a pnpm
    workspace: `packages/sdk-ts` (TypeScript) and `packages/sdk-python`
    (Python), thin, typed and built on the OpenAPI file. The packages are
    not published to npm or PyPI yet; the SDKs take the token as an argument
    or from `GHOSTHANDS_TOKEN`.

## Virtual camera and audio

36. **Decided (2026-12-21, corrected).** Full feature parity on Windows 10,
    Windows 11 and Linux (x64). The Camera, mic, speaker mode uses a virtual
    camera on every platform, with a different backend per OS:
    - **Windows 11:** the built-in virtual camera API (Media Foundation,
      `MFCreateVirtualCamera`), so there is no third-party camera driver.
    - **Windows 10:** a DirectShow virtual camera filter (OBS-style),
      registered with admin rights once at install. Media Foundation-only
      apps such as the Windows Camera app will not see it.
    - **Linux:** v4l2loopback. The user installs it; if it is missing, the
      app shows a notice and links the guide at
      https://tctcl.de/apps/ghosthands/docs/camera-and-audio/.
    Audio (phone microphone as a PC microphone, PC/phone audio routing) uses
    VB-Cable by VB-Audio on Windows and PipeWire virtual devices on Linux,
    installed by the user. Ghosthands never bundles or installs a driver. If
    the backend is missing, the mode shows a notice with a link to
    https://tctcl.de/apps/ghosthands/docs/camera-and-audio/.
    **Rejected:**
    - `mycrl/vcam`: archived, and its OBS-derived code is labelled MIT while
      OBS is GPL-2.0; DirectShow only.
    - `VirtualDrivers/Virtual-Audio-Driver`: beta, and requires Windows test
      signing.
    **Why:** Windows 11's built-in virtual camera API means no third-party
    driver there; Windows 10 has no Media Foundation virtual camera API, so
    it uses a DirectShow filter registered once at install; Linux uses
    v4l2loopback and PipeWire, which users install themselves. VB-Cable is
    signed and free for you to install, but its licence does not allow other
    apps to bundle it, so you install it yourself.

## Decided with Luke, 2026-12-21

- **adb (#1):** if no adb is found, offer a one-click download of Google's
  platform-tools into the app's data folder after showing Google's terms
  once. Never bundle adb.
- **Signing (#2):** apply to SignPath Foundation's free signing for
  open-source projects; installers stay unsigned until approved. The release
  workflow has a TODO for it; Windows builds show the SmartScreen warning
  until then.
- **Platforms (#3):** Windows 10, Windows 11 and Linux (x64) for 1.0. macOS
  is not supported yet: Ghosthands is an Electron app, so a macOS build is
  possible, and contributions are welcome, but no macOS build is made. No
  iOS app. "Ghosthands for Android", an on-device app using an accessibility
  service, is a post-1.0 idea.
- **Platform parity:** full feature parity on Windows 10, Windows 11 and
  Linux (x64). Virtual camera backends: Windows 11 uses
  `MFCreateVirtualCamera`; Windows 10 uses a DirectShow virtual camera filter
  (OBS-style, registered with admin rights once at install; Media
  Foundation-only apps such as the Windows Camera app will not see it); Linux
  uses v4l2loopback (the user installs it, and the app shows a notice and
  links the guide). Audio: VB-Cable on Windows, PipeWire virtual devices on
  Linux.
- **Scripts (#34):** treated exactly like agents: a colour, a cursor,
  permission prompts and activity entries per script name.
- **Macros (#19):** built properly, steps targeting UI-tree elements with
  position as fallback, after the UI tree work.
- **Agent-saved macros (#20):** run at once, clearly marked as made by that
  agent (not drafts).
- **Clipboard for agents and scripts (#18):** yes, behind a separate
  "clipboard" permission with its own prompt. The PC clipboard is never
  exposed to agents.
- **Tagline:** both, by place. Headline "Your phone, on your PC." on the
  website and README; "Use, automate and play your Android phone from your
  PC." as the descriptive line and on the docs card.
- **Release scope (decided 2026-12-23): 1.0 is Android only; after it, devices
  ship one per minor release, each its own launch.** Switch is first (1.1),
  then the other device kinds below as later minors. There is no monolithic 2.0.
  The Switch code already in the tree stays — it is gated off by the
  `SWITCH_ENABLED` flag in `src/shared/features.ts` and turned on for its
  release after testing on real hardware. Note: the browser now goes first;
  see 37.
- **Devices after 1.0 (one per minor, each a launch):** Nintendo Switch on
  Atmosphere first (sys-botbase, SysDVR, automatic install and update of
  Atmosphere and Hekate from official releases; never sigpatches, key handling
  or game installers), then more device kinds via drivers — each gives a video
  source and an input sink, with an optional UI tree: adb devices (TV, Quest,
  retro handhelds), PCs via a small device agent, PlayStation via chiaki-ng
  (separate process, AGPL), Xbox via Greenlight, 3DS, Vita, and HDMI capture
  plus an RP2040 HID kit. Online-play automation carries a ban warning. Note:
  the browser now goes first; see 37.
- **Android feature release (a later 1.x): bootloader and recovery wizard for
  Pixels.** State check; unlock with a typed confirmation and a full-wipe
  warning; factory images after showing Google's terms; Magisk from official
  releases; restore stock; re-root after OTA. Repair through `adb sideload` of a
  signed OTA on locked phones keeping data, and factory flash without wipe on
  unlocked phones. Agents read state only. Every flash, unlock or wipe needs a
  user click every time, never always-allow.
- **Post-1.0 rescue extras:** Pico HID playback and microphone speech-to-text
  feedback.
- **Ghosthands for Android:** an on-device app using an accessibility
  service, post-1.0. No iOS app.

## Gateway direction (2026-12-27)

Raised by [docs/direction.md](docs/direction.md) and the two accepted ADRs.

37. **Resolved (2026-12-27):** 1.0 is Android only. Then the browser, developed
    behind a flag, then the Nintendo Switch, then desktop, then drivers by others.
    Original note: **Release order.** "Decided with Luke" above says 1.0 is
    Android only and the Switch comes first after it. The new direction puts the
    browser next. **For now:** 1.0 stays Android only, the browser is developed
    behind a flag, and the Switch moves behind it. **Needs a yes**, because it
    replaces a decision.
38. **Resolved (2026-12-27):** watched is the default; recorded is opt-in per
    agent and device and never the default; pause wins over both; a pane can join
    at any time. Original note: **Never hidden without a window.** ADR 0001
    proposes "watched" as the default and "recorded" as a choice per agent and
    device. **For now:** watched only.
39. **Rules in AGENTS.md.** ADR 0001 is accepted. It lists the lines that would
    change; each line changes with the change that needs it.
40. **Resolved (2026-12-27):** we build our own extension in this repo, loaded
    unpacked during development and published when it is ready for users.
    Chrome's remote debugging setting is only for the spike and internal tests,
    never for users. Original note: **Own Chrome tabs.** An extension limits an
    agent to tabs the user hands over, but has to be published and maintained.
    **Lean:** extension.
41. **Resolved (2026-12-27):** the relay is self-hosted first. A public relay is
    a separate decision with its own ADR and security review, and nothing ships
    with a relay before the relay's own ADR. Original note: **Who runs the
    relay?** A public one costs money and carries responsibility, even if it
    can't read the data. **Lean:** self-hosted first.
42. **Resolved (2026-12-27): using a managed browser yourself.** Users click and type in
    the panel. That takes the browser from its agent, which goes on two seconds after
    the last input, as on a phone. "Keep control" holds it for longer, for example to
    sign in. The agent has to look again afterwards.
43. **Resolved (2026-12-27):** private addresses (10.0.0.0/8, 172.16.0.0/12,
    192.168.0.0/16) open only after the normal question per site, which shows the
    exact address, without wildcards. This computer (localhost, 127.0.0.0/8, ::1)
    and link-local addresses (169.254.0.0/16, fe80::/10) are always blocked. IPv6
    addresses in fc00::/7 can be a home network, so they count as one. Original
    note: **Addresses in the home network.** An agent may open a router or a local
    server after you allow that site.
44. **Resolved (2026-12-30): real-browser tests in CI.** The `browser` job in
    `.github/workflows/gates.yml` runs `pnpm test:browser` on `windows-latest` with the
    installed Chrome, on each pull request and push to `main`. Locally it is still
    `pnpm test:browser`. Originally decided 2026-12-27: needed before the first release
    with the browser, as a job with Chrome on the runner, for each pull request or
    nightly.
45. **Resolved (2026-12-27): saying yes to a page's question.** The dialog comes to the
    agent with its kind, message and an id. The agent answers with its next call, which
    only counts for that dialog and a state that saw it. Without an answer it is Cancel:
    after two minutes, on pause, and when the agent goes elsewhere. Frames from other
    sites get Cancel at once. You are asked before OK when the click before it was
    risky, when the dialog's own words are, and always before a text is entered. Dialogs
    that ask for a password or a card number can only be answered by you. A plain
    message is closed by itself and reported. Every dialog and answer is in the log.
