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

Mit Ghosthands bedienst du dein Android-Handy vom PC aus, mit Maus und Tastatur, mit Makros oder mit einem Gamepad, und
lässt KI-Agenten auf Handys, in Browsern und in Windows-Programmen arbeiten, während du zusiehst. Dabei gilt eine Regel:
Nichts passiert heimlich, du siehst immer, wer gerade etwas tut.

Die Übersicht und Screenshots findest du auf der [Ghosthands-Website](https://ghosthands.top/de/).

:::caution
Alpha, noch früh: Manches geht noch kaputt, und vieles ändert sich ohne Ankündigung. Handys sind der getestete Kern;
Browser und Programme sind noch früh und aus, bis du sie einschaltest.
:::

Du willst beim Testen helfen? [So geht es, Schritt für Schritt](https://ghosthands.top/de/testers/).

## Dokumentation

- [Installation](./docs/install/): Downloads, Voraussetzungen und Start aus dem Quellcode.
- [Erste Schritte](./docs/getting-started/): dein erstes Handy auf dem Bildschirm, Schritt für Schritt.
- [Agent verbinden](./docs/agents/): einen MCP-Client anbinden, Rechte erteilen und sehen, was er tut.
- [Wie Agenten deine Apps lernen](./docs/apps/): Adapter, gespeichertes Wissen und Helfer, damit Agenten weniger Screenshots brauchen.
- [Architektur](./docs/architecture/): die Teile der App und wie sie miteinander reden.
- [Kamera, Mikrofon und Lautsprecher](./docs/camera-and-audio/): Handy-Kameras als virtuelle Kamera, die Profi-Kamera, das Handy-Mikrofon als PC-Mikrofon und Audio-Routing.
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
| **Getestet** | Live-Bildschirm, Tippen, Scrollen und Tastatureingabe | Pixel 7 Pro, Nothing Phone (A059) und Android-Emulator, 2026-12-21 |
| **Getestet** | Zwischenablage zwischen PC und Handy | Pixel 7 Pro und Android-Emulator, 2026-12-21 |
| **Getestet** | Dateien zwischen PC und Handy hin und her ziehen, und zusätzliche (virtuelle) Bildschirme | Pixel 7 Pro und Nothing Phone (A059) |
| **Getestet** | Gemerkte WLAN-Handys: über die Seriennummer wiedergefunden, einmal aufgeführt | Nothing Phone (A059), 2026-12-23 |
| **Getestet** | Sagt, wenn der Handy-Bildschirm aus ist, und holt das Bild zurück | Pixel 7 Pro |
| **Getestet** | Verbindung von Agenten über MCP, mit Rechte-Abfrage | Android-Emulator, 2026-12-21 |
| **Getestet** | Agenten: ein Cursor für jeden Agenten und eine Liste mit allem, was er getan hat | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Getestet** | Agenten: bis zu 20 Berührungen, Texte und Tasten auf einem Handy in einem Aufruf (`phone_act`) | Pixel 7 Pro, 2026-12-30 |
| **Getestet** | Jederzeit übernehmen: mitten in einer Aufgabe übernimmt du, und der Agent hört auf | Windows 11, 2026-12-30 |
| **Getestet** | Agenten: eine Frage stellen und auf die Antwort warten, und das Bild hinter jedem Schritt | Pixel 7 Pro, 2026-12-23 |
| **Getestet** | Agenten: einen Agenten pausieren, auf bestimmte Handys beschränken oder trennen | Pixel 7 Pro, 2026-12-23 |
| **Getestet** | Agenten: Benachrichtigungen lesen und auf eine warten, und Dateien auf dem Handy listen, lesen und kopieren | Pixel 7 Pro, 2026-12-23 |
| **Getestet** | Agenten: warten, bis sich der Bildschirm ändert oder zur Ruhe kommt | Pixel 7 Pro, 2026-12-23 |
| **Getestet** | Agenten: den Bildschirm als Text lesen, benannte Aktionen über Adapter und Helfer, gespeichertes Wissen und Schach gegen den Computer in Lichess | Pixel 7 Pro, 2026-12-25 |
| **Getestet** | Mit OpenCode, Claude Code, Gemini oder Codex in einer Seitenleiste chatten | Pixel 7 Pro, mit OpenCode, 2026-12-30 |
| **Getestet** | Läuft in der Taskleiste weiter, mit einem kleinen Live-Fenster, das die Arbeit zeigt und dich fragt | Windows 11, 2026-12-30 |
| **Getestet** | Agenten nutzen einen Browser, den Ghosthands startet: öffnen, lesen, klicken, tippen und Formulare ausfüllen | Windows 11, 2026-12-30 |
| **Getestet** | Agenten lesen bis zu zehn Seiten auf einmal und vergleichen Tests und Preise, mit Quellen | Windows 11, 2026-12-30 |
| **Getestet** | Gib einem Agenten einen Tab aus deinem eigenen Firefox, Chrome oder Edge, mit deinen Anmeldungen | Firefox unter Windows 11, 2026-12-30 |
| **Getestet** | Agenten bedienen Programme auf deinem PC mit Maus und Tastatur, unter Windows | Windows 11, mit einem kleinen Testprogramm, 2026-12-30 |
| **Getestet** | Makros auf Handys, in Browsern und in Programmen: aufnehmen, bearbeiten und abspielen | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Getestet** | Speichere als Makro, was ein Agent gerade getan hat, und spiel es ohne KI ab | Pixel 7 Pro, Windows 11, 2026-12-30 |
| **Getestet** | Makros nach Zeitplan auf Handys und in Browsern laufen lassen | Windows 11, in einem Browser, 2026-12-30 |
| **Getestet** | Front- und Rückkamera gleichzeitig live | Pixel 7 Pro und Nothing Phone (A059) |
| **Getestet** | Profi-Kamera: jedes Objektiv hinten, ISO, Belichtungszeit, Fokus und Weißabgleich von Hand, RAW-Fotos, Serien, Belichtungsreihen und Video in 4K mit 60 Bildern pro Sekunde | Pixel 7 Pro, 2026-12-30 |
| **Getestet** | Handy-Kamera als Webcam in OBS unter Windows 11, eine Kamera zur Zeit | Pixel 7 Pro und Nothing Phone (A059) |
| **Getestet** | Videos aufnehmen: den Bildschirm, mit Cursorn, nur die Cursor oder die ganze App | Pixel 7 Pro, 2026-12-25 |
| **Getestet** | App-Protokoll, Wiederherstellung nach einem Fensterabsturz und ein Problembericht, den du vor dem Teilen lesen kannst | Windows 11, 2026-12-23 |
| **Getestet** | Echte App-Namen, vom Handy gelesen | Pixel 7 Pro, 2026-12-25 |
| **Getestet** | Windows-Installer | Windows 11 |
| **Gebaut, noch nicht auf echten Geräten getestet** | Die Buttons Back, Home und Recents | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Arbeitsfläche mit Panels, eigenen Fenstern, gespeicherten Layouts und Befehlsleiste | |
| **Gebaut, noch nicht auf echten Geräten getestet** | WLAN-Kopplung per QR-Code und Wechsel von USB auf WLAN mit einem Klick | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Entsperren per Knopf, mit verschlüsselt gespeicherter PIN | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Mehrere Handys nebeneinander, mit einem Makro oder deiner Eingabe auf allen angehakten | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Tastenkürzel ändern oder eigene anlegen, für Makros, Texte und Bitten an den Agenten | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Handys nur ansehen: Agenten und Skripte dürfen schauen, aber nichts berühren | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Ein Tastenkürzel, das alle Agenten pausiert, und ein Aktionsprotokoll | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Agenten machen Kamerabilder und nehmen bis zu 30 Sekunden Ton auf (auf dem Android-Emulator getestet) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Script-API, typisierte TypeScript- und Python-SDKs im Repository (nicht veröffentlicht) und der SDK-Testläufer mit JUnit-Ausgabe | |
| **Gebaut, nur automatische Tests** | Helfer auf Websites und in Desktop-Programmen, ihre Bereiche und schnelle Regeln mit Regel-Wiederholung für Spiele | Unit-Tests und die Rust-Tests des Helfers |
| **Gebaut, noch nicht auf echten Geräten getestet** | Spiele: Tasten-, Maus- und Gamepad-Zuordnung mit Profilen pro App, für dich, Agenten und Makros (läuft auf dem Android-Emulator) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Rettung: sieben geführte Schritte, WLAN-Kopplung, Fastboot-Erkennung, Emulator-Zwilling, Üben mit Sprache, Entsperren mit gespeicherter PIN und Dateikopie | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Geräte-Check: Verbindungsprüfung mit nächsten Schritten, Gerätezustand (Verbindung, Bildschirm und Akku) und gemerkte WLAN-Geräte mit automatischer Wiederverbindung | |
| **Gebaut, noch nicht auf echten Geräten getestet** | adb-Download mit einem Klick (Windows) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kamera- und Audio-Modus: Live-Vorschau, Nur-Ton-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer, Treiber-Checkliste, virtuelle Linux-Kamera und VB-Cable- oder PipeWire-Audio | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kamera- und Audio-Steuerung für Agenten und Skripte: Status, Start und Stopp, auch im Nur-Ton-Modus, Objektive, Profi-Einstellungen, Fotos und Aufnahme | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Virtuelles Mikrofon, Handy als Lautsprecher und Ton-Steckfeld mit Pegel und Stummschaltung | |
| **Gebaut, teilweise getestet** | Handy-Kamera als Webcam in anderen Programmen und unter Windows 10 (funktioniert in OBS unter Windows 11) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Video für OBS: jeder Handy-Bildschirm und jede Kamera als eigene Browser-Quelle, nur Bild (in OBS unter Windows 11 mit dem Android-Emulator getestet) | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Kombinierte Kamera: mehrere Bildschirme und Kameras in einem Bild, für OBS oder als Webcam | |
| **Gebaut, noch nicht auf echten Geräten getestet** | Sprache vom Ton oder Mikrofon des Handys auf dem PC mitschreiben | |
| **Gebaut, noch nicht auf echten Geräten getestet** | AppImage, deb und rpm für Linux (x64) | |
| **Geplant** | winget, Scoop und AUR | |
| **Geplant** | Dateien auf den Live-Bildschirm ziehen | |

Alles unter **Gebaut, noch nicht auf echten Geräten getestet** oder **Gebaut, nur automatische Tests** ist im Code
vorhanden, wurde aber noch nicht von Hand auf dem genannten Gerät geprüft, außer die Zeile sagt, wo es getestet wurde.
Installer für Windows und Linux (x64) gibt es auf [GitHub Releases](https://github.com/Tctcl/ghosthands/releases),
Paketmanager-Pakete kommen mit 1.0. Ghosthands ist nur für Android, kostenlos und Open Source; iPhone wird nicht
unterstützt.


Ghosthands unterstützen: [ko-fi.com/tctcl](https://ko-fi.com/tctcl)
