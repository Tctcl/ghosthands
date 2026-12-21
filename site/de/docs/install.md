---
title: Installation
description: Ghosthands für Windows oder Linux herunterladen, mit einem Paketmanager installieren oder aus dem Quellcode starten.
sidebar:
  order: 1
  label: Installation
---

Ghosthands läuft unter Windows 10, Windows 11 und Linux (x64) mit vollem Funktionsumfang. Installer sind für alle
drei Plattformen konfiguriert; die erste Veröffentlichung steht aus. Bis dahin startest du Ghosthands
[aus dem Quellcode](#aus-dem-quellcode-starten).

Sobald die erste Version veröffentlicht ist, hängen die Installer an den
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases).

macOS wird noch nicht unterstützt. Ghosthands ist eine Electron-App, deshalb ist ein macOS-Build möglich, und
Beiträge sind willkommen. Eine iOS-App gibt es nicht.

## Windows 10 und Windows 11

Sobald die erste Version veröffentlicht ist, lade den Installer (`Ghosthands-<version>-win-x64.exe`) oder das portable
Zip (`Ghosthands-<version>-win-x64.zip`) von den [GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter.
Der Installer installiert pro Benutzer und lässt dich den Installationsordner wählen.

### winget

```sh
winget install --id Tctcl.Ghosthands -e
```

### Scoop

Das Scoop-Manifest liegt in
[`packaging/scoop/ghosthands.json`](https://github.com/Tctcl/ghosthands/blob/main/packaging/scoop/ghosthands.json).
Installiere es aus einem Scoop-Bucket, wenn einer es führt, oder direkt über die Manifest-URL:

```sh
scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json
```

### SmartScreen-Warnung

Der Windows-Installer ist noch nicht signiert. Beim ersten Start kann SmartScreen **Windows hat den PC geschützt**
anzeigen. Klicke auf **Weitere Informationen** und dann auf **Trotzdem ausführen**. Die Signierung über die SignPath
Foundation ist geplant.

## Linux

Sobald die erste Version veröffentlicht ist, lade die AppImage-, deb- oder rpm-Datei von den
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter:

- **Debian und Ubuntu:** `sudo apt install ./Ghosthands-<version>-linux-x64.deb`
- **Fedora:** `sudo dnf install ./Ghosthands-<version>-linux-x64.rpm`
- **Jede Distribution, AppImage:** ausführbar machen und starten:
  `chmod +x Ghosthands-<version>-linux-x64.AppImage && ./Ghosthands-<version>-linux-x64.AppImage`
- **Arch Linux (AUR):** `yay -S ghosthands-bin` oder `paru -S ghosthands-bin`. Das AUR-Paket `ghosthands-bin`
  packt das Release-AppImage neu.

### adb unter Linux

Ghosthands liefert adb nicht mit. Installiere es aus den Paketen deiner Distribution oder nutze unter Windows den
Ein-Klick-Download in der App (nachdem du Googles Bedingungen für Android SDK Platform-Tools akzeptiert hast):

- Debian und Ubuntu: `sudo apt install adb`
- Fedora: `sudo dnf install android-tools`
- Arch: `sudo pacman -S android-tools`

Wenn `adb devices` dein Smartphone als `no permissions` zeigt oder es per USB nicht aufführt, installiere die
udev-Regeln deiner Distribution: `android-sdk-platform-tools-common` unter Debian und Ubuntu oder `android-udev` unter
Arch. Unter Fedora legst du eine Android-udev-Regeldatei als `/etc/udev/rules.d/51-android.rules` ab. Verbinde das
Smartphone dann neu und führe `adb kill-server` aus.

## Windows 10, Windows 11 und Linux

Ghosthands hat vollen Funktionsumfang unter Windows 10, Windows 11 und Linux (x64). Im Modus Kamera und Audio läuft
der Kamera-Kern heute, ist aber auf echter Hardware noch ungetestet: Live-Vorschau, die virtuelle Linux-Kamera über
v4l2loopback und ffmpeg sowie Audio über VB-Cable unter Windows und virtuelle PipeWire-Geräte unter Linux. Die
virtuelle Kamera unter Windows kommt mit dem nativen Helfer:

- **Windows 11:** `MFCreateVirtualCamera` (Media Foundation, kein Fremdtreiber).
- **Windows 10:** ein DirectShow-Filter für virtuelle Kameras (im Stil von OBS), der bei der Installation einmal mit
  Administratorrechten registriert wird. Apps, die nur Media Foundation nutzen, etwa die Windows-Kamera-App, sehen ihn
  nicht.
- **Linux:** v4l2loopback. Das installierst du selbst; fehlt es, zeigt die App einen Hinweis und verlinkt die Anleitung.

Bis der native Helfer verfügbar ist, zeigt der Modus die virtuelle Kamera unter Windows als nicht verfügbar. Details
stehen unter [Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

## Voraussetzungen

**Auf dem PC**

- Windows 10 oder Windows 11 (x64) oder Linux (x64).
- `adb` aus den Platform Tools des Android SDK. Ghosthands sucht es in dieser Reihenfolge:
  1. in der Umgebungsvariable `ADB_PATH`,
  2. in `ANDROID_HOME`, dann `ANDROID_SDK_ROOT`,
  3. im Standardordner von Android Studio (`%LOCALAPPDATA%\Android\Sdk` unter Windows, `~/Android/Sdk` unter Linux),
  4. in der Kopie, die Ghosthands in seinen Datenordner herunterlädt,
  5. als `adb` im `PATH`.

  Findet Ghosthands kein adb, bietet die Seitenleiste unter Windows einen Ein-Klick-Download von Googles Platform-Tools
  an, nachdem Googles Bedingungen angezeigt wurden. Unter Linux ist das `adb`-Paket deiner Distribution meist der
  einfachste Weg.

**Auf dem Smartphone**

- Ein Android-Smartphone mit aktiviertem USB-Debugging, oder ein Android-Emulator.

scrcpy brauchst du nicht. Die Installer enthalten den Geräte-Server von scrcpy (Version 5.1). Beim Start aus dem
Quellcode lädt Ghosthands die eine Datei, die es braucht, selbst herunter und prüft sie gegen den SHA-256-Hash in
[`scrcpy-server.json`](https://github.com/Tctcl/ghosthands/blob/main/scrcpy-server.json).

## Aus dem Quellcode starten

Du brauchst Git, Node.js **26.15.0** und pnpm **12.29.0**. Beide Versionen sind im Repository festgelegt: Node in
[`.node-version`](https://github.com/Tctcl/ghosthands/blob/main/.node-version), pnpm in
[`package.json`](https://github.com/Tctcl/ghosthands/blob/main/package.json). Andere Versionen lehnt pnpm ab. Ein
Versionsmanager wie fnm, nvm oder Volta liest `.node-version` automatisch.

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

`pnpm dist:win` und `pnpm dist:linux` bauen die Installer lokal unter Windows oder Linux.

Weiter mit: [Erste Schritte](../getting-started/).
