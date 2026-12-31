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
platform-tools after showing Google's terms), helps you connect the phone and asks whether you want to share how you use
the app.

Open the setup again from **Settings**, **General**, **Show setup again**.

:::note
Tested on a Pixel 7 Pro, a Nothing Phone (A059) and the Android emulator (2026-12-21): live screen, touch, scroll and
typing. Clipboard is tested on the Pixel 7 Pro and the Android emulator. Remembered Wi-Fi phones are tested on a Nothing
Phone (A059). Wi-Fi pairing by QR code and switching a phone from USB to Wi-Fi are built, not yet tested on hardware.
:::

## 3. Open the screen

Click the phone in the left rail and pick a screen. Ghosthands copies scrcpy's server to the phone, starts it and shows the screen. On a real phone that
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

The phone's screen fits itself to its panel and keeps its aspect ratio. Drag a corner to resize the panel.

- The rotate menu under the screen sets the phone to Auto, Portrait or Landscape, or upside down.
- **F11** turns fullscreen on and off.
- **Pop out window**, in the panel's settings, moves the phone into its own small window that can stay on top.

When the phone's screen turns off, Ghosthands says so and offers **Turn on screen**. The picture comes back by itself.
That is tested on a Pixel 7 Pro, from 0.1.0-alpha.4.

### Shortcuts

| Keys       | What happens                                                      |
| ---------- | ----------------------------------------------------------------- |
| Ctrl+K     | Opens the command bar, which finds any action                     |
| Ctrl+Alt+A | Shows or hides the agent sidebar                                  |
| Ctrl+Alt+P | Pauses or resumes agents, macros and scripts                      |
| Ctrl+Alt+T | Takes over the selected phone, or releases it                     |
| Ctrl+Alt+N | Connects a phone                                                  |
| Ctrl+,     | Opens the settings                                                |
| F11        | Turns fullscreen on or off                                        |

Change or remove them in **Settings**, **Shortcuts**. Only pausing always keeps a key. You can also add your own to run a
macro, type a text or ask the agent. Texts are saved on your PC as they are, so don't use them for passwords. Your own
shortcuts are built, not yet tested on hardware.

## 5. When something goes wrong

If the connection drops, the screen shows what happened and a **Try again** button. When you quit Ghosthands, it
stops the server on the phone and removes the adb port forward it made.

Click the phone in the left rail and open its **Device page**. **Doctor** checks the connection and the phone's settings
and offers fixes, and **Overview** shows the connection, screen and battery. Remembered Wi-Fi phones are in the
**Connect** window, where you can turn automatic reconnect off or forget a phone.

If a screen stays black, the app may block screenshots with `FLAG_SECURE`. That is normal for banking apps and some
DRM video. See [Secure screens](../secure-screens/) for what is and is not possible.

Found a bug? Open an [issue](https://github.com/Tctcl/ghosthands/issues) with the app version or commit, your OS,
the phone model and the steps to reproduce.

## 6. Connect an agent

Press **Agent** in the left rail to chat with an agent installed on this PC. To let another MCP client use your phones,
browsers or programs, open **Settings**, **Agents and permissions**. The [Connect an agent](../agents/) page covers setup,
permissions and the tools the agent gets.

Next: [Connect an agent](../agents/).
