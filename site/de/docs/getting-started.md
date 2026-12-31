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

Du öffnest die Einrichtung erneut unter **Settings**, **General**, **Show setup again**.

:::note
Getestet auf einem Pixel 7 Pro, einem Nothing Phone (A059) und dem Android-Emulator (2026-12-21): Live-Bildschirm,
Tippen, Scrollen und Tastatureingabe. Die Zwischenablage ist auf dem Pixel 7 Pro und dem Android-Emulator getestet.
Gemerkte WLAN-Handys sind auf einem Nothing Phone (A059) getestet. Die WLAN-Kopplung per QR-Code und der Wechsel eines
Handys von USB auf WLAN sind gebaut, aber noch nicht auf echten Geräten getestet.
:::

## 3. Bildschirm öffnen

Klick links auf das Handy und wähle einen Bildschirm. Ghosthands kopiert den Server von scrcpy aufs Handy, startet ihn und zeigt den Bildschirm.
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

Der Handy-Bildschirm passt sich seinem Panel an und behält sein Seitenverhältnis. An der Ecke änderst du die Größe des
Panels.

- Das Dreh-Menü unter dem Bildschirm stellt das Handy auf automatisch, Hochformat, Querformat oder auf den Kopf.
- **F11** schaltet das Vollbild ein und aus.
- **Pop out window** in den Einstellungen des Panels holt das Handy in ein eigenes kleines Fenster, das auf Wunsch immer
  im Vordergrund bleibt.

Geht der Handy-Bildschirm aus, sagt Ghosthands das und bietet **Turn on screen** an. Das Bild kommt von selbst zurück.
Das ist auf einem Pixel 7 Pro getestet, ab 0.1.0-alpha.4.

### Tastenkürzel

| Tasten     | Was passiert                                                      |
| ---------- | ----------------------------------------------------------------- |
| Strg+K     | Öffnet die Befehlsleiste, die jede Aktion findet                  |
| Strg+Alt+A | Zeigt oder versteckt die Agenten-Seitenleiste                     |
| Strg+Alt+P | Pausiert Agenten, Makros und Skripte oder lässt sie weitermachen  |
| Strg+Alt+T | Übernimmt das gewählte Handy oder gibt es frei                    |
| Strg+Alt+N | Verbindet ein Handy                                               |
| Strg+,     | Öffnet die Einstellungen                                          |
| F11        | Schaltet das Vollbild ein oder aus                                |

Unter **Settings**, **Shortcuts** kannst du sie ändern oder entfernen. Nur die Pause behält immer eine Taste. Du kannst
auch eigene anlegen, die ein Makro starten, einen Text tippen oder den Agenten fragen. Texte liegen unverschlüsselt auf
deinem PC, nimm sie also nicht für Passwörter. Eigene Tastenkürzel sind gebaut, aber noch nicht auf echten Geräten
getestet.

## 5. Wenn etwas schiefgeht

Bricht die Verbindung ab, siehst du, was passiert ist, und kannst mit **Try again** neu verbinden. Beim Beenden
stoppt Ghosthands den Server auf dem Handy und entfernt die adb-Portweiterleitung, die es angelegt hat.

Klick links auf das Handy und öffne seine **Device page**:

- **Doctor** prüft die Verbindung und die Einstellungen des Handys und schlägt Lösungen vor.
- **Overview** zeigt Verbindung, Bildschirm und Akku.

Gemerkte WLAN-Handys stehen im Fenster **Connect**. Dort kannst du die automatische Verbindung abschalten oder ein Handy
vergessen.

Bleibt ein Bildschirm schwarz, blockiert die App möglicherweise Screenshots mit `FLAG_SECURE`. Das ist bei
Banking-Apps und manchen DRM-Videos normal. Unter [Geschützte Bildschirme](../secure-screens/) steht, was möglich ist
und was nicht.

Hat etwas nicht geklappt, oder lief alles? Beides hilft: Füll den
[Handy-Bericht](https://github.com/Tctcl/ghosthands/issues/new?template=device_report_de.yml) auf GitHub aus, gern auf
Deutsch.

## 6. Agent verbinden

Klick links auf **Agent**, um mit einem Agenten zu chatten, der auf diesem PC installiert ist. Soll ein anderer
MCP-Client deine Handys, Browser oder Programme nutzen, öffne **Settings**, **Agents and permissions**. Auf der Seite
[Agent verbinden](../agents/) stehen Einrichtung, Rechte und die Tools, die der Agent bekommt.

Weiter mit: [Agent verbinden](../agents/).
