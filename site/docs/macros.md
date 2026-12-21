---
title: Macros
description: Record a sequence of steps on your phone, edit it, and replay it from the app, MCP or the script API.
sidebar:
  order: 9
  label: Macros
---

A macro is a saved sequence of steps that replays on a device. Record one in the app to automate a chore, or save
one from an agent so it doesn't spend a screenshot and a decision on every tap of a task it has done before.

Nothing about macros is hidden. A running macro goes through the same hub as an agent action: it needs control
permission when an agent or script runs it, draws a cursor labelled with the macro's name, follows the pause button
and Ctrl+Alt+P, waits for the device lock, and writes one line to the action log. Typed text is never written to the
log, only its length.

## Steps

Each step aims at what to touch rather than a fixed pixel, so it still works on another screen size or after a
notification:

| Step         | What it does                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `tap`        | Taps a UI-tree element by resource id, text, content description or class, with a position fallback.         |
| `swipe`      | Swipes between two positions as fractions of the screen, with an optional element target at the start.       |
| `type`       | Types text. It may contain `{{name}}` placeholders filled from `params` when the macro runs.                 |
| `key`        | Presses a key such as `back`, `home`, `enter` or `backspace`.                                                |
| `wait`       | Pauses for a number of milliseconds.                                                                         |
| `launch_app` | Opens an app by package name.                                                                                |

Positions are stored as fractions of the screen from 0 to 1, so they replay correctly on any resolution. Tap and
swipe targets are matched against a fresh `ui_tree` before the step runs. If the element isn't found, the stored
position is used.

No shell commands, no file access and no clipboard reads. A macro can't do anything its runner isn't allowed to do
by hand.

## Recording in the app

1. Open **Use** mode and pick a device.
2. In the **Macros** panel, press **Record**.
3. Use the phone screen as usual. Taps, swipes, typing and navigation keys become steps. For each tap or swipe,
   Ghosthands also captures the element under the touch as the step's target.
4. Press **Stop recording**, then edit the steps: move them up or down, delete one, or add a wait and change its
   time.
5. Give the macro a name and press **Save macro**.

The list below the recorder lets you run a macro on the current device, rename it, edit its steps or delete it.
Macros are also saved as JSON files in the `macros` folder inside Ghosthands' app data folder, one file per macro.
A hand-edited file that doesn't match the schema is skipped.

## Macros and agents

Agents and scripts get three MCP tools and matching script API endpoints:

| MCP tool      | Script API endpoint       | What it does                                                      |
| ------------- | ------------------------- | ----------------------------------------------------------------- |
| `list_macros` | `GET /api/v1/macros`      | Lists saved macros with id, name, who made each one and its steps. |
| `run_macro`   | `POST /api/v1/run-macro`  | Runs a macro by name or id, optionally with `params`.             |
| `save_macro`  | `POST /api/v1/save-macro` | Saves a new macro made by that agent or caller.                   |

A macro saved by an agent is marked with the agent's name and can be run right away. It does not need a separate
approval step. When a macro stops early, `run_macro` reports which step failed and how many steps ran, and the MCP
tool also returns a screenshot so the agent can take over from there.

Running a macro counts as control on the device. An agent without control permission on that device is refused
before the first step runs.

## Limits

- Wait steps are fixed pauses. There is no `wait_for` step yet, so a slow screen may need a longer wait.
- The UI recorder records positions and captured selectors, but does not turn typed text into a `{{parameter}}`
  placeholder for you. Agents can save macros with parameters already in their `type` steps.
- Export and import of macro files are not in the app yet. The JSON files in the `macros` folder can be copied by
  hand.

Next: [Architecture](../architecture/).
