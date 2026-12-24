---
title: Makros
description: Zeichne eine Schrittfolge auf deinem Handy auf, bearbeite sie und spiele sie aus der App, per MCP oder über die Script-API ab.
sidebar:
  order: 9
  label: Makros
---

Ein Makro ist eine gespeicherte Schrittfolge, die auf einem Gerät abgespielt wird. Zeichne eines in der App auf, um
eine wiederkehrende Aufgabe zu automatisieren, oder speichere eines von einem Agenten, damit er nicht für jeden Tap
einer bekannten Aufgabe einen Screenshot und eine Entscheidung braucht.

:::note
Status: **Gebaut, noch nicht auf echten Geräten getestet.**
:::

Bei Makros läuft nichts heimlich. Ein laufendes Makro geht durch denselben Hub wie eine Agenten-Aktion: Es braucht
die Steuerungs-Berechtigung, wenn ein Agent oder Skript es startet, zeichnet einen Cursor mit dem Namen des Makros,
folgt dem Pause-Button und Strg+Alt+P, wartet auf die Gerätesperre und schreibt eine Zeile ins Aktionsprotokoll.
Getippter Text landet nie im Protokoll, nur seine Länge.

## Schritte

Jeder Schritt zielt darauf, was berührt werden soll, statt auf feste Pixel. So funktioniert er auch auf einer
anderen Bildschirmgröße oder nach einer Benachrichtigung:

| Schritt            | Was er tut                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `tap`              | Tippt auf ein Element aus dem UI-Baum per Ressourcen-ID, Text, Beschreibung oder Klasse.                           |
| `swipe`            | Wischt zwischen zwei Positionen als Anteile des Bildschirms, optional mit einem Elementziel am Start.              |
| `type`             | Schreibt Text. Er darf Platzhalter wie `{{name}}` enthalten, die beim Start aus `params` gefüllt werden.           |
| `key`              | Drückt eine Taste wie `back`, `home`, `enter` oder `backspace`.                                                     |
| `wait`             | Pausiert für eine Anzahl Millisekunden.                                                                             |
| `launch_app`       | Öffnet eine App über ihren Paketnamen.                                                                              |
| `wait_for_element` | Wartet bis zu `timeoutMs` (Standard 5000 ms) darauf, dass ein passendes UI-Element erscheint.                       |
| `assert`           | Prüft bis `timeoutMs`, dass ein Zielelement da ist oder erwarteter Text sichtbar ist.                              |
| `checkpoint`       | Lässt dich bestätigen, dass das Handy einen Satz zeigt oder sagt, für den Rettungsweg bei defektem Bildschirm.      |
| `voice`            | Spricht einen Satz auf dem PC, für den Rettungsweg bei defektem Bildschirm.                                         |

Positionen werden als Anteile des Bildschirms von 0 bis 1 gespeichert und funktionieren deshalb auf jeder Auflösung.
Ziele von Tap- und Wisch-Schritten werden vor dem Schritt gegen einen frischen `ui_tree` geprüft. Findet ein Schritt
sein Ziel nicht, schlägt er fehl, außer er setzt `allowPositionFallback: true`; dann nutzt Ghosthands die
gespeicherte Position. Jeder Schritt kann `retries` (0 bis 10) und `timeoutMs` (bis 300000) im Schritt-Editor, in den
MCP-Tools und in der Script-API setzen.

Keine Shell-Befehle, kein Dateizugriff und kein Lesen der Zwischenablage. Ein Makro kann nichts tun, was sein
Starter nicht auch von Hand dürfte.

## Aufnehmen in der App

1. Öffne links **Macros** und klick auf **Record a macro**.
2. Wähle ein Handy und klick auf **Start recording**.
3. Bediene den Bildschirm des Handys wie gewohnt. Taps, Wische, Tippen und Navigationstasten werden zu
   Schritten. Bei jedem Tap und Wisch merkt sich Ghosthands zusätzlich das Element unter dem Finger als Ziel.
4. Drücke **Stop recording** und bearbeite die Schritte: nach oben oder unten verschieben, löschen, eine Pause
   ändern, Wiederholungen oder ein Zeitlimit setzen oder die gespeicherte Position als Ersatz erlauben.
5. Gib dem Makro einen Namen und drücke **Save macro**.

In der Liste unter der Aufnahme kannst du ein Makro auf dem aktuellen Gerät starten, umbenennen, seine Schritte
bearbeiten, als JSON exportieren oder es löschen. Mit **Import** lädst du eine exportierte Makrodatei von der Platte.
Makros liegen außerdem als JSON-Dateien im Ordner `macros` im Datenordner von Ghosthands, eine Datei pro Makro. Eine
von Hand geänderte oder importierte Datei, die nicht zum Schema passt, wird mit einer Meldung abgelehnt.

## Zeitpläne

Der Bereich **Schedule** auf der Seite Macros startet ein gespeichertes Makro auf einem oder mehreren gewählten Geräten,
entweder täglich zu einer Uhrzeit oder alle N Minuten (1 bis 1440). Schalte einen Zeitplan in der Liste ein oder aus
oder lösche ihn. Zeitpläne laufen nur, solange Ghosthands offen ist, gehen durch dieselbe Hub-Sperre, denselben
Cursor und dasselbe Aktionsprotokoll wie ein manueller Lauf und pausieren, wenn alle Agenten pausiert sind.

## Makros und Agenten

Agenten und Skripte haben drei MCP-Tools und passende Endpunkte in der Script-API:

| MCP-Tool      | Script-API-Endpunkt       | Was er tut                                                           |
| ------------- | ------------------------- | -------------------------------------------------------------------- |
| `list_macros` | `GET /api/v1/macros`      | Listet gespeicherte Makros mit ID, Name, Ersteller und Schritten.    |
| `run_macro`   | `POST /api/v1/run-macro`  | Startet ein Makro per Name oder ID, optional mit `params`.           |
| `save_macro`  | `POST /api/v1/save-macro` | Speichert ein neues Makro, das von diesem Agenten oder Aufrufer stammt. |

Die Script-API hat außerdem `GET /api/v1/export-macro` mit `name` oder `id` und `POST /api/v1/import-macro` mit einem
Makro-JSON-Body.

Ein von einem Agenten gespeichertes Makro trägt seinen Namen und kann sofort gestartet werden. Eine eigene
Freigabe braucht es nicht. Bricht ein Makro vorzeitig ab, meldet `run_macro`, welcher Schritt fehlschlug und wie viele
Schritte liefen; das MCP-Tool liefert dazu einen Screenshot, damit der Agent übernehmen kann.

Ein Makro zu starten zählt als Steuerung des Geräts. Ein Agent ohne Steuerungs-Berechtigung für dieses Gerät wird
abgelehnt, bevor der erste Schritt läuft.

## Grenzen

- Die Aufnahme in der App merkt sich Positionen und gefundene Selektoren, macht aus getipptem Text aber keinen
  `{{parameter}}`-Platzhalter. Agenten können Makros mit Parametern schon in ihren `type`-Schritten speichern.
- Zeitpläne laufen nur, solange Ghosthands auf dem PC offen ist.

Weiter mit: [Architektur](../architecture/).
