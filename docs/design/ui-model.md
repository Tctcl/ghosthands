# UI model

Ghosthands is one canvas of live panels with tools and pages around it. Sessions, permissions, holds and pauses stay when you open or close something. Agent cursors, presence and permission prompts remain visible everywhere.

## Shell

At 1440 × 900 the window has five regions.

- **Top bar (56 px).** Wordmark; room picker; command bar; audio routing; control switch (You only, Shared, Agents, and Read-only for agents); what agents film or hear; request chip; Pause; Connect; theme.
- **Left rail (72 px).** One button per device, then two groups. **Panels** (Macros, Activity, Agent) sit together in one tray as switches: `aria-pressed`, filled while open, with a small bar on the side where the panel opens (Macros and Agent on the right, Activity at the bottom). **Pages** (Settings) stand below, outside the tray and without a filled look, with `aria-current="page"` while shown. Open browsers and apps appear in the device list too, like phones, with the same kind icon: phone, globe for a browser, monitor for an app. Device buttons open their screens, panel, files and page. With many devices the device list scrolls and both groups stay visible. A red mark on Macros shows while a macro records, also when the panel is closed. Titles say what a button does, such as Show macros, Hide macros and Open settings.
- **Canvas.** Panels on a grid, saved per room. Each shows a phone screen, a virtual screen, a camera, a browser tab or an app. All use the same frame, header, control and close button. A picture panel asks for the cells its content needs and keeps its shape when resized; cursors stay inside the panel. Drag to move, pull an edge to resize.
- **Right sidebar (360 px).** The agent chat, Game controls, Many phones, Combined camera or Macros, one at a time. Closed by default. Panels replace the canvas on other pages when opened from there; the agent chat shares the place and closes when another panel opens.
- **Activity.** One newest-first list for you, agents and scripts. Rows show time, actor, action, device and result, with one icon for each kind. Browser and desktop steps use plain words, such as "Click the button Save" or "Open example.com/path", with the full address on hover. Filters: All, You, Agents, Scripts. Held and paused rows say so.

## Control, takeover and pause

Shared is the default. You and permitted agents can act. The pill reports one state; it is not a switch.

- Shared: idle default.
- Agent: one or more are sending input; the pill shows the first agent's name and colour.
- You: you have taken over the selected device.

User input wins. A tap, key, swipe, typed text or paste on a device moves it to You before dispatch, never behind an agent queue. Every agent on that device, including rooms, goes on hold. Input already at the device finishes; nothing later starts. New calls return held-by-user with a retry hint. Reads continue. Other devices are unaffected; the timeline records the hold.

Take over does this without touching the phone: it sets You and offers Release and Let `<agent>` continue. Release returns to Shared; letting an agent continue sets Agent. Clicking the phone also takes over.

Global pause is separate. Pause or Ctrl+Alt+P stops all agent, macro and script input on every device, even with remembered permissions. New calls return paused. You can still use every device. Paused lasts until resumed; opening a tool, release or reconnects do not clear it. Hold and pause use text, not colour alone.

## Shared action registry and parity

Every device action is declared once in `src/shared` with id, label, parameter schema, allowed actors, capability, device scope, user-click rule, hold and pause behaviour and audit fields.

Generators produce UI commands (menus, quick actions, shortcuts), MCP tools, Script API routes and SDK methods. One handler serves every surface, with the same permission, hold, pause and audit checks. Rescue tools (pairing, fastboot identify, twin, file copy) use it too.

A parity test fails if an action is missing from a surface or differs in id, schema, capability, actor policy or result shape. It calls each action through all four surfaces and compares results and audit rows. Actions needing a person stay listed everywhere, but agent or script calls return `needs_user` and open the prompt: new pairing, copy destination, flashing, unlock, wipe. They never get always-allow.

## Tools

A tool opens where you already are and closes without leaving anything running.

- **Game controls.** From a phone panel's menu or the command bar. Plays on the selected phone's main screen: profile per app, control placement on the picture, key, mouse and gamepad bindings, an input test, saved versions. Closing it stops the mapping.
- **Macros.** A side panel from the left rail, command bar, shortcut, top bar, agent chat, Many phones or setup. It replaces the canvas when opened from another page. The header says "Steps that run without AI." The list has two groups: For the selected panel's app, website, program or device (same kind, and a scope that covers it; a macro with no scope fits every device of that kind), and Other macros. A row has its device-kind icons, name, one quiet line (where it belongs, steps, and made by the agent when it is not the user's), and a quiet Run button with a play icon that takes the accent colour on hover and focus of the row. Filled colour belongs to the one main action of a view: Record in the list, Run in an opened macro. Search appears above 8 macros. Devices are chosen automatically when the selected panel fits or only one device fits; otherwise a small list asks, including Empty browser and saved sessions for browsers. Blanks are asked for in the same place; password-like names use a password field and nothing is stored. A run shows `Step 3 of 7: ...` with a thin progress bar and Stop, then Done or which step failed and why, with Open the step. Record, Use the last steps (the selected panel's device, steps can be unticked), and drafts with name, optional description, notes, Save and Discard. An opened macro has Back, click-to-rename name, Edit and a menu with Export and Delete (with a question); it shows plain-word steps (`macroStepInstruction` with the device kind, so browsers and programs say Click and page, and waits show seconds in the panel), blanks as small labelled chips, and device icons when it has several devices. Edit mode shows one-line plain-word rows with up and down arrow buttons and delete; the whole row is a button with `aria-expanded` that opens one step at a time with only its important fields (What and role for browsers and programs; name or text for phones), while description, resource id, class, position, retries and time limit sit under a closed More only where they exist for that device. Role is a list of common roles in plain words plus the one that is set. Schedules fit phones and browsers: phones as ticks as before (several phones can run it), and browsers with radio buttons for Empty browser and saved sessions only, never an open browser whose id goes away. A slot with one choice is preselected. Programs are left out of schedules because their ids change when the app reopens. Old schedules with a closed browser show "A browser that was closed" and cannot be switched on. Macros with several devices store a choice per slot in `devices`. Each saved schedule is one plain line such as "Daily at 09:00 on Pixel 7 Pro" with a switch and delete, and the form opens from "Add a schedule" and is closed otherwise. Import is in the panel menu. Command bar entries and macro shortcuts use the same device and blank planning: when both are clear they run with progress in the panel, otherwise the panel opens with the prompt for that macro. It uses `MacroWindowApi` for run, progress, recording and last steps.
- **Many phones.** From the button on the canvas once there are two phones or screens, or the command bar. Tick screens, then run a macro on them or send your input to all of them. Linking is off until you switch it on, and off again when the tool closes.
- **Rotate.** Under every phone screen. Picture only turns the video in the window, and touch, scrolling and game controls turn with it; the choice is kept per screen. Phone itself changes Android's rotation.
- **Share.** A menu on every screen and camera panel: use as webcam (cameras), copy the address for OBS, add to the combined camera. The panel says when OBS shows it or it is the webcam.
- **Combined camera.** Tick sources, pick side by side, grid or corner, then start it. It goes on when the tool closes, and the top bar shows it.
- **Camera options.** In a camera panel's menu: lens, resolution, frame rate, sound, live numbers. A running camera restarts with the new choice.
- **Broken screen or touch.** Its own page, from Connect, a device's Rescue page or the command bar. Seven steps beside the phone or its practice twin: What is wrong, Identify via fastboot, Build the twin, Rehearse, Type it on your phone, Pair over Wi-Fi, Copy files. Each step has a checkpoint. No screen starts until you click Show screen, and copies go only to a folder you pick.

A panel that takes linked or mapped input has a dashed border and a label.

## Connect dialog

Connect opens one dialog with a tab for each kind of device: Phone, Browser and This computer. Arrow keys, Home and End move between tabs, and the last tab is remembered.

- **Phone.** Pick Pixel, Samsung, Xiaomi/HyperOS, OnePlus, Motorola or Generic for illustrated steps to enable Developer options and USB debugging. USB vendor ID suggests the brand before authorization. A live state list advances No device, Unauthorized, Offline, Ready, each with one next instruction. Non-Pixel phones on Windows see a driver hint. Wireless has a QR code for `WIFI:T:ADB;S:<name>;P:<pw>;;`, watches for `_adb-tls-pairing`, pairs and connects; the pairing code is the fallback. For a USB-allowed phone, Switch this phone to Wi-Fi enables wireless debugging, connects and remembers it. Remembered phones reconnect on the same network. adb path, port and manual ip:port sit under Advanced.
- **Browser.** Turns browser control on or off (after a restart), shows the empty browser, saved sessions and the extension setup for the user's own browsers.
- **This computer.** Turns desktop control on or off on Windows (after a restart) and lists the apps agents use right now.

Errors use plain words and a next step.

## Settings

A page with sections; the list lives in `src/renderer/src/settingsPages.ts`.

## Shortcuts

The defaults are listed in [docs/architecture.md](../architecture.md#settings-and-shortcuts). They can be changed in Settings, and pausing always keeps a key. They work from anywhere in the window, also while typing or using a phone.

Arrow keys move the selected panel on the canvas and move within tabs, filters, menus and steps.

## Empty states

- **No panels.** The canvas says to pick a screen on the left, or offers Connect a device when none is connected. A panel whose phone is gone or not ready says what to do.
- **No agent.** The chat names the reason and links to its settings.
- **Camera off or failed.** The panel offers to start it and shows why the last try failed.
- **Closed browser or app.** A browser panel says the browser closed; an app panel says the app is not open and offers to close the panel. An own-browser tab says it is seen in the user's browser.
- **No game profile.** Create one for the app on the phone, or import one.
- **No twin.** The step says which SDK image is missing; steps can still be added by hand.
- **Many phones.** Nothing ticked disables Run and linking. No macros points to the Macros panel.
- **Macros.** No macros says to press Record or use the last steps. An empty recording or empty last steps says what to do next. A run with no matching device says which device or program to open. A failed run names the step and reason and offers Open the step.
- **Empty timeline filter.** Rows say what is missing, such as No script actions yet.
- **Early feature off.** Connect explains the switch and restart; the feature's tools and panels are absent until it is on.

## Accessibility

Landmarks: top bar, device rail, main area, right sidebar, activity. Dialogs trap focus. Menus cycle with arrow keys, close on Tab or Esc and return focus to their button.

Every action has a keyboard path and visible focus ring; icon buttons have names. Agent identity and state use text and shape, not colour alone: named cursors, labelled presence, Live in words. Contrast meets WCAG 2.2 AA. Takeover, holds, pause and permission results are announced politely; reduced motion removes non-essential animation. Sidebars scroll on their own when their content is longer.
