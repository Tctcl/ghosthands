# Agents say what they want, Ghosthands does the steps

Status: remembered ways are built for Android, tried on an emulator, not yet on a real phone
(2026-12-27). The local model picks from a list in tests only. The idea is Luke's: an agent should use a phone as people do. It
thinks "I want this result", and the app does as much as it can by itself.

## One call

`achieve({ goal, done_when, values })`, for example goal "dark mode is on", done_when "the switch
Dark theme is on". `values` holds every text that may be typed. Ghosthands tries the cheapest
way first:

1. **Known way.** Open an app, walk with `go_to`, an adapter's action, a macro. No model.
2. **Remembered way.** The steps that worked for this goal before, each checked against the
   screen before it runs. No model.
3. **Small local model.** Ghosthands lists what can be done on this screen. The model only picks
   a number from that list, or says "done" or "stuck".
4. **Back to the agent,** with what was done, what is on the screen and why it stopped.

What works in 3 or 4 becomes a remembered way, so the same thing costs less each time.

## Rules

- The small model never makes up text, coordinates or addresses. It picks from the list.
- Code decides whether it is stuck: the same screen again, no progress, or more than 12 steps.
- Code checks `done_when` against the screen. A model saying "done" isn't enough.
- Risky steps, levels, pause, cursor and log work as for every other step. A remembered way
  never skips a question.
- The model is optional. Without one, step 3 is left out.
- It runs on the owner's computer: a server the owner already has (an OpenAI-compatible address on
  this computer), later one that Ghosthands downloads when asked. Screens don't leave the computer.

## Why we think it works

| Source | What it did | Result, by its own account |
| --- | --- | --- |
| [ScopeAct](https://arxiv.org/abs/2609.30186) | A large model sets subgoals, a small one picks from a list | 5.3 instead of 28.1 large calls per task, 98 s instead of 235 s, 96.3% instead of 88.8% success |
| The same, without going back to the large model when stuck | | 60.3% success |
| [MobiMem](https://arxiv.org/abs/2512.15784) | Repeats remembered steps after checking the screen | 37.5 to 77.3% of steps reused |
| [UI-Voyager](https://huggingface.co/MarsXL/UI-Voyager), 4B, MIT | A small model does whole tasks alone | 81.0% on AndroidWorld |

ScopeAct's small model ran in the cloud. How well a model on a home graphics card picks is open,
and is the first thing to measure.

## What the emulator showed

Turning on dark mode, learned once and repeated on Android 17: 6 of 6, with the app closed, left
open on another page, and with dark mode already on. The first tries failed in ways no made-up
screen had: a moment between pages with only the status bar, an app that reopens where it was
left, pages that fill up in parts. So try new steps on a real Android, not only in tests.

The picker's test set has 73 screens. Matching words without a model gets 37 right, 3 of the 25
hard ones. A model has to beat that clearly.

## Order

1. Remembered ways and `achieve` without any model.
2. A test set of screens with the right choice, taken from our own runs. Compare two or three
   small models: right choices, time per choice, memory.
3. Add the model only if it picks right often enough and is clearly faster than the agent.
4. The same for browsers.
