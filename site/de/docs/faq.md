---
title: FAQ
description: Antworten auf häufige Fragen zu Ghosthands: Plattformen, iPhone, macOS, WLAN-adb, Kamera-Grenzen unter Windows 10, SmartScreen, scrcpy und Roadmap.
sidebar:
  order: 14
  label: FAQ
---

## Ist Ghosthands kostenlos?

Ja. Ghosthands ist Open Source unter der MIT-Lizenz. Es gibt kein Konto und keinen Cloud-Dienst. Alles läuft auf
deinem PC und auf dem Smartphone.

## Brauche ich scrcpy oder adb?

scrcpy brauchst du nicht. Ghosthands bündelt den Geräteserver von scrcpy (Version 5.1) und prüft ihn vor der
Nutzung.

adb aus Googles Android SDK Platform-Tools brauchst du schon. Ghosthands sucht zuerst nach einem vorhandenen adb.
Findet es unter Windows keines, bietet es nach Anzeige von Googles Bedingungen einen Download der Platform-Tools mit
einem Klick an. Unter Linux installierst du adb aus deiner Distribution. Siehe [adb](../adb/) für die Suchreihenfolge
und den Download.

## Funktioniert Ghosthands mit einem iPhone?

Nein. Ghosthands funktioniert nur mit Android-Smartphones und Android-Emulatoren. iPhones werden nicht unterstützt,
und es gibt keine iOS-Version. Die App spricht über adb und den Android-Server von scrcpy mit Geräten; beides gilt
nicht für iPhones.

## Läuft Ghosthands unter macOS?

Noch nicht. Ghosthands ist eine Electron-App, deshalb ist ein macOS-Build möglich, aber heute gibt es keinen
macOS-Build. Beiträge sind willkommen. Unterstützt werden Windows 10, Windows 11 und Linux (x64).

## Kann ich ein Smartphone per WLAN mit adb nutzen?

Ja, solange adb auf deinem PC das Smartphone erreicht. Verbinde zuerst mit adb:

- Ab Android 11 schaltest du in den Entwickleroptionen **Drahtloses Debugging** ein und nutzt auf dem PC
  `adb pair <phone-ip>:<port>` und danach `adb connect <phone-ip>:<port>`.
- Bei älteren Smartphones verbindest du einmal per USB, führst `adb tcpip 5555` aus und dann
  `adb connect <phone-ip>:<port>`.

Ghosthands listet das Smartphone mit dem Chip **Wi-Fi** und startet den Bildschirm wie bei einem USB-Gerät. Beide
Geräte müssen im selben WLAN sein. Einen Bildschirm zum drahtlosen Koppeln gibt es in der App noch nicht; nutze
vorerst die adb-Befehle. Ich habe USB und Emulatoren getestet, aber noch keinen Bildschirm über WLAN. Bricht die
Verbindung ab, führe `adb connect` erneut aus.

## Warum zeigt Windows eine SmartScreen-Warnung?

Der Windows-Installer ist noch nicht signiert. Beim ersten Start meldet SmartScreen möglicherweise **Windows
protected your PC**. Klick auf **More info** und dann auf **Run anyway**. Die Signierung über die SignPath Foundation
ist für das Open-Source-Projekt geplant. Bis sie freigegeben ist, bleiben die Installer unsigniert.

## Was ist mit der Kamera unter Windows 10?

Der Kamera-Kern läuft heute, ist aber auf echter Hardware noch ungetestet: eine Live-Vorschau der Smartphone-Kamera,
die virtuelle Linux-Kamera mit v4l2loopback und ffmpeg sowie Audio über VB-Cable unter Windows und virtuelle
PipeWire-Geräte unter Linux. Die virtuelle Kamera unter Windows kommt mit dem nativen Helfer. Unter Windows 11 nutzt
dieser Helfer die eingebaute API für virtuelle Kameras (`MFCreateVirtualCamera`), ohne Fremdtreiber. Unter Windows 10
nutzt er einen DirectShow-Filter für virtuelle Kameras, bei der Installation einmal mit Admin-Rechten registriert.
Apps, die nur Media Foundation nutzen, wie die Windows-Kamera-App, sehen ihn nicht. Apps mit
DirectShow-Unterstützung, etwa OBS und viele Chat-Apps, können ihn nutzen. Bis der Helfer verfügbar ist, zeigt der
Modus die virtuelle Kamera unter Windows als nicht verfügbar. Audio nutzt VB-Cable unter Windows und virtuelle
PipeWire-Geräte unter Linux. Ghosthands bündelt oder installiert nie einen Treiber. Die Anleitung steht unter
[Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

## Worin unterscheidet sich Ghosthands von scrcpy?

Ghosthands nutzt den Server von scrcpy auf dem Smartphone. scrcpy ist leichter und hat mehr Video-Optionen.
Ghosthands ergänzt den Nutzungsmodus, Agenten über MCP mit Rechten, Cursorn, Pause und Aktionsprotokoll, Makros,
den Spiele-Modus, Rooms und das Multi-Phone-Raster, den Kamera-Kern sowie die Script-API und SDKs. Die virtuelle
Kamera unter Windows, Spiel-Tools für Agenten, Kamera-Streams für Agenten und Installer stehen noch aus. Der ganze
Vergleich steht unter [Vergleich mit scrcpy](../compared-with-scrcpy/).

## Wie verhindere ich, dass Agenten unsichtbar handeln?

Jede Agenten-Aktion zeichnet einen Cursor in der Farbe des Agenten, und Präsenz-Badges zeigen, welche Agenten aktiv
sind. Beim ersten Mal, wenn ein Agent ein Gerät ansieht oder steuert, fragt Ghosthands dich. Strg+Alt+P oder der
Button **Pause** stoppt alle Agenten auf einmal. Jeder Aufruf landet im Aktionsprotokoll, getippter Text wird nie
protokolliert, und Agenten bekommen kein Shell-Tool und keinen Zugriff auf die PC-Zwischenablage. Details stehen
unter [Sicherheit](../security/).

## Wann sind die geplanten Funktionen fertig?

Es gibt keine zugesagten Termine. Ghosthands ist früh dran und ändert sich oft. Die Statustabelle auf der
Dokumentations-Startseite und die Roadmap auf der [Website](https://ghosthands.top/#roadmap) zeigen, was heute läuft
und was kommt. Die Installer sind konfiguriert, aber die erste Veröffentlichung steht aus; bis dahin kannst du aus
dem Quellcode starten. Siehe [Installation](../install/).

## Funktioniert Ghosthands mit einem Android-Emulator?

Ja. Starte einen Emulator aus Android Studio vor oder nach Ghosthands. Er erscheint mit dem Chip **Emulator** in der
Geräteliste und verhält sich wie ein Smartphone, wobei Software-Encoding das erste Bild langsam machen kann.
