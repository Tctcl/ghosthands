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
3. **Platforms for 1.0.** Windows first (it's what I use), then Linux, then
   macOS? **For now:** CI builds on Linux; the code avoids platform-specific
   paths.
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
11. **Release workflow** only runs release-please (changelog, tags) for now.
    Installer builds come with packaging in phase 6.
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
    unless the user presses the keys. Agents (phase 3) get no clipboard access
    unless we decide otherwise. **Tested:** works on a Pixel 7 Pro
    (confirmed by Luke, 2026-12-21).
19. **Macros come after phase 3**, because their reliable form needs
    `ui_tree` (to tap elements by text or id instead of position) and the
    action log (so agents can save what they just did). **Could ship
    earlier:** position-only recording and replay by the user. It's simpler,
    but it breaks when the screen layout changes. **Lean:** wait and do it
    properly.
20. **Agent-saved macros are drafts** that the user approves once before they
    can run. **Alternative:** let them run at once but mark them. **Lean:**
    approval, since a macro replays input without the agent looking.

## Website (site/ for tctcl.de)

21. **Not registered on tctcl.de yet.** tctcl.de builds only the projects in
    its `projects.json`, and `TCTCL_LOCAL_PROJECTS` only swaps the source of
    a listed project. Ghosthands isn't listed, so the preview build passed
    but rendered no Ghosthands pages. **To do (in tctcl.de, not here):** add
    `{ "repo": "Tctcl/ghosthands", "ref": "<commit>" }`, then rerun
    `TCTCL_LOCAL_PROJECTS="Tctcl/ghosthands=../ghosthands" pnpm build` to
    check how the pages render.
22. **`order` in project.json** is 10, a placeholder. Which position should
    Ghosthands have among the apps? Only cake is listed as an app today.
23. **Hero buttons.** The landing page uses Starlight's hero `actions` with
    `icon: right-arrow` and `variant: minimal`. Both are standard Starlight
    options, but I haven't seen them render on tctcl.de (see 21).
24. **Platforms on the pages** say what's known: run on Windows, built in CI
    on Linux, macOS and Linux untested. No installers or download links,
    because the repo has none (the release workflow only runs
    release-please).
25. **"Unlock" is on the banned word list**, so the getting-started page
    says "get past the lock screen" for a phone's lock screen. The app's
    own error text still says "Unlock the phone"; the rule is for the site
    only.
26. **UI labels stay English on German pages** (Back, Home, Recents, Try
    again, Unauthorized), because the app has no German UI.
