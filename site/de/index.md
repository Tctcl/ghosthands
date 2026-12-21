---
title: Ghosthands
description: Sieh zu, wie deine Agenten dein Smartphone bedienen. Eine Desktop-App, über die KI-Agenten Android-Geräte sehen und steuern, und du siehst alles, was sie tun.
hero:
  tagline: Sieh zu, wie deine Agenten dein Smartphone bedienen.
  image:
    file: ../assets/ghosthands-app-icon.svg
  actions:
    - text: Quellcode auf GitHub
      link: https://github.com/Tctcl/ghosthands
      icon: github
---

KI-Agenten können Android-Smartphones längst bedienen: tippen, wischen, Bildschirme lesen. Nur sieht man meistens
nicht, was sie dabei tun. Ghosthands ist eine Desktop-App zwischen deinen Geräten und deinen Agenten. Sie zeigt jedes
Gerät, an dem ein Agent arbeitet, live an, zeichnet für jeden Agenten einen eigenen Cursor in seiner Farbe und zeigt
genau, worauf er gerade Zugriff hat.

:::caution
Das Projekt steht am Anfang. Im Moment kannst du deine Smartphones in Ghosthands sehen und bedienen. Als Nächstes
kommen die Agenten.
:::

## Was es können soll

- **Jede Berührung sehen.** Jeder Agent bekommt einen Cursor und eine Farbe. Taps hinterlassen eine Welle, Swipes
  eine kurze Spur, und mehrere Agenten können gleichzeitig arbeiten.
- **Rooms.** Ein Agent kann auf einem eigenen virtuellen Display arbeiten, während du das Smartphone weiter benutzt.
  Apps, die auf virtuellen Displays nicht laufen, nutzen den Hauptbildschirm, und die App sagt dir das.
- **Bildschirm, Kameras, Mikrofon und Geräte-Audio** für Agenten über MCP. Beim ersten Zugriff wirst du gefragt,
  und solange der Zugriff läuft, bleibt ein Hinweis sichtbar.
- **Makros.** Einen Ablauf einmal aufzeichnen und wieder abspielen, mit Parametern wie `{{query}}`. Agenten können
  ein Makro starten, statt bei einer bekannten Aufgabe für jeden Tap einen Screenshot zu verbrauchen, und der Cursor des
  Makros bleibt dabei sichtbar.
- **Live-Kacheln öffnen sich von selbst**, sobald ein Agent an einem Gerät loslegt.
- **Ein Download.** Den Geräte-Server von scrcpy liefere ich mit, scrcpy musst du also nicht installieren. adb
  brauchst du weiterhin.
- Später: das Smartphone als Kamera oder Mikrofon für OBS, und Handyspiele am PC.

## Warum ich das baue

Es gibt schon einige MCP server, mit denen ein Agent ein Smartphone steuern kann. Was mir gefehlt hat, war das
Zusehen: welcher Agent was tut, auf welchem Gerät, mit welchen Rechten. Ghosthands folgt einer Regel: Der Agent ist
nie unsichtbar.

## Wie es funktioniert

Ghosthands startet den kleinen Server von [scrcpy](https://github.com/Genymobile/scrcpy) auf dem Smartphone und
spricht über adb mit ihm. Ein Prozess verwaltet alle Streams, dekodiert das Video auf der GPU und stellt Agenten
einen MCP server auf `localhost` bereit, mit Token und Rechten pro Agent. Die Details stehen in den
[Architektur-Notizen](https://github.com/Tctcl/ghosthands/blob/main/docs/architecture.md) (auf Englisch).

## Stand

| Phase | Was                                                       | Stand    |
| ----- | --------------------------------------------------------- | -------- |
| 1     | App-Grundgerüst, Geräteliste                              | fertig   |
| 2     | Live-Bildschirme, Smartphone aus der App bedienen         | fertig   |
| 3     | Agenten über MCP, Cursor, Rechte                          | als Nächstes |
| 4     | Makros: aufzeichnen und abspielen, für dich und für Agenten | geplant  |
| 5     | Rooms                                                     | geplant  |
| 6     | Kameras, Mikrofon, Geräte-Audio                           | geplant  |
| 7     | Installer, Ausgabe für OBS                                | geplant  |
