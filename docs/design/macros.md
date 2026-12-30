# Macros for every device

Status: **accepted**, 2026-12-30. From a talk with Luke: macros were made for phones only and had a page of
their own. They should be part of the same system as devices, helpers and agents, and open beside the canvas.

## What a macro is

A saved list of steps with a name. It runs without a model, always the same way, and stops with a clear
reason when something looks different. The file is `src/shared/macros.ts`, version 2. Version 1 files keep
working and are read as version 2.

- **Devices.** A macro names the devices it uses, usually one. Each is a `phone`, `browser` or `desktop`, with an
  optional scope (`web:example.com`). A step's `on` says which one it is for; without it, the first.
- **Steps look for things by name**, like agents do: role and name. A position is used only where a step says so.
- **Blanks.** `{{name}}` in a text is asked for before the run.
- **Steps use what is there:** `helper` (an action of the app's, website's or program's helper or adapter), `goal`
  (`achieve`, only ways that are known, no model), `go_to` (maps), `photo` (the phone's camera), `macro` (another macro).

| | phone | browser | desktop |
| --- | --- | --- | --- |
| tap, fill, press, scroll, open, wait, wait_for_element, assert, checkpoint, helper, macro | yes | yes | yes |
| select | no | yes | yes |
| type, key, swipe, voice, game, goal, go_to, photo | yes | no | no |

`stepProblem` in the shared file holds this table. A macro with a step its device can't do isn't saved.

## How it runs

One runner (`src/main/macros/runner.ts`) for all devices. It knows `MacroDevice` and nothing about adb, tabs or
windows. There is one `MacroDevice` for phones over the hub, and one for browsers and programs over the driver host.
So pause, permissions, questions, cursor, takeover, limits and the log are the same as for an agent's own steps.

- **Who asks.** An agent that runs a macro gets the same questions as for single steps, and YOLO works the same.
  When the user starts or schedules a macro that only they made, pressing Run is their OK. If an agent made or
  changed it, risky steps still ask. `isUsersOwn` decides this.
- **Never twice.** A step with the outcome `unknown` is not repeated, whatever `retries` says. A press or click with
  retries is repeated only when nothing was sent.
- **Progress.** Every run has an id and sends an event per step, so the window shows it live and can stop it.

## How it is made

1. **Record.** The user presses Record and works in the panels of any device. Text typed into password or card
   fields is never kept; the step becomes a blank.
2. **From the last steps.** Ghosthands remembers the last 100 steps that worked, per device, in memory only. "Use the
   last steps" turns them into a draft, and an agent can call `save_macro` with `last`. So an agent works something
   out once, and after that it runs without a model. Texts an agent typed become blanks, because they may be private.
3. **By hand** in the step editor, or by an agent with steps.

## In the window

Macros are a side panel (360 px), like Many phones. There is no Macros page.

- List: first those that fit the selected panel's device and scope, then the others. Each row has its device icons, name, where it
  belongs and Run. A running one shows its step and Stop.
- Opened: steps in plain words, blanks, Run, schedule, edit, export, delete.
- The rail shows what a button does. **Panels** (Macros, Activity, Agent) sit together in one tray and are switches that stay
  lit while open. **Pages** (Settings) stand below, apart, and replace the canvas.

## Later

Running macros as flows in the one engine of [flows.md](flows.md), so that a run can be replayed in the viewer.
