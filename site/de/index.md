---
title: Ghosthands
description: "Dokumentation für Ghosthands: dein Android-Handy vom PC aus bedienen, automatisieren und zum Spielen nutzen, auch mit KI-Agenten, denen du zusehen kannst."
hero:
  tagline: Dein Android-Handy, bedient vom PC aus.
  image:
    file: ../assets/ghosthands-app-icon.svg
  actions:
    - text: Loslegen
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Website
      link: https://ghosthands.top/de/
      icon: right-arrow
      variant: minimal
---

Mit Ghosthands bedienst du dein Android-Handy vom PC aus: mit Maus und Tastatur, mit Makros oder mit einem Gamepad.
Auch KI-Agenten können es über MCP bedienen. Dabei gilt eine Regel: Nichts passiert heimlich, du siehst immer, wer
gerade etwas tut.

Die Übersicht und Screenshots findest du auf der [Ghosthands-Website](https://ghosthands.top/de/).

:::caution
Alpha, nur für Android: Manches geht noch kaputt, und vieles ändert sich ohne Ankündigung.
:::

Du willst beim Testen helfen? [So geht es, Schritt für Schritt](https://ghosthands.top/de/testers/).

## Dokumentation

- [Installation](./docs/install/): Downloads, Voraussetzungen und Start aus dem Quellcode.
- [Erste Schritte](./docs/getting-started/): dein erstes Handy auf dem Bildschirm, Schritt für Schritt.
- [Agent verbinden](./docs/agents/): einen MCP-Client anbinden, Rechte erteilen und sehen, was er tut.
- [Wie Agenten deine Apps lernen](./docs/apps/): Adapter, gespeichertes Wissen und Helfer, damit Agenten weniger Screenshots brauchen.
- [Architektur](./docs/architecture/): die Teile der App und wie sie miteinander reden.
- [Kamera, Mikrofon und Lautsprecher](./docs/camera-and-audio/): Handy-Kameras als virtuelle Kamera, das Handy-Mikrofon als PC-Mikrofon und Audio-Routing.
- [Spiele](./docs/games/): Tasten-, Maus- und Gamepad-Zuordnung mit einem Profil pro App.
- [Räume und viele Handys](./docs/rooms-and-many-phones/): Handys nebeneinander, gespeicherte Layouts und virtuelle Displays.
- [Sicherheit](./docs/security/): was Agenten sichtbar hält und Daten auf deinem PC schützt.
- [Vergleich mit scrcpy](./docs/compared-with-scrcpy/): wie sich Ghosthands von anderen Werkzeugen unterscheidet.
- [FAQ](./docs/faq/): häufige Fragen beantwortet.
- [Script-API](./docs/script-api/): rufe Ghosthands aus Skripten per HTTP auf localhost auf.
- [SDKs](./docs/sdks/): typisierte TypeScript- und Python-Clients für die Script-API.
- [Makros](./docs/macros/): Schritte auf Handys, in Browsern und in Programmen aufzeichnen, bearbeiten und starten, für dich und für Agenten.
- [adb](./docs/adb/): wie Ghosthands adb findet und wie du Platform-Tools aus der App herunterlädst.
- [Ein Handy mit defektem Bildschirm retten](./docs/rescue/): mit einer Tastatur bedienen, über WLAN koppeln und Dateien herunterkopieren.
- [Geschützte Bildschirme](./docs/secure-screens/): warum Banking-Apps und andere FLAG_SECURE-Fenster schwarz bleiben und was möglich ist.

## Stand

| Status | Funktionen | Gerät und Datum |
| ------ | ---------- | --------------- |
| **Getestet** | Live-Bildschirm, Tippen, Scrollen, Tastatureingabe und Zwischenablage | Pixel 7 Pro und Android-Emulator, 2026-12-21 |
| **Getestet** | Agenten: Benachrichtigungen lesen und abwarten, Dateien lesen und kopieren, einen Agenten pausieren, auf bestimmte Handys beschränken und trennen | Pixel 7 Pro, 2026-12-23 |
| **Getestet** | Verbindung von Agenten über MCP, Rechte-Abfrage und Ablauf bei offenen Anfragen | Android-Emulator, 2026-12-21 |
| **Gebaut, noch nicht auf echten Geräten getestet** | Die Buttons Back, Home und Recents | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Agenten: Screenshots, UI-Baum, Eingabe-Tools, QA-Tools, Installieren und Leeren, logcat, Handy-Zwischenablage hinter eigener Berechtigung, benannte Tokens, dauerhafte Freigaben, Cursor, Aktivitätsliste, Chat-Seitenleiste, Pause, Aktionsprotokoll und Stdio-Bridge | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Script-API, typisierte TypeScript- und Python-SDKs im Repository (nicht veröffentlicht) und der SDK-Testläufer mit JUnit-Ausgabe | |
| **Getestet** | Makros in Browsern: die letzten Schritte eines Agenten speichern, mit einem Passwort aufzeichnen, Stop, Übernehmen, ein Zeitplan. Am 2026-12-30 von Hand in der echten App ausprobiert | |
| **Gebaut, noch nicht von Hand getestet** | Makros in Programmen und auf Handys mit den neuen Makros | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Mehrere Handys auf einer Arbeitsfläche, gespeicherte Räume, virtuelle Displays für Agenten, eigene Tastenkürzel und ein Makro oder deine Eingabe auf mehreren Bildschirmen | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Verbindungsprüfung mit nächsten Schritten, Gerätezustand pro Gerät (Verbindung, Bildschirm und Akku) und gemerkte WLAN-Geräte mit automatischer Wiederverbindung | |
| **Gebaut, noch nicht auf echten Geräten getestet** | adb-Download mit einem Klick (Windows) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kamera- und Audio-Modus: Live-Vorschau, Nur-Ton-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer, Treiber-Checkliste, virtuelle Linux-Kamera und VB-Cable- oder PipeWire-Audio | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kamera- und Audio-Steuerung für Agenten und Skripte: Status, Start und Stopp, auch im Nur-Ton-Modus | |
| **Gebaut, teilweise getestet** | Virtuelle Kamera unter Windows (funktioniert unter Windows 11 in OBS; Windows 10 und andere Programme sind noch nicht ausprobiert) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Spiele: Tasten-, Maus- und Gamepad-Zuordnung mit Profilen pro App, für dich, Agenten und Makros (läuft auf dem Android-Emulator) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Rettung: WLAN-Kopplung, Fastboot-Erkennung, Emulator-Zwilling, Üben mit Sprache, Entsperren mit gespeicherter PIN und Dateikopie | |
| **Gebaut, teilweise getestet** | Alpha-Installer: Der Windows-Installer funktioniert unter Windows 11. Windows 10 sowie AppImage, deb und rpm für Linux sind noch nicht ausprobiert. Pakete für winget, Scoop und AUR kommen mit 1.0. | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kamerabilder und Tonaufnahmen für Agenten (läuft auf dem Android-Emulator) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Handys nur ansehen: Agenten dürfen schauen, aber nichts bedienen | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Video für OBS und die kombinierte Kamera (in OBS unter Windows 11 mit dem Android-Emulator getestet) | |
| **Geplant** | Dateien auf den Live-Bildschirm ziehen | |

Alles unter **Gebaut, noch nicht auf echten Geräten getestet** ist im Code vorhanden, wurde aber noch nicht auf einem echten
Handy oder mit echten Desktop-Apps geprüft. Installer für Windows und Linux (x64) gibt es auf
[GitHub Releases](https://github.com/Tctcl/ghosthands/releases), Paketmanager-Pakete kommen mit 1.0.
Ghosthands ist nur für Android, kostenlos und Open Source; iPhone wird nicht unterstützt.


Ghosthands unterstützen: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)
