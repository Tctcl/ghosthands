---
title: Vergleich mit scrcpy
description: Ein ehrlicher Vergleich von Ghosthands und scrcpy: was scrcpy besser macht, was Ghosthands hinzufügt und was du wählen solltest.
sidebar:
  order: 13
  label: Vergleich mit scrcpy
---

Ghosthands ersetzt nicht die scrcpy-Desktop-App und ist kein Fork davon. Ghosthands bündelt
[den Geräteserver von scrcpy](https://github.com/Genymobile/scrcpy) (Version 5.1) und führt ihn auf dem Smartphone
aus. Dieser Server erfasst den Bildschirm und spielt Berührungs- und Tasteneingaben ein. Ghosthands ergänzt die
Desktop-App, die Agenten- und Skript-Schicht und die Sicherheitsregeln darum herum.

scrcpy stammt von Genymobile und Romain Vimont und steht unter Apache-2.0. Ghosthands nennt es in seiner NOTICE-Datei
und legt die Lizenz den Releases bei. Der festgepinnte Server wird vor der Nutzung gegen einen SHA-256-Hash geprüft.

## Was scrcpy besser macht

- **Es ist leichter.** scrcpy ist ein kleines natives Programm. Ghosthands ist eine Electron-App, deshalb ist der
  Download größer und der Speicherbedarf höher. Wenn du nur einen Spiegel brauchst und keinen grafischen Agenten-Hub,
  ist scrcpy das kleinere Werkzeug.
- **Es hat mehr Video-Optionen.** scrcpy bietet viele Schalter für Videogröße, Bitrate, Codec, Zuschneiden,
  Aufnahme und mehr. Ghosthands zeigt den Bildschirm im eigenen Fenster mit einfacheren Steuerelementen und nimmt
  noch kein Video auf.
- **Es ist ein ausgereiftes Kommandozeilen- und Desktop-Werkzeug.** Das ist praktisch, wenn du Schalter, Skripte um
  scrcpy herum oder ein schlankes Fenster bevorzugst.

## Was Ghosthands hinzufügt

| Funktion | Stand | Was es bedeutet |
| -------- | ----- | --------------- |
| Nutzungsmodus | Läuft heute | Ein großer Smartphone-Bildschirm in der App, mit Tastatur, Maus und ausdrücklichen Tasten für die Zwischenablage. |
| Agenten über MCP | Läuft heute | MCP auf `127.0.0.1`, mit Agentennamen, Farben, Cursorn, Rechte-Abfragen, Pause und Aktionsprotokoll. |
| Kein Shell-Tool | Läuft heute | Agenten bekommen feste Tools, keinen rohen Shell-Zugriff. |
| Makros | Läuft heute | Schritte in der App, per MCP oder über die Script-API aufzeichnen, bearbeiten und abspielen. |
| Script-API | Läuft heute | Lokale HTTP-API auf `127.0.0.1` für Cron-Jobs, Skripte und CI. |
| TypeScript- und Python-SDKs | Im Repository, nicht veröffentlicht | Typisierte Clients für die Script-API. Bis sie auf npm und PyPI sind, installierst du sie aus dem Repository. |
| Spiele-Modus | Läuft heute, auf echter Hardware ungetestet | Tasten-, Maus- und Gamepad-Zuordnung für Smartphone-Spiele, mit einem Profil pro App. Spiele-Tools für Agenten stehen noch aus. |
| Kamera-, Mikrofon- und Lautsprecher-Modus | Kamera-Kern läuft heute, auf echter Hardware ungetestet | Live-Vorschau der Smartphone-Kamera, die virtuelle Linux-Kamera (v4l2loopback mit ffmpeg) und Audio über VB-Cable unter Windows und PipeWire unter Linux. Smartphone-Kamera als PC-Kamera. Die virtuelle Kamera unter Windows kommt mit dem nativen Helfer. |
| Viele Smartphones | Läuft heute, auf echter Hardware ungetestet | Multi-Phone-Raster und Rooms, bei denen ein Agent ein virtuelles Display bekommt, statt den Hauptbildschirm zu übernehmen, plus Makro-Läufe auf mehreren Geräten. |
| Kamera-, Mikrofon- und Audio-Streams für Agenten | Geplant | Rechtegeprüfte Streams für Agenten mit Live-Präsenz-Badges. |
| OBS-Ausgabe | Später | Eine lokale Browser-Quelle pro Stream, ohne Treiber. |
| stdio-Brücke | Später | Lässt MCP-Clients, die nur lokale Befehle starten, sich mit der laufenden App verbinden. |

Die Kurzfassung: scrcpy ist leichter und hat mehr Video-Optionen. Ghosthands fügt Agenten, Rechte, Makros, Skripte,
die Script-API, den Spiele-Modus, Rooms und das Multi-Phone-Raster sowie den Kamera-Kern hinzu; die virtuelle Kamera
unter Windows und Spiel-Tools für Agenten stehen noch aus.

## Gleiche Basis, andere Ziele

Beide Werkzeuge brauchen adb und USB-Debugging auf dem Android-Smartphone, und keines braucht Root. Beide nutzen
scrcpy-server auf dem Smartphone, deshalb brauchst du für Ghosthands weiterhin kein installiertes scrcpy.

scrcpy will ein kleines, fokussiertes Werkzeug zum Spiegeln und Steuern sein. Ghosthands will ein Hub sein, in dem du
das Smartphone selbst nutzt, Makros und Skripte laufen lässt und Agenten handeln lässt, während du zusiehst. Diese
zusätzliche Schicht macht Ghosthands schwerer.

## Was soll ich nutzen?

Nimm **scrcpy**, wenn du vor allem einen leichten Spiegel mit vielen Video-Optionen und ohne Agenten-Funktionen
willst. Nimm **Ghosthands**, wenn du eine Desktop-App für Windows oder Linux mit Nutzungsmodus, Agenten über MCP,
Rechten, Cursorn, Makros und Script-API willst und mit einer Electron-App einverstanden bist. Du kannst scrcpy für
andere Aufgaben installiert lassen; Ghosthands nutzt deine scrcpy-Installation nicht.

Weiter mit: [FAQ](../faq/). Siehe auch [Agent verbinden](../agents/) und [Sicherheit](../security/).
