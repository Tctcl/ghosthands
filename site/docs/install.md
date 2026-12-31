---
title: Install
description: Download Ghosthands for Windows or Linux, install it with a package manager, or run it from source.
sidebar:
  order: 1
  label: Install
---

Ghosthands targets the same features on Windows 10, Windows 11 and Linux (x64). Not all of them have been tested yet;
the [docs home](../../) has the status table.

Ghosthands is an alpha: things break and change without notice. Download it from
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases), or [run it from source](#run-from-source). The
Windows installer has been tried on Windows 11. Windows 10 and the Linux files have not been tried yet.

macOS is not supported yet. Ghosthands is an Electron app, so a macOS build is possible, and contributions are
welcome. There is no iOS app. iPhone is not supported.

## Windows 10 and Windows 11

Download the installer (`Ghosthands-<version>-win-x64.exe`) or the portable zip
(`Ghosthands-<version>-win-x64.zip`) from [GitHub Releases](https://github.com/Tctcl/ghosthands/releases). The
installer installs for your user only and does not ask for administrator rights. It shows the MIT licence, lets you
choose the installation folder, and offers an optional **Add the virtual camera** checkbox,
so programs such as OBS can show your phone's camera. You can also do it later with **Add virtual camera** in Camera and
audio under Setup. The finish page has **Launch Ghosthands**. When you
uninstall Ghosthands, the uninstaller asks whether to keep your settings, agent tokens, macros and logs. Choose Yes to
keep them or No to delete them.

### winget

The winget manifest is in `packaging/winget/`. It is not published before 1.0, so the command below does
not work yet.

```sh
winget install --id Tctcl.Ghosthands -e
```

### Scoop

The Scoop manifest is in [`packaging/scoop/ghosthands.json`](https://github.com/Tctcl/ghosthands/blob/main/packaging/scoop/ghosthands.json).
It is not published before 1.0. After that, install it from a Scoop bucket when one carries it, or
straight from the manifest URL:

```sh
scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json
```

### SmartScreen warning

The Windows installer is not code signed yet. SmartScreen may say **Windows
protected your PC** on first run. Click **More info**, then **Run anyway**. Signing through SignPath Foundation is
planned.

## Linux

Download the AppImage, deb or rpm from
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases):

- **Debian and Ubuntu:** `sudo apt install ./Ghosthands-<version>-linux-amd64.deb`
- **Fedora:** `sudo dnf install ./Ghosthands-<version>-linux-x86_64.rpm`
- **Any distribution, AppImage:** make it executable and run it:
  `chmod +x Ghosthands-<version>-linux-x86_64.AppImage && ./Ghosthands-<version>-linux-x86_64.AppImage`
- **Arch Linux (AUR):** the `ghosthands-bin` manifest is in `packaging/aur/` and is not published yet. After the
  1.0 release and AUR publication, install it with `yay -S ghosthands-bin` or `paru -S ghosthands-bin`. The
  package repackages the release AppImage.

## Updating

Installed from the Windows installer or the Linux AppImage, Ghosthands checks GitHub Releases in the background:
after a short delay on start and every 6 hours while it is open. Updates download in the background. Ghosthands never
restarts on its own. When an update is ready, an **Update ready** pill appears in the top bar, and **Restart to
update** in Settings under Updates restarts and installs it only when you click. Settings under Updates also has
**Check now**, automatic checks on or off, and the **Stable** or **Preview** channel (Preview includes prereleases).

Until version 1.0 there are only alphas and betas, so new installations use **Preview**. If you still have
0.1.0-alpha.1, choose **Preview** yourself: it starts on Stable and is not offered newer alphas.

Update events go to stderr and contain no personal data.

Installed with winget, Scoop, the AUR package, deb or rpm, Ghosthands does not replace its own files. It shows that a
new version is available and the update command for that package manager:

- **winget:** `winget upgrade --id Tctcl.Ghosthands -e`
- **Scoop:** `scoop update ghosthands`
- **AUR:** `yay -S ghosthands-bin`, or `paru -S ghosthands-bin`
- **Debian and Ubuntu:** `sudo apt update && sudo apt install --only-upgrade ghosthands`
- **Fedora:** `sudo dnf upgrade ghosthands`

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

The same features are built for Windows 10, Windows 11 and Linux (x64), but not all have been tested yet. In Camera
and audio mode, front and back cameras, both at once, are tested on a Pixel 7 Pro and a Nothing Phone (A059), and the
pro camera is tested on a Pixel 7 Pro. The Windows virtual camera works in OBS on Windows 11, one camera at a time;
Windows 10 and other programs have not been tried yet. The Linux virtual camera through v4l2loopback and ffmpeg, the
virtual microphone, phone as speaker and audio through VB-Cable on Windows and PipeWire virtual devices on Linux are
built, not yet tested on hardware:

- **Windows 10 and 11:** a DirectShow camera filter (OBS-style), added for your user without administrator rights.
  Programs that only use Media Foundation, such as the Windows Camera app, do not see it.
- **Linux:** v4l2loopback. You install it; the app shows a notice and links the guide when it is missing.

See [Camera, mic and speaker](../camera-and-audio/) for the details.

## Requirements

**On the PC**

- Windows 10 or Windows 11 (x64), or Linux (x64).
- For browser control: Chrome, Edge or Chromium on the PC. For your own tabs: Chrome, Edge or Firefox with the Ghosthands
  extension. Desktop program control is Windows only.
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

You don't need scrcpy. The packaging is configured to bundle scrcpy's device server (version 5.1) in the installers.
When running from source, Ghosthands downloads the one file it needs and checks it against a SHA-256 hash pinned in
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

`pnpm dist:win` and `pnpm dist:linux` build the installers locally on Windows or Linux. Packaging is configured;
installers are on GitHub Releases, packages come with 1.0.

Next: [Getting started](../getting-started/).
