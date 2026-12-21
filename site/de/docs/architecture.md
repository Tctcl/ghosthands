---
title: Architektur
description: Die Teile von Ghosthands und wie sie miteinander reden.
sidebar:
  order: 3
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
- Liest die PC-Zwischenablage, wenn du Strg+V drückst, und schreibt sie, wenn das Smartphone auf Strg+C oder Strg+X
  antwortet.
- Prüft jede Nachricht aus dem Fenster (Seriennummern, Form und Wertebereich der Eingaben), bevor es etwas tut.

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

## Noch nicht gebaut

Das Design sieht einen MCP server im Main-Prozess vor, nur auf `127.0.0.1`, mit Token und Rechten pro Agent, und
Agenten-Cursor im Fenster. Davon existiert noch nichts. Den Plan findest du im
[Design-Dokument](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md).
