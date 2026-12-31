---
title: Architektur
description: Die Teile von Ghosthands und wie sie miteinander reden.
sidebar:
  order: 4
  label: Architektur
---

Ghosthands ist eine einzige Electron-Desktop-App. Es gibt kein Backend und keinen Cloud-Dienst: Alles läuft auf
deinem PC, auf dem Handy und in deinem eigenen Browser. Diese Seite beschreibt, was der Code heute tut. Das komplette
Design, inklusive der geplanten Agenten-Features, steht in
[docs/architecture.md](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) auf GitHub (auf Englisch).

```
 phone ──adb──▶ scrcpy-server ──video socket──▶ main process ──IPC──▶ window
   ▲                         ◀──control socket──      │                 │
   └──────────── adb: devices, push, forward ─────────┘                 │
                                                          clicks, keys ◀┘
```

## Die Teile

**Main-Prozess** ([`src/main/`](https://github.com/Tctcl/ghosthands/blob/main/src/main/index.ts)). Die Zentrale und
der einzige Teil, der adb startet, Browser startet oder Sockets öffnet.

- Findet adb und fragt alle 2 Sekunden mit `adb devices -l` die Geräte ab.
- Führt pro Handy-Bildschirm, der offen ist, eine scrcpy-Session: Server aufs Handy kopieren, adb-Portweiterleitung
  anlegen, Server per `adb shell` starten, dann einen Video-Socket und einen Control-Socket verbinden.
- Führt Kamerassitzungen, auch mit dem Profi-Kamera-Programm auf dem Handy, und bewahrt Fotos und Aufnahmen im
  Videos-Ordner auf.
- Zerlegt den Videostream (im Format von scrcpy 5.1) in H.264-Frames und schickt sie ans Fenster.
- Übersetzt deine Klicks und Tasten in Control-Nachrichten von scrcpy.
- Betreibt den gemeinsamen Driver-Host für Handys, Browser und Programme. Verwaltete Browser laufen mit Chrome, Edge
  oder Chromium hinter einem lokalen Tor; deine eigenen Tabs laufen über die Erweiterung in `extension/`; Programme
  über `native/desktop-helper/`.
- Betreibt den MCP-Server auf `127.0.0.1` und die Agenten-Zentrale: ein gemeinsames Token und benannte Tokens, Rechte,
  Stufen, Pause, Aktionsprotokoll und eine Sperre, damit pro Gerät immer nur eine Agenten-Aktion läuft.
- Liest die PC-Zwischenablage, wenn du Strg+V drückst, und schreibt sie, wenn das Handy auf Strg+C oder Strg+X
  antwortet.
- Prüft jede Nachricht aus dem Fenster (Seriennummern, Form und Wertebereich der Eingaben), bevor es etwas tut.
- Bedient die Script-API auf `127.0.0.1` neben MCP, führt Makros aus der App, von Agenten und Skripten aus und
  kümmert sich um den Ein-Klick-Download der Platform-Tools.
- Betreibt das Taskleisten-Symbol, das kleine Live-Fenster für Agenten und das Fragefenster.

**Preload-Brücke** ([`src/preload/`](https://github.com/Tctcl/ghosthands/blob/main/src/preload/index.ts)). Eine
kleine typisierte API, `window.ghosthands`: Geräte auflisten, Bildschirm starten und stoppen, Eingaben senden,
Bildschirm-Events empfangen und Browser, Programme, Kamera und Agenten erreichen. Der einzige Weg vom Fenster zum
Main-Prozess.

**Fenster** ([`src/renderer/`](https://github.com/Tctcl/ghosthands/blob/main/src/renderer/src/App.tsx)). React. Es
dekodiert das Video mit WebCodecs (wo möglich auf der GPU), zeichnet es auf ein Canvas und macht aus Maus- und
Tastatur-Events Eingabe-Nachrichten. Es läuft in einer Sandbox, mit Context Isolation und ohne Zugriff auf Node.

**scrcpy-server.** Das kleine Java-Programm von [scrcpy](https://github.com/Genymobile/scrcpy) (Apache-2.0), das auf
dem Handy läuft, den Bildschirm aufnimmt und Eingaben auslöst. Ghosthands nutzt fest Version 5.1 und prüft vor
der Nutzung den SHA-256-Hash.

## Was passiert, wenn du einen Bildschirm öffnest

1. Das Fenster bittet den Main-Prozess, den Bildschirm des Geräts zu starten.
2. Main kopiert `scrcpy-server` aufs Handy und legt mit `adb forward` eine Weiterleitung von einem freien lokalen
   Port an.
3. Main startet den Server über `adb shell` und verbindet sich, bis der Server bereit ist.
4. Der Server schickt das Video: einen Header mit der Bildschirmgröße, dann H.264-Frames.
5. Main reicht die Frames ans Fenster weiter, das sie dekodiert und zeichnet.
6. Deine Eingaben gehen den umgekehrten Weg: Fenster, Main, Control-Socket.
7. Beim Schließen stoppt Main den Server und entfernt die Portweiterleitung.

## Agenten und MCP

Der MCP-Server läuft im Main-Prozess als zustandsbehaftetes Streamable HTTP auf `127.0.0.1`, standardmäßig unter
`http://127.0.0.1:47110/mcp` (`GHOSTHANDS_MCP_PORT` ändert den Port). Ein Token schützt den Server: ein gemeinsames oder
ein benanntes Token für einen Agenten von außen. Jede MCP-Session wird vom Client benannt: Ein Agent startet mit dem
Namen des Clients und kann ihn mit `set_nickname` ändern. Bei jeder Anfrage prüft der Server das Token, den
Host-Header und dass kein Browser-Origin sie geschickt hat.

Die Zentrale kümmert sich um den Rest rund um diese Sessions: Rechte pro Agent und Handy, Website oder Programm, für
view, control, Dateien, Zwischenablage, Benachrichtigungen, Kamera und Audio; Stufen Ask, YOLO light und YOLO pro Token;
Strg+Alt+P zum Pausieren; Agenten-Cursor und die Aktivitätsliste im Fenster sowie das Aktionsprotokoll unter
`logs/actions.jsonl` im Datenordner der App. Eine Sperre pro Gerät sorgt dafür, dass immer nur eine Agenten-Aktion
gleichzeitig auf einem Gerät läuft.

Handy-Screenshots kommen aus dem dekodierten Video des Fensters, nicht aus adb: Das Fenster dekodiert auch weiter, wenn
es minimiert ist, und Main skaliert das neueste Bild so, dass die längste Seite höchstens 1280 Pixel misst. Browser- und
Programmschritte laufen über den gemeinsamen Driver-Host. Die Tools und die Einrichtung stehen unter
[Agent verbinden](../agents/).

## Über Bildschirme und MCP hinaus gebaut

- Status: **Gebaut, noch nicht auf echten Geräten getestet**, sofern unten nichts anderes steht oder in der
  [Statustabelle der Doku-Startseite](../../) als **Getestet** markiert ist. Getestet: Live-Bildschirm, Tippen, Scrollen,
  Tastatureingabe und Zwischenablage auf einem Pixel 7 Pro, einem Nothing Phone (A059) und dem Android-Emulator
  (2026-12-21); MCP-Verbindung und Rechte-Abfrage auf dem Android-Emulator (2026-12-21); Cursor auf einem Pixel 7 Pro
  und unter Windows 11, `phone_act` und die Chat-Seitenleiste mit OpenCode auf einem Pixel 7 Pro sowie Fragen,
  Benachrichtigungen, Dateien und Regler pro Agent auf einem Pixel 7 Pro; Übernehmen, Taskleiste mit Live-Fenster, ein
  Browser, den Ghosthands startet, und Programme unter Windows mit einem kleinen Testprogramm unter Windows 11
  (2026-12-30); ein eigener Tab in Firefox unter Windows 11 (2026-12-30); Makros auf Handys, in Browsern und in
  Programmen, Makros vom Agenten auf einem Pixel 7 Pro und unter Windows 11 sowie Zeitpläne in einem Browser
  (2026-12-30); die Profi-Kamera auf einem Pixel 7 Pro (2026-12-30); Front- und Rückkamera und die Webcam in OBS auf
  beiden Handys; und der Windows-Installer unter Windows 11.
- Browser und Programme: der gemeinsame Driver-Host, verwaltete Browser mit Chrome, Edge und Chromium, deine eigenen Tabs
  über die Erweiterung in `extension/` und Programme unter Windows über `native/desktop-helper/`. Browser und Programme
  sind aus, bis du sie einschaltest.
- Script-API: eine lokale HTTP-API neben MCP auf `127.0.0.1` für Skripte, mit demselben Token, Rechten, Cursorn, Pause
  und Aktionsprotokoll. Die TypeScript- und Python-SDKs liegen in `packages/` und sind noch nicht veröffentlicht. Das
  TypeScript-Paket bringt `ghosthands-run` mit, einen Testläufer für gespeicherte Makros und SDK-Testdateien, der
  JUnit-XML für CI schreibt.
- Makros: Schritte auf Handys, in Browsern und in Programmen aus der **Macros**-Seitenleiste aufzeichnen, bearbeiten
  und starten, auch über mehrere Geräte in einem Makro, mit JSON-Export und -Import sowie täglichen oder
  Intervall-Zeitplänen, solange die App offen ist. MCP-Tools und Script-API-Endpunkte dienen Agenten und Skripten.
  Siehe [Makros](../macros/). Auf einem Pixel 7 Pro und unter Windows 11 getestet, in einem Browser und in einem kleinen
  Testprogramm; Zeitpläne sind in einem Browser getestet. Makros auf mehreren Handys zugleich sind gebaut, aber noch
  nicht auf Hardware getestet.
- Die Arbeitsfläche: Bildschirme, zusätzliche Bildschirme und Kameras mehrerer Handys nebeneinander, gespeichert als
  Räume. Front- und Rückkamera gleichzeitig und die Profi-Kamera sind auf den oben genannten Handys getestet. Der Rest
  des Kamera- und Audio-Modus (Nur-Ton-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer, virtuelle
  Linux-Kamera, VB-Cable-/PipeWire-Audio) ist gebaut, aber noch nicht auf echten Geräten getestet. Die virtuelle Kamera
  funktioniert unter Windows 11 in OBS; Windows 10 und andere Programme sind noch nicht ausprobiert.
- Viele Handys: ein Makro oder die Eingabe des Nutzers auf mehreren Bildschirmen, jeweils mit eigener Sperre, eigenem
  Cursor und eigener Zeile im Aktionsprotokoll.
- Spielsteuerung: Tasten, Maus und Gamepad pro App, auch für Agenten und als Makroschritt. Auf dem Android-Emulator
  getestet (2026-12-24).
- Video für OBS: eine lokale Seite pro Bildschirm oder Kamera hinter einer geheimen Adresse und eine kombinierte Kamera.
  Nur Bild. In OBS unter Windows 11 mit dem Android-Emulator getestet (2026-12-24).
- Kamerabilder und kurze Tonaufnahmen für Agenten sowie Handys, die Agenten und Skripte nur ansehen dürfen. Kamerabilder
  und Tonaufnahmen sind auf dem Android-Emulator getestet (2026-12-24); Handys nur ansehen ist gebaut, aber noch nicht
  auf Hardware getestet.
- Geräteseite: Doctor mit Prüfungen und Lösungen, Zustand (Verbindung, Bildschirm und Akku), Dateien und Rescue.
  Gemerkte WLAN-Handys stehen im Fenster Connect und sind auf einem Nothing Phone (A059) dafür getestet, wieder
  gefunden zu werden, wenn sich ihre Adresse ändert; Doctor, Zustand und der Rest sind gebaut, aber noch nicht auf
  Hardware getestet.
- Kamera- und Audio-Steuerung für Agenten und Skripte: Status abfragen, Objektive listen, Profi-Kamera-Einstellungen
  ändern, Bilder machen und Video aufnehmen, eine Kamera- oder Nur-Ton-Sitzung starten und stoppen, zuhören und Sprache
  mitschreiben, mit Rechte-Abfragen. Gebaut; Bilder und 30 Sekunden Ton sind auf dem Android-Emulator getestet
  (2026-12-24), die Profi-Kamera-Tools noch nicht auf Hardware.
- Rettung: sieben geführte Schritte mit Fastboot-Erkennung, Emulator-Zwilling, Sprache, Kopplung und Dateikopie, dazu
  Entsperren und Sichern auf der Seite des Handys. Gebaut, noch nicht auf echten Geräten getestet.
- Benannte Tokens, dauerhafte Freigaben, QA-Tools, Zwischenablage für Agenten und die Stdio-Bridge sind gebaut, auf
  Hardware noch ungetestet.
- Der adb-Download mit einem Klick unter Windows ist gebaut, auf Hardware noch ungetestet.

## Geplant

- Pakete für winget, Scoop und AUR mit 1.0.
- Ton für OBS-Quellen und Dateien auf den Live-Bildschirm ziehen.

Das komplette Design steht im
[Design-Dokument](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) (auf Englisch).
