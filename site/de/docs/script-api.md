---
title: Script-API
description: Rufe Ghosthands aus Skripten und Cron-Jobs per HTTP auf localhost auf, mit demselben Token und denselben Regeln wie Agenten.
sidebar:
  order: 6
  label: Script-API
---

Ghosthands hat eine HTTP-API neben MCP, für Skripte von Agenten oder dir: ein Cron-Job, ein Python-Skript oder ein
CI-Test. Die API läuft in der App nur auf `127.0.0.1`. Über einen Cloud-Dienst läuft nichts.

## Adresse und Token

Die Basis-URL ist `http://127.0.0.1:47110/api/v1`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
anderen Port zu nutzen. Nutze dasselbe Token wie für MCP aus der Agents-Karte (siehe
[Agent verbinden](../agents/)). Sende es als `Authorization: Bearer <token>`.

Wie bei MCP muss die Anfrage an `127.0.0.1` oder `localhost` gehen und darf keinen `Origin`-Header haben. Webseiten
können die API nicht aufrufen. Gib das Token nicht weiter: Wer es hat, kann als Agent handeln.

## Namen der Aufrufer

Sende `X-Ghosthands-Agent` mit einem Namen wie `nightly-check`. Ghosthands schreibt ihn klein und ersetzt alles andere
durch einzelne Bindestriche, höchstens 32 Zeichen, wie Agenten-Namen. Fehlt der Header oder ist er leer, lautet der
Name `script`.

Jeder Name ist eine eigene Agenten-Identität. Er bekommt eine eigene Farbe, einen Cursor, Rechte-Abfragen,
Aktivitätseinträge und Zeilen im Aktionsprotokoll und erscheint in der Agentenliste, solange Ghosthands läuft. Seine
Rechte gelten pro Name und Gerät, bis die App beendet wird, und sein letzter `ui-tree` wird bei späteren Anfragen an
`tap-element` genutzt. Der Pause-Button und Strg+Alt+P stoppen auch Aufrufe von Skripten.

## Lesen

| Endpunkt                    | Was er zurückgibt                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /devices`              | `{ "devices": [...] }` mit Seriennummer, Status, Modell und Verbindung.                      |
| `GET /screenshot?serial=`   | Ein JPEG mit den Headern `X-Screen-Width` und `X-Screen-Height` in Pixeln.                   |
| `GET /ui-tree?serial=`      | `{ "device", "width", "height", "elements": [...] }` mit den Elementen auf dem Bildschirm.   |
| `GET /screen-state?serial=` | Vordergrund-App und Activity, Tastatur, Aufwachzustand, Sperrbildschirm, Ausrichtung und ob Screenshots blockiert sind. |
| `GET /packages?serial=`     | `{ "device", "packages": [...] }`. Mit `third_party_only=false` sind auch System-Apps dabei. |

`serial` ist optional, wenn genau ein bereites Gerät verbunden ist. Der Screenshot öffnet den Bildschirm des Geräts in
Ghosthands, falls er noch nicht offen ist. Blockiert die aktive App Screenshots, hat die Antwort den Header
`X-Ghosthands-Warning`.

Jedes Element aus `ui-tree` hat `index`, `text`, `desc`, `id`, `class`, `center` (`{ "x", "y" }` in
Screenshot-Pixeln) und `flags`. Der Index passt zu `tap-element` und zur `ui_tree`-Liste von MCP.

## Handeln

Sende JSON per `POST`. Die Felder im Body entsprechen den Argumenten der MCP-Tools.

| Endpunkt              | Felder im Body                                                                       |
| --------------------- | ------------------------------------------------------------------------------------ |
| `POST /tap`           | `x`, `y`, optional `serial`, `then_ui_tree`.                                         |
| `POST /tap-element`   | `index`, optional `serial`, `then_ui_tree`.                                          |
| `POST /long-press`    | `x`, `y`, optional `serial`, `duration_ms` (Standard 600).                           |
| `POST /swipe`         | `x1`, `y1`, `x2`, `y2`, optional `serial`, `duration_ms` (Standard 300), `then_ui_tree`. |
| `POST /scroll`        | `direction`, `amount`, optional `serial`, `x` und `y` zusammen, `then_ui_tree`.      |
| `POST /type-text`     | `text`, optional `serial`, `then_ui_tree`.                                           |
| `POST /clear-text`    | Optional `serial`.                                                                   |
| `POST /key`           | `key`, optional `serial`, `then_ui_tree`.                                            |
| `POST /launch-app`    | `package`, optional `serial`, `then_ui_tree`.                                        |
| `POST /open-uri`      | `uri`, optional `serial`.                                                            |
| `POST /open-settings` | `page`, optional `serial`.                                                           |

Koordinaten sind Pixel des neuesten Screenshots, mit `(0, 0)` oben links. Punkte außerhalb des Screenshots werden
abgelehnt. Jede Aktion gibt `{ "device": ... }` zurück. Mit `then_ui_tree: true` enthält die Antwort zusätzlich
`ui_tree` mit einer frischen Liste im MCP-Format nach 400 ms.

Skripte haben kein Roh-Shell-Tool und keinen Zugriff auf die Zwischenablage.

## Fehler

Fehler sind JSON-Objekte mit einer Nachricht in `error`:

| Status | Bedeutung                                                                     |
| ------ | ----------------------------------------------------------------------------- |
| 400    | Ungültige Query oder ungültiger JSON-Body.                                   |
| 401    | Token fehlt oder ist ungültig.                                                |
| 403    | Falscher Host-Header oder eine Anfrage von einer Webseiten-Origin.            |
| 404    | Unbekannter Endpunkt.                                                         |
| 405    | Falsche Methode für einen bekannten Endpunkt.                                 |
| 409    | Ghosthands ist pausiert, der Nutzer hat Rechte verweigert, oder die Abfrage ist noch offen. |
| 500    | Ein anderer Fehler, etwa kein bereites Gerät oder ein Punkt außerhalb des Screenshots. |

## SDKs

Fertige TypeScript- und Python-Clients decken jeden Endpunkt ab: [SDKs](../sdks/).

## OpenAPI

Die OpenAPI-3.1-Datei beschreibt jeden Endpunkt, das Bearer-Token und den Header für den Namen:
[openapi.yaml](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml).

Weiter mit: [Architektur](../architecture/).
