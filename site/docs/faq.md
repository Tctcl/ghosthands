---
title: FAQ
description: Answers to common questions about Ghosthands: platforms, iPhone, macOS, Wi-Fi adb, Windows 10 camera limits, SmartScreen, scrcpy and the roadmap.
sidebar:
  order: 14
  label: FAQ
---

## Is Ghosthands free?

Yes. Ghosthands is open source under the MIT licence. There is no account and no cloud service. Everything runs on
your PC and on the phone.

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
needed for both devices. There is no wireless pairing screen in the app yet; use the adb commands for now. I have
tested USB and emulators but not a screen over Wi-Fi yet. If the connection drops, run `adb connect` again.

## Why does Windows show a SmartScreen warning?

The Windows installer is not code signed yet. On first run, SmartScreen may say **Windows protected your PC**. Click
**More info**, then **Run anyway**. Signing through SignPath Foundation is planned for the open-source project.
Installers stay unsigned until that is approved.

## What about the camera on Windows 10?

The camera core works today but is untested on real hardware: a live phone camera preview, the Linux virtual camera
with v4l2loopback and ffmpeg, and audio through VB-Cable on Windows and PipeWire virtual devices on Linux. The
Windows virtual camera comes with the native helper. On Windows 11 that helper will use the built-in virtual camera
API (`MFCreateVirtualCamera`), with no third-party driver. On Windows 10 it will use a DirectShow virtual camera
filter, registered once with admin rights at install. Apps that only use Media Foundation, such as the Windows
Camera app, will not see it. Apps that support DirectShow, such as OBS and many chat apps, can. Until the helper
ships, the mode shows the Windows virtual camera as unavailable. Audio uses VB-Cable on Windows and PipeWire virtual
devices on Linux. Ghosthands never bundles or installs a driver. See [Camera, mic and speaker](../camera-and-audio/)
for the guide.

## How is Ghosthands different from scrcpy?

Ghosthands uses scrcpy's server on the phone. scrcpy is lighter and has more video options. Ghosthands adds Use
mode, agents over MCP with permissions, cursors, pause and the action log, macros, Games mode, rooms and the
multi-phone grid, the camera core, and the script API and SDKs. The Windows virtual camera, game tools for agents,
camera streams for agents and installers are still coming. The full comparison is on
[Compared with scrcpy](../compared-with-scrcpy/).

## How do I keep agents from acting unseen?

Every agent action draws a cursor in the agent's colour, and presence badges show which agents are active. The first
time an agent looks at or controls a device, Ghosthands asks you. Ctrl+Alt+P or the Pause button stops every agent at
once. Every call is written to the action log, typed text is never logged, and agents get no shell tool and no PC
clipboard access. See [Security](../security/) for the details.

## When will the planned features be ready?

There are no promised dates. Ghosthands is early and changes often. The status table on the docs home page and the
roadmap on the [website](https://ghosthands.top/#roadmap) list what works today and what is coming. Installers are
configured, but the first release is pending; until then you can run from source. See [Install](../install/).

## Can I use Ghosthands with an Android emulator?

Yes. Start an emulator from Android Studio before or after Ghosthands. It appears in the device list with an
**Emulator** chip and works like a phone, though software encoding can make the first frame slow.
