---
title: Installation
description: Ghosthands für Windows oder Linux herunterladen, mit einem Paketmanager installieren oder aus dem Quellcode starten.
sidebar:
  order: 1
  label: Installation
---

Ghosthands soll unter Windows 10, Windows 11 und Linux (x64) dasselbe können. Getestet ist davon erst ein Teil. Was
schon getestet ist, steht auf der [Startseite der Doku](../../).

Ghosthands ist eine Alpha: Manches geht noch kaputt, und vieles ändert sich ohne Ankündigung. Lade es von
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter oder starte es
[aus dem Quellcode](#aus-dem-quellcode-starten). Der Windows-Installer wurde unter Windows 11 ausprobiert,
Windows 10 und die Linux-Dateien noch nicht.

Für macOS gibt es noch keine Version. Möglich wäre sie, weil Ghosthands eine Electron-App ist, und Hilfe dabei ist
willkommen. iPhones werden nicht unterstützt.

## Windows 10 und Windows 11

Lade den Installer (`Ghosthands-<version>-win-x64.exe`) oder das portable
Zip (`Ghosthands-<version>-win-x64.zip`) von [GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter.
Der Installer installiert nur für deinen Benutzer und verlangt keine Administratorrechte. Er zeigt die MIT-Lizenz,
lässt dich den Installationsordner wählen und bietet optional **Add the virtual camera** an, damit
Programme wie OBS die Kamera deines Handys zeigen können. Du kannst das später auch mit **Add virtual camera** unter
Kamera und Audio im Reiter Setup erledigen. Auf der letzten Seite steht **Launch
Ghosthands**. Beim Deinstallieren fragt Ghosthands, ob deine Einstellungen, Agent-Tokens, Makros und Protokolle
behalten werden sollen. Wähle Ja zum Behalten oder Nein zum Löschen.

### winget

Das winget-Manifest liegt in `packaging/winget/`. Es wird erst mit 1.0 veröffentlicht, deshalb
funktioniert der Befehl unten noch nicht.

```sh
winget install --id Tctcl.Ghosthands -e
```

### Scoop

Das Scoop-Manifest liegt in
[`packaging/scoop/ghosthands.json`](https://github.com/Tctcl/ghosthands/blob/main/packaging/scoop/ghosthands.json).
Es wird erst mit 1.0 veröffentlicht. Danach installierst du es aus einem Scoop-Bucket, wenn einer
es führt, oder direkt über die Manifest-URL:

```sh
scoop install https://raw.githubusercontent.com/Tctcl/ghosthands/main/packaging/scoop/ghosthands.json
```

### SmartScreen-Warnung

Der Windows-Installer ist noch nicht signiert. SmartScreen kann beim
ersten Start **Der Computer wurde durch Windows geschützt** anzeigen. Klicke auf **Weitere Informationen** und dann auf
**Trotzdem ausführen**, aber nur, wenn die Datei von GitHub oder ghosthands.top kommt. Eine Signatur über die
SignPath Foundation ist geplant.

## Linux

Lade die AppImage-, deb- oder rpm-Datei von
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases) herunter:

- **Debian und Ubuntu:** `sudo apt install ./Ghosthands-<version>-linux-amd64.deb`
- **Fedora:** `sudo dnf install ./Ghosthands-<version>-linux-x86_64.rpm`
- **Jede Distribution, AppImage:** ausführbar machen und starten:
  `chmod +x Ghosthands-<version>-linux-x86_64.AppImage && ./Ghosthands-<version>-linux-x86_64.AppImage`
- **Arch Linux (AUR):** das Manifest `ghosthands-bin` liegt in `packaging/aur/` und ist noch nicht veröffentlicht.
  Nach der Veröffentlichung von 1.0 und der Aufnahme in das AUR installierst du es mit `yay -S ghosthands-bin` oder
  `paru -S ghosthands-bin`. Das Paket enthält das AppImage aus dem Release.

## Aktualisieren

Wenn du Ghosthands mit dem Windows-Installer oder dem Linux-AppImage installiert hast, prüft die App im Hintergrund
auf GitHub, ob es eine neue Version gibt: kurz nach dem Start und dann alle 6 Stunden, solange sie offen ist. Updates werden im Hintergrund
heruntergeladen. Ghosthands startet nie von selbst neu. Ist ein Update fertig, erscheint oben in der Leiste der
Hinweis **Update ready**. Installiert wird erst, wenn du in den Einstellungen unter Updates auf **Restart to update**
klickst. Unter Updates gibt es außerdem **Check now**, automatische Prüfungen ein oder aus sowie den Kanal
**Stable** oder **Preview** (Preview enthält Vorabversionen).

Bis Version 1.0 gibt es nur Alphas und Betas, deshalb nutzen neue Installationen **Preview**. Falls du noch
0.1.0-alpha.1 hast, stell selbst auf **Preview** um. Diese Version steht auf Stable und findet sonst keine neueren Alphas.

Die Meldungen über Updates landen in stderr und enthalten keine persönlichen Daten.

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

Wenn `adb devices` dein Handy als `no permissions` zeigt oder es per USB nicht aufführt, installiere die
udev-Regeln deiner Distribution: `android-sdk-platform-tools-common` unter Debian und Ubuntu oder `android-udev` unter
Arch. Unter Fedora legst du eine Android-udev-Regeldatei als `/etc/udev/rules.d/51-android.rules` ab. Verbinde das
Handy dann neu und führe `adb kill-server` aus.

## Windows 10, Windows 11 und Linux

Dieselben Funktionen sind für Windows 10, Windows 11 und Linux (x64) gebaut, aber noch nicht alle getestet. Im Modus
Kamera und Audio sind Front- und Rückkamera gleichzeitig auf einem Pixel 7 Pro und einem Nothing Phone (A059) getestet,
und die Profi-Kamera auf einem Pixel 7 Pro. Die virtuelle Kamera funktioniert unter Windows 11 in OBS, mit einer Kamera
zur Zeit; Windows 10 und andere Programme sind noch nicht ausprobiert. Die virtuelle Linux-Kamera über v4l2loopback und
ffmpeg, das virtuelle Mikrofon, das Handy als Lautsprecher und Audio über VB-Cable unter Windows und virtuelle
PipeWire-Geräte unter Linux sind gebaut, aber noch nicht auf echten Geräten getestet:

- **Windows 10 und 11:** ein DirectShow-Kamerafilter (im Stil von OBS), der ohne Administratorrechte für deinen
  Benutzer hinzugefügt wird. Programme, die nur Media Foundation nutzen, etwa die Windows-Kamera-App, sehen ihn nicht.
- **Linux:** v4l2loopback. Das installierst du selbst; fehlt es, zeigt die App einen Hinweis und verlinkt die Anleitung.

Details stehen unter [Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

## Voraussetzungen

**Auf dem PC**

- Windows 10 oder Windows 11 (x64) oder Linux (x64).
- Für Browser-Steuerung: Chrome, Edge oder Chromium auf dem PC. Für deine eigenen Tabs: Chrome, Edge oder Firefox mit
  der Ghosthands-Erweiterung. Programme auf dem PC bedienen Agenten nur unter Windows.
- `adb` aus den Platform Tools des Android SDK. Ghosthands sucht es in dieser Reihenfolge:
  1. in der Umgebungsvariable `ADB_PATH`,
  2. in `ANDROID_HOME`, dann `ANDROID_SDK_ROOT`,
  3. im Standardordner von Android Studio (`%LOCALAPPDATA%\Android\Sdk` unter Windows, `~/Android/Sdk` unter Linux),
  4. in der Kopie, die Ghosthands in seinen Datenordner herunterlädt,
  5. als `adb` im `PATH`.

  Findet Ghosthands kein adb, bietet die Seitenleiste unter Windows einen Ein-Klick-Download von Googles Platform-Tools
  an, nachdem Googles Bedingungen angezeigt wurden. Unter Linux ist das `adb`-Paket deiner Distribution meist der
  einfachste Weg.

**Auf dem Handy**

- Ein Android-Handy mit aktiviertem USB-Debugging, oder ein Android-Emulator.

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
Installer gibt es auf GitHub Releases, Pakete kommen mit 1.0.

Weiter mit: [Erste Schritte](../getting-started/).
