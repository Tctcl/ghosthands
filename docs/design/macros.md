# Macros for every device

Status: **built**, 2026-12-30. From a talk with Luke: macros were made for phones only and had a page of
their own. They are now part of the same system as devices, helpers and agents, and open beside the canvas. This
file describes what is built and marks what was decided differently from the first plan and what is still open.

## What a macro is

A saved list of steps with a name. It runs without a model, always the same way, and stops with a clear
reason when something looks different. The file is `src/shared/macros.ts`, version 2. Version 1 files keep
working and are read as version 2.

- **Devices.** A macro names the devices it uses, up to 6. Each is a `phone`, `browser` or `desktop`, with an
  optional scope (`web:example.com`). A step's `on` says which one it is for; without it, the first. The same device
  cannot fill two slots.
- **Steps look for things by name**, like agents do: role and name. Phones also accept text, resource id, description
  and class. A position is used only where a step says so.
- **Blanks.** `{{name}}` in a text is asked for before the run. Names that look like passwords or secrets use a
  password field. Values are used for the run only and never stored.
- **Steps use what is there:** `helper` (an action of the app's, website's or program's helper or adapter), `goal`
  (`achieve`, only ways that are known, no model), `go_to` (maps), `photo` (the phone's camera), `macro` (another macro).

| | phone | browser | desktop |
| --- | --- | --- | --- |
| tap, fill, press, scroll, open, wait, wait_for_element, assert, checkpoint, helper, macro | yes | yes | yes |
| select | no | yes | yes |
| type, key, swipe, voice, game, goal, go_to, photo, launch_app | yes | no | no |

`stepProblem` in the shared file holds this table. A macro with a step its device can't do isn't saved.

## How it runs

One runner (`src/main/macros/runner.ts`) for all devices. It knows `MacroDevice` and nothing about adb, tabs or
windows. There is one `MacroDevice` for phones over the hub, and one for browsers and programs over the driver host.
So pause, permissions, questions, cursor, takeover, limits and the log are the same as for an agent's own steps.

Devices are chosen when the macro starts. A choice is a phone serial, an open browser id, `new` for an empty browser,
`saved:<name>` for a saved session, or a program id. A browser or saved session opened for a run closes at the end
unless the user kept it. A program must already be open and shown in Ghosthands. Each device can run one macro at a
time. Every run has an id and sends an event per step, so the window shows it live and can stop it; the last 20
finished runs stay in memory.

- **Who asks.** An agent that runs a macro gets the same questions as for single steps, and YOLO works the same.
  When the user starts or schedules a macro that only they made, pressing Run is their OK. A macro from a file counts
  as someone else's: import sets `createdBy` to `file` and clears `changedBy`. If an agent made or changed it, risky
  steps still ask. `macroTreeIsUsersOwn` decides this and checks every nested macro too; it needs the user as creator,
  only the user in `changedBy`, and all nested macros owned the same way.
- **Never twice.** A step with the outcome `unknown` is not repeated, whatever `retries` says. A press or click with
  retries is repeated only when nothing was sent.
- **Stopping.** Stop ends a run at once in the panel, and the device is released after its current call ends. The
  global Pause and Ctrl+Alt+P stop every running macro too, and schedules skip a run while paused.
- **Using a device yourself.** In a browser or program, the user's own input interrupts the macro and stops it with a
  clear reason. A keep chosen in the browser meanwhile is kept. On a phone, a macro the user started keeps running
  while the user touches the phone, because its actions run as the user. A macro an agent started on a phone stops
  when the user uses it, like any agent action. Whether a user-started phone macro should stop on user input is still
  open.

## How it is made

1. **Record.** The user presses Record and works in the panels of any device. A recording over several devices becomes
   one macro with a slot for each. Text typed into password or card fields is never kept; the step becomes a blank,
   and so does typing in a field Ghosthands cannot identify. Touches on the phone's own keyboard are left out with a
   note. The recording starts with the page or app it began on: an `open` step with the browser address (without
   signing-in query fields or fragments), or `launch_app` for the phone's app, or Home from the launcher. A program
   needs no opening step because it cannot be started by a macro. Steps a macro cannot do are left out with a note.
   After Stop the user can untick steps, name the macro, add a description and save or discard.
2. **From the last steps.** Ghosthands remembers the last 100 steps that worked, per device, in memory only. "Use the
   last steps" turns the selected panel's steps into a draft, with the same opening step. In the panel it takes the
   steps on that device from the user and agents; an agent gets only its own steps through `save_macro` with `last`.
   Texts an agent typed become blanks, because they may be private, and secrets always become blanks.
3. **By hand** in the step editor, or by an agent with steps. The panel editor changes steps, order and description
   and adds steps to existing device slots. Adding or removing device slots is done by agent tools or by editing the
   JSON file.

## In the window

Macros are a side panel (360 px), like Many phones. There is no Macros page. It opens from the left rail, command
bar, a shortcut, Many phones or setup; opening it from another page switches to the canvas.

- List: first those that fit the selected panel's device and scope, then the others. Each row has its device icons,
  name, where it belongs, step count, maker, and Run. A running one shows its step and Stop. Search appears above 8
  macros.
- Opened: steps in plain words with blanks as chips and device icons when several devices are used, Run, schedule,
  edit, export, delete. Edit shows one row per step with up and down arrows; a row opens its fields, with the rest
  under More. Rename is a click on the name.
- Run form: chosen devices and blanks are asked in the same place. Devices are chosen automatically when the selected
  panel fits a slot or only one device fits; otherwise the form asks. Browsers offer open browsers, Empty browser and
  saved sessions. Blanks use a password field when their name looks like a secret.
- Schedules: daily at a time or every 1 to 1440 minutes. Phones are ticked, several can run it. Browsers offer only
  Empty browser and saved sessions, never an open browser. Programs are left out because a program's id changes when
  it closes and opens again. Combinations across several slots become separate schedules, up to 32. A schedule line
  says the time and devices, with a switch and delete. Old schedules with a closed browser show "A browser that was
  closed" and cannot be switched on.
- Import is in the panel menu; Export and Delete are in an opened macro's menu. A colliding id on import gets a new
  id.
- The rail shows what a button does. **Panels** (Macros, Activity, Agent) sit together in one tray and are switches that stay
  lit while open. **Pages** (Settings) stand below, apart, and replace the canvas.

## Still open

Running macros as flows in the one engine of [flows.md](flows.md), so that a run can be replayed in the viewer. Macros
keep their own version 2 JSON format until then.
