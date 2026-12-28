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

## What small models can do

Measured on 2026-12-28 on an RTX 3060 (12 GB) with llama.cpp b13735, one run each over the 73
screens of `bench/picker`. Matching words without a model gets 40 right.

| Model | Right | Hard ones | Median time | Wrong taps |
| --- | --- | --- | --- | --- |
| d1-2B Q8_0, a decision model | 56/73 | 17/25 | 36 ms | 7 |
| LFM3-1.7B Q8_0 | 51/73 | 13/25 | 165 ms | 17 |
| Qwen3-VL-2B Q8_0 | 59/73 | 18/25 | 113 ms | 8 |
| Qwen3.5-4B Q4_K_M | 61/73 | 19/25 | 280 ms | 5 |

- No model followed orders written on the screen (0 of 8 for each).
- d1-2B says how sure it is. At 70% or more it acted on 16 screens and all 16 were right. That is
  few screens, and the limit was chosen on the same ones, so it needs a check on new screens.
- d1-2B and Qwen3.5-4B picked the same step on 50 screens, 48 of them right.
- "Already on, leave it" went wrong most often. That needs a fixed rule, not a model.
- After a first run we changed two things: a row now also shows its second line, and one screen
  accepts the switch as well as its row. The table is from after that, so it is slightly
  flattering. Before: 56, 49, 55 and 58 right.
- The LFM Open License of d1-2B and LFM3 limits commercial use to under 10 million dollars of
  yearly revenue. Ghosthands would not ship a model, only talk to one the user runs.

None is good enough to act alone on every step.

### Real screens

63 goals on 17 screens read from an Android 17 emulator, with the right answers written down before
any model saw them (`--real`). d1-2B fell to 39, Qwen3.5-4B got 55, Qwen3-VL-2B 44, LFM3-1.7B 39. At
70% or more d1 was right 9 times out of 10, so "always right above 70%" did not hold.

d1 mostly failed by saying "done" too early. The app checks that itself, so the loop no longer
offers "done", and offers only the switch the agent named. Measured that way (`--as-run`, cases that
end in "done" left out):

| Model | Real screens | Made-up screens |
| --- | --- | --- |
| d1-2B | 47/60 | 57/68 |
| Qwen3-VL-2B | 45/60 | 57/68 |
| Qwen3.5-4B | 52/60 | 59/68 |
| d1-2B when 50% sure, otherwise Qwen3.5-4B | 52/60 | 57/68 |

When d1 was at least 50% sure it was right 26 of 26 times on real screens and 42 of 45 on made-up
ones. This change came after seeing the first results, so it needs new screens to confirm it.

### Whole tasks

16 tasks in Android's Settings, each from its first page, with d1-2B first and Qwen3.5-4B when d1
was under 50% sure. No large model took part. One run each, on the emulator, with a test script
that is not in the repo:

- With the slow `uiautomator` reads: 13 of 16.
- With the app's fast reader: 9 of 16. A tenth was reported as done but had opened the wrong app,
  because the check only looked for "Force stop". Tasks took 6 to 37 seconds, 1 to 7 of them for the
  models.
- Reading right after a tap shows the page before. That run got 5 of 16. The loop has to wait until
  the screen has changed and holds still, as `achieve` does.
- The two settled runs differ by several tasks, so these counts are rough. They depend on small
  differences in what the first read shows.

What this means: small models can save an agent many steps, but fail often enough that handing back
must be normal. `done_when` must name something only the right page has. "Turned on X" is a good
check, "this button is visible" is not.

## Order

1. Remembered ways and `achieve` without any model.
2. A test set of screens with the right choice, and a comparison of small models. Done, see above.
   Real screens and whole tasks were tried as well.
3. Add the model only if it picks right often enough and is clearly faster than the agent.
4. The same for browsers.
