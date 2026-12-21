---
title: Ghosthands
description: "Dokumentation für Ghosthands: Dein Android-Smartphone vom PC aus nutzen, automatisieren und bespielen, mit KI-Agenten über MCP vor deinen Augen."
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
- [Kamera, Mikrofon und Lautsprecher](./docs/camera-and-audio/): Smartphone-Kameras als virtuelle Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing.
- [Spiele](./docs/games/): Tasten-, Maus- und Gamepad-Zuordnung mit einem Profil pro App.
- [Rooms und viele Smartphones](./docs/rooms-and-many-phones/): virtuelle Displays, das Raster und Makro-Läufe auf mehreren Geräten.
- [Sicherheit](./docs/security/): was Agenten sichtbar hält und Daten auf deinem PC schützt.
- [Vergleich mit scrcpy](./docs/compared-with-scrcpy/): wie sich Ghosthands von anderen Werkzeugen unterscheidet.
- [FAQ](./docs/faq/): häufige Fragen beantwortet.
- [Script-API](./docs/script-api/): rufe Ghosthands aus Skripten per HTTP auf localhost auf.
- [SDKs](./docs/sdks/): typisierte TypeScript- und Python-Clients für die Script-API.
- [Makros](./docs/macros/): Schritte aufzeichnen, bearbeiten und abspielen, für dich und für Agenten.
- [adb](./docs/adb/): wie Ghosthands adb findet und wie du Platform-Tools aus der App herunterlädst.
- [Ein Handy mit defektem Bildschirm retten](./docs/rescue/): über WLAN koppeln, das Handy im Fastboot erkennen, auf einem Emulator-Zwilling üben und Dateien herunterkopieren.

## Stand

| Läuft heute | Noch nicht |
| ----------- | ---------- |
| Bildschirme, Eingaben und Zwischenablage | Installer (konfiguriert, erste Veröffentlichung steht aus) |
| Agenten über MCP und Rechte | Spiel-Makros und MCP-Tools für spielende Agenten |
| Benannte Tokens und dauerhafte Freigaben (auf Hardware ungetestet) | Kamera-, Mikrofon- und Geräteaudio-Streams für Agenten |
| QA-Werkzeuge und Zwischenablage für Agenten (auf Hardware ungetestet) | |
| Script-API | |
| SDKs (unveröffentlicht) | |
| Makros | |
| Nutzungsmodus | |
| adb mit einem Klick | |
| Stdio-Bridge (auf Hardware ungetestet) | |
| Rettungswerkzeuge und WLAN-Geräte (auf Hardware ungetestet) | |
| Virtuelle Kamera unter Windows (kompiliert, Unit-Tests; mit echten Apps ungetestet) | |
| Spiele-Modus (auf echter Hardware ungetestet) | |
| Rooms und das Multi-Phone-Raster (auf echter Hardware ungetestet) | |
| Kamera-Kern: Live-Vorschau, virtuelle Linux-Kamera und VB-Cable-/PipeWire-Audio (auf echter Hardware ungetestet) | |

Rettungswerkzeuge, WLAN-Geräte, benannte Tokens, QA-Werkzeuge und die Stdio-Bridge sind gebaut und auf Hardware
ungetestet. Die virtuelle Kamera unter Windows ist gebaut (sie kompiliert und hat Unit-Tests) und mit echten Apps
ungetestet. Spiele-Modus, Rooms und das Multi-Phone-Raster sowie der Kamera-Kern (virtuelle Linux-Kamera,
VB-Cable-/PipeWire-Audio) laufen heute, sind aber auf echter Hardware noch ungetestet.
