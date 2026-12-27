# Ideas list

Things we could build or improve, so nothing gets lost. An entry is not a promise.
Started 2026-12-27.

**How to use it.** Look here before choosing work. When no feature or bug is waiting,
take the best open entry from "Faster, cheaper, nicer". Add what you noticed at the end
of a session. Measure before and after, and write the result down, also when it was bad.

Gain and effort: S, M, L. "Sure" says how good the evidence is: measured, seen elsewhere, guess.

## Faster, cheaper, nicer

| Idea | Gain | Effort | Sure | How we'd know |
| --- | --- | --- | --- | --- |
| Measure our browser tools with a real model | L | M | Never done | Success, calls, malformed calls, tokens |
| Stop agents from sending the same thing twice, for example by warning when the same form is sent again | L | M | [Every failure of the last two rounds](research/browser-guide-2026-12-27.md) | Failures in bench/browser with a model |
| Test pages that remember what was done, as real sites do | M | S | The same | The same |
| Say how to wait for a page when the words aren't known: models guess them and wait in vain | S | S | Measured | "slow page" with a model |
| One question per task at the level Ask. YOLO light and YOLO are built | M | M | [93% are accepted](https://www.anthropic.com/engineering/claude-code-auto-mode) | Questions per task |
| Find risky steps by more than words: pictures, other languages | M | M | Known limit | A set of real buttons, missed and needless questions |
| Faster forms: 2.7 s against 1.1 s for Playwright MCP | M | S | Measured | bench/browser, "form" |
| Shorter cursor pause (200 ms) when several actions follow each other | M | S | Guess | The same, and it still has to be visible |
| Better rule for "the page has settled" | M | M | Guess | bench/browser, "slow page" |
| Long page: 624 tokens against 488 | S | S | Measured | bench/browser, "long page" |
| Show an open `<select>` list in the panel | S | M | Known limit | By hand |
| Fast phone pictures without a window (ffmpeg or native) | M | M | Guess | Time per picture against `screencap` |
| MCP version 2026-07-28: no sessions, new way to wait for the user | M | M | [Changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | Our agents still connect |

## Debt

| Idea | Gain | Effort | Note |
| --- | --- | --- | --- |
| Android behind the driver contract | L | L | `hub.ts` has 6,438 lines and knows phones directly |
| Split `src/main/index.ts` further | M | M | 2,961 lines |
| Try "built, not yet tested on hardware" features, or remove them | L | M | A long list in the README |
| Browser tests in CI | M | S | QUESTIONS 44 |
| The `commits` workflow fails to start on the release pull request | S | S | Cause unknown |
| README, website and tagline for more than one phone | L | M | After the first demo with two machines |

## New abilities

| Idea | Gain | Effort | Learned from |
| --- | --- | --- | --- |
| Agents say what they want, Ghosthands does the steps: known ways first | L | M | [Outcomes](design/outcomes.md) |
| Show remembered ways in Settings, next to the maps, and let the user delete one | M | S | [Outcomes](design/outcomes.md) |
| Remember ways in browsers too | L | M | [Outcomes](design/outcomes.md) |
| Share ways between people, without private content | M | L | [Shared knowledge](design/shared-knowledge.md) |
| A small local model picks the next step from a list, and hands back when stuck | L | M | [ScopeAct](https://arxiv.org/abs/2609.30186) |
| Remember steps that worked and repeat them after checking the screen | L | M | [MobiMem](https://arxiv.org/abs/2512.15784) |
| Server, worker and app as separate parts | L | L | [OpenClaw](https://docs.openclaw.ai/concepts/architecture), [UFO³](https://arxiv.org/abs/2511.11332) |
| Workers on several machines, paired once, each with its own key | L | L | OpenClaw, RustDesk |
| Whatever is plugged into a worker is available: phones, a Switch | L | M | The driver runs where the cable is |
| Levels for agents: Ask, YOLO light, YOLO | L | M | [ADR 0003](adr/0003-server-worker-app.md) |
| One task on 16 devices, with a table of results | L | L | AndroidWorld, MobileGUI-RL |
| Reset, look, act and reward for training | M | L | Gymnasium, AndroidEnv |
| Benchmarks and results from everyone | L | M | [Open benchmark](design/open-benchmark.md) |
| "Ways": what an agent could use for a task, what is signed in, what the user is using | L | M | UFO³ device profiles |
| Browsers that stay signed in | L | M | Playwright, own idea |
| Fill in a login without showing it to the agent | L | M | [1Password](https://www.1password.dev/agentic-autofill), [Proton Pass](https://developer.proton.me/pass-cli/guides/ai-agents) |
| Copy text and files between devices | M | M | KDE Connect, LocalSend |
| Your own Chrome tabs | L | L | Playwright extension: tab groups, one owner per tab |
| Sign-in windows | M | M | Known limit |
| Desktop: controls first, real mouse second | L | L | [Cua](https://cua.ai/blog/inside-windows-computer-use), Hybrid Computer Use |
| Desktop in a session of its own | L | L | [Microsoft](https://github.com/microsoft/mxc/blob/main/docs/backends/isolation-session/availability.md), still on preview APIs |
| A browser that goes online through another of your devices | M | M | [Tailscale exit nodes](https://tailscale.com/kb/1103/exit-nodes). Our gate is already a proxy |
| A worker on the phone itself, without a PC | L | L | OpenClaw nodes |
| A real USB device on another machine | S | L | [USB/IP](https://github.com/vadimgrn/usbip-win2). Only where a driver at the cable isn't enough |

## Tools we looked at

| Tool | Worth learning | Watch out |
| --- | --- | --- |
| OpenClaw | Gateway, clients and nodes; approval for each new device | Removing only the pairing leaves the device's key valid. One gateway is one circle of trust |
| UFO³ (MIT) | Devices say what they can do; a lost device frees its task | No described security. 70.9% task success in its own test |
| RustDesk (AGPL-3.0) | Direct connection first, relay as fallback; relay you can host yourself | Ideas only. Its code doesn't fit our MIT licence |
| iroh (MIT or Apache-2.0) | Devices found by key, encrypted end to end, own relay, Node and Kotlin packages | Public relays are for testing only |
| Tailscale | Many people have it already; exit nodes | Needs an account or an own control server |
| Sunshine, Moonlight, Apollo (GPL-3.0) | Hardware encoding, virtual displays | Ideas only |
| KDE Connect | Pairing by asking on the other device | Android limits clipboard access |
| Proton Pass CLI | A token per agent: chosen items, an end date, a reason for each read | Licence not found yet |
| NOCA, Hybrid Computer Use, Cua Driver | See [direction](direction.md) and the rows above | Their numbers are their own |

Not looked at closely yet: Parsec, Home Assistant, NetBird, headscale, LocalSend, VirtualHere,
UFO²'s Windows driver and Vercel's agent-desktop.
