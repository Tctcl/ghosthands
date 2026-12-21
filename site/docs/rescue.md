---
title: Rescue a phone with a dead screen
description: Use an OTG keyboard, voice commands, TalkBack and Wi-Fi pairing to turn on Wireless debugging on a phone with a broken screen, then copy files off with Ghosthands.
sidebar:
  order: 15
  label: Dead screen rescue
---

This guide is for a phone whose screen and touch are broken and whose USB debugging was never turned on. The route is keyboard-first: plug in an OTG keyboard, get past the lock screen blind, use voice and TalkBack to reach Developer options, turn on Wireless debugging, pair over Wi-Fi, and copy files off from the PC. No step needs you to see the phone screen.

Ghosthands helps with pairing, identifying the phone in fastboot, rehearsing the key sequence on an emulator twin and copying files off. It does not bypass the lock screen, remove a Google account or decrypt a phone without its PIN, pattern or password.

:::note
Status: the Rescue tools are **Built, not yet tested on hardware**. The seven-step Rescue panel and QR pairing in the
Connect wizard are built, not yet tested on hardware.
:::

## What you need

- A USB OTG adapter and a USB keyboard for the phone. A wired keyboard or a keyboard with a 2.4 GHz dongle works best. Bluetooth keyboards need a working screen or voice setup to pair.
- The phone's PIN, pattern or password. An encrypted phone needs it after every restart. Without it there is no way in.
- A PC with Ghosthands and adb, plus a USB cable for the bootloader check.
- The phone and the PC on the same Wi-Fi network, if you are going to pair over Wi-Fi.
- Optional: the phone's microphone and speaker, or a PC speaker near the phone, for Assistant or Gemini voice commands.
- Optional: an Android SDK with a Play Store system image, if you want to rehearse the route in the Ghosthands emulator twin.

## First checks

1. Charge the phone for a while and confirm it still vibrates or makes a sound when it starts.
2. Plug the keyboard into the phone with the OTG adapter. Many phones wake when you press a key. If the keyboard has a Caps Lock or Num Lock light, check whether it turns on; that tells you the keyboard has power.
3. On Android, Space or Enter may wake the phone, and typing the PIN followed by Enter may get past the lock screen. Listen or feel for feedback, such as a vibration or a confirmation sound. On many phones the lock screen does not accept keyboard typing until the phone has been woken. Press the Power button first if needed.
4. Pattern locks usually cannot be entered with a keyboard. If the phone uses a pattern and has no PIN fallback, the keyboard route stops here.

## The OTG keyboard route

The exact screens depend on the Android version and the phone maker. Work slowly and use feedback from vibration, sounds and TalkBack instead of the screen.

1. **Get past the lock screen.** Wake the phone, type the PIN on the OTG keyboard and press Enter. If the phone has a fingerprint sensor that still works, you can use that instead.
2. **Turn on TalkBack.** Say "Hey Google, turn on TalkBack" or "Hey Google, open Accessibility settings" and follow the spoken prompts. On some phones TalkBack can also be turned on by holding both volume keys for a few seconds, but that shortcut varies by maker. TalkBack reads what is focused so you can navigate without seeing the screen.
3. **Open Settings.** Say "Hey Google, open Settings", or press Home on the keyboard and use TalkBack to find Settings.
4. **Reach About phone.** In Settings, move with Alt+Right arrow and Alt+Left arrow, or use the keyboard to type in the Settings search box. Open About phone.
5. **Turn on Developer options.** Find Build number at the bottom of About phone and activate it seven times with Alt+Enter. TalkBack announces how many taps remain. Enter the PIN if asked.
6. **Open Developer options.** Go back to Settings, then System, then Developer options. On some phones it is directly in Settings.
7. **Turn on Wireless debugging.** Find Wireless debugging and activate the switch with Alt+Enter. Android 11 or later is needed. Keep the phone and PC on the same Wi-Fi network.
8. **Pair with code.** Open Pair with code. The phone shows an IP address, a pairing port and a 6-digit code. The main Wireless debugging screen shows the connect port. The pairing code expires after a few minutes; open the dialog again if it runs out.

### TalkBack keyboard shortcuts

TalkBack supports an external keyboard on Android 12 and later. The common keys are:

| Keys                     | Action                                             |
| ------------------------ | -------------------------------------------------- |
| Alt+Right arrow          | Move to the next item                              |
| Alt+Left arrow           | Move to the previous item                          |
| Alt+Up or Alt+Down arrow | Change reading control or move between groups      |
| Alt+Enter                | Activate the focused item                          |
| Alt+Backspace or Escape  | Go back                                            |

Shortcuts vary by Android version, phone maker and TalkBack version. Check TalkBack's own Keyboard shortcuts page in its settings when a key does nothing. In Ghosthands Rescue mode the rehearsal screen sends keys through scrcpy's UHID keyboard, so Alt shortcuts work without changing the PC keyboard layout.

### Voice commands and Gemini caveats

Voice can open apps and start settings pages, but it is not a reliable screen reader for every dialog:

- Google Assistant on Android can follow commands such as "Hey Google, open Settings" or "Hey Google, open Developer options" when that shortcut is available on the phone. The phone needs a network connection and an Assistant configured with the right language and account.
- Gemini on newer phones has a different interface, may ask for confirmation, may read the screen and may not open every settings page directly. Commands that worked with Assistant can behave differently after an update.
- Some commands are refused while the lock screen is showing. Get past the lock screen first.
- If the phone's microphone is broken, PC text-to-speech in Ghosthands can speak voice steps through the PC speaker near the phone. PC speech is optional and detected only when Windows PowerShell or Linux espeak-ng or spd-say is present.
- Voice is a helper, not a guarantee. Keyboard navigation with TalkBack is the part you can record and repeat.

## The Rescue panel

Rescue mode is a seven-step panel beside the centre stage. One step shows at a time, with its checkpoint text, **Back**
and **Next** buttons and a progress bar. Click any step in the list to jump to it.

1. **What is wrong.** Check that the phone charges, wakes on a key and still responds. Pattern locks and encrypted phones
   still need the phone's PIN or password.
2. **Identify via fastboot.** Power the phone off, hold Power and Volume down, connect it by USB and click **Identify**.
3. **Build the twin.** Create the Android emulator twin from the SDK and Play Store image that matches the phone.
4. **Rehearse.** Record keys and checkpoints on the twin's screen on the centre stage.
5. **Type it on your phone.** Pick the phone to work on, run the saved macro and export printable instructions.
6. **Pair over Wi-Fi.** Pair with the phone's IP address, pairing port, 6-digit code and connect port.
7. **Copy files.** Pick folders under `/sdcard`, choose a PC folder and copy with progress.

The centre stage shows the twin's screen during rehearsal and the real phone once it is ready. With no screen yet, it
shows a phone outline with the current step. The Rescue panel reuses the same main-process pairing, fastboot, emulator,
speech and file-copy code as before.

## Pair over Wi-Fi in Ghosthands

The easiest way is the **Connect** wizard's **Wireless** tab, which shows a QR code for Android's wireless debugging
pairing. On Android 11 or later, open Wireless debugging, choose **Pair device with QR code** and scan the screen with
the phone. Ghosthands watches `adb mdns services` for the `_adb-tls-pairing` service that matches the QR name, pairs with
the QR password, then connects through `_adb-tls-connect`.

You can also pair with a code from either the Connect wizard or Rescue step 6:

1. Open the **Connect** wizard's **Wireless** tab, or **Rescue** mode in Ghosthands.
2. Click **Pair over Wi-Fi** in Rescue, or open **Use a pairing code instead** in the Connect wizard.
3. Enter the IP address shown on the phone, the pairing port and the 6-digit pairing code from Pair with code.
4. Enter the connect port from the main Wireless debugging screen. Android usually shows a different port from the pairing port.
5. Click **Pair and connect**. Ghosthands runs `adb pair` with an argument array and a timeout, then `adb connect` on the connect port. On success the phone appears in the device list as a Wi-Fi device.

Ghosthands remembers each Wi-Fi device it connects and reconnects it automatically when the connection drops. Open
**Check connection** in the sidebar or Grid view, or the Remembered Wi-Fi devices list in the Connect wizard, to turn
reconnect off or on, forget a device, or see its last connection time and last error. Remembered Wi-Fi devices and
automatic reconnect are built, not yet tested on hardware.

If pairing fails, check that both devices are on the same network, that the code has not expired and that you used the pairing port for the code and the connect port for the connection. A Wi-Fi router that isolates clients blocks this.

The same steps work by hand in a terminal:

```sh
adb pair 192.168.1.20:37099 123456
adb connect 192.168.1.20:5555
```

## Identify the phone in fastboot

You can read the model, codename, bootloader version and slot without the screen:

1. Power the phone off.
2. Hold Power and Volume down together until the bootloader screen appears. Android may show a small menu or a logo.
3. Connect the phone to the PC by USB and click **Identify** in Rescue mode. Ghosthands runs `fastboot devices` and `fastboot getvar all` with the fastboot binary that sits next to adb in the same platform-tools folder.
4. The Rescue panel shows the model for common Pixel codenames, the bootloader version and the current slot.

To leave the bootloader and start Android again, run `fastboot reboot` or click **Reboot phone**. If fastboot is not next to adb, install the full Android SDK Platform-Tools package, or set `ADB_PATH` to platform-tools' adb so fastboot is found in the same folder.

## Rehearse on an emulator twin

Trying the route on the dead phone by memory is slow. Ghosthands can create an Android emulator matching the phone's Android version and Pixel hardware profile:

1. Identify the phone in fastboot so Ghosthands knows the codename, or skip this and use the generic Pixel profile.
2. Install the matching Play Store system image. If it is missing, Rescue mode shows the exact command, for example:

   ```sh
   sdkmanager "system-images;android-33;google_apis_playstore;x86_64"
   ```

3. Click **Create and start twin**. Ghosthands finds the Android SDK from `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `%LOCALAPPDATA%\Android\Sdk` on Windows or `~/Android/Sdk` on Linux, runs `avdmanager create avd` with the Pixel profile and the `google_apis_playstore` image, and starts the emulator with the emulator binary.
4. In **Rehearse**, press **Record** and use the twin's screen on the centre stage with the keyboard. The keys go through scrcpy's UHID keyboard, which also works on the lock screen. Press **Add checkpoint** to record the text you expect to see or hear, such as `Developer options`, and **Add voice step** for a command such as `Hey Google, open developer options`.
5. Save the macro, then in **Type it on your phone** click **Export instructions** to get printable Markdown or HTML. Take that printout to the dead phone and type the same keys.

Checkpoints are checked against the screen's accessibility tree when a macro runs. If the expected text is not visible, the macro stops and reports which step failed. Voice steps are spoken on the PC when text-to-speech is available; otherwise the exported instructions tell you what to say.

## Copy files off

Once the phone is connected over USB or Wi-Fi with debugging authorized:

1. In Rescue step 7, **Copy files**, use the phone picked in **Type it on your phone**.
2. Select folders such as DCIM, Pictures, Download, Documents or WhatsApp media under `/sdcard`.
3. Click **Choose PC folder** and pick where the copy should go.
4. Click **Copy files off**. Ghosthands runs `adb pull` for each selected folder, shows progress folder by folder and finishes with a summary of pulled files and any failures.

Nothing is deleted or changed on the phone. Ghosthands never runs a delete command. If a folder is large, the copy can take a long time; keep the phone connected and awake and keep the PC on the same network.

## Limits

- **Pattern locks.** A keyboard cannot draw a pattern. If the phone only accepts a pattern, this route does not work.
- **Encrypted phones need the PIN.** Android encrypts user data by default. After a restart, an encrypted phone needs the PIN, pattern or password before its data and settings are readable. Ghosthands cannot decrypt it without that credential.
- **No way around a locked phone without the credential.** There is no supported trick to pass a PIN, pattern, password, Google account or factory reset protection. A factory reset erases the phone and does not help recover files.
- **USB debugging was never on.** The route needs the phone to reach Android and Developer options through voice and TalkBack. If the phone does not boot Android, or voice does not work, only repair or data recovery services can help.
- **Wireless debugging needs Android 11 or later.** On older Android, enable USB debugging instead and use a USB cable; that also needs the screen or TalkBack to accept the prompt.
- **Some makers restrict OTG on the lock screen or hide Developer options.** Results vary by phone and Android build. A Google Pixel has the most predictable route.
- **Voice assistants change.** Assistant and Gemini screens, wording and restrictions differ by region, language, account and update. Treat voice commands as optional help.
- **Fastboot is read-only here.** Rescue mode identifies the phone and can reboot it. It does not flash images, change slots, wipe data or bypass a locked bootloader.
- **A dead screen still needs charging and a working port.** If the USB port is also broken, a wireless charger powers the phone but OTG and adb need a working USB connection.

Next: [adb and platform-tools](../adb/).
