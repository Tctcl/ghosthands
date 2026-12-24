---
title: Macros
description: Record a sequence of steps on your phone, edit it, and replay it from the app, MCP or the script API.
sidebar:
  order: 9
  label: Macros
---

A macro is a saved sequence of steps that replays on a device. Record one in the app to automate a chore, or save
one from an agent so it doesn't spend a screenshot and a decision on every tap of a task it has done before.

:::note
Status: **Built, not yet tested on hardware.**
:::

Nothing about macros is hidden. A running macro goes through the same hub as an agent action: it needs control
permission when an agent or script runs it, draws a cursor labelled with the macro's name, follows the pause button
and Ctrl+Alt+P, waits for the device lock, and writes one line to the action log. Typed text is never written to the
log, only its length.

## Steps

Each step aims at what to touch rather than a fixed pixel, so it still works on another screen size or after a
notification:

| Step               | What it does                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `tap`              | Taps a UI-tree element by resource id, text, content description or class.                            |
| `swipe`            | Swipes between two positions as fractions of the screen, with an optional element target at the start. |
| `type`             | Types text. It may contain `{{name}}` placeholders filled from `params` when the macro runs.           |
| `key`              | Presses a key such as `back`, `home`, `enter` or `backspace`.                                          |
| `wait`             | Pauses for a number of milliseconds.                                                                   |
| `launch_app`       | Opens an app by package name.                                                                          |
| `wait_for_element` | Waits until a UI-tree element matching its target appears, up to `timeoutMs` (default 5000 ms).        |
| `assert`           | Checks that a target element is present or that expected text is visible, polling until `timeoutMs`.   |
| `checkpoint`       | Asks you to confirm that the phone shows or says a phrase, for the dead-screen rescue route.           |
| `voice`            | Speaks a phrase on the PC, for the dead-screen rescue route.                                           |

Positions are stored as fractions of the screen from 0 to 1, so they replay correctly on any resolution. Tap and
swipe targets are matched against a fresh `ui_tree` before the step runs. A target step fails when its selector does
not match, unless the step sets `allowPositionFallback: true`, in which case the stored position is used. Every step
can set `retries` (0 to 10) and `timeoutMs` (up to 300000) in the step editor, the MCP tools and the script API.

No shell commands, no file access and no clipboard reads. A macro can't do anything its runner isn't allowed to do
by hand.

## Recording in the app

1. Open **Macros** in the left rail and press **Record a macro**.
2. Pick a phone and press **Start recording**.
3. Use the phone screen as usual. Taps, swipes, typing and navigation keys become steps. For each tap or swipe,
   Ghosthands also captures the element under the touch as the step's target.
4. Press **Stop recording**, then edit the steps: move them up or down, delete one, change a wait time, set retries
   or a step timeout, or allow the stored position as a fallback.
5. Give the macro a name and press **Save macro**.

The list below the recorder lets you run a macro on the current device, rename it, edit its steps, export it as JSON
or delete it. Press **Import** to load an exported macro file from disk. Macros are also saved as JSON files in the
`macros` folder inside Ghosthands' app data folder, one file per macro. A hand-edited file or import that doesn't
match the schema is refused with a message.

## Schedules

**Schedule** on the Macros page runs a saved macro on one or more chosen devices, either daily at a
time or every N minutes (1 to 1440). Turn a schedule on or off or delete it from the list. Schedules run only while
Ghosthands is open, go through the same hub lock, cursor and action log as a manual run, and pause when all agents
are paused.

## Macros and agents

Agents and scripts get three MCP tools and matching script API endpoints:

| MCP tool      | Script API endpoint       | What it does                                                      |
| ------------- | ------------------------- | ----------------------------------------------------------------- |
| `list_macros` | `GET /api/v1/macros`      | Lists saved macros with id, name, who made each one and its steps. |
| `run_macro`   | `POST /api/v1/run-macro`  | Runs a macro by name or id, optionally with `params`.             |
| `save_macro`  | `POST /api/v1/save-macro` | Saves a new macro made by that agent or caller.                   |

The script API also has `GET /api/v1/export-macro` with `name` or `id`, and `POST /api/v1/import-macro` with a macro
JSON body.

A macro saved by an agent is marked with the agent's name and can be run right away. It does not need a separate
approval step. When a macro stops early, `run_macro` reports which step failed and how many steps ran, and the MCP
tool also returns a screenshot so the agent can take over from there.

Running a macro counts as control on the device. An agent without control permission on that device is refused
before the first step runs.

## Limits

- The UI recorder records positions and captured selectors, but does not turn typed text into a `{{parameter}}`
  placeholder for you. Agents can save macros with parameters already in their `type` steps.
- Schedules run only while Ghosthands is open on the PC.

Next: [Architecture](../architecture/).
