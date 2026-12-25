---
title: FAQ
description: "Antworten auf häufige Fragen zu Ghosthands: Plattformen, iPhone, macOS, WLAN-adb, Kamera-Grenzen unter Windows 10, SmartScreen, scrcpy und Roadmap."
sidebar:
  order: 14
  label: FAQ
---

## Ist Ghosthands kostenlos?

Ja. Ghosthands ist Open Source unter der MIT-Lizenz. Es gibt kein Konto und keinen Cloud-Dienst. Alles läuft auf
deinem PC und auf dem Handy.

## Sendet Ghosthands Daten über mich?

Nur wenn du das willst. Ab Version 0.1.0-alpha.3 fragt die App einmal, ob du alles, das Wichtigste oder nichts über deine
Nutzung teilen willst. Bildschirminhalte, Eingaben und Tipp-Positionen werden nie gesendet. Unter
**Settings > Sharing** kannst du deine Wahl ändern, sehen, was gesendet wird, und es löschen. Mehr dazu steht auf der
[Datenschutzseite](https://ghosthands.top/privacy/#deutsch).

## Brauche ich scrcpy oder adb?

scrcpy brauchst du nicht. Ghosthands bündelt den Geräteserver von scrcpy (Version 5.1) und prüft ihn vor der
Nutzung.

adb brauchst du schon. Das ist ein kleines Werkzeug von Google, über das der PC mit dem Handy spricht. Ghosthands
sucht zuerst, ob du es schon hast. Wenn nicht, kannst du es unter Windows in der App mit einem Klick von Google laden.
Unter Linux installierst du es über deine Distribution. Mehr dazu steht unter [adb](../adb/).

## Funktioniert Ghosthands mit einem iPhone?

Nein. Ghosthands funktioniert nur mit Android-Handys und Android-Emulatoren. iPhones werden nicht unterstützt,
und es gibt keine iOS-Version. Die App spricht über adb und den Android-Server von scrcpy mit Geräten; beides gibt
es für iPhones nicht.

## Läuft Ghosthands unter macOS?

Noch nicht. Möglich wäre es, weil Ghosthands eine Electron-App ist, und Hilfe dabei ist willkommen. Unterstützt werden Windows 10, Windows 11 und Linux (x64).

## Kann ich ein Handy per WLAN mit adb nutzen?

Ja, solange adb auf deinem PC das Handy erreicht. Verbinde zuerst mit adb:

- Ab Android 11 schaltest du in den Entwickleroptionen **Drahtloses Debugging** ein und nutzt auf dem PC
  `adb pair <phone-ip>:<port>` und danach `adb connect <phone-ip>:<port>`.
- Bei älteren Handys verbindest du einmal per USB, führst `adb tcpip 5555` aus und dann
  `adb connect <phone-ip>:<port>`.

Ghosthands listet das Handy mit dem Chip **Wi-Fi** und startet den Bildschirm wie bei einem USB-Gerät. Beide
Geräte müssen im selben WLAN sein. Das Fenster **Connect** koppelt per WLAN mit einem QR-Code oder einem
Kopplungscode, du musst die Befehle also nicht eintippen. WLAN-Geräte sind gebaut, aber auf Hardware ungetestet. Ghosthands merkt sich jedes WLAN-Gerät, mit dem es
sich verbindet, und verbindet es bei einem Abbruch automatisch neu; öffne das Fenster **Connect**, um die
Wiederverbindung aus- oder einzuschalten oder ein Gerät zu vergessen. Scheitert die Verbindung trotzdem, führe
`adb connect` erneut aus. Gemerkte WLAN-Geräte sind gebaut, aber noch nicht auf echten Geräten getestet.

## Warum zeigt eine Banking-App oder eine andere geschützte App ein schwarzes Bild?

Android setzt `FLAG_SECURE` auf manche Fenster, etwa Banking-Apps, Zahlungsseiten, Passwort-Manager und DRM-Videos.
Android blockiert dann Screenshots und Bildschirmaufnahmen für dieses Fenster. Ghosthands zeigt dieses schwarze Bild.
Es umgeht `FLAG_SECURE` nicht, und es gibt keine unterstützte Einstellung in Ghosthands, adb oder scrcpy, um die
Aufnahme einzuschalten. Unter [Geschützte Bildschirme](../secure-screens/) steht, was möglich ist und was nicht.

## Warum zeigt Windows eine SmartScreen-Warnung?

Der Windows-Installer ist noch nicht signiert, deshalb kennt Windows ihn nicht. Beim ersten Start kann die Meldung
**Der Computer wurde durch Windows geschützt** erscheinen. Kommt die Datei von GitHub oder ghosthands.top, klick auf
**Weitere Informationen** und dann auf **Trotzdem ausführen**. Eine Signatur über die SignPath Foundation ist geplant.

## Was ist mit der Kamera unter Windows 10?

Der Kamera-Kern ist gebaut, aber noch nicht auf echten Geräten getestet: eine Live-Vorschau der Handy-Kamera,
Nur-Ton-Modus, Gerätenamen in den Namen der virtuellen Geräte, Optionen für Abtastrate, Kanäle und Puffer, die
Treiber-Checkliste, die virtuelle Linux-Kamera mit v4l2loopback und ffmpeg sowie Audio über VB-Cable unter Windows und
virtuelle PipeWire-Geräte unter Linux. Agenten und Skripte können den Kamerastatus abfragen und die Kamera oder den
Nur-Ton-Modus starten oder stoppen; diese Tools sind ebenfalls gebaut, aber noch nicht auf echten Geräten getestet. Die
virtuelle Kamera funktioniert unter Windows 11 in OBS; Windows 10 und andere Programme sind noch nicht ausprobiert. Sie
braucht keine Administratorrechte. Programme, die nur Media Foundation nutzen, wie die Windows-Kamera-App, sehen sie
nicht. Audio nutzt VB-Cable
unter Windows und virtuelle PipeWire-Geräte unter Linux. Ghosthands bündelt oder installiert nie einen Treiber. Die
Anleitung steht unter [Kamera, Mikrofon und Lautsprecher](../camera-and-audio/).

## Worin unterscheidet sich Ghosthands von scrcpy?

Ghosthands nutzt den Server von scrcpy auf dem Handy. scrcpy ist leichter und hat mehr Video-Optionen.
Ghosthands ergänzt eine Arbeitsfläche für mehrere Handys, Agenten über MCP mit Rechten, Cursorn, Pause und Aktionsprotokoll, Makros,
Räume, Kamera und Ton, Spielsteuerung, Rettung sowie die Script-API und SDKs. Das meiste davon ist gebaut, aber noch nicht auf echten Geräten getestet. Alpha-Installer gibt es auf GitHub Releases, Pakete kommen mit 1.0. Der ganze Vergleich steht unter
[Vergleich mit scrcpy](../compared-with-scrcpy/).

## Wie verhindere ich, dass Agenten unsichtbar handeln?

Jede Agenten-Aktion zeichnet einen Cursor in der Farbe des Agenten, und die Aktivitätsliste zeigt, was jeder Agent getan
hat. Beim ersten Mal, wenn ein Agent ein Gerät ansieht oder steuert, fragt Ghosthands dich. Strg+Alt+P oder der
Button **Pause** stoppt alle Agenten auf einmal. Jeder Aufruf landet im Aktionsprotokoll, getippter Text wird nie
protokolliert, und Agenten bekommen kein Shell-Tool und keinen Zugriff auf die PC-Zwischenablage. Details stehen
unter [Sicherheit](../security/).

## Wo bekomme ich Hilfe?

Frag auf [Discord](https://discord.gg/vNNxzvu8bZ), auf Deutsch oder Englisch. So erreichst du den Entwickler am einfachsten.
Andere können mitlesen, lass also alles Private weg. Sicherheitsprobleme gehören stattdessen in eine
[private Meldung auf GitHub](https://github.com/Tctcl/ghosthands/security/advisories/new).

## Wie melde ich ein Problem?

Öffne **Settings**, **About** und klick auf **Report a problem**, oder drück **Strg+K** und wähle **Report a
problem**. Du kannst auch **Report a problem** an einem Absturz-Hinweis, einer Fehleranzeige oder den Link **Report**
neben einem Bildschirm- oder Kamera-Fehler nutzen. Beschreib, was passiert ist, und prüf den genauen Berichtstext
darunter. Er enthält App-Version, Betriebssystem, Installationsart, App-Sprache, adb-Version, Laufzeit, verbundene
Handys (Modell, Android-Version, Verbindung und Zustand), laufende Funktionen und letzte Fehler. **Include the app
log** schaltet die letzten 200 unkenntlich gemachten Protokollzeilen (höchstens 60 KB) ein oder aus. Der Bericht
enthält keine Namen, Seriennummern oder Adressen und wird vor der Anzeige noch einmal unkenntlich gemacht.

Nichts wird von selbst gesendet. **Open on GitHub** kopiert den vollständigen Bericht in deine Zwischenablage und
öffnet das vorausgefüllte Bug-Formular im Browser; füg den kopierten Bericht in das Feld **Logs** ein. GitHub-Issues
sind öffentlich. **Save as file** speichert den Bericht lokal, **Copy** kopiert ihn. Das App-Protokoll liegt lokal
unter `logs/app.log` im Datenordner der App; **Open log folder** steht unter **Settings**, **General**. Native
Crash-Dumps bleiben auf deinem PC und werden nie angehängt; der Bericht nennt nur ihre Anzahl. Was protokolliert wird
und was nie, steht unter [Sicherheit](../security/).

## Wann sind die geplanten Funktionen fertig?

Es gibt keine Termine. Ghosthands steht noch am Anfang und ändert sich oft. Die Statustabelle auf der
Dokumentations-Startseite und der Stand auf der [Website](https://ghosthands.top/de/status/) zeigen, was getestet ist,
was gebaut aber noch nicht auf echten Geräten getestet ist und was geplant ist. Alpha-Installer gibt es auf GitHub Releases, Pakete kommen mit 1.0. Siehe
[Installation](../install/).

## Funktioniert Ghosthands mit einem Android-Emulator?

Ja. Starte einen Emulator aus Android Studio vor oder nach Ghosthands. Er erscheint mit dem Chip **Emulator** in der
Geräteliste und verhält sich wie ein Handy, wobei Software-Encoding das erste Bild langsam machen kann.
