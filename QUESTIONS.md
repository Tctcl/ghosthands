# Open questions

Decisions still open, and guesses made during setup. Each has the choice taken
for now.

## Open

1. **Bundling adb.** scrcpy's Windows release ships adb, but Google's
   platform-tools terms restrict redistribution. **For now:** use the user's
   adb (`PATH` or `ADB_PATH`). **Lean:** if none is found, offer to download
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
10. **Device list polls** `adb devices -l` every 2 s in phase 1. Phase 2 moves
    to `adb track-devices`.
11. **Release workflow** only runs release-please (changelog, tags) for now.
    Installer builds come with packaging in phase 6.
12. **Engines:** `"node": ">=26.15.0"` because this is an app, not a library,
    so only contributors need Node.
