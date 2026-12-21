---
title: Architektur
description: Die Teile von Ghosthands und wie sie miteinander reden.
sidebar:
  order: 4
  label: Architektur
---

Ghosthands ist eine einzige Electron-Desktop-App. Es gibt kein Backend und keinen Cloud-Dienst: Alles läuft auf
deinem PC und auf dem Smartphone. Diese Seite beschreibt, was der Code heute tut. Das komplette Design, inklusive
der geplanten Agenten-Features, steht in
[docs/architecture.md](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) auf GitHub (auf Englisch).

```
 phone ──adb──▶ scrcpy-server ──video socket──▶ main process ──IPC──▶ window
   ▲                         ◀──control socket──      │                 │
   └──────────── adb: devices, push, forward ─────────┘                 │
                                                          clicks, keys ◀┘
```

## Die Teile

**Main-Prozess** ([`src/main/`](https://github.com/Tctcl/ghosthands/blob/main/src/main/index.ts)). Die Zentrale und
der einzige Teil, der adb startet oder Sockets öffnet.

- Findet adb und fragt alle 2 Sekunden mit `adb devices -l` die Geräte ab.
- Führt pro Gerät mit offenem Bildschirm eine scrcpy-Session: Server aufs Smartphone kopieren, adb-Portweiterleitung
  anlegen, Server per `adb shell` starten, dann einen Video-Socket und einen Control-Socket verbinden.
- Zerlegt den Videostream (im Format von scrcpy 5.1) in H.264-Frames und schickt sie ans Fenster.
- Übersetzt deine Klicks und Tasten in Control-Nachrichten von scrcpy.
- Betreibt den MCP server auf `127.0.0.1` und die Agenten-Zentrale: ein Token, Rechte, Pause, Aktionsprotokoll und
  eine Sperre, damit pro Gerät immer nur eine Agenten-Aktion läuft.
- Liest die PC-Zwischenablage, wenn du Strg+V drückst, und schreibt sie, wenn das Smartphone auf Strg+C oder Strg+X
  antwortet.
- Prüft jede Nachricht aus dem Fenster (Seriennummern, Form und Wertebereich der Eingaben), bevor es etwas tut.
- Bedient die Script-API auf `127.0.0.1` neben MCP, führt Makros aus der App, von Agenten und Skripten aus und
  kümmert sich um den Ein-Klick-Download der Platform-Tools.

**Preload-Brücke** ([`src/preload/`](https://github.com/Tctcl/ghosthands/blob/main/src/preload/index.ts)). Eine
kleine typisierte API, `window.ghosthands`: Geräte auflisten, Bildschirm starten und stoppen, Eingaben senden,
Bildschirm-Events empfangen. Der einzige Weg vom Fenster zum Main-Prozess.

**Fenster** ([`src/renderer/`](https://github.com/Tctcl/ghosthands/blob/main/src/renderer/src/App.tsx)). React. Es
dekodiert das Video mit WebCodecs (wo möglich auf der GPU), zeichnet es auf ein Canvas und macht aus Maus- und
Tastatur-Events Eingabe-Nachrichten. Es läuft in einer Sandbox, mit Context Isolation und ohne Zugriff auf Node.

**scrcpy-server.** Das kleine Java-Programm von [scrcpy](https://github.com/Genymobile/scrcpy) (Apache-2.0), das auf
dem Smartphone läuft, den Bildschirm aufnimmt und Eingaben auslöst. Ghosthands nutzt fest Version 5.1 und prüft vor
der Nutzung den SHA-256-Hash.

## Was passiert, wenn du einen Bildschirm öffnest

1. Das Fenster bittet den Main-Prozess, den Bildschirm des Geräts zu starten.
2. Main kopiert `scrcpy-server` aufs Smartphone und legt mit `adb forward` eine Weiterleitung von einem freien lokalen
   Port an.
3. Main startet den Server über `adb shell` und verbindet sich, bis der Server bereit ist.
4. Der Server schickt das Video: einen Header mit der Bildschirmgröße, dann H.264-Frames.
5. Main reicht die Frames ans Fenster weiter, das sie dekodiert und zeichnet.
6. Deine Eingaben gehen den umgekehrten Weg: Fenster, Main, Control-Socket.
7. Beim Schließen stoppt Main den Server und entfernt die Portweiterleitung.

## Agenten und MCP

Der MCP server läuft im Main-Prozess als zustandsbehaftetes Streamable HTTP auf `127.0.0.1`, standardmäßig unter
`http://127.0.0.1:47110/mcp` (`GHOSTHANDS_MCP_PORT` ändert den Port). Ein Token schützt den Server. Jede MCP-Session
wird vom Client benannt: Ein Agent startet mit dem Namen des Clients und kann ihn mit `set_nickname` ändern. Bei
jeder Anfrage prüft der Server das Token, den Host-Header und dass kein Browser-Origin sie geschickt hat.

Die Zentrale kümmert sich um den Rest rund um diese Sessions: Rechte pro Agent und Gerät (view und control),
Strg+Alt+P zum Pausieren, Agenten-Cursor und Präsenz-Badges im Fenster sowie das Aktionsprotokoll unter
`logs/actions.jsonl` im Datenordner der App. Eine Sperre pro Gerät sorgt dafür, dass immer nur eine Agenten-Aktion
gleichzeitig auf einem Gerät läuft.

Screenshots kommen aus dem dekodierten Video des Fensters, nicht aus adb: Das Fenster dekodiert auch weiter, wenn es
minimiert ist, und Main skaliert das neueste Bild so, dass die längste Seite höchstens 1280 Pixel misst. Die Tools und
die Einrichtung stehen unter [Agent verbinden](../agents/).

## Über Bildschirme und MCP hinaus gebaut

- Status: **Built, not yet tested on hardware**, sofern unten nichts anderes steht. Heute getestet: Live-Bildschirm,
  Tippen, Scrollen, Tastatureingabe und Zwischenablage auf einem Pixel 7 Pro und dem Android-Emulator (2026-12-21)
  sowie MCP-Agentenverbindung, Rechte-Abfrage und Pending-Ablauf auf dem Android-Emulator (2026-12-21).
- Script-API: eine lokale HTTP-API neben MCP auf `127.0.0.1` für Skripte, mit demselben Token, Rechten, Cursorn, Pause
  und Aktionsprotokoll. Die TypeScript- und Python-SDKs liegen in `packages/` und sind noch nicht veröffentlicht. Das
  TypeScript-Paket bringt `ghosthands-run` mit, einen Testläufer für gespeicherte Makros und SDK-Testdateien, der
  JUnit-XML für CI schreibt.
- Makros: Schritte aufzeichnen, bearbeiten und abspielen, mit MCP-Tools und Script-API-Endpunkten für Agenten und
  Skripte, dazu Wiederholungen, Zeitlimits pro Schritt, `wait_for_element`- und `assert`-Schritte, JSON-Export und
  -Import sowie tägliche oder Intervall-Zeitpläne auf gewählten Geräten, solange die App offen ist.
- Modi: Agents, Grid, Use, Camera and audio und Games sind gebaut. Spiele-Modus, Räume und das Multi-Phone-Raster
  sowie der Kamera-Kern (Live-Vorschau, Audio-only-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer,
  die Treiber-Checkliste, virtuelle Linux-Kamera, VB-Cable-/PipeWire-Audio) sind gebaut, aber auf echter Hardware noch
  ungetestet. Die virtuelle Kamera unter Windows ist gebaut (sie kompiliert und hat Unit-Tests) und mit echten Apps
  ungetestet.
- Raster-Ansicht: Makro-Läufe auf mehreren Geräten und Broadcast-Eingabe, die deine Taps, Tasten und deinen Text an
  jeden ausgewählten Bildschirm schickt, jeweils über eigene Sperre, eigenen Cursor und eigene Aktionsprotokoll-Zeile.
  Das Raster zeigt außerdem Zustandswarnungen pro Gerät bei niedrigem Akku oder hoher Temperatur.
- Verbindungsprüfung und Zustand: Verbindungsdiagnose mit nächsten Schritten, Gerätezustand pro Gerät (Verbindung,
  Bildschirm-Aufwachzustand und Akku) und gemerkte WLAN-Geräte mit automatischer Wiederverbindung, die sich abschalten
  oder vergessen lassen. Gebaut, auf Hardware noch ungetestet.
- Kamera- und Audio-Steuerung für Agenten und Skripte: Status abfragen, eine Kamera- oder Audio-only-Sitzung starten
  und stoppen, mit Rechte-Abfragen und einem Live-Badge mit dem Namen des Aufrufers. Gebaut, auf Hardware noch
  ungetestet.
- Rescue-Modus: über WLAN koppeln und verbinden, ein Smartphone im Fastboot erkennen, den Weg bei defektem Bildschirm
  auf einem Emulator-Zwilling mit Sprache üben und Dateien herunterkopieren. Gebaut, auf Hardware noch ungetestet.
- Benannte Tokens, dauerhafte Freigaben, QA-Tools, Zwischenablage für Agenten und die Stdio-Bridge sind gebaut, auf
  Hardware noch ungetestet.
- Der adb-Download mit einem Klick unter Windows ist gebaut, auf Hardware noch ungetestet.

## Geplant

- Erste Veröffentlichung: Installer für Windows 10, Windows 11 und Linux (x64). Packaging und Paket-Manifeste sind
  konfiguriert; bis zur ersten Veröffentlichung gibt es keine Installer und keine Pakete.
- Spiel-Makros und MCP-Tools für spielende Agenten.
- Live-Kamera-, Mikrofon- und Geräte-Audio-Streams für Agenten.
- OBS-Browser-Quelle, Dateien im Nutzungsmodus senden und ein schreibgeschützter Modus pro Gerät.

Das komplette Design steht im
[Design-Dokument](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) (auf Englisch).
