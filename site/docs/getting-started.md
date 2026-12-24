---
title: Getting started
description: From a plugged-in phone to using it from your PC, step by step.
sidebar:
  order: 2
  label: Getting started
---

This assumes Ghosthands runs on your PC (see [Install](../install/)).

## 1. Prepare the phone

1. Turn on **USB debugging** in the phone's developer options.
2. Plug the phone into the PC with a USB cable.
3. Wake the phone and get past the lock screen. If it asks whether to allow USB debugging from this computer, allow
   it.

An emulator from Android Studio works too: start it before or after Ghosthands.

## 2. Start Ghosthands

Open Ghosthands like any other program. If you run it from source, use `pnpm dev`.

The window lists every device adb can reach, with a chip for its state:

| Chip         | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| USB          | Connected over a cable and ready.                                       |
| Wi-Fi        | Connected over the network with adb and ready.                          |
| Emulator     | An Android emulator, ready.                                             |
| Unauthorized | The phone hasn't allowed USB debugging for this PC yet. Get past its lock screen and accept the prompt. |
| Offline      | adb sees the device but can't talk to it. Reconnect it.                 |

The list refreshes every 2 seconds. If adb isn't found, the sidebar says so: see [Install](../install/) for where
Ghosthands looks for it, or set `ADB_PATH`.

On first launch Ghosthands opens a short setup flow. It checks for adb (and offers the one-click download of Google's
platform-tools after showing Google's terms), opens the Connect wizard, and asks what you want to do first. Ghosthands
turns on the matching modes.

After setup, a step-by-step guide points out the top bar, mode switcher, control switch, pause, stage controls, right
panel, activity timeline and settings. Use **Next**, **Back** or **Skip**; the arrow keys and Esc also work. Opening a
mode for the first time shows a short tour for that mode, such as game mappings and fullscreen or agent permissions and
pause. Run the guide again from **Settings**, **General**, **Show the guide again**, or from the help button in the top
bar.

:::note
Tested on a Pixel 7 Pro and the Android emulator (2026-12-21): live screen, touch, scroll, typing and clipboard.
Phones connected over Wi-Fi (with `adb connect`), including remembered Wi-Fi devices that reconnect automatically,
are built, not yet tested on hardware.
:::

## 3. Open the screen

Click a device. Ghosthands copies scrcpy's server to the phone, starts it and shows the screen. On a real phone that
takes a moment. On an emulator the first frame can take up to about 20 seconds.

Nothing starts until you click: plugging in a phone only lists it.

## 4. Use the phone

Click the screen once so it has keyboard focus. Then:

| On the PC                | On the phone                                              |
| ------------------------ | --------------------------------------------------------- |
| Click                    | Tap                                                       |
| Click and drag           | Swipe or drag                                             |
| Mouse wheel              | Scroll                                                    |
| Typing                   | Types into the focused field                              |
| Enter, Backspace, arrows | The same keys                                             |
| Ctrl+V                   | Pastes your PC clipboard                                  |
| Ctrl+C, Ctrl+X           | Copies or cuts the phone's selection to your PC clipboard |
| Ctrl+A, Ctrl+Z, ...      | The same shortcut on the phone                            |
| Back, Home, Recents      | The buttons under the screen                              |

The clipboards are never synced on their own. Text only moves when you press Ctrl+V, Ctrl+C or Ctrl+X.

The phone is always fitted inside the stage, keeping its aspect ratio when you resize the window or collapse the
sidebar, mode panel or timeline. The **Rotate** control on the stage sets the phone to Auto, Portrait or Landscape,
with reverse portrait and reverse landscape in the same small menu. **Fullscreen** shows only the stage, with a small
overlay for exit, rotate and pause; **Esc** or **F11** leaves it. **Pop out** opens the phone in its own small window
with an optional keep-on-top toggle, and closing that window returns the stage to the main window.

## 5. When something goes wrong

If the connection drops, the screen shows what happened and a **Try again** button. When you close Ghosthands, it
stops the server on the phone and removes the adb port forward it made.

Click **Check connection** in the sidebar or Grid view for common connection problems with next steps, the health of
each device (connection, screen wakefulness and battery), and remembered Wi-Fi devices with automatic reconnect that
you can turn off or forget. The connection check and device health are built, not yet tested on hardware.

If a screen stays black, the app may block screenshots with `FLAG_SECURE`. That is normal for banking apps and some
DRM video. See [Secure screens](../secure-screens/) for what is and is not possible.

Found a bug? Open an [issue](https://github.com/Tctcl/ghosthands/issues) with the app version or commit, your OS,
the phone model and the steps to reproduce.

## 6. Connect an agent

To let an MCP client use the phone, open **Agents** in Ghosthands, copy the URL and token, and use **Configure
agents** or add the client by hand. The [Connect an agent](../agents/) page covers setup, permissions and the tools
the agent gets.

Next: [Connect an agent](../agents/).
