---
title: Installation
description: Was Ghosthands braucht und wie du es aus dem Quellcode startest.
sidebar:
  order: 1
  label: Installation
---

:::note
Installer oder fertige Builds gibt es noch nicht, Ghosthands läuft aus dem Quellcode. Installer sind geplant (Phase 7
in der [Übersicht](../../#stand)) und landen unter
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases), sobald es sie gibt.
:::

## Voraussetzungen

**Auf dem PC**

- Git, um den Quellcode zu holen.
- Node.js **26.15.0** und pnpm **12.29.0**. Beide Versionen sind im Repository festgelegt: Node in
  [`.node-version`](https://github.com/Tctcl/ghosthands/blob/main/.node-version), pnpm in
  [`package.json`](https://github.com/Tctcl/ghosthands/blob/main/package.json). Andere Versionen lehnt pnpm ab. Ein
  Versionsmanager wie fnm, nvm oder Volta liest `.node-version` automatisch.
- `adb` aus den Platform Tools des Android SDK. Ghosthands sucht es in dieser Reihenfolge:
  1. in der Umgebungsvariable `ADB_PATH`,
  2. in `ANDROID_HOME`, dann `ANDROID_SDK_ROOT`,
  3. im Standardordner von Android Studio (`%LOCALAPPDATA%\Android\Sdk` unter Windows, `~/Library/Android/sdk`
     unter macOS, `~/Android/Sdk` unter Linux),
  4. als `adb` im `PATH`.

  Wenn du Android Studio installiert hast, ist adb sehr wahrscheinlich schon da.

**Auf dem Smartphone**

- Ein Android-Smartphone mit aktiviertem USB-Debugging, oder ein Android-Emulator.

scrcpy brauchst du nicht. Ghosthands lädt die eine Datei, die es von scrcpy braucht (den Geräte-Server in Version
5.1), selbst herunter und prüft sie gegen den SHA-256-Hash in
[`scrcpy-server.json`](https://github.com/Tctcl/ghosthands/blob/main/scrcpy-server.json).

## Plattformen

Ghosthands ist eine Electron-App, und der Code vermeidet plattformspezifische Pfade. Getestet habe ich bisher aber
nur unter Windows. Die CI baut unter Linux. Wenn du es unter macOS oder Linux ausprobierst, freue ich mich über ein
[Issue](https://github.com/Tctcl/ghosthands/issues) mit deinen Erfahrungen.

## Aus dem Quellcode starten

```sh
git clone https://github.com/Tctcl/ghosthands.git
cd ghosthands
pnpm install
pnpm dev
```

Beim ersten `pnpm dev` werden zwei Dinge heruntergeladen, danach nicht mehr:

- das Electron-Binary, etwa 100 MB,
- der Geräte-Server von scrcpy, etwa 700 KB, geprüft gegen seinen SHA-256-Hash.

Um den Produktions-Build statt des Dev-Servers zu starten:

```sh
pnpm build
pnpm preview
```

Weiter mit: [Erste Schritte](../getting-started/).
