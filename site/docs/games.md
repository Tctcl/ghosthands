---
title: Games
description: Play Android games from your PC with key mappings, a joystick, mouse look, gamepad support and profiles per app.
sidebar:
  order: 10
  label: Games
---

Game controls turn a game's touch controls into keys and a gamepad on your PC. Place controls over the phone screen, bind
each one to a key or a gamepad button or axis, and play in the window. Input goes straight to the phone's touch
screen.

:::note
Status: **Built.** Tested on the Android emulator (2026-12-24), not yet on a real phone. Needs 0.1.0-alpha.5 or newer.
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

1. Open the game on the phone's panel, then choose **Game controls** in the panel's settings menu. They are also in the
   command bar (Ctrl+K). The sidebar shows the current app read from the phone.
2. Press **New profile** and give it the app's package name (for example `com.example.game`) and a name. You can also
   choose an existing profile from the list.
3. Switch to **Mapping** and add tap points, joysticks, swipes, mouse look or repeat taps.
4. Drag a control on the phone screen to move it. Drag the circle at the end of a swipe to move its end point. Select
   a control to rename it, bind keys or gamepad inputs, and change its radius, dead zone, timing, sensitivity or
   interval.
5. Optionally pick a **Preferred orientation** for the profile: Auto, Portrait, Landscape, Reverse portrait or Reverse
   landscape. The phone turns this way while you play.
6. Press **Save profile**. The profile is saved as a JSON file named after the package in the `games` folder inside
   Ghosthands' app data folder.

**Import** opens a JSON file, checks it against the profile schema and saves it. **Export** writes the
selected profile to a JSON file you choose. Both use files on your PC, with no network involved.

## Playing

Go back to the **Profile** tab. The controls are drawn faintly over the phone screen so you can see where they are without
covering the game. Press the bound keys or use the gamepad; the controls highlight while they are active. If the
profile has a mouse look control, click the screen to lock the mouse. **Esc** or the mouse look control's bound key
releases pointer lock.

**Input test** shows which keys, buttons and axes arrive. **Versions** on the Profile tab brings back an earlier save.

**F11** fills the screen. With the mouse locked, **Esc** releases it first. **Pop out window** moves the phone into its own
small window, and your game controls work there too.

Your own input is separate from agents and keeps working while agents are paused.

## Agents that play

An agent can use the controls you set up, by name. `list_game_profiles` lists them, and `play_game` presses several at
once, such as holding the joystick while jumping, for up to 30 seconds per call. It needs control permission for the
phone. The same moves can be a step in a macro on a phone; see [Macros](../macros/). This is tested on the Android emulator only.

## Limits

- Some online games ban key mapping. Check the rules of the game first.
- Profiles are keyed by app package, not by device, so the same package on two phones shares one control layout.
- A profile with a control that has no binding cannot be saved. Add a key or gamepad binding first.
- Mouse look needs a click on the phone screen to lock the mouse. A browser can refuse the request if the window is
  not focused.

Next: [Rooms and many phones](../rooms-and-many-phones/).
