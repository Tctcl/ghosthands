# Direction

Status: direction set with Luke, 2026-12-27. What exists today is in
[architecture.md](architecture.md); nothing here is a promise of a date.

Ghosthands is the gateway between AI agents and your devices. Any agent can use
them, and you always watch, steer and can stop it. It is free and open source
(MIT).

## What stays true

- **The agent is never hidden.** Every action is drawn, every capability in use
  is shown, and one key pauses everything.
- **You decide.** An agent proposes an action. Ghosthands decides whether it
  happens, from permissions you gave, and asks you when it must.
- **Any agent.** MCP first, plus the script API. Claude Code, Codex, OpenCode
  and Gemini CLI get the same tools, and nothing is built for one of them only.

## Devices

| Order | Device | State |
| --- | --- | --- |
| 1 | Android phones and emulators | In alpha; phones and emulators are the main device |
| 2 | Browser: your own Chrome, Edge or Firefox tabs, and browsers Ghosthands starts | Built as an early feature, off by default, with the extension in `extension/` ([design](design/browser-driver.md)) |
| 3 | Nintendo Switch | Code exists, off behind `SWITCH_ENABLED` |
| 4 | Desktop: apps on this computer | Built as an early feature, off by default, Windows only, helper in `native/desktop-helper/` ([design](design/desktop-driver.md)) |
| 5 | Anything, through drivers people write themselves | [Contract](adr/0002-device-driver-contract.md) in place for Android, browser and desktop; public driver API still open ([device adapters](design/device-adapters.md)) |

## Two modes

| | Local | Always on |
| --- | --- | --- |
| Where the core runs | On your PC, started by the app | On a server or in Docker |
| What the app is | The window onto it | One of several panes onto it |
| How you reach it | Same PC | A tunnel the core opens outwards |
| For | Most people | Agents that work while your PC is off |

[ADR 0001](adr/0001-headless-core.md) describes the split. Local stays the
default and needs no account and no server. The relay is self-hosted first.

## What "good" means

Measured, in this order when they conflict: safe, correct, then cheap and fast.

1. **Fewest tool calls.** One call can do several actions and returns the new
   state, so an agent rarely needs a separate look.
2. **Fewest tokens.** Text before pictures, changes before whole pages, short
   tool lists.
3. **Fastest actions.** Time from the call to the settled result.
4. **Parallel work.** Many browsers, apps and phones at once, one writer for each.
5. **Task mode, later.** An agent hands over a small task; a cheap or local
   model does the steps under the same permissions and drawing, and returns a
   short result with evidence.

## Benchmarks

We publish a number only with its runner, tasks and raw results, and we include
the cases we lose. A check reads the result from the device or server, never
from the agent's own claim. [open-benchmark.md](design/open-benchmark.md) has
the rules. Launch posts use these numbers and recordings of real runs. The
[brand voice](brand/README.md) applies there too.

## What we learn from others

Ideas, not code.

| From | Idea |
| --- | --- |
| [NOCA](https://arxiv.org/abs/2612.29645) | A model's output is a proposal. Actions name the observation they rest on. Actions are written down before they are sent, and an unclear one is looked into, never repeated |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Structured text snapshots with element references instead of pictures |
| [browser-use](https://github.com/browser-use/browser-use) | A numbered list of the elements an agent can act on |

## Not doing

- An agent of our own as the main product. Task mode is a tool other agents call.
- Hiding automation from websites, or solving captchas.
- A hosted service that can see your screens.
