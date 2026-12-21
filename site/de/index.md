---
title: Ghosthands
description: Sieh zu, wie deine Agenten dein Smartphone bedienen. Eine Desktop-App, mit der du Android-Smartphones am PC siehst und bedienst, gebaut, damit KI-Agenten das vor deinen Augen tun. Frühe Phase, Agenten kommen als Nächstes.
hero:
  tagline: Sieh zu, wie deine Agenten dein Smartphone bedienen.
  image:
    file: ../assets/ghosthands-app-icon.svg
  actions:
    - text: Loslegen
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Quellcode auf GitHub
      link: https://github.com/Tctcl/ghosthands
      icon: github
      variant: minimal
---

KI-Agenten können Android-Smartphones längst bedienen: tippen, wischen, Bildschirme lesen. Nur sieht man meistens
nicht, was sie dabei tun. Ghosthands ist eine Desktop-App zwischen deinen Geräten und deinen Agenten. Das Ziel: jedes
Gerät, an dem ein Agent arbeitet, live im Blick, ein eigener Cursor in eigener Farbe pro Agent, und klar sichtbar,
worauf welcher Agent gerade Zugriff hat.

:::caution
Frühe Phase: API und App ändern sich ohne Vorankündigung. Im Moment kannst du deine Smartphones in Ghosthands sehen
und bedienen. Die Agenten kommen als Nächstes. Installer gibt es noch nicht, du startest die App aus dem Quellcode.
:::

## Was es heute kann

- Listet alle Android-Smartphones und Emulatoren, die adb erreicht, mit ihrem Status (per USB, WLAN oder als
  Emulator verbunden, nicht autorisiert, offline).
- Zeigt den Bildschirm eines Smartphones live, sobald du es anklickst. Das Video wird auf der GPU dekodiert.
- Du bedienst das Smartphone vom PC aus: Klick zum Tippen, Ziehen zum Wischen, Mausrad zum Scrollen, Tastatur zum
  Schreiben, dazu Buttons für Zurück, Home und die letzten Apps.
- Kopieren und Einfügen zwischen PC und Smartphone: Strg+V fügt deine PC-Zwischenablage auf dem Smartphone ein,
  Strg+C und Strg+X holen die Auswahl vom Smartphone auf den PC. Synchronisiert wird nur, wenn du diese Tasten
  drückst.
- Findet adb im Android SDK von selbst und lädt beim ersten Start den Geräte-Server von scrcpy herunter (geprüft gegen
  einen festen SHA-256-Hash). scrcpy musst du nicht installieren.

Ein Bildschirm startet erst, wenn du ein Gerät anklickst. Ein angestecktes Smartphone wird nur aufgelistet.

## Was noch fehlt

- **Agenten.** Es gibt noch keinen MCP server, Agenten können sich also noch nicht verbinden.
- **Agenten-Cursor und Rechte.** Jeder Agent bekommt einen Cursor und eine Farbe und muss fragen, bevor er ein Gerät,
  eine Kamera oder das Mikrofon nutzt.
- **Makros.** Einen Ablauf einmal aufzeichnen und wieder abspielen, mit Parametern wie `{{query}}`. Agenten sollen ein
  Makro starten können, statt bei einer bekannten Aufgabe für jeden Tap einen Screenshot zu verbrauchen.
- **Rooms.** Ein Agent soll auf einem eigenen virtuellen Display arbeiten, während du das Smartphone weiter benutzt.
  Apps, die dort nicht laufen, nutzen den Hauptbildschirm.
- **Kameras, Mikrofon und Geräte-Audio** für Agenten.
- **Installer.** Später auch: das Smartphone als Kamera oder Mikrofon für OBS.

## Warum ich das baue

Es gibt schon einige MCP server, mit denen ein Agent ein Smartphone steuern kann. Was mir gefehlt hat, war das
Zusehen: welcher Agent was tut, auf welchem Gerät, mit welchen Rechten. Ghosthands folgt einer Regel: Der Agent ist
nie unsichtbar.

## Dokumentation

- [Installation](./docs/install/): Voraussetzungen und Start aus dem Quellcode.
- [Erste Schritte](./docs/getting-started/): dein erstes Smartphone auf dem Bildschirm, Schritt für Schritt.
- [Architektur](./docs/architecture/): die Teile der App und wie sie miteinander reden.

## Stand

| Phase | Was                                                        | Stand        |
| ----- | ---------------------------------------------------------- | ------------ |
| 1     | App-Grundgerüst, Geräteliste                               | fertig       |
| 2     | Live-Bildschirme, Smartphone aus der App bedienen, Zwischenablage | fertig |
| 3     | Agenten über MCP, Cursor, Rechte                           | als Nächstes |
| 4     | Makros: aufzeichnen und abspielen, für dich und für Agenten | geplant     |
| 5     | Rooms                                                      | geplant      |
| 6     | Kameras, Mikrofon, Geräte-Audio                            | geplant      |
| 7     | Installer, Ausgabe für OBS                                 | geplant      |
