---
title: Macros
description: Record steps on a phone, browser or program, edit them, and run them from the Macros side panel, from agents or from the script API.
sidebar:
  order: 9
  label: Macros
---

A macro is a saved list of steps with a name. It runs without AI, the same way every time. Each step looks for what to
use by name, such as a button and its role, so it still works when the layout moves. A macro can use a phone, a browser,
a program on this computer, or several of them in one run. A macro with a step its device cannot do is not saved.

:::note
Tested on a Pixel 7 Pro and on Windows 11 (2026-12-30): macros on phones, in a browser and in a small test program;
recording, editing and replaying; saving an agent's last steps; recording with a password; Stop and taking over.
Schedules are tested in a browser. Built, not yet tested on hardware: macros on several phones at once.
:::

## Open the Macros sidebar

Click **Macros** in the left rail. It opens as a side panel on the right, not a page. A red mark on the button shows
while a macro records, also when the panel is closed. You can also open it from the command bar or assign a shortcut
under **Settings**, **Shortcuts**.

The list shows first the macros that fit the selected panel (same kind of device, and a scope such as a website or
program), then **Other macros**. Each row shows the device icons, the name, where it belongs, the step count and who
made it, with **Run** on the right. Search appears when there are more than 8 macros.

## Record

1. Press **Record** in the Macros panel.
2. Use the panels of any device: a phone, a browser or a program. Steps appear in the panel as you go. You can record
   on several devices in one macro; each device gets its own slot.
3. Use your computer's keyboard when you type on a phone. Touches on the phone's own keyboard are left out, with a
   note.
4. Press **Stop**. Check the steps, untick any you do not want, enter a **Name** and optionally a **Description**, then
   press **Save** or **Discard**.

Text typed into a password or card field is never saved. The step gets a blank named `password`, `password2` and so
on, and the panel says your password was left out. Typing into a field Ghosthands cannot identify is also left out and
becomes a blank. Steps a macro cannot do, such as uploading a file or answering a dialog, are left out with a note.

A recording begins with the page or app it started on: a browser recording opens that address, and a phone recording
opens that app (or presses Home if it began on the home screen). A program must already be open when the macro runs.
The opening step is added once for each phone or browser in the recording.

## Use the last steps

Ghosthands remembers the last 100 steps that worked on each device, in memory only. It does not write them to disk or
the action log. Select a panel on the canvas, then press **Use the last steps**. You get a draft for that device with
the same untick, name and save choices as a recording. Text an agent typed there becomes a blank, because it may be
private. A password always becomes a blank. An agent can save its own last steps with `save_macro` and `last`.

## Blanks

A text, fill, select or open step can contain a blank such as `{{query}}`. Before the run, the panel asks for each
blank. A blank name that looks like a password or secret uses a password field. Values are used for this run only and
are never saved. Blanks in a macro that a step runs are asked for too.

## Run a macro

Press **Run** on a macro. Ghosthands chooses a device for each slot when the selected panel fits it or when only one
device fits. Otherwise a small form asks:

- **Phone:** a ready connected phone.
- **Browser:** an open browser, **Empty browser**, or **Saved session:** with the session name. Choosing an empty
  browser or a saved session opens it for the run; a saved session keeps its sign-ins. A browser the macro opened
  closes when the run ends, unless you keep it.
- **Program:** a program that is already open and shown in Ghosthands.

Fill in any blanks and press **Run** in the form. If the macro has more than one slot, each slot needs its own device.

The panel shows `Step 3 of 7: ...` with a progress bar and **Stop**. A finished run says Done, or names the step that
failed and why, with **Open the step**. Each device can run only one macro at a time; a second run on the same device
is refused with a message. Press **Stop** to end a run, or the global **Pause** button or Ctrl+Alt+P to stop macros and
agents.

If you use a device yourself while its macro runs, the macro stops and says so: clicking or typing in its panel,
choosing to keep a browser, or using the mouse and keyboard in a program. Ghosthands can't see fingers on the phone's
own screen, so press **Stop** there. Macros draw a cursor with the macro's name, follow the same permissions and action log as agent steps, and
write only the length of typed text to the log.

## Edit a macro

Open a macro in the list. Press its name to rename it. It shows its steps in plain words, its blanks as small chips,
and device icons when it has several devices. Its menu has **Export** and **Delete** (with a question before
deleting).

Press **Edit** to change the steps or description. Each step is one row with up and down arrows and a delete button.
Click a row to open its fields. **More** holds extra fields where the device has them, such as resource id, class,
position, retries (0 to 10) and a time limit (up to 300000 ms). Add a step with the **Device** and **Step kind** lists
and **Add step**. Press **Save changes** or **Cancel**.

Tap, fill, select, press, scroll, open, wait, wait_for_element, assert, checkpoint, helper and macro steps work on
phones, browsers and programs. Select works in browsers and programs, not on phones. Type, key, swipe, voice, game,
goal, go_to, photo and launch_app work only on phones.

## Several devices in one macro

A macro can name up to 6 devices. Each device has a short slot name such as `phone` or `shop-tab`, a kind (phone,
browser or program) and optionally a scope such as `web:example.com`. A step uses its `on` field to say which slot it
is for; without `on` it uses the first slot. A recording on several panels creates these slots and sets `on` on its
steps. The same device cannot fill two slots.

## Schedules

Open a macro and use its **Schedule** section. Press **Add a schedule**, choose **Daily at a time** or **Every N
minutes** (1 to 1440), choose the devices, then press **Add schedule**. Phones are ticked, so one schedule can cover
several phones. For a browser, choose **Empty browser** or a saved session, never an open browser. Each saved schedule
is one line such as `Daily at 09:00 on Pixel 7 Pro` with a switch and **Delete**. A macro with several slots gets one
schedule for each combination of devices, up to 32 schedules. Schedules run only while Ghosthands is open, in local
time. A paused Ghosthands skips the run, and a sleeping app catches up with one run, not a burst. Each phone in a
schedule gets its own run.

A program on this computer cannot be scheduled, because a program's id changes when it closes and opens again. The
schedule form says so; a macro with a program slot cannot be scheduled. An older schedule that names a browser which
was closed shows **A browser that was closed** and cannot be switched on.

## Who is asked what

A macro made and last changed by you does not ask before risky steps; pressing **Run** is your OK. It also counts as
yours when every macro it runs is yours. A macro made or changed by an agent, or imported from a file, asks before a
risky step such as paying, deleting an account, erasing data, deleting many things, changing a password or security
setting, posting or messaging. A macro imported from a file is marked as made by `file`, whatever the file says.
Agents run with their own permissions and questions: at the **Ask** level they ask before using a device or website,
and at **Ask** and **YOLO light** they ask before risky steps, while **YOLO** never asks. If an agent runs a macro, it
needs control permission for each device, and the macro follows the agent's pause, questions, cursor and log. Scripts
and agents get the same rules under their own names.

## Import and export

Import a macro with the Macros panel menu (**Import macro**); export one from the macro's menu (**Export**). The file
is JSON. A macro whose id already exists gets a new id on import instead of replacing the old one. Macros are also
saved as JSON files in the `macros` folder inside Ghosthands' app data folder, one file per macro.

Here is a short JSON macro for a browser:

```json
{
  "schemaVersion": 2,
  "id": "search-example-shop",
  "name": "Search example shop",
  "createdBy": "user",
  "devices": [
    { "id": "browser", "kind": "browser", "scope": "web:example.com" }
  ],
  "steps": [
    { "kind": "open", "what": "https://example.com" },
    { "kind": "fill", "target": { "role": "textbox", "name": "Search" }, "text": "{{query}}" },
    { "kind": "press", "key": "Enter" }
  ]
}
```

Version 1 files still load and are read as version 2.

## Agents and scripts

Agents and scripts have these MCP tools and matching script API endpoints:

| MCP tool      | Script API endpoint            | What it does                                                          |
| ------------- | ------------------------------ | --------------------------------------------------------------------- |
| `list_macros` | `GET /api/v1/macros`           | Lists saved macros with id, name, maker, devices, blanks and steps.   |
| `run_macro`   | `POST /api/v1/run-macro`       | Runs a macro by name or id with `devices` and `params`.               |
| `save_macro`  | `POST /api/v1/save-macro`      | Saves a new macro made by the caller, from `steps` or `last`.         |
| `update_macro` | `POST /api/v1/update-macro`   | Changes name, description, devices or steps.                          |
| `delete_macro` | `POST /api/v1/delete-macro`   | Deletes a macro by id.                                                |
| `export_macro` | `GET /api/v1/export-macro`    | Returns a macro as JSON.                                              |
| `import_macro` | `POST /api/v1/import-macro`   | Saves an exported macro as a new macro made by the caller.            |

`save_macro` takes `last` to save what the agent just did on a device, for example
`{"name":"Search shop","last":{"device":"browser-1"}}`. It sees only that agent's own last steps on that device.
Typed texts become blanks and notes tell what was left out. `last` can also have `steps` to keep only the last N steps
or add steps.

`run_macro` takes `devices` with one entry per slot, and `params`. For example:
`{"name":"Search shop","devices":[{"slot":"browser","device":"new"}],"params":{"query":"lamp"}}`. For a browser,
`"device":"new"` opens an empty browser and `"saved:name"` opens a saved session; an open browser's id also works. A
single-phone macro can still pass `serial` instead of `devices`. When a run stops early, the result names the failed
step, and the MCP tool adds a screenshot for a phone.

Next: [Architecture](../architecture/).
