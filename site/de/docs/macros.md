---
title: Makros
description: Zeichne eine Schrittfolge auf deinem Smartphone auf, bearbeite sie und spiele sie aus der App, per MCP oder über die Script-API ab.
sidebar:
  order: 9
  label: Makros
---

Ein Makro ist eine gespeicherte Schrittfolge, die auf einem Gerät abgespielt wird. Zeichne eines in der App auf, um
eine wiederkehrende Aufgabe zu automatisieren, oder speichere eines von einem Agenten, damit er nicht für jeden Tap
einer bekannten Aufgabe einen Screenshot und eine Entscheidung braucht.

Bei Makros läuft nichts heimlich. Ein laufendes Makro geht durch denselben Hub wie eine Agenten-Aktion: Es braucht
die Steuerungs-Berechtigung, wenn ein Agent oder Skript es startet, zeichnet einen Cursor mit dem Namen des Makros,
folgt dem Pause-Button und Strg+Alt+P, wartet auf die Gerätesperre und schreibt eine Zeile ins Aktionsprotokoll.
Getippter Text landet nie im Protokoll, nur seine Länge.

## Schritte

Jeder Schritt zielt darauf, was berührt werden soll, statt auf feste Pixel. So funktioniert er auch auf einer
anderen Bildschirmgröße oder nach einer Benachrichtigung:

| Schritt      | Was er tut                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `tap`        | Tippt auf ein Element aus dem UI-Baum per Ressourcen-ID, Text, Beschreibung oder Klasse, mit Position als Ersatz. |
| `swipe`      | Wischt zwischen zwei Positionen als Anteile des Bildschirms, optional mit einem Elementziel am Start.             |
| `type`       | Schreibt Text. Er darf Platzhalter wie `{{name}}` enthalten, die beim Start aus `params` gefüllt werden.          |
| `key`        | Drückt eine Taste wie `back`, `home`, `enter` oder `backspace`.                                                    |
| `wait`       | Pausiert für eine Anzahl Millisekunden.                                                                            |
| `launch_app` | Öffnet eine App über ihren Paketnamen.                                                                             |

Positionen werden als Anteile des Bildschirms von 0 bis 1 gespeichert und funktionieren deshalb auf jeder Auflösung.
Ziele von Tap- und Wisch-Schritten werden vor dem Schritt gegen einen frischen `ui_tree` geprüft. Wird das Element
nicht gefunden, nutzt Ghosthands die gespeicherte Position.

Keine Shell-Befehle, kein Dateizugriff und kein Lesen der Zwischenablage. Ein Makro kann nichts tun, was sein
Starter nicht auch von Hand dürfte.

## Aufnehmen in der App

1. Öffne den Modus **Use** und wähle ein Gerät.
2. Drücke im Panel **Macros** auf **Record**.
3. Bediene den Bildschirm des Smartphones wie gewohnt. Taps, Wische, Tippen und Navigationstasten werden zu
   Schritten. Bei jedem Tap und Wisch merkt sich Ghosthands zusätzlich das Element unter dem Finger als Ziel.
4. Drücke **Stop recording** und bearbeite die Schritte: nach oben oder unten verschieben, löschen oder eine Pause
   hinzufügen und ihre Zeit ändern.
5. Gib dem Makro einen Namen und drücke **Save macro**.

In der Liste unter der Aufnahme kannst du ein Makro auf dem aktuellen Gerät starten, umbenennen, seine Schritte
bearbeiten oder es löschen. Makros liegen außerdem als JSON-Dateien im Ordner `macros` im Datenordner von
Ghosthands, eine Datei pro Makro. Eine von Hand geänderte Datei, die nicht zum Schema passt, wird übersprungen.

## Makros und Agenten

Agenten und Skripte haben drei MCP-Tools und passende Endpunkte in der Script-API:

| MCP-Tool      | Script-API-Endpunkt       | Was er tut                                                           |
| ------------- | ------------------------- | -------------------------------------------------------------------- |
| `list_macros` | `GET /api/v1/macros`      | Listet gespeicherte Makros mit ID, Name, Ersteller und Schritten.    |
| `run_macro`   | `POST /api/v1/run-macro`  | Startet ein Makro per Name oder ID, optional mit `params`.           |
| `save_macro`  | `POST /api/v1/save-macro` | Speichert ein neues Makro, das von diesem Agenten oder Aufrufer stammt. |

Ein von einem Agenten gespeichertes Makro trägt seinen Namen und kann sofort gestartet werden. Eine eigene
Freigabe braucht es nicht. Bricht ein Makro vorzeitig ab, meldet `run_macro`, welcher Schritt fehlschlug und wie viele
Schritte liefen; das MCP-Tool liefert dazu einen Screenshot, damit der Agent übernehmen kann.

Ein Makro zu starten zählt als Steuerung des Geräts. Ein Agent ohne Steuerungs-Berechtigung für dieses Gerät wird
abgelehnt, bevor der erste Schritt läuft.

## Grenzen

- Warte-Schritte sind feste Pausen. Einen `wait_for`-Schritt gibt es noch nicht, bei einem langsamen Bildschirm muss
  die Pause länger sein.
- Die Aufnahme in der App merkt sich Positionen und gefundene Selektoren, macht aus getipptem Text aber keinen
  `{{parameter}}`-Platzhalter. Agenten können Makros mit Parametern schon in ihren `type`-Schritten speichern.
- Export und Import von Makrodateien gibt es in der App noch nicht. Die JSON-Dateien im Ordner `macros` lassen sich
  von Hand kopieren.

Weiter mit: [Architektur](../architecture/).
