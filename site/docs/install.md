---
title: Install
description: Download Ghosthands for Windows or Linux, install it with a package manager, or run it from source.
sidebar:
  order: 1
  label: Install
---

Ghosthands runs on Windows 10, Windows 11 and Linux (x64) with full feature parity. Installers are configured for all
three platforms; the first release is pending. Until it is published, [run from source](#run-from-source).

When the first release is published, installers will be attached to
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases).

macOS is not supported yet. Ghosthands is an Electron app, so a macOS build is possible, and contributions are
welcome. There is no iOS app.

## Windows 10 and Windows 11

When the first release is published, download the installer (`Ghosthands-<version>-win-x64.exe`) or the portable zip
(`Ghosthands-<version>-win-x64.zip`) from [GitHub Releases](https://github.com/Tctcl/ghosthands/releases). The
installer is per-user and lets you choose the installation folder.

### winget

```sh
winget install --id Tctcl.Ghosthands -e
```

### Scoop

The Scoop manifest is in [`packaging/scoop/ghosthands.json`](https://github.com/Tctcl/ghosthands/blob/main/packaging/scoop/ghosthands.json).
Install it from a Scoop bucket when one carries it, or straight from the manifest URL:

```sh
scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json
```

### SmartScreen warning

The Windows installer is not code signed yet. On first run, SmartScreen may say **Windows protected your PC**. Click
**More info**, then **Run anyway**. Signing through SignPath Foundation is planned.

## Linux

When the first release is published, download the AppImage, deb or rpm from
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases):

- **Debian and Ubuntu:** `sudo apt install ./Ghosthands-<version>-linux-x64.deb`
- **Fedora:** `sudo dnf install ./Ghosthands-<version>-linux-x64.rpm`
- **Any distribution, AppImage:** make it executable and run it:
  `chmod +x Ghosthands-<version>-linux-x64.AppImage && ./Ghosthands-<version>-linux-x64.AppImage`
- **Arch Linux (AUR):** `yay -S ghosthands-bin` or `paru -S ghosthands-bin`. The AUR package `ghosthands-bin`
  repackages the release AppImage.

### adb on Linux

Ghosthands does not bundle adb. Install it from your distribution's packages, or on Windows use the one-click
download in the app (after accepting Google's terms for Android SDK Platform-Tools):

- Debian and Ubuntu: `sudo apt install adb`
- Fedora: `sudo dnf install android-tools`
- Arch: `sudo pacman -S android-tools`

If `adb devices` shows your phone as `no permissions` or does not list it over USB, install your distribution's udev
rules: `android-sdk-platform-tools-common` on Debian and Ubuntu, or `android-udev` on Arch. On Fedora, add an Android
udev rules file as `/etc/udev/rules.d/51-android.rules`. Then reconnect the phone and run `adb kill-server`.

## Windows 10, Windows 11 and Linux

Ghosthands has full feature parity on Windows 10, Windows 11 and Linux (x64). In Camera and audio mode, the camera
core works today but is untested on real hardware: live preview, the Linux virtual camera through v4l2loopback and
ffmpeg, and audio through VB-Cable on Windows and PipeWire virtual devices on Linux. The Windows virtual camera comes
with the native helper:

- **Windows 11:** `MFCreateVirtualCamera` (Media Foundation, no third-party driver).
- **Windows 10:** a DirectShow virtual camera filter (OBS-style), registered with admin rights once at install.
  Media Foundation-only apps such as the Windows Camera app will not see it.
- **Linux:** v4l2loopback. You install it; the app shows a notice and links the guide when it is missing.

Until the native helper ships, the mode shows the Windows virtual camera as unavailable. See
[Camera, mic and speaker](../camera-and-audio/) for the details.

## Requirements

**On the PC**

- Windows 10 or Windows 11 (x64), or Linux (x64).
- `adb` from the Android SDK platform tools. Ghosthands looks for it in this order:
  1. the `ADB_PATH` environment variable,
  2. `ANDROID_HOME`, then `ANDROID_SDK_ROOT`,
  3. Android Studio's default SDK folder (`%LOCALAPPDATA%\Android\Sdk` on Windows, `~/Android/Sdk` on Linux),
  4. the copy downloaded by Ghosthands into its app data folder,
  5. `adb` on your `PATH`.

  If Ghosthands finds no adb, the sidebar offers a one-click download of Google's Platform-Tools after showing Google's
  terms on Windows. On Linux, your distribution's `adb` package is usually the simplest option.

**On the phone**

- An Android phone with USB debugging turned on, or an Android emulator.

You don't need scrcpy. The installers bundle scrcpy's device server (version 5.1). When running from source,
Ghosthands downloads the one file it needs and checks it against a SHA-256 hash pinned in
[`scrcpy-server.json`](https://github.com/Tctcl/ghosthands/blob/main/scrcpy-server.json).

## Run from source

You need Git, Node.js **26.15.0** and pnpm **12.29.0**. The repo pins both: Node in
[`.node-version`](https://github.com/Tctcl/ghosthands/blob/main/.node-version), pnpm in
[`package.json`](https://github.com/Tctcl/ghosthands/blob/main/package.json). pnpm refuses other versions. A version
manager such as fnm, nvm or Volta picks up `.node-version`.

```sh
git clone https://github.com/Tctcl/ghosthands.git
cd ghosthands
pnpm install
pnpm dev
```

The first `pnpm dev` downloads two things and skips them after that:

- Electron's binary, about 100 MB.
- scrcpy's device server, about 700 KB, checked against its pinned SHA-256.

To run the production build instead of the dev server:

```sh
pnpm build
pnpm preview
```

`pnpm dist:win` and `pnpm dist:linux` build the installers locally on Windows or Linux.

Next: [Getting started](../getting-started/).
