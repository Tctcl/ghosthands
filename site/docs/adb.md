---
title: adb and platform-tools
description: How Ghosthands finds adb, and how to download Google's Android SDK Platform-Tools from inside the app.
sidebar:
  order: 7
  label: adb
---

Ghosthands talks to Android phones and emulators through `adb`, from Google's Android SDK Platform-Tools.
Ghosthands does not bundle adb. It uses one you already have, or downloads Google's copy into its own data folder
when you ask it to.

:::note
Status: finding an existing adb is tested. The one-click download on Windows is **Built, not yet tested on hardware**.
The Connect wizard, USB vendor detection and QR pairing are built, not yet tested on hardware.
:::

## Where Ghosthands looks for adb

Ghosthands checks these places, in order:

1. the `ADB_PATH` environment variable,
2. `ANDROID_HOME`, then `ANDROID_SDK_ROOT`,
3. Android Studio's default SDK folder (`%LOCALAPPDATA%\Android\Sdk` on Windows),
4. the copy downloaded by Ghosthands, in the `platform-tools` folder inside its app data folder,
5. `adb` on your `PATH`.

If you have Android Studio, you probably already have adb in option 3.

## Connect a phone with the wizard

Click **Connect** in the top bar to open the Connect wizard. It has two tabs, **Wired** and **Wireless**, and both use
adb on this computer. Nothing connects to a phone without your click.

### Wired

1. Pick your phone brand: Pixel, Samsung, Xiaomi / HyperOS, OnePlus / Oppo, Motorola, Sony, Huawei, Nothing or Generic.
   The wizard follows the brand it detects from the USB vendor id when a phone is plugged in, even before adb is allowed
   to talk to it.
2. Follow the brand steps to turn on Developer options and USB debugging.
3. Plug the phone in with a USB cable that carries data. The wizard watches adb and advances through **No device**,
   **Unauthorized**, **Offline** and **Ready** on its own. When the phone is unauthorized, look at the phone and tap
   **Allow USB debugging**; choose **Always allow from this computer** to skip the prompt next time.
4. If the phone does not appear, the wizard says what to try: a data cable instead of a charge-only cable, another USB
   port, or the maker's Windows USB driver. On Windows, non-Pixel brands show a link to the OEM driver page.

### Wireless

The Wireless tab shows a QR code for Android's wireless debugging pairing. On the phone, open Settings, Developer options,
Wireless debugging, then **Pair device with QR code** and point the phone camera at the screen. Ghosthands generates a
random service name and password for `WIFI:T:ADB;S:<name>;P:<password>;;`, watches `adb mdns services` for the matching
`_adb-tls-pairing` service, runs `adb pair` with the QR password, then finds the `_adb-tls-connect` service and connects.

- **Pairing code instead.** Open the pairing code fallback and enter the IP address, pairing port, 6-digit code and
  connect port shown in Wireless debugging.
- **Switch this wired phone to Wi-Fi.** If a phone is already plugged in and authorized, click the button to run
  `adb tcpip 5555`, read the phone's Wi-Fi address and connect on port 5555. Ghosthands remembers the phone and
  reconnects it when it drops.
- **Remembered Wi-Fi devices.** Paired and switched phones appear in the list with a reconnect toggle and a Forget
  button. Ghosthands also remembers the same devices under **Check connection**.
- **Advanced options.** Show the adb path, platform and version, connect to a manual `ip:port`, and read the raw adb
  output from the last pairing or connection attempt.

## Download adb from Ghosthands

This works on Windows 10 and Windows 11. When Ghosthands cannot find adb, the sidebar says **adb isn't working.** Under
that notice, click **Download adb**.

The first time, Ghosthands shows a dialog with what it will download and from where: Google's Android SDK
Platform-Tools for Windows, from
`https://dl.google.com/android/repository/platform-tools-latest-windows.zip`. Android SDK Platform-Tools is Google's
software, not Ghosthands', and it is distributed under Google's terms. The dialog links to the
[Android SDK Platform-Tools page](https://developer.android.com/tools/releases/platform-tools), which opens in your
browser. Click **Accept and download** to continue, or **Cancel** to stop.

Ghosthands remembers your acceptance, so it does not show the terms again. It downloads the archive over HTTPS, stops
if it is larger than 50 MB or takes longer than two minutes, checks that it is a zip archive, and unpacks only the
files under `platform-tools/`. It rejects paths that try to leave that folder, including `..`, absolute paths and
drive letters. Before moving the files into place, it checks that `adb.exe` is there and looks like a Windows
program.

After a successful download, Ghosthands uses the new adb right away and checks for devices again. You do not need to
restart the app. The files live in `platform-tools/` in Ghosthands' app data folder, and you can delete that folder to
remove them.

## Install platform-tools yourself

You can always install Android SDK Platform-Tools from Google, or through Android Studio, and point Ghosthands at it:

- Set `ADB_PATH` to the full path of your `adb` or `adb.exe`. This takes priority over every other option.
- Or put adb in the Android SDK location in the list above.

To remove a downloaded copy and start again, close Ghosthands, delete the `platform-tools` folder in its app data
folder, and start the app again.

Next: [Architecture](../architecture/).
