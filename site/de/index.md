---
title: Ghosthands
description: Dokumentation für Ghosthands: Dein Android-Smartphone vom PC aus nutzen, automatisieren und bespielen, mit KI-Agenten über MCP vor deinen Augen.
hero:
  tagline: Sieh zu, wie deine Agenten dein Smartphone bedienen.
  image:
    file: ../assets/ghosthands-app-icon.svg
  actions:
    - text: Loslegen
      link: ./docs/getting-started/
      icon: right-arrow
    - text: Website
      link: https://ghosthands.top
      icon: right-arrow
      variant: minimal
---

Ghosthands ist eine Desktop-App und Plattform, mit der du dein Android-Smartphone vom PC aus nutzt, automatisierst und
bespielst. KI-Agenten über MCP sind ein Teil davon. Die Regel dahinter: Nichts tut auf deinem Smartphone etwas
unsichtbar.

Die Übersicht und Screenshots findest du auf der [Ghosthands-Website](https://ghosthands.top).

:::caution
Frühe Phase: API und App ändern sich ohne Vorankündigung.
:::

## Dokumentation

- [Installation](./docs/install/): Voraussetzungen und Start aus dem Quellcode.
- [Erste Schritte](./docs/getting-started/): dein erstes Smartphone auf dem Bildschirm, Schritt für Schritt.
- [Agent verbinden](./docs/agents/): einen MCP-Client anbinden, Rechte erteilen und sehen, was er tut.
- [Architektur](./docs/architecture/): die Teile der App und wie sie miteinander reden.
- [Kamera, Mikrofon und Lautsprecher](./docs/camera-and-audio/): geplanter Kamera- und Audio-Modus für Windows 11.
- [Script-API](./docs/script-api/): rufe Ghosthands aus Skripten per HTTP auf localhost auf.
- [adb](./docs/adb/): wie Ghosthands adb findet und wie du Platform-Tools aus der App herunterlädst.

## Stand

| Phase | Was                                                                                           | Stand          |
| ----- | --------------------------------------------------------------------------------------------- | -------------- |
| 1     | App-Grundgerüst, Geräteliste                                                                  | fertig         |
| 2     | Live-Bildschirme, Smartphone aus der App bedienen, Zwischenablage                             | fertig         |
| 3     | Agenten über MCP, Rechte, Cursor, Pause, Aktionsprotokoll                                    | gebaut, im Test |
| 4     | Makros: aufzeichnen und abspielen, für dich und für Agenten                                   | als Nächstes   |
| 5     | Rooms                                                                                         | geplant        |
| 6     | Kameras, Mikrofon, Geräte-Audio                                                               | geplant        |
| 7     | Installer, Ausgabe für OBS                                                                    | geplant        |
| später | Script-API und SDKs                                                                          | geplant        |
| später | Modi: Nutzung, Kamera/Mikro/Lautsprecher, Spiele                                              | geplant        |
