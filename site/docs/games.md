---
title: Games
description: Play Android games from your PC with key mappings, a joystick, mouse look, gamepad support and profiles per app.
sidebar:
  order: 10
  label: Games
---

Games mode turns phone game controls into keys and a gamepad on your PC. Place controls over the phone screen, bind
each one to a key or a gamepad button or axis, and play in the window. Input goes straight to the phone's touch
screen; it is your own input, not an agent action.

:::note
Status: **Built, not yet tested on hardware.**
:::

## Controls

Each control is placed as a fraction of the phone screen, so it stays in the right place on any resolution. Several
controls can be held at the same time: every active control gets its own touch point in scrcpy's touch messages, up
to ten at once.

| Control     | What it does                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| Tap point   | Holds a touch at one point while its key or button is pressed.                                                 |
| Joystick    | A held touch moves inside a circle. WASD or a gamepad stick drives it, with a dead zone and adjustable radius. |
| Swipe       | Drags from the control's point to its end point over a set time, for gestures such as a flick or a scroll.     |
| Mouse look  | Locks the mouse and turns relative mouse moves into a held touch drag. The drag re-centres at the edge.        |
| Repeat tap  | Taps a point again and again while the key or button is held, at a set interval.                               |

Every control can be bound to a keyboard key, a gamepad button or a gamepad axis. A joystick can mix keys, buttons
and axes, and takes a direction for keys and buttons. Gamepad support uses the browser's Gamepad API, so a standard
gamepad connected to the PC works without extra software.

## Editing a profile

1. Open **Games** and pick a device on the left. The panel shows the current app package read from the phone.
2. Press **New profile** and give it the app's package name (for example `com.example.game`) and a name. You can also
   choose an existing profile from the list.
3. Switch to **Edit controls** and add tap points, joysticks, swipes, mouse look or repeat taps.
4. Drag a control on the phone screen to move it. Drag the circle at the end of a swipe to move its end point. Select
   a control to rename it, bind keys or gamepad inputs, and change its radius, dead zone, timing, sensitivity or
   interval.
5. Optionally pick a **Preferred orientation** for the profile: Auto, Portrait, Landscape, Reverse portrait or Reverse
   landscape. It is applied to the phone when the profile is used in Games mode.
6. Press **Save profile**. The profile is saved as a JSON file named after the package in the `games` folder inside
   Ghosthands' app data folder.

**Import profile** opens a JSON file, checks it against the profile schema and saves it. **Export profile** writes the
selected profile to a JSON file you choose. Both use files on your PC, with no network involved.

## Playing

Switch to **Play**. The controls are drawn faintly over the phone screen so you can see where they are without
covering the game. Press the bound keys or use the gamepad; the controls highlight while they are active. If the
profile has a mouse look control, click the screen to lock the mouse. **Esc** or the mouse look control's bound key
releases pointer lock.

The phone is always fitted inside the stage with its own aspect ratio, so the video never covers the panels, sidebar
or timeline. The **Rotate** control on the stage and in the Games panel sets the phone to Auto, Portrait or Landscape,
with the reverse variants in the same small menu. It uses Android's rotation settings through adb.

For games, **Fullscreen** fills the screen with the stage alone. Move the mouse to show the small control bar for
exiting, rotating and pausing, while agent presence badges stay visible. **Esc** or **F11** exits fullscreen. In Games
mode with the mouse locked, the first **Esc** releases the pointer and a second **Esc** exits fullscreen. You can also
**Pop out** the phone into its own small window; resizing keeps the phone's aspect ratio, an always-on-top toggle keeps
it above other windows, and closing it returns the stage to the main window. Keys, gamepad input and agent cursors all
keep working there.

Agents are not hidden in Games mode. Their cursors, presence badges and permission prompts still show over the screen
as usual, and **Pause agents** (or Ctrl+Alt+P) still stops every agent. Your own game input is separate from agents
and keeps working while agents are paused.

## Limits

- Macros for game controls and MCP tools for game-playing agents are not built yet. Games mode currently handles
  your own keyboard, mouse and gamepad input.
- Profiles are keyed by app package, not by device, so the same package on two phones shares one control layout.
- A profile with a control that has no binding cannot be saved. Add a key or gamepad binding first.
- Mouse look needs a click on the phone screen to lock the mouse. A browser can refuse the request if the window is
  not focused.

Next: [Architecture](../architecture/).
