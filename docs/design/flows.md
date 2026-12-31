# Flows: see, debug and swap how a task is done

Status: **accepted**, 2026-12-28. Built so far: recordings of four real runs and mock-ups of the
viewer in [`flows/`](flows/). The idea is Luke's: developers should be able to watch how
Ghosthands works, swap parts, compare the results and share what works. What we ship are only the
official flows.

## What a flow is

A **behaviour tree**, as in Unreal Engine's AI editor. The loop from
[outcomes.md](outcomes.md) already is one:

```
Reach the goal                      try each until one works
├─ Remembered steps
├─ Small models                     repeat, at most 12 times
│  ├─ Read the screen
│  ├─ Goal met?                     yes: finished
│  ├─ List choices
│  ├─ Pick one                      try each until one is sure
│  │  ├─ d1-2B, needs 50%
│  │  └─ Qwen3.5-4B
│  └─ Do it
└─ Hand back to the agent
```

Why a tree and not free wiring as in Unreal's Blueprints: it has one running order, every piece
ends with "worked" or "didn't work", and there is always one active branch to show. Free wiring can
do more, but large graphs become hard to follow. If a real flow can't be written as a tree, we look
at this again.

## Pieces

| Kind | Pieces | Settings, for example |
| --- | --- | --- |
| Order | First that works, All in order, Repeat | Most rounds |
| Look | Read the screen, Read text in the picture | How to wait for a page |
| Decide | Goal met?, List choices, Decision model, Chat model | Model, how sure it must be |
| Do | Do it, Remembered steps, Go to a page | |
| End | Hand back | What the agent gets to see |

Each piece says what it needs and what it gives, for example "List choices" needs a screen and gives
choices. The editor offers only pieces that fit, and a flow that doesn't fit together doesn't start.

## What no flow can change

Pause, permissions, risk checks, phone limits, the visible cursor and the log sit **under** the
flow, in the hub. A flow asks for a tap the same way an agent does. So a bad flow can be slow or
wrong, but it can't act unseen or skip a question. The viewer shows this layer as a fixed base.

A flow also can't raise its own limits: most rounds, time and model calls have an upper bound that
the app sets.

## The library: a public repository, by pull request

Decided by Luke on 2026-12-28. Flows, new pieces and results live in a public GitHub repository of
their own. **Code is allowed. Only what was merged is on the website and in the app's library.** So
we need no accounts and no upload service: the name on a flow is the author of its pull request.

| In a pull request | What it is |
| --- | --- |
| Flow | A JSON file that names pieces and their settings |
| Piece | TypeScript with a list of what it needs, for example "a screen" or "a local model" |
| Page | What it is for, how it works, known limits |
| Result | Files the benchmark wrote, for flows that are already in |

A review makes this much safer than an open registry, but it doesn't catch everything. Two packs
in ComfyUI's official registry carried malware and were
[downloaded 790 times](https://blog.comfy.org/p/upscaler-4k-malicious-node-pack-post) before they
were removed, and n8n's community pieces have
[full access to the machine](https://docs.n8n.io/integrations/community-nodes/risks). So:

- **A piece gets only what it lists.** It runs in a process of its own, without files, network,
  adb or our keys. It receives its input and returns an answer. Taps still go through the hub.
  How to build that wall is open and needs its own ADR before the first foreign piece runs.
- **What was reviewed is what runs.** The app installs an exact version and checks its fingerprint.
  An update is a new pull request and never arrives by itself.
- **No packages from npm** in a piece at first. Most attacks come in that way.
- **Checks on pull requests never see a secret**, because they run a stranger's code.
- **Pulling back works.** A withdrawn version is marked in the repository, and the app stops it.
- Opening or installing a flow never starts it. A flow names a model, never where to send the
  screen. The app shows a flow's prompts before its first run.

Anyone can still run their own unmerged pieces on their own computer in a developer mode. The app
says clearly that nobody has reviewed them.

## Recording

Every run can be recorded: which piece ran, when, how long, what went in, what came out and why it
decided so. The format is in [`flows/runs/`](flows/runs/). One event per piece, one picture per read.

**A recording holds what was on the phone.** So it stays on the computer, is off for normal use,
is deleted after a set time and leaves out password fields and typed values. Sharing a flow or a
result never includes a recording. Sharing a recording is its own step, with a view of every
picture first.

## Viewer and debugger

| | First viewer | Later |
| --- | --- | --- |
| Watch | Active piece next to the phone, live | Several devices at once |
| Replay | Go back and forth through a run | Search: "all steps where d1 was unsure" |
| Understand | Choices, what was left out and why, how sure | |
| Compare | Two runs, where they first differ | Many runs with counts |
| Stop | Pause | Stop at a piece, or when a condition is true |
| Try again | | Ask only the model again, from a recorded screen |

**Going back only works for looking and thinking.** A tap can't be undone. From a recorded screen
one can ask another model "what would you have picked?", which needs no phone and is safe to repeat.
Running on from that point needs the phone brought back to that state first, so it is only offered
where a task can reset it. LangGraph has the same limit: after going back,
[steps run again and may give other answers](https://docs.langchain.com/oss/python/langgraph/use-time-travel).

This question from recorded screens is also the cheapest way to compare models: thousands of
decisions in minutes, on the same screens. Whole tasks on a phone then check the best few.

## Comparing and publishing

Uses the rules in [open-benchmark.md](open-benchmark.md): checks read the phone and not the model's
claim, every flow runs each task at least ten times, uncertainty stands next to every number, and
too few runs means no ranking. A result names the flow by a fingerprint of its file, plus models,
app version and device, so somebody else can run exactly the same.

The recordings show why. Waiting for the page took 14.2 s and 3 steps for airplane mode. Not
waiting took 6.5 s and 4 steps, one of them a tap on the wrong page. That is **one run each**, on an
emulator that was still busy after starting. It says that our wait is slow and that not waiting
causes mistakes. It doesn't say which one is better.

Results come as pull requests too, with every call in the file. A check in the repository tests that
the file is complete and matches a merged flow. Ours are marked "official" and get no better place
in a ranking.

## Turning today's code into pieces

The old code becomes pieces, but not all of it. Three groups:

| Group | Today | Becomes |
| --- | --- | --- |
| **How a task is done** | `achieve` and remembered ways, the picker, macros, `go_to` and maps, adapter actions and rules, games, the waits | Flows and pieces |
| **What can be done** | About 130 actions in the registry: tap, scroll, read, files, camera | Already have an id, an input schema and a kind of permission. One wrapper turns the suitable ones into pieces |
| **What must always hold** | Permissions, pause, risk, locks, cursor, log, connections, video, settings, updates | Stays code under the flows, in smaller modules |

Today there are several small engines that each run steps in their own way: replaying a way, the
picker's loop, macros, rules. **They become one.** That is the real gain: one place for waiting,
stopping, recording and errors, instead of several with different mistakes.

Moved one at a time, never all at once:

1. The picker's loop. The app doesn't use it yet, so nothing can break.
2. `achieve` with remembered ways.
3. Macros. Saved macros must keep working, so they are read as flows.
4. `go_to`, adapter actions, rules and games.
5. `hub.ts` (7,230 lines) gets smaller with every step. What is left is the safety layer, and it
   is split along ADR 0003's line between server and worker.

For each step the old tests stay and must pass, the old and the new way run the same tasks on the
emulator, and the old code is deleted in the same change. No two engines side by side for long.

Devices, their own abilities and our own engine: [device-adapters.md](device-adapters.md).

## Where it lives

- `src/shared/flows/`: the format and its checks, used by the app, the benchmark and the website.
- `src/main/flows/`: runs a flow through the hub. Replaces the fixed loop in `picker/run.ts`.
- `src/renderer/src/flows/`: viewer, later editor.
- The benchmark runs the same flow files as the app, so what is measured is what people use.

The viewer needs no new library. For the editor, React Flow is the obvious candidate (MIT). That
would be a new dependency, so it is decided when the editor starts.

## Order

1. Format, checks and recording. The fixed loop becomes the first flow, and must give the same
   results on the picker's test screens as before.
2. Viewer in the app: replay first, then live.
3. Asking other models from recorded screens, and comparing runs.
4. Changing settings and swapping pieces in place, without drawing.
5. Editor with drag and drop, breakpoints.
6. The wall around foreign pieces (own ADR), then the public repository and the website page.

Each step is useful if we stop there.

## Decided by Luke

- The viewer is a view inside the app, not a separate program.
- It has both views as two tabs of the same run: the timeline, and the tree from left to right.

In the app a recorded flow is called a run, because a recording there already is a video of the screen.

## Open question for Luke

1. What should the repository be called, and under which licence do people contribute? (Suggested:
   the licence of this repository for code, CC BY 4.0 for results.)
