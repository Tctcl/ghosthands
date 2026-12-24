---
title: Erste Schritte
description: Vom Anstecken des Handys bis zur Bedienung am PC, Schritt für Schritt.
sidebar:
  order: 2
  label: Erste Schritte
---

Ghosthands ist noch nicht auf deinem PC? Dann fang mit der [Installation](../install/) an.

## 1. Handy vorbereiten

1. Öffne auf dem Handy die Einstellungen, dann **Über das Telefon**, und tippe siebenmal auf **Build-Nummer**. Damit
   schaltest du die Entwickleroptionen frei. Bei manchen Marken heißen die Menüs etwas anders; der Assistent in
   Ghosthands zeigt die Schritte für deine Marke.
2. Schalte in den Entwickleroptionen **USB-Debugging** ein.
3. Verbinde das Handy mit einem USB-Kabel, das auch Daten überträgt.
4. Entsperre das Handy. Wenn es fragt, ob es USB-Debugging für diesen Computer zulassen soll, stimm zu.

Ein Emulator aus Android Studio geht auch, egal ob du ihn vor oder nach Ghosthands startest.

## 2. Ghosthands starten

Öffne Ghosthands wie jedes andere Programm. Wer es aus dem Quellcode startet, nutzt `pnpm dev`.

Das Fenster zeigt alle Geräte, die adb erreicht, und ihren Status:

| Anzeige      | Bedeutung                                                                     |
| ------------ | ----------------------------------------------------------------------------- |
| USB          | Per Kabel verbunden und bereit.                                               |
| Wi-Fi        | Per adb über das Netzwerk verbunden und bereit.                               |
| Emulator     | Ein Android-Emulator, bereit.                                                 |
| Unauthorized | Das Handy hat USB-Debugging für diesen PC noch nicht erlaubt. Entsperre es und stimm zu. |
| Offline      | adb sieht das Gerät, bekommt aber keine Antwort. Steck es neu an.              |

Die Liste wird alle 2 Sekunden aktualisiert. Findet Ghosthands kein adb, steht das in der Seitenleiste. Wo es danach
sucht und wie du adb bekommst, steht unter [adb](../adb/).

Beim ersten Start führt dich Ghosthands durch eine kurze Einrichtung. Sie sucht adb, hilft beim Verbinden des Handys
und fragt, ob du teilen willst, wie du die App nutzt. Fehlt adb unter Windows, kannst du es dort mit einem Klick von
Google laden, nachdem du die Bedingungen gesehen hast.

Danach zeigt eine Schritt-für-Schritt-Hilfe die obere Leiste, den Modus-Wechsler, die Steuerung, Pause, die Werkzeuge
rund um den Bildschirm, das rechte Panel, den Aktivitätsverlauf und die Einstellungen. Weiter geht es mit **Next**,
**Back** oder **Skip**, oder mit den Pfeiltasten und Esc. Beim ersten Öffnen eines Modus erscheint eine kurze Tour für diesen Modus, etwa
Tastenbelegung und Vollbild oder Agenten-Rechte und Pause. Du startest die Hilfe erneut unter **Settings**,
**General**, **Show the guide again** oder über den Hilfe-Button in der oberen Leiste.

:::note
Getestet auf einem Pixel 7 Pro und dem Android-Emulator (2026-12-21): Live-Bildschirm, Tippen, Scrollen,
Tastatureingabe und Zwischenablage. Handys per WLAN (mit `adb connect`), einschließlich gemerkter WLAN-Geräte
mit automatischer Wiederverbindung, sind gebaut, aber noch nicht auf echten Geräten getestet.
:::

## 3. Bildschirm öffnen

Klick auf ein Gerät. Ghosthands kopiert den Server von scrcpy aufs Handy, startet ihn und zeigt den Bildschirm.
Auf einem echten Handy dauert das einen Moment, auf einem Emulator kann das erste Bild bis zu etwa 20 Sekunden
brauchen.

Ohne Klick passiert nichts: Ein angestecktes Handy wird nur aufgelistet.

## 4. Handy bedienen

Klick einmal auf den Bildschirm, damit er die Tastatur bekommt. Dann gilt:

| Am PC                      | Auf dem Handy                                          |
| -------------------------- | ----------------------------------------------------------- |
| Klick                      | Tippen                                                      |
| Klicken und ziehen         | Wischen oder Ziehen                                         |
| Mausrad                    | Scrollen                                                    |
| Tippen auf der Tastatur    | Schreibt ins aktive Textfeld                                |
| Enter, Rücktaste, Pfeile   | Dieselben Tasten                                            |
| Strg+V                     | Fügt deine PC-Zwischenablage ein                            |
| Strg+C, Strg+X             | Kopiert oder schneidet die Auswahl aus, in deine PC-Zwischenablage |
| Strg+A, Strg+Z, ...        | Dasselbe Tastenkürzel auf dem Handy                    |
| Back, Home, Recents        | Die Buttons unter dem Bildschirm                            |

Die Zwischenablagen werden nie von selbst abgeglichen. Text wandert nur, wenn du Strg+V, Strg+C oder Strg+X drückst.

Der Handy-Bildschirm passt sich dem Fenster an und behält dabei sein Seitenverhältnis.

- **Rotate** dreht das Handy: automatisch, Hochformat, Querformat oder jeweils auf den Kopf gestellt.
- **Fullscreen** zeigt nur den Handy-Bildschirm und eine kleine Leiste zum Beenden, Drehen und Pausieren. Mit **Esc**
  oder **F11** kommst du zurück.
- **Pop out** öffnet das Handy in einem eigenen kleinen Fenster, das auf Wunsch immer im Vordergrund bleibt. Schließt
  du es, erscheint das Handy wieder im Hauptfenster.

## 5. Wenn etwas schiefgeht

Bricht die Verbindung ab, siehst du, was passiert ist, und kannst mit **Try again** neu verbinden. Beim Schließen
stoppt Ghosthands den Server auf dem Handy und entfernt die adb-Portweiterleitung, die es angelegt hat.

Klick in der Seitenleiste oder in der Raster-Ansicht auf **Check connection**. Dort findest du:

- häufige Verbindungsprobleme und was du dagegen tun kannst,
- den Zustand jedes Geräts: Verbindung, Akku und ob der Bildschirm an ist,
- gemerkte WLAN-Geräte. Die automatische Verbindung kannst du abschalten, und du kannst Geräte entfernen.

Die Verbindungsprüfung ist gebaut, aber noch nicht auf echten Geräten getestet.

Bleibt ein Bildschirm schwarz, blockiert die App möglicherweise Screenshots mit `FLAG_SECURE`. Das ist bei
Banking-Apps und manchen DRM-Videos normal. Unter [Geschützte Bildschirme](../secure-screens/) steht, was möglich ist
und was nicht.

Hat etwas nicht geklappt, oder lief alles? Beides hilft: Füll den
[Handy-Bericht](https://github.com/Tctcl/ghosthands/issues/new?template=device_report_de.yml) auf GitHub aus, gern auf
Deutsch.

## 6. Agent verbinden

Wenn ein MCP-Client das Handy nutzen soll, öffne in Ghosthands **Agents**, kopiere URL und Token und nutze
**Configure agents** oder trag den Client von Hand ein. Auf der Seite [Agent verbinden](../agents/) stehen
Einrichtung, Rechte und die Tools, die der Agent bekommt.

Weiter mit: [Agent verbinden](../agents/).
