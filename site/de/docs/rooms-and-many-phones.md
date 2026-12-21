---
title: Räume und viele Smartphones
description: Öffne virtuelle Displays für Agenten, beobachte Smartphones und Räume im Raster und starte ein Makro auf mehreren Bildschirmen gleichzeitig.
sidebar:
  order: 11
  label: Räume und viele Smartphones
---

Ghosthands kann mehrere scrcpy-Sitzungen auf einem Smartphone und auf vielen Smartphones gleichzeitig laufen lassen.
Ein Raum ist ein virtuelles Display, in das eine App gestartet wird, damit ein Agent dort arbeiten kann, ohne den
Hauptbildschirm des Smartphones zu belegen. Die Raster-Ansicht zeigt jeden offenen Smartphone-Bildschirm und jeden
Raum als kleinere Kachel, und Massenaktionen starten ein Makro auf ausgewählten Kacheln parallel.

:::note
Status: **Built, not yet tested on hardware.**
:::

## Räume

Ein Raum ist ein virtuelles scrcpy-Display, das mit `new_display=WIDTHxHEIGHT/DPI` erstellt wird. Ghosthands startet
die App darin über die scrcpy-Kontrollnachricht `start_app`. Der Raum erscheint im Fenster als eigene Live-Kachel mit
Agenten-Cursor und Status auf dieser Kachel.

| MCP-Tool         | Endpunkt der Skript-API  | Was es tut                                                      |
| ---------------- | ------------------------ | --------------------------------------------------------------- |
| `open_room`      | `POST /api/v1/open-room` | Öffnet ein virtuelles Display und startet eine App darin.        |
| `list_rooms`     | `GET /api/v1/rooms`      | Listet offene Räume mit App, Gerät und wirksamem Display.        |
| `close_room`     | `POST /api/v1/close-room`| Schließt einen Raum und beendet seine Sitzung.                   |

`open_room` erwartet die Geräteseriennummer und einen App-Paketnamen (die Skript-API akzeptiert `package` oder `app`,
das MCP-Tool ebenfalls). Es gibt einen Raum mit einer `id` zurück. Übergib diese ID als `display` (oder `room`) an
alle anderen Aktions- und Lesewerkzeuge, darunter `screenshot`, `ui_tree`, `screen_state`, `tap`, `swipe`,
`type_text`, `key`, `launch_app` und `run_macro`. Lass `display` weg, um den Hauptbildschirm des Smartphones zu nutzen.
Die Skript-API akzeptiert `display` oder `room` als Query-Parameter bei Lese-Endpunkten und als Feld im Body bei
Aktionen.

Räume brauchen die Steuerungsberechtigung für das Gerät. Öffnen und Schließen eines Raums schreiben je einen Eintrag
ins Aktionsprotokoll.

### Rückfall auf den Hauptbildschirm

Virtuelle Displays brauchen Android 10 (API 29) oder neuer, damit scrcpy Eingaben hinein sendet. Manche Geräte oder
Apps lehnen virtuelle Displays auch ab, etwa sichere Fenster, manche Spiele und DRM-Videos. Wenn ein virtuelles Display
nicht startet, fällt Ghosthands auf den Hauptbildschirm zurück:

- Die App startet stattdessen auf dem Hauptbildschirm des Smartphones, und dessen Kachel öffnet sich, falls sie noch
  nicht offen war.
- Der Raum bleibt gelistet, mit `fallback: true`, `display: "main"` und einer klaren `message`, die erklärt, was
  passiert ist.
- `open_room` gibt diese Nachricht an den Agenten zurück, und das Fenster zeigt sie in der Räume-Liste und in der
  Raster-Ansicht.

Nutze die Raum-ID wie gewohnt als `display`; Ghosthands ordnet einen Rückfall-Raum dem Hauptbildschirm zu.

## Sperren

Aktionen werden pro Gerät und pro Display nacheinander ausgeführt. Aktionen auf dem Hauptbildschirm eines Smartphones,
in einem seiner Räume oder auf einem anderen Smartphone laufen parallel. Zwei Aktionen im selben Raum oder auf dem
Hauptbildschirm warten weiterhin aufeinander, damit sich Berührungen nicht überschneiden. Ein Rückfall-Raum nutzt die
Sperre des Hauptbildschirms.

## Die Raster-Ansicht

Wähle oben in der Leiste **Grid**, um jeden offenen Bildschirm (Smartphones und Räume) als verkleinerte Kachel zu
sehen:

- Jede Kachel fordert von scrcpy ein kleineres `max_size` und `max_fps` an, solange sie eine Rasterkachel ist.
- Klick auf eine Kachel, um sie in voller Größe zu fokussieren. Die fokussierte Kachel fordert wieder den vollen
  Stream an; **Back to grid** kehrt zum verkleinerten Raster zurück.
- Jede Kachel zeigt ihren Status: **Running**, **Connecting**, **Reconnecting**, **Offline**, **Paused** oder einen
  Fehler. Agenten-Cursor und Präsenz-Badges werden weiterhin auf den Kacheln gezeichnet.
- Der Kopf zeigt, wie viele Smartphones offline sind. Offene Bildschirme, deren Smartphone verschwunden ist, zählen
  ebenfalls als offline.
- Eine Kachel warnt, wenn der Akku bei 20% oder darunter liegt oder die Akkutemperatur bei 40 °C oder darüber. **Check
  connection** öffnet die Verbindungsdiagnose, den Gerätezustand pro Gerät und gemerkte WLAN-Geräte.
- Wenn ein Smartphone wegfällt, verbinden sich seine Sitzungen mit dem bestehenden Wächter von selbst neu (nach 1, 3
  und 10 Sekunden). Bleibt es weg, meldet die Kachel offline, bis es zurückkommt.

## Massenaktionen

Wähle in der Raster-Ansicht mehrere Kacheln über ihre Kontrollkästchen (oder **Select all**), wähle ein gespeichertes
Makro und drück **Run on selected**. Jeder ausgewählte Bildschirm startet das Makro parallel, und jeder Lauf geht als
eigener Aufruf durch den Hub:

- Die eigenen Rechte-Prüfungen gelten, wenn ein Agent oder Skript den Lauf startet; der Lauf über das Fenster zählt
  als du selbst.
- Jeder Bildschirm nimmt seine eigene Gerät+Display-Sperre, zeichnet seinen eigenen Cursor mit dem Makronamen und
  schreibt seine eigene Zeile ins Aktionsprotokoll.
- Pause (Strg+Alt+P) stoppt die Makroschritte auf allen Bildschirmen.
- Die Ergebnisse bleiben pro Bildschirm. Ein Fehler auf einer Kachel stoppt die anderen nicht, und die Leiste meldet,
  wie viele Bildschirme gelaufen sind und welcher Schritt wo fehlgeschlagen ist.

## Broadcast-Eingabe

Drück **Send input to selected** mit ausgewählten Kacheln, um deine Taps, Wische, Scrolls, Tasten und deinen Text an
alle ausgewählten Bildschirme gleichzeitig zu schicken. Ein Banner zeigt, wie viele Bildschirme die Eingabe erhalten.
Taps und Wische werden auf jedem Bildschirm nach relativer Position abgebildet, und jeder Bildschirm läuft durch seine
eigene Gerät+Display-Sperre, seinen eigenen Cursor und seine eigene Aktionsprotokoll-Zeile. Drück die Schaltfläche
erneut, um die Broadcast-Eingabe zu beenden.

Broadcast-Eingabe, Makro-Läufe auf mehreren Geräten und die Zustandswarnungen im Raster sind gebaut, aber auf Hardware
noch ungetestet.

Makros selbst sind unter [Makros](../macros/) beschrieben. Die HTTP-API steht unter [Skript-API](../script-api/),
einschließlich der neuen Raum-Endpunkte.

## Grenzen

- Virtuelle Displays brauchen Android 10 oder neuer. Ältere Geräte fallen auf den Hauptbildschirm zurück.
- Manche Apps laufen nicht auf virtuellen Displays; Ghosthands fällt mit einer Nachricht auf den Hauptbildschirm
  zurück.
- Ein Massenlauf nutzt das gewählte Makro auf jedem gewählten Bildschirm; er ordnet Schritte nicht zwischen
  Bildschirmen um und wartet nicht auf einen Bildschirm, bevor der nächste startet.

Weiter mit: [Architektur](../architecture/).
