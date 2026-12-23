---
title: Ghosthands
description: "Dokumentation für Ghosthands: Dein Android-Smartphone vom PC aus nutzen, automatisieren und bespielen, mit KI-Agenten über MCP vor deinen Augen."
hero:
  tagline: Sieh zu, wie deine Agenten dein Smartphone bedienen.
  image:
    file: ../assets/ghosthands-app-icon.svg
  actions:
    - text: Loslegen
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Website
      link: https://ghosthands.top
      icon: right-arrow
      variant: minimal
---

Ghosthands ist eine Desktop-App und Plattform, mit der du dein Android-Smartphone vom PC aus nutzt, automatisierst und
bespielst. KI-Agenten über MCP sind ein Teil davon. Die Regel dahinter: Nichts tut auf deinem Smartphone etwas
unsichtbar.

Die Übersicht und Screenshots findest du auf der [Ghosthands-Website](https://ghosthands.top).

:::caution
Alpha, nur für Android: Es geht noch etwas kaputt, und API und App ändern sich ohne Vorankündigung.
:::

## Dokumentation

- [Installation](./docs/install/): Downloads, Voraussetzungen und Start aus dem Quellcode.
- [Erste Schritte](./docs/getting-started/): dein erstes Smartphone auf dem Bildschirm, Schritt für Schritt.
- [Agent verbinden](./docs/agents/): einen MCP-Client anbinden, Rechte erteilen und sehen, was er tut.
- [Architektur](./docs/architecture/): die Teile der App und wie sie miteinander reden.
- [Kamera, Mikrofon und Lautsprecher](./docs/camera-and-audio/): Smartphone-Kameras als virtuelle Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing.
- [Spiele](./docs/games/): Tasten-, Maus- und Gamepad-Zuordnung mit einem Profil pro App.
- [Rooms und viele Smartphones](./docs/rooms-and-many-phones/): virtuelle Displays, das Raster und Makro-Läufe auf mehreren Geräten.
- [Sicherheit](./docs/security/): was Agenten sichtbar hält und Daten auf deinem PC schützt.
- [Vergleich mit scrcpy](./docs/compared-with-scrcpy/): wie sich Ghosthands von anderen Werkzeugen unterscheidet.
- [FAQ](./docs/faq/): häufige Fragen beantwortet.
- [Script-API](./docs/script-api/): rufe Ghosthands aus Skripten per HTTP auf localhost auf.
- [SDKs](./docs/sdks/): typisierte TypeScript- und Python-Clients für die Script-API.
- [Makros](./docs/macros/): Schritte aufzeichnen, bearbeiten und abspielen, für dich und für Agenten.
- [adb](./docs/adb/): wie Ghosthands adb findet und wie du Platform-Tools aus der App herunterlädst.
- [Ein Handy mit defektem Bildschirm retten](./docs/rescue/): über WLAN koppeln, das Handy im Fastboot erkennen, auf einem Emulator-Zwilling üben und Dateien herunterkopieren.
- [Geschützte Bildschirme](./docs/secure-screens/): warum Banking-Apps und andere FLAG_SECURE-Fenster schwarz bleiben und was möglich ist.

## Stand

| Status | Funktionen | Gerät und Datum |
| ------ | ---------- | --------------- |
| **Tested** | Live-Bildschirm, Tippen, Scrollen, Tastatureingabe und Zwischenablage | Pixel 7 Pro und Android-Emulator, 2026-12-21 |
| **Tested** | Agenten: Benachrichtigungen lesen und abwarten, Dateien lesen und kopieren, einen Agenten pausieren, auf bestimmte Smartphones beschränken und trennen | Pixel 7 Pro, 2026-12-23 |
| **Tested** | MCP-Agentenverbindung, Rechte-Abfrage und Pending-Ablauf | Android-Emulator, 2026-12-21 |
| **Built, not yet tested on hardware** | Nutzungsmodus: ein großer Bildschirm und die Buttons Back, Home und Recents | |
| **Built, not yet tested on hardware** | Agenten: Screenshots, UI-Baum, Eingabe-Tools, QA-Tools, Installieren und Leeren, logcat, Smartphone-Zwischenablage hinter eigener Berechtigung, benannte Tokens, dauerhafte Freigaben, Cursor, Präsenz-Badges, Pause, Aktionsprotokoll und Stdio-Bridge | |
| **Built, not yet tested on hardware** | Script-API, typisierte TypeScript- und Python-SDKs im Repository (nicht veröffentlicht) und der SDK-Testläufer mit JUnit-Ausgabe | |
| **Built, not yet tested on hardware** | Makros: aufzeichnen, bearbeiten, abspielen, Parameter, von Agenten gespeicherte Makros, Wiederholungen, Prüfungen, wait_for_element, Export und Import sowie Zeitpläne | |
| **Built, not yet tested on hardware** | Räume, Multi-Phone-Raster, Makro-Läufe auf mehreren Geräten und Broadcast-Eingabe | |
| **Built, not yet tested on hardware** | Verbindungsprüfung mit nächsten Schritten, Gerätezustand pro Gerät (Verbindung, Bildschirm und Akku) und gemerkte WLAN-Geräte mit automatischer Wiederverbindung | |
| **Built, not yet tested on hardware** | adb-Download mit einem Klick (Windows) | |
| **Built, not yet tested on hardware** | Kamera- und Audio-Modus: Live-Vorschau, Audio-only-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer, Treiber-Checkliste, virtuelle Linux-Kamera und VB-Cable- oder PipeWire-Audio | |
| **Built, not yet tested on hardware** | Kamera- und Audio-Steuerung für Agenten und Skripte: Status, Start und Stopp, auch im Audio-only-Modus | |
| **Built, partly tested** | Virtuelle Kamera unter Windows (funktioniert unter Windows 11 in OBS; Windows 10 und andere Programme sind noch nicht ausprobiert) | |
| **Built, not yet tested on hardware** | Spiele-Modus: Tasten-, Maus- und Gamepad-Zuordnung mit Profilen pro App | |
| **Built, not yet tested on hardware** | Rettung: WLAN-Kopplung und -Geräte, Fastboot-Erkennung, Emulator-Zwilling, Übung mit Sprache und Herunterkopieren von Dateien | |
| **Built, partly tested** | Alpha-Installer: Der Windows-Installer funktioniert unter Windows 11. Windows 10 sowie AppImage, deb und rpm für Linux sind noch nicht ausprobiert. Pakete für winget, Scoop und AUR kommen mit 1.0. | |
| **Planned** | Spiel-Makros und MCP-Tools für spielende Agenten | |
| **Planned** | Live-Kamera-, Mikrofon- und Geräteaudio-Streams für Agenten | |
| **Planned** | OBS-Browser-Quelle | |
| **Planned** | Dateien im Nutzungsmodus senden und empfangen | |
| **Planned** | Schreibgeschützter Modus pro Gerät | |

Alles unter **Built, not yet tested on hardware** ist im Code vorhanden, wurde aber noch nicht auf einem echten
Smartphone oder mit echten Desktop-Apps geprüft. Installer für Windows und Linux (x64) gibt es auf
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases), Paketmanager-Pakete kommen mit 1.0.
Ghosthands ist nur für Android, kostenlos und Open Source; iPhone wird nicht unterstützt.


Support Ghosthands: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)
