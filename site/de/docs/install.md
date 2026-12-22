---
title: Installation
description: Ghosthands für Windows oder Linux herunterladen, mit einem Paketmanager installieren oder aus dem Quellcode starten.
sidebar:
  order: 1
  label: Installation
---

Ghosthands zielt auf dieselben Funktionen unter Windows 10, Windows 11 und Linux (x64). Noch sind nicht alle
getestet; die Statustabelle steht auf der [Dokumentations-Startseite](../../). Packaging ist für alle drei
Plattformen konfiguriert, aber bis zur ersten Veröffentlichung gibt es keine Installer und keine Pakete. Bis dahin
startest du Ghosthands [aus dem Quellcode](#aus-dem-quellcode-starten).

Sobald die erste Version veröffentlicht ist, hängen die Installer an den
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases).

macOS wird noch nicht unterstützt. Ghosthands ist eine Electron-App, deshalb ist ein macOS-Build möglich, und
Beiträge sind willkommen. Eine iOS-App gibt es nicht. iPhone wird nicht unterstützt.

## Windows 10 und Windows 11

Sobald die erste Version veröffentlicht ist, lade den Installer (`Ghosthands-<version>-win-x64.exe`) oder das portable
Zip (`Ghosthands-<version>-win-x64.zip`) von den [GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter.
Der Installer installiert nur für deinen Benutzer und verlangt keine Administratorrechte. Er zeigt die MIT-Lizenz,
lässt dich den Installationsordner wählen und bietet optional **Register the virtual camera (needs admin once)** an.
Dieser optionale Schritt registriert den Kamera-Helfer und fragt Windows nur dann nach Administratorrechten; Windows 10
braucht die DirectShow-Registrierung für seine virtuelle Kamera. Du kannst das später auch über **Register camera
(needs admin once)** unter Kamera und Audio im Reiter Setup erledigen. Auf der letzten Seite steht **Launch
Ghosthands**. Beim Deinstallieren fragt Ghosthands, ob deine Einstellungen, Agent-Tokens, Makros und Protokolle
behalten werden sollen. Wähle Ja zum Behalten oder Nein zum Löschen.

### winget

Das winget-Manifest liegt in `packaging/winget/`. Es wird erst zur ersten Veröffentlichung veröffentlicht, deshalb
funktioniert der Befehl unten noch nicht.

```sh
winget install --id Tctcl.Ghosthands -e
```

### Scoop

Das Scoop-Manifest liegt in
[`packaging/scoop/ghosthands.json`](https://github.com/Tctcl/ghosthands/blob/main/packaging/scoop/ghosthands.json).
Es wird erst zur ersten Veröffentlichung veröffentlicht. Danach installierst du es aus einem Scoop-Bucket, wenn einer
es führt, oder direkt über die Manifest-URL:

```sh
scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json
```

### SmartScreen-Warnung

Der Windows-Installer ist noch nicht signiert. Sobald die erste Version veröffentlicht ist, kann SmartScreen beim
ersten Start **Windows hat den PC geschützt** anzeigen. Klicke auf **Weitere Informationen** und dann auf
**Trotzdem ausführen**. Die Signierung über die SignPath Foundation ist geplant.

## Linux

Sobald die erste Version veröffentlicht ist, lade die AppImage-, deb- oder rpm-Datei von den
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter:

- **Debian und Ubuntu:** `sudo apt install ./Ghosthands-<version>-linux-x64.deb`
- **Fedora:** `sudo dnf install ./Ghosthands-<version>-linux-x64.rpm`
- **Jede Distribution, AppImage:** ausführbar machen und starten:
  `chmod +x Ghosthands-<version>-linux-x64.AppImage && ./Ghosthands-<version>-linux-x64.AppImage`
- **Arch Linux (AUR):** das Manifest `ghosthands-bin` liegt in `packaging/aur/` und ist noch nicht veröffentlicht.
  Nach der ersten Veröffentlichung und der Aufnahme in das AUR installierst du es mit `yay -S ghosthands-bin` oder
  `paru -S ghosthands-bin`. Das Paket packt das Release-AppImage neu.

## Aktualisieren

Wenn du Ghosthands mit dem Windows-Installer oder dem Linux-AppImage installiert hast, prüft die App im Hintergrund
auf GitHub Releases: kurz nach dem Start und dann alle 6 Stunden, solange sie offen ist. Updates werden im Hintergrund
heruntergeladen. Ghosthands startet nie von selbst neu. Ist ein Update fertig, erscheint oben in der Leiste eine
**Update ready**-Plakette; **Restart to update** in den Einstellungen unter Updates startet neu und installiert erst,
wenn du klickst. Unter Updates gibt es außerdem **Check now**, automatische Prüfungen ein oder aus sowie den Kanal
**Stable** oder **Preview** (Preview enthält Vorabversionen). Update-Ereignisse gehen an stderr und enthalten keine
persönlichen Daten.

Hast du Ghosthands mit winget, Scoop, dem AUR-Paket, deb oder rpm installiert, ersetzt es seine eigenen Dateien nicht.
Es zeigt an, dass eine neue Version verfügbar ist, und nennt den Update-Befehl für den Paketmanager:

- **winget:** `winget upgrade --id Tctcl.Ghosthands -e`
- **Scoop:** `scoop update ghosthands`
- **AUR:** `yay -S ghosthands-bin` oder `paru -S ghosthands-bin`
- **Debian und Ubuntu:** `sudo apt update && sudo apt install --only-upgrade ghosthands`
- **Fedora:** `sudo dnf upgrade ghosthands`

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

Dieselben Funktionen sind für Windows 10, Windows 11 und Linux (x64) gebaut, aber noch nicht alle getestet. Im Modus
Kamera und Audio ist der Kamera-Kern gebaut, aber auf echter Hardware noch ungetestet: Live-Vorschau, die virtuelle
Linux-Kamera über v4l2loopback und ffmpeg sowie Audio über VB-Cable unter Windows und virtuelle PipeWire-Geräte unter
Linux. Die virtuelle Kamera unter Windows ist gebaut (sie kompiliert und hat Unit-Tests) und mit echten Apps
ungetestet:

- **Windows 11:** `MFCreateVirtualCamera` (Media Foundation, kein Fremdtreiber).
- **Windows 10:** ein DirectShow-Filter für virtuelle Kameras (im Stil von OBS), der bei der Installation einmal mit
  Administratorrechten registriert wird. Apps, die nur Media Foundation nutzen, etwa die Windows-Kamera-App, sehen ihn
  nicht.
- **Linux:** v4l2loopback. Das installierst du selbst; fehlt es, zeigt die App einen Hinweis und verlinkt die Anleitung.

Details stehen unter [Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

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

scrcpy brauchst du nicht. Das Packaging ist so konfiguriert, dass die Installer den Geräte-Server von scrcpy
(Version 5.1) enthalten. Beim Start aus dem Quellcode lädt Ghosthands die eine Datei, die es braucht, selbst herunter
und prüft sie gegen den SHA-256-Hash in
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

`pnpm dist:win` und `pnpm dist:linux` bauen die Installer lokal unter Windows oder Linux. Packaging ist konfiguriert;
keiner dieser Installer und keines dieser Pakete wird bis zur ersten Veröffentlichung veröffentlicht.

Weiter mit: [Erste Schritte](../getting-started/).
