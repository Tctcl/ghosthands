---
title: Erste Schritte
description: Vom angesteckten Smartphone bis zur Bedienung am PC, Schritt für Schritt.
sidebar:
  order: 2
  label: Erste Schritte
---

Hier gehe ich davon aus, dass Ghosthands auf deinem PC läuft (siehe [Installation](../install/)).

## 1. Smartphone vorbereiten

1. Schalte in den Entwickleroptionen des Smartphones **USB-Debugging** ein.
2. Verbinde das Smartphone per USB-Kabel mit dem PC.
3. Entsperre das Smartphone. Fragt es, ob USB-Debugging für diesen Computer erlaubt werden soll, bestätige das.

Ein Emulator aus Android Studio geht auch, egal ob du ihn vor oder nach Ghosthands startest.

## 2. Ghosthands starten

```sh
pnpm dev
```

Das Fenster zeigt alle Geräte, die adb erreicht, jeweils mit einem Hinweis zum Status:

| Anzeige      | Bedeutung                                                                     |
| ------------ | ----------------------------------------------------------------------------- |
| USB          | Per Kabel verbunden und bereit.                                               |
| Wi-Fi        | Per adb über das Netzwerk verbunden und bereit.                               |
| Emulator     | Ein Android-Emulator, bereit.                                                 |
| Unauthorized | Das Smartphone hat USB-Debugging für diesen PC noch nicht erlaubt. Entsperren und bestätigen. |
| Offline      | adb sieht das Gerät, kann aber nicht mit ihm reden. Neu verbinden.            |

Die Liste wird alle 2 Sekunden aktualisiert. Findet Ghosthands kein adb, steht das in der Seitenleiste. Wo es sucht,
steht unter [Installation](../install/); alternativ setzt du `ADB_PATH`.

:::note
Getestet auf einem Pixel 7 Pro und dem Android-Emulator (2026-12-21): Live-Bildschirm, Tippen, Scrollen,
Tastatureingabe und Zwischenablage. Smartphones per WLAN (mit `adb connect`), einschließlich gemerkter WLAN-Geräte
mit automatischer Wiederverbindung, sind gebaut, aber auf Hardware noch nicht getestet.
:::

## 3. Bildschirm öffnen

Klick auf ein Gerät. Ghosthands kopiert den Server von scrcpy aufs Smartphone, startet ihn und zeigt den Bildschirm.
Auf einem echten Smartphone dauert das einen Moment, auf einem Emulator kann das erste Bild bis zu etwa 20 Sekunden
brauchen.

Ohne Klick passiert nichts: Ein angestecktes Smartphone wird nur aufgelistet.

## 4. Smartphone bedienen

Klick einmal auf den Bildschirm, damit er die Tastatur bekommt. Dann gilt:

| Am PC                      | Auf dem Smartphone                                          |
| -------------------------- | ----------------------------------------------------------- |
| Klick                      | Tippen                                                      |
| Klicken und ziehen         | Wischen oder Ziehen                                         |
| Mausrad                    | Scrollen                                                    |
| Tippen auf der Tastatur    | Schreibt ins aktive Textfeld                                |
| Enter, Rücktaste, Pfeile   | Dieselben Tasten                                            |
| Strg+V                     | Fügt deine PC-Zwischenablage ein                            |
| Strg+C, Strg+X             | Kopiert oder schneidet die Auswahl aus, in deine PC-Zwischenablage |
| Strg+A, Strg+Z, ...        | Dasselbe Tastenkürzel auf dem Smartphone                    |
| Back, Home, Recents        | Die Buttons unter dem Bildschirm                            |

Die Zwischenablagen werden nie von selbst abgeglichen. Text wandert nur, wenn du Strg+V, Strg+C oder Strg+X drückst.

## 5. Wenn etwas schiefgeht

Bricht die Verbindung ab, zeigt der Bildschirm, was passiert ist, und einen Button **Try again**. Beim Schließen
stoppt Ghosthands den Server auf dem Smartphone und entfernt die adb-Portweiterleitung, die es angelegt hat.

Klick in der Seitenleiste oder in der Raster-Ansicht auf **Check connection** für häufige Verbindungsprobleme mit
nächsten Schritten, den Zustand jedes Geräts (Verbindung, Bildschirm-Aufwachzustand und Akku) und gemerkte
WLAN-Geräte mit automatischer Wiederverbindung, die du abschalten oder vergessen lassen kannst. Die Verbindungsprüfung
und der Gerätezustand sind gebaut, aber auf Hardware noch ungetestet.

Bleibt ein Bildschirm schwarz, blockiert die App möglicherweise Screenshots mit `FLAG_SECURE`. Das ist bei
Banking-Apps und manchen DRM-Videos normal. Unter [Geschützte Bildschirme](../secure-screens/) steht, was möglich ist
und was nicht.

Einen Fehler gefunden? Leg ein [Issue](https://github.com/Tctcl/ghosthands/issues) an, mit App-Version oder Commit,
Betriebssystem, Smartphone-Modell und den Schritten, mit denen sich der Fehler wiederholen lässt.

## 6. Agent verbinden

Wenn ein MCP-Client das Smartphone nutzen soll, öffne in Ghosthands **Agents**, kopiere URL und Token und nutze
**Configure agents** oder trag den Client von Hand ein. Auf der Seite [Agent verbinden](../agents/) stehen
Einrichtung, Rechte und die Tools, die der Agent bekommt.

Weiter mit: [Agent verbinden](../agents/).
