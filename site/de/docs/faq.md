---
title: FAQ
description: "Antworten auf häufige Fragen zu Ghosthands: Plattformen, iPhone, macOS, WLAN-adb, Kamera-Grenzen unter Windows 10, SmartScreen, scrcpy und Roadmap."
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
Geräte müssen im selben WLAN sein. Der Rescue-Modus hat **Pair over Wi-Fi**, das `adb pair` und `adb connect` für dich
ausführt. WLAN-Geräte sind gebaut, aber auf Hardware ungetestet. Ghosthands merkt sich jedes WLAN-Gerät, mit dem es
sich verbindet, und verbindet es bei einem Abbruch automatisch neu; öffne **Check connection**, um die
Wiederverbindung aus- oder einzuschalten oder ein Gerät zu vergessen. Scheitert die Verbindung trotzdem, führe
`adb connect` erneut aus. Gemerkte WLAN-Geräte sind gebaut, aber auf Hardware noch ungetestet.

## Warum zeigt eine Banking-App oder eine andere geschützte App ein schwarzes Bild?

Android setzt `FLAG_SECURE` auf manche Fenster, etwa Banking-Apps, Zahlungsseiten, Passwort-Manager und DRM-Videos.
Android blockiert dann Screenshots und Bildschirmaufnahmen für dieses Fenster. Ghosthands zeigt dieses schwarze Bild.
Es umgeht `FLAG_SECURE` nicht, und es gibt keine unterstützte Einstellung in Ghosthands, adb oder scrcpy, um die
Aufnahme einzuschalten. Unter [Geschützte Bildschirme](../secure-screens/) steht, was möglich ist und was nicht.

## Warum zeigt Windows eine SmartScreen-Warnung?

Sobald die erste Alpha veröffentlicht ist, ist der Windows-Installer noch nicht signiert. Beim ersten Start meldet
SmartScreen möglicherweise **Windows protected your PC**. Klick auf **More info** und dann auf **Run anyway**. Die
Signierung über die SignPath Foundation ist für das Open-Source-Projekt geplant. Bis sie freigegeben ist, bleiben die
Installer unsigniert.

## Was ist mit der Kamera unter Windows 10?

Der Kamera-Kern ist gebaut, aber auf echter Hardware noch ungetestet: eine Live-Vorschau der Smartphone-Kamera,
Audio-only-Modus, Gerätenamen in den Namen der virtuellen Geräte, Optionen für Abtastrate, Kanäle und Puffer, die
Treiber-Checkliste, die virtuelle Linux-Kamera mit v4l2loopback und ffmpeg sowie Audio über VB-Cable unter Windows und
virtuelle PipeWire-Geräte unter Linux. Agenten und Skripte können den Kamerastatus abfragen und die Kamera oder den
Audio-only-Modus starten oder stoppen; diese Tools sind ebenfalls gebaut, aber auf Hardware noch ungetestet. Die
virtuelle Kamera unter Windows ist gebaut (sie kompiliert und hat Unit-Tests) und mit echten Apps ungetestet. Unter
Windows 11 nutzt der Helfer die eingebaute API für virtuelle Kameras (`MFCreateVirtualCamera`), ohne Fremdtreiber.
Unter Windows 10 nutzt er einen DirectShow-Filter für virtuelle Kameras, der laut Konfiguration bei der Installation
einmal mit Admin-Rechten registriert wird. Apps, die nur Media Foundation nutzen, wie die Windows-Kamera-App, sehen
ihn nicht. Apps mit DirectShow-Unterstützung, etwa OBS und viele Chat-Apps, können ihn nutzen. Audio nutzt VB-Cable
unter Windows und virtuelle PipeWire-Geräte unter Linux. Ghosthands bündelt oder installiert nie einen Treiber. Die
Anleitung steht unter [Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

## Worin unterscheidet sich Ghosthands von scrcpy?

Ghosthands nutzt den Server von scrcpy auf dem Smartphone. scrcpy ist leichter und hat mehr Video-Optionen.
Ghosthands ergänzt den Nutzungsmodus, Agenten über MCP mit Rechten, Cursorn, Pause und Aktionsprotokoll, Makros,
den Spiele-Modus, Rooms und das Multi-Phone-Raster, den Kamera-Kern, den Rescue-Modus sowie die Script-API und SDKs.
Spiel-Tools für Agenten und Live-Kamera-Streams für Agenten sind geplant; Kamera- und Audio-Steuerungstools sind
gebaut, aber auf Hardware noch ungetestet. Installer sind geplant: Packaging ist konfiguriert, aber Installer kommen mit der ersten Alpha, Pakete mit 1.0. Der ganze Vergleich steht unter
[Vergleich mit scrcpy](../compared-with-scrcpy/).

## Wie verhindere ich, dass Agenten unsichtbar handeln?

Jede Agenten-Aktion zeichnet einen Cursor in der Farbe des Agenten, und Präsenz-Badges zeigen, welche Agenten aktiv
sind. Beim ersten Mal, wenn ein Agent ein Gerät ansieht oder steuert, fragt Ghosthands dich. Strg+Alt+P oder der
Button **Pause** stoppt alle Agenten auf einmal. Jeder Aufruf landet im Aktionsprotokoll, getippter Text wird nie
protokolliert, und Agenten bekommen kein Shell-Tool und keinen Zugriff auf die PC-Zwischenablage. Details stehen
unter [Sicherheit](../security/).

## Wie melde ich ein Problem?

Öffne **Settings**, **About** und klick auf **Report a problem**, oder drück **Strg+K** und wähle **Report a
problem**. Du kannst auch **Report a problem** an einem Absturz-Hinweis, einer Fehleranzeige oder den Link **Report**
neben einem Bildschirm- oder Kamera-Fehler nutzen. Beschreib, was passiert ist, und prüf den genauen Berichtstext
darunter. Er enthält App-Version, Betriebssystem, Installationsart, App-Sprache, adb-Version, Laufzeit, verbundene
Smartphones (Modell, Android-Version, Verbindung und Zustand), laufende Funktionen und letzte Fehler. **Include the app
log** schaltet die letzten 200 unkenntlich gemachten Protokollzeilen (höchstens 60 KB) ein oder aus. Der Bericht
enthält keine Namen, Seriennummern oder Adressen und wird vor der Anzeige noch einmal unkenntlich gemacht.

Nichts wird von selbst gesendet. **Open on GitHub** kopiert den vollständigen Bericht in deine Zwischenablage und
öffnet das vorausgefüllte Bug-Formular im Browser; füg den kopierten Bericht in das Feld **Logs** ein. GitHub-Issues
sind öffentlich. **Save as file** speichert den Bericht lokal, **Copy** kopiert ihn. Das App-Protokoll liegt lokal
unter `logs/app.log` im Datenordner der App; **Open log folder** steht unter **Settings**, **General**. Native
Crash-Dumps bleiben auf deinem PC und werden nie angehängt; der Bericht nennt nur ihre Anzahl. Was protokolliert wird
und was nie, steht unter [Sicherheit](../security/).

## Wann sind die geplanten Funktionen fertig?

Es gibt keine zugesagten Termine. Ghosthands ist früh dran und ändert sich oft. Die Statustabelle auf der
Dokumentations-Startseite und der Stand auf der [Website](https://ghosthands.top/#roadmap) zeigen, was getestet ist,
was gebaut aber auf Hardware noch ungetestet ist und was geplant ist. Packaging ist konfiguriert, aber Installer kommen mit der ersten Alpha, Pakete mit 1.0; bis dahin kannst du aus dem Quellcode starten. Siehe
[Installation](../install/).

## Funktioniert Ghosthands mit einem Android-Emulator?

Ja. Starte einen Emulator aus Android Studio vor oder nach Ghosthands. Er erscheint mit dem Chip **Emulator** in der
Geräteliste und verhält sich wie ein Smartphone, wobei Software-Encoding das erste Bild langsam machen kann.
