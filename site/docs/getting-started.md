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

```sh
pnpm dev
```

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
