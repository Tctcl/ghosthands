---
title: Install
description: What Ghosthands needs and how to run it from source.
sidebar:
  order: 1
  label: Install
---

:::note
There are no installers or downloadable builds yet. Ghosthands runs from source. Installers are planned (phase 7 on
the [status table](../../#status)), and will be attached to
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases) once they exist.
:::

## Requirements

**On the PC**

- Git, to get the source.
- Node.js **26.15.0** and pnpm **12.29.0**. The repo pins both: Node in
  [`.node-version`](https://github.com/Tctcl/ghosthands/blob/main/.node-version), pnpm in
  [`package.json`](https://github.com/Tctcl/ghosthands/blob/main/package.json). pnpm refuses other versions. A
  version manager such as fnm, nvm or Volta picks up `.node-version`.
- `adb` from the Android SDK platform tools. Ghosthands looks for it in this order:
  1. the `ADB_PATH` environment variable,
  2. `ANDROID_HOME`, then `ANDROID_SDK_ROOT`,
  3. Android Studio's default SDK folder (`%LOCALAPPDATA%\Android\Sdk` on Windows, `~/Library/Android/sdk` on
     macOS, `~/Android/Sdk` on Linux),
  4. `adb` on your `PATH`.

  If you have Android Studio, you probably have adb already.

**On the phone**

- An Android phone with USB debugging turned on, or an Android emulator.

You don't need scrcpy. Ghosthands downloads the one file it needs from scrcpy (its device server, version 5.1) and
checks it against a SHA-256 hash pinned in
[`scrcpy-server.json`](https://github.com/Tctcl/ghosthands/blob/main/scrcpy-server.json).

## Platforms

Ghosthands is an Electron app and the code avoids platform-specific paths, but I've only run it on Windows so far.
CI builds it on Linux. If you try it on macOS or Linux, I'd like to hear how it went in an
[issue](https://github.com/Tctcl/ghosthands/issues).

## Run from source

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

Next: [Getting started](../getting-started/).
