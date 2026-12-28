# Flows: see, debug and swap how a task is done

Status: **proposed**, 2026-12-28. Built so far: recordings of four real runs and mock-ups of the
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

Why a tree and not free wiring as in Unreal's Blueprints: it reads from top to bottom, every piece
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

## Shared flows are data, not code

A flow is a small JSON file that names known pieces and their settings. It holds no scripts, no
commands, no addresses and no prompts that are run as code. This is the most important decision
here, because others show what happens otherwise:

- Two packs in ComfyUI's official registry carried malware and were
  [downloaded 790 times](https://blog.comfy.org/p/upscaler-4k-malicious-node-pack-post) before they
  were removed.
- n8n warns that its community pieces have
  [full access to the machine](https://docs.n8n.io/integrations/community-nodes/risks).

Consequences:

- A new kind of piece is code, so it comes as a pull request and ships with the app.
- A flow names a model ("d1-2B, this checksum"), never where to send the screen. The owner decides
  which server on their own computer answers. Screens don't leave the computer because of a flow.
- Prompts in a shared flow are other people's text. They can make a model choose badly, so the list
  of choices and the layer above still apply, and the app shows the prompt before the first run.
- Opening a flow never starts it.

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

The library starts as a public repository of flow files, each with a page that says what it is for.
Results go to the service planned in open-benchmark.md. Ours are marked "official" and get no
better place in a ranking.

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
6. Library and public results.

Each step is useful if we stop there.

## Open questions for Luke

1. Is this a view inside the app (suggested), or a separate program for developers?
2. Tree in the centre or timeline in the centre? Both mock-ups use the same recordings.
3. May people share prompts inside flows from the start, or only settings and models at first?
   (Suggested: only settings and models, prompts once the app can show them well.)
