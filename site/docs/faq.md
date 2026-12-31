---
title: FAQ
description: "Answers to common questions about Ghosthands: platforms, iPhone, macOS, Wi-Fi adb, Windows 10 camera limits, SmartScreen, scrcpy and the roadmap."
sidebar:
  order: 14
  label: FAQ
---

## Is Ghosthands free?

Yes. Ghosthands is open source under the MIT licence. There is no account and no cloud service. Everything runs on
your PC and on the phone.

## Does Ghosthands send data about me?

Only if you choose to. From version 0.1.0-alpha.3 the app asks once whether you want to share everything, the basics or
nothing about how you use it. What is on your screens, what you type and where you tap is never sent. You can change
your choice, see what is sent and delete it under **Settings > Sharing**. The details are on the
[privacy page](https://ghosthands.top/privacy/).

## Do I need scrcpy or adb?

You do not need scrcpy. Ghosthands bundles scrcpy's device server (version 5.1) and checks it before use.

You do need adb from Google's Android SDK Platform-Tools. Ghosthands looks for an existing adb first. If it finds
none on Windows, it offers a one-click download of Google's Platform-Tools after showing Google's terms. On Linux,
install adb from your distribution. See [adb](../adb/) for where Ghosthands looks and how the download works.

## Does Ghosthands work with an iPhone?

No. Ghosthands works with Android phones and Android emulators only. iPhones are not supported, and there is no
iOS version. The app talks to devices through adb and scrcpy's Android server, which do not apply to iPhones.

## Does Ghosthands run on macOS?

Not yet. Ghosthands is an Electron app, so a macOS build is possible, but no macOS build is made today.
Contributions are welcome. Windows 10, Windows 11 and Linux (x64) are the supported platforms.

## Can I use a phone over Wi-Fi with adb?

Yes, as long as adb on your PC can reach the phone. Pair and connect with adb first:

- On Android 11 and newer, turn on **Wireless debugging** in developer options, then use `adb pair <phone-ip>:<port>`
  and `adb connect <phone-ip>:<port>` on the PC.
- On older phones, connect by USB once and run `adb tcpip 5555`, then `adb connect <phone-ip>:5555`.

Ghosthands lists the phone with a **Wi-Fi** chip and starts its screen like a USB device. The same Wi-Fi network is
needed for both devices. The **Connect** window pairs over Wi-Fi with a QR code or a pairing code, so you don't have to type the commands. Wi-Fi
pairing and switching a phone from USB to Wi-Fi are built, not yet tested on hardware. Ghosthands remembers each Wi-Fi phone it connects and finds
it again when its address changes, tested on a Nothing Phone (A059). Automatic reconnect is built, not yet tested on
hardware. Open the **Connect** window to turn reconnect off or on or to forget a device. If the connection still fails,
run `adb connect` again.

## Why does a banking app or other protected app show a black screen?

Android sets `FLAG_SECURE` on some windows, such as banking apps, payment screens, password managers and DRM video.
Android then blocks screenshots and screen capture for that window. Ghosthands shows that black picture. It cannot
get past `FLAG_SECURE`, and there is no supported setting in Ghosthands, adb or scrcpy to enable capture. See
[Secure screens](../secure-screens/) for what is and is not possible.

## Why does Windows show a SmartScreen warning?

The Windows installer is not code signed yet. On first run, SmartScreen may
say **Windows protected your PC**. Click **More info**, then **Run anyway**. Signing through SignPath Foundation is
planned for the open-source project. Installers stay unsigned until that is approved.

## What about the camera on Windows 10?

Front and back cameras live at the same time are tested on a Pixel 7 Pro and a Nothing Phone (A059), and the pro camera
(every back lens, manual ISO, shutter, focus and white balance, RAW photos, bursts, brackets and video in 4K at 60 fps)
is tested on a Pixel 7 Pro. The Windows virtual camera works in OBS on Windows 11, one camera at a time, on both
phones; Windows 10 and other programs have not been tried yet. It needs no administrator rights. Programs that only use
Media Foundation, such as the Windows Camera app, do not see it. The Linux virtual camera with v4l2loopback and ffmpeg,
the virtual microphone, the phone as speaker, the audio patch panel and audio through VB-Cable on Windows and PipeWire
on Linux are built, not yet tested on hardware. Sound has not been tested on a real phone yet. Ghosthands never bundles
or installs a driver. Agents and scripts can check camera status, list lenses, change camera settings, take pictures
and record video. Camera pictures and 30 seconds of sound were tested on the Android emulator (2026-12-24); the pro
camera tools are built, not yet tested on hardware. See [Camera, mic and speaker](../camera-and-audio/) for the guide.

## How is Ghosthands different from scrcpy?

Ghosthands uses scrcpy's server on the phone. scrcpy is lighter and has more video options. Ghosthands adds a
canvas for several phones, agents over MCP on phones, browsers and Windows programs, permissions, cursors, pause and the
action log, macros, rooms, camera and sound, the pro camera, game controls, rescue, and the script API and SDKs. Some of
it is tested; the [status page](https://ghosthands.top/status/) says what is tested and where. Alpha installers are on
GitHub Releases; packages come with 1.0. The full comparison is on [Compared with scrcpy](../compared-with-scrcpy/).

## How do I keep agents from acting unseen?

Every agent action draws a cursor in the agent's colour on the phone, browser page or program window, and the activity
list shows what each agent did. The first time an agent looks at or controls a device, a website or a program,
Ghosthands asks you. Ctrl+Alt+P or the Pause button stops every agent, macro and script at once. Every call is written
to the action log, typed text is never logged, and agents get no shell tool and no PC clipboard access. Your own input
wins at any time. See [Security](../security/) for the details.

## How do I report a problem?

Open **Settings**, **About** and click **Report a problem**, or press **Ctrl+K** and choose **Report a problem**. You
can also use **Report a problem** on a crash notice, an error fallback or the **Report** link beside a failed screen
or camera error. Describe what happened, then review the exact report text below it. It contains the app version, OS,
install type, app language, adb version, uptime, connected phones (model, Android version, connection and state),
running features and recent errors. Tick or untick **Include the app log** to include the last 200 redacted app log
lines (at most 60 KB). The report has no names, serial numbers or addresses and is redacted before it is shown.

Nothing is sent by itself. **Open on GitHub** copies the full report to your clipboard and opens the prefilled bug form
in your browser; paste the copied report into the **Logs** field. GitHub issues are public. **Save as file** saves the
report locally, and **Copy** copies it. The app log is local at `logs/app.log` in the app data folder; **Open log
folder** is in **Settings**, **General**. Native crash dumps stay on your PC and are never attached; the report only
says how many exist. See [Security](../security/) for what is logged and what is never logged.

## When will the planned features be ready?

There are no promised dates. Ghosthands is early and changes often. The status table on the docs home page and the
status on the [website](https://ghosthands.top/status/) list what is tested, what is built but not yet tested on
hardware and what is planned. Alpha installers are on GitHub Releases; packages come with 1.0. See [Install](../install/).

## Can I use Ghosthands with an Android emulator?

Yes. Start an emulator from Android Studio before or after Ghosthands. It appears in the device list with an
**Emulator** chip and works like a phone, though software encoding can make the first frame slow.
