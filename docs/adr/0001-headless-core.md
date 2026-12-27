# ADR 0001: A core without a window

Status: **accepted**, 2026-12-27.

## Context

The Electron main process is the hub. That ties every agent to a desktop
window, so nothing can run on a server and a second kind of device would grow
the same process.

What the code looks like today:

- Only `index.ts`, `presence/`, `diagnostics/`, `looks/ipc.ts`, `usage/ipc.ts` and
  `helpers/locked-room.ts` import Electron. The hub, MCP server, scrcpy, macros,
  adapters and recognition don't.
- `src/main/index.ts` (3,664 lines) is where everything is wired together. That
  is the real coupling.
- `AgentHub` (6,409 lines) already takes its needs through `HubDeps`.
- **Screenshots come from the window.** The hub sends a capture request and the
  renderer, which decodes the video, answers. Node has no `VideoDecoder`, so a
  core without a window has no pictures today.
- Secrets use Electron's `safeStorage`. Helpers written by agents run in a
  Chromium sandbox (`LockedRoom`).

## Decision

**`ghosthands-core` is a Node program without Electron. The app is a client of it.**

| Core owns | App (a pane) owns |
| --- | --- |
| Device drivers, adb, sockets | Drawing: screens, cursors, badges |
| MCP server and script API | Permission prompts and the user's clicks |
| Permissions, pause, control state | Tray, shortcuts, notifications, updates |
| Action log, macros, adapters, knowledge | Decoding video |
| The relay connection | The PC's clipboard, file pickers |

### One protocol, two transports

Typed messages, checked with zod on both sides, with video as binary frames.

- **Local: a private channel, no listening address.** The app starts the core as
  a child (`utilityProcess`) and talks over its message port. The core ends with
  the app, as now.
- **Always on: a tunnel** the core opens outwards to a relay. Panes pair with
  the core once and encrypt end to end, so the relay passes on data it can't read.

The local choice is about safety. Agents such as Claude Code usually have a
shell under the user's own account. If approvals came in over a local socket
with a key on disk, that agent could read the key and approve itself. A channel
only the app holds has no address and no key to steal. For the same reason,
**an agent token can never answer a prompt, resume a pause or change a
permission**, and an always-on core should run under another account or in a
container that its agents can't enter.

### What replaces Electron in the core

| Need | With a pane | Without a pane |
| --- | --- | --- |
| Screenshot of a phone | The pane's decoder, as now | `adb exec-out screencap` (slower) |
| Screenshot of a browser | The browser itself | The same |
| Secrets | The app's `safeStorage` | Token hashes only; a token is shown once |
| Agent-written helpers | `LockedRoom` in the app | Off, with a clear message |

ffmpeg would give fast pictures without a pane. It is a new dependency, so it
waits until `screencap` is measured and found too slow.

### Never hidden, without a window

Today an agent can only act on a screen that is open in the window. The rule
for the core: **no action without a watcher or a recording the user chose.**

- **Watched (default):** at least one pane is connected and showing the target.
  When the last one leaves, agents stop before their next action.
- **Recorded:** the user turns it on for one agent on one device. Every action is
  recorded with a picture and can be played back, a pane can join at any time,
  and anything that needs a click waits or fails. It is opt-in per agent and
  device, and never the default.

Looking follows the same rule as acting: it needs a pane or recorded mode.
Where the core asks whether a target is watched, recorded mode counts as yes.

Pause is state in the core and wins over both, for looking too. It survives a restart, and
losing the relay does not lift it.

## Rules in AGENTS.md this would change

The wording changes in the change that needs it:

- "Only the main process runs adb or opens sockets" becomes "only the core".
- "Screens start only when the user asks" stays, with the user's pane or a
  permission as the asker.
- "Never hidden" gains the watched and recorded rule above.

Unchanged: MCP on `127.0.0.1` with a token for each agent, the renderer's
security settings, config read in one module, no secrets in the repo. The relay
carries panes, not MCP. Reaching MCP from another machine needs its own ADR.

## Steps

Each one ships by itself and can be undone.

1. **Boundary.** Move the wiring out of `index.ts` into `createCore(deps)`, still in
   the main process. A check fails the build if core code imports Electron. No
   change for users.
2. **Protocol.** The app uses the core only through the typed messages.
3. **Own process.** The core moves to a `utilityProcess`. This comes after the
   managed browser v0.
4. **Without a window.** A command that starts the core alone, then Docker.
5. **Relay and pairing.** The relay is self-hosted first. A public relay is a
   separate decision with its own ADR and security review. Nothing ships with a
   relay before the relay's own ADR.

Browser work can start after step 1. Screenshots through `adb exec-out
screencap` are fine for now.

## Alternatives

- **Keep Electron and run it on a virtual display.** Quick, but a server would
  carry a whole desktop app, and the hub stays tied to the window.
- **Local core as a background service on a socket.** Agents could go on with the
  app closed, but it opens the self-approval hole above.
- **Rewrite the core in Rust or Go.** Loses the tested TypeScript hub for no
  measured gain.

## Cost

- Video crosses one more process. Measure before and after step 3: time to
  first frame, delay from touch to picture, CPU with four screens. Step 3 stops
  if it is clearly worse.
- Two kinds of clients means the protocol needs versions from its first release.
