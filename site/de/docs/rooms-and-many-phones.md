---
title: Räume und viele Handys
description: Leg mehrere Handys nebeneinander, speichere Layouts als Räume, öffne virtuelle Displays für Agenten und nutze ein Makro auf mehreren Handys.
sidebar:
  order: 11
  label: Räume und viele Handys
---

Ghosthands kann mehrere scrcpy-Sitzungen auf einem Handy und auf vielen Handys gleichzeitig laufen lassen.
Ein Raum ist ein virtuelles Display, in das eine App gestartet wird, damit ein Agent dort arbeiten kann, ohne den
Hauptbildschirm des Handys zu belegen.

Das Raum-Menü in der oberen Leiste ist etwas anderes: Diese Räume sind gespeicherte Layouts deiner Panels.

:::note
Status: **Gebaut, noch nicht auf echten Geräten getestet.** Makros auf einem Handy sind auf einem Pixel 7 Pro getestet,
und Zeitpläne in einem Browser. Räume, mehrere Handys auf einer Arbeitsfläche und ein Makro oder deine Eingabe auf
mehreren Bildschirmen sind gebaut, aber noch nicht auf Hardware getestet.
:::

## Räume für Agenten

Ein Raum ist ein virtuelles scrcpy-Display, das mit `new_display=WIDTHxHEIGHT/DPI` erstellt wird. Ghosthands startet
die App darin über die scrcpy-Kontrollnachricht `start_app`. Der Raum lässt sich als eigenes Panel anzeigen,
mit dem Agenten-Cursor darauf.

| MCP-Tool         | Endpunkt der Script-API  | Was es tut                                                      |
| ---------------- | ------------------------ | --------------------------------------------------------------- |
| `open_room`      | `POST /api/v1/open-room` | Öffnet ein virtuelles Display und startet eine App darin.        |
| `list_rooms`     | `GET /api/v1/rooms`      | Listet offene Räume mit App, Gerät und wirksamem Display.        |
| `close_room`     | `POST /api/v1/close-room`| Schließt einen Raum und beendet seine Sitzung.                   |

`open_room` erwartet die Geräteseriennummer und einen App-Paketnamen (die Script-API akzeptiert `package` oder `app`,
das MCP-Tool ebenfalls). Es gibt einen Raum mit einer `id` zurück. Übergib diese ID als `display` (oder `room`) an
alle anderen Aktions- und Lesewerkzeuge, darunter `screenshot`, `ui_tree`, `screen_state`, `tap`, `swipe`,
`type_text`, `key`, `launch_app` und `run_macro`. Lass `display` weg, um den Hauptbildschirm des Handys zu nutzen.
Die Script-API akzeptiert `display` oder `room` als Query-Parameter bei Lese-Endpunkten und als Feld im Body bei
Aktionen.

Räume brauchen die Steuerungsberechtigung für das Gerät. Öffnen und Schließen eines Raums schreiben je einen Eintrag
ins Aktionsprotokoll.

### Rückfall auf den Hauptbildschirm

Virtuelle Displays brauchen Android 10 (API 29) oder neuer, damit scrcpy Eingaben hinein sendet. Manche Geräte oder
Apps lehnen virtuelle Displays auch ab, etwa sichere Fenster, manche Spiele und DRM-Videos. Wenn ein virtuelles Display
nicht startet, fällt Ghosthands auf den Hauptbildschirm zurück:

- Die App startet stattdessen auf dem Hauptbildschirm des Handys, und dessen Kachel öffnet sich, falls sie noch
  nicht offen war.
- Der Raum bleibt gelistet, mit `fallback: true`, `display: "main"` und einer klaren `message`, die erklärt, was
  passiert ist.
- `open_room` gibt diese Nachricht an den Agenten zurück, und sie bleibt in der Raumliste stehen.

Nutze die Raum-ID wie gewohnt als `display`; Ghosthands ordnet einen Rückfall-Raum dem Hauptbildschirm zu.

## Sperren

Aktionen werden pro Gerät und pro Display nacheinander ausgeführt. Aktionen auf dem Hauptbildschirm eines Handys,
in einem seiner Räume oder auf einem anderen Handy laufen parallel. Zwei Aktionen im selben Raum oder auf dem
Hauptbildschirm warten weiterhin aufeinander, damit sich Berührungen nicht überschneiden. Ein Rückfall-Raum nutzt die
Sperre des Hauptbildschirms.

## Mehrere Handys nebeneinander

Klick links auf ein Handy und wähle einen Bildschirm. Er öffnet sich als Panel auf der Arbeitsfläche. Mach dasselbe mit
dem nächsten Handy, zieh die Panels an ihren Platz und ändere an der Ecke ihre Größe.

Das Raum-Menü in der oberen Leiste speichert Layouts. **New room** legt einen Raum an, und jeder behält seine eigenen
Bildschirme und sein Layout. Das Kreuz löscht einen Raum samt Layout, der letzte bleibt immer erhalten.

Die Seite jedes Handys zeigt die Verbindung, ob der Bildschirm an ist, und den Akku.

## Dasselbe auf mehreren Handys tun

Klick über der Arbeitsfläche auf **Many phones** und hak die Bildschirme an, oder wähle sie nach Verbindung: All, USB,
Wi-Fi oder Emulator. Ein Knopf dort öffnet die Handys, die noch nicht auf der Arbeitsfläche liegen.

- **Dieselbe Eingabe.** Schalte **Send my input to all ticked** ein. Was du auf einem tippst, scrollst oder schreibst, geht
  auch an die anderen. Beim Tippen zählt die relative Position auf jedem Bildschirm.
- **Dasselbe Makro.** Wähle ein Makro und drück **Run on ... screens**. Es führt ein Makro für ein Handy aus. Jedes
  Handy hat seine eigene Sperre, die Läufe warten also nicht aufeinander.

Handys, die warm sind oder wenig Akku haben, stehen unten in der Liste. Pause (Strg+Alt+P) stoppt die Makroschritte auf
allen Bildschirmen.

Soll ein Makro zu festen Zeiten laufen, öffne es in der **Macros**-Seitenleiste, öffne **Schedule** und hak die Handys
an. Skripte und Agenten schicken dieselbe Eingabe mit `broadcast_input`.

Alles auf dieser Seite ist gebaut. Mehrere Handys gleichzeitig, Räume und ein Makro oder deine Eingabe auf mehreren
Bildschirmen sind noch nicht auf echten Geräten getestet.

Makros selbst sind unter [Makros](../macros/) beschrieben. Die HTTP-API steht unter [Script-API](../script-api/),
einschließlich der Raum-Endpunkte.

## Grenzen

- Virtuelle Displays brauchen Android 10 oder neuer. Ältere Geräte fallen auf den Hauptbildschirm zurück.
- Manche Apps laufen nicht auf virtuellen Displays; Ghosthands fällt mit einer Nachricht auf den Hauptbildschirm
  zurück.

Weiter mit: [Architektur](../architecture/).
