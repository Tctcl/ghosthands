---
title: Script-API
description: Rufe Ghosthands aus Skripten und Cron-Jobs per HTTP auf localhost auf, mit demselben Token und denselben Regeln wie Agenten.
sidebar:
  order: 6
  label: Script-API
---

Ghosthands hat eine HTTP-API neben MCP, für Skripte von Agenten oder dir: ein Cron-Job, ein Python-Skript oder ein
CI-Test. Die API läuft in der App nur auf `127.0.0.1`. Über einen Cloud-Dienst läuft nichts.

:::note
Status: **Gebaut, noch nicht auf echten Geräten getestet.**
:::

## Adresse und Token

Die Basis-URL ist `http://127.0.0.1:47110/api/v1`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
anderen Port zu nutzen. Nutze das gemeinsame Token aus den Agenten-Einstellungen (siehe [Agent verbinden](../agents/)) oder ein
dort angelegtes benanntes Token als `Authorization: Bearer <token>`.

Wie bei MCP muss die Anfrage an `127.0.0.1` oder `localhost` gehen und darf keinen `Origin`-Header haben. Webseiten
können die API nicht aufrufen. Gib das Token nicht weiter: Wer es hat, kann als Agent handeln.

## Namen der Aufrufer

Sende `X-Ghosthands-Agent` mit einem Namen wie `nightly-check`. Ghosthands schreibt ihn klein und ersetzt alles andere
durch einzelne Bindestriche, höchstens 32 Zeichen, wie Agenten-Namen. Fehlt der Header oder ist er leer, lautet der
Name `script`.

Ein benanntes Token ersetzt den Header: Sein fester Name und seine Farbe bestimmen den Aufrufer, das Skript erscheint
als **verified**, und das Token lässt sich nicht umbenennen. Jeder Name ist eine eigene Agenten-Identität. Er bekommt
eine eigene Farbe, einen Cursor, Rechte-Abfragen, Aktivitätseinträge und Zeilen im Aktionsprotokoll und erscheint in
der Agentenliste, solange Ghosthands läuft. Seine Rechte gelten pro Name und Gerät, bis die App beendet wird, oder über
Neustarts hinweg, wenn du in einer Abfrage **Always allow for this device** wählst; gespeicherte Rechte kannst du in
den Agenten-Einstellungen widerrufen. So kannst du ein Skript ohne Fenster mit benanntem Token vorab erlauben. Sein letzter
`ui-tree` wird bei späteren Anfragen an `tap-element` genutzt. Der Pause-Button und Strg+Alt+P stoppen auch Aufrufe
von Skripten, auch mit gespeicherten Rechten.

## Lesen

| Endpunkt                                   | Was er zurückgibt                                                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `GET /devices`                             | `{ "devices": [...] }` mit Seriennummer, Status, Modell und Verbindung.                      |
| `GET /health?serial=`                      | `{ "devices": [...] }` mit Verbindung, Bildschirm-Aufwachzustand, Akku und letztem Fehler pro Gerät. |
| `GET /camera-status`                       | Zustand der Kamera- oder Nur-Ton-Sitzung sowie Verfügbarkeit von virtueller Kamera und Mikrofon. |
| `GET /screenshot?serial=`                  | Ein JPEG mit den Headern `X-Screen-Width` und `X-Screen-Height` in Pixeln.                   |
| `GET /ui-tree?serial=`                     | `{ "device", "width", "height", "elements": [...] }` mit den Elementen auf dem Bildschirm.   |
| `GET /find-element?serial=&text=`          | `{ "device", "width", "height", "found", "elements": [...] }` gefunden per `text`, `resource_id`, `content_description` oder `class`, mit Grenzen. |
| `GET /screen-state?serial=`                | Vordergrund-App und Activity, Tastatur, Aufwachzustand, Sperrbildschirm, Ausrichtung und ob Screenshots blockiert sind. |
| `GET /packages?serial=`                    | `{ "device", "packages": [...] }`. Mit `third_party_only=false` sind auch System-Apps dabei. |
| `GET /logcat?serial=&lines=&tag=&package=` | `{ "device", "lines": [...] }` mit einmalig den letzten N Logcat-Zeilen. Streamt nie endlos. |
| `GET /clipboard?serial=`                   | `{ "device", "text": "..." }` mit der Zwischenablage des Handys. Braucht die clipboard-Berechtigung. |

`serial` ist optional, wenn genau ein bereites Gerät verbunden ist. Der Screenshot öffnet den Bildschirm des Geräts in
Ghosthands, falls er noch nicht offen ist. Blockiert die aktive App Screenshots, hat die Antwort den Header
`X-Ghosthands-Warning`.

Jedes Element aus `ui-tree` hat `index`, `text`, `desc`, `id`, `class`, `center` (`{ "x", "y" }` in
Screenshot-Pixeln) und `flags`. Der Index passt zu `tap-element` und zur `ui_tree`-Liste von MCP. Jedes Element aus
`find-element` hat zusätzlich `bounds` (`left`, `top`, `right`, `bottom` in Screenshot-Pixeln).

## Handeln

Sende JSON per `POST`. Die Felder im Body entsprechen den Argumenten der MCP-Tools.

| Endpunkt                 | Felder im Body                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `POST /tap`              | `x`, `y`, optional `serial`, `then_ui_tree`.                                         |
| `POST /tap-element`      | `index` aus dem letzten `ui-tree` oder Auswahlfelder `text`, `resource_id`, `content_description`, `class`; optional `serial`, `then_ui_tree`. |
| `POST /wait-for-element` | Auswahlfelder, optional `serial`, `timeout_ms` (Standard 5000, max. 30000).          |
| `POST /long-press`       | `x`, `y`, optional `serial`, `duration_ms` (Standard 600).                           |
| `POST /swipe`            | `x1`, `y1`, `x2`, `y2`, optional `serial`, `duration_ms` (Standard 300), `then_ui_tree`. |
| `POST /scroll`           | `direction`, `amount`, optional `serial`, `x` und `y` zusammen, `then_ui_tree`.      |
| `POST /type-text`        | `text`, optional `serial`, `then_ui_tree`.                                           |
| `POST /clear-text`       | Optional `serial`.                                                                   |
| `POST /key`              | `key`, optional `serial`, `then_ui_tree`.                                            |
| `POST /launch-app`       | `package`, optional `serial`, `then_ui_tree`.                                        |
| `POST /open-uri`         | `uri`, optional `serial`.                                                            |
| `POST /open-settings`    | `page`, optional `serial`.                                                           |
| `POST /install-apk`      | `path`, optional `serial`. Pfad muss absolut auf dem PC sein, auf `.apk` enden und existieren. Braucht control und wird protokolliert. |
| `POST /clear-app-data`   | `package`, optional `serial`. Läuft mit `pm clear`. Braucht control und wird protokolliert. |
| `POST /clipboard`        | `text`, optional `serial`. Setzt die Zwischenablage des Handys ohne Einfügen. Braucht die clipboard-Berechtigung. |
| `POST /start-camera`     | Optional `serial`, `camera` (`front` oder `back`), `audio_only`, `audio_source` (`mic`, `output` oder `none`), `width`, `height`, `fps`, `sample_rate`, `channels` und `buffer_ms`. Braucht Kamera- oder Audio-Berechtigung. |
| `POST /stop-camera`      | Optional `serial`. Stoppt die laufende Kamera- oder Nur-Ton-Sitzung.               |
| `GET /camera-picture` | Optional `serial` und `camera`. Ein JPEG-Bild von einer laufenden Kamera. |
| `POST /listen` | Optional `serial`, `source` (`mic` oder `output`) und `seconds` (1 bis 30). Liefert eine WAV-Datei. Braucht Audio-Berechtigung. |
| `GET /game-profiles` | Die Spielsteuerungen auf diesem PC. |
| `POST /play-game` | `moves` mit `control` und optional `direction`, `hold_ms` und `start_ms`. Braucht das Recht zu steuern. |
| `POST /start-screen` / `POST /stop-screen` | `serial` und optional `display`. Öffnet oder schließt einen Bildschirm in Ghosthands. |
| `POST /screen-quality`   | `serial`, optional `display` und `quality` (`full` oder `grid`).                      |
| `POST /broadcast-input`  | `targets` (jeweils `serial` und optional `display`) und ein `input` aus Tap, Wisch, Scroll, Taste oder Text. |
| `POST /nickname`         | `nickname`. Ändert den Anzeigenamen des Aufrufers.                                    |
| `POST /update-macro` / `POST /delete-macro` | `id` und optional `name`, `about`, `devices` und `steps`; oder `id` zum Löschen eines Makros. Felder stehen unter [Makros](../macros/). |

## Rettungsaktionen

Rettungs-Endpunkte nutzen dasselbe Token, dieselbe Aufrufer-Identität, dasselbe Aktionsprotokoll und dieselben Rechte. Sie stehen in MCP, Script-API und beiden SDKs:

| Endpunkt | Was er tut |
| -------- | ---------- |
| `POST /rescue/fastboot-identify` | Liest ein Handy im Fastboot (`fastboot devices` und `fastboot getvar all`). Optional `serial`. |
| `POST /rescue/fastboot-reboot` | Startet ein Handy aus dem Fastboot neu. Braucht einen Klick vom Nutzer. |
| `GET /rescue/emulator-info?product=` | Listet Android-SDK, Emulator und Images für den Emulator-Zwilling. |
| `POST /rescue/emulator-create` | Erstellt und startet den Emulator-Zwilling. Optionaler `product`-Codename. |
| `POST /rescue/wifi-pair` | Koppelt ein neues Handy per WLAN und verbindet sich. `host`, `pairingPort`, `code` und `connectPort`. Braucht jedes Mal einen Klick vom Nutzer. |
| `POST /rescue/wifi-connect` | Verbindet sich mit einem bereits gekoppelten Handy mit `host` und `port`. |
| `GET /rescue/folders?serial=` | Listet Ordner unter `/sdcard`. Ändert nie etwas auf dem Handy. |
| `POST /rescue/choose-folder` | Öffnet die Ordnerauswahl für den Nutzer. Agenten können keinen PC-Pfad übergeben. Braucht einen Klick vom Nutzer. |
| `POST /rescue/pull-folder` | Kopiert einen `/sdcard`-Ordner in den PC-Ordner, den der Nutzer in der App gewählt hat. `serial` und `folder`; ein Feld `path` wird abgelehnt. Braucht für jeden Lauf einen Klick vom Nutzer. |
| `GET /rescue/speech-info` / `POST /rescue/speak` | Prüft optionale Sprachausgabe des PCs und spricht `text` für einen Sprachschritt. |
| `POST /rescue/rehearsal/record` | Speichert ein Probe-Makro aus `name` und `steps`. |
| `POST /rescue/rehearsal/run` | Führt eine gespeicherte Probe auf dem Zwilling oder einem Gerät mit `name` (oder ID), optional `serial`, `display` und `params` aus und protokolliert das Ergebnis. |
| `GET /rescue/rehearsal/export?name=` | Liefert `markdown`- und `html`-Anleitungen für eine gespeicherte Probe. |
| `GET /rescue/progress` | Meldet Fortschritt von Kopieren, Probe und Emulator. |

## Steuerungsmodi und Halte

Jedes Gerät hat einen Steuerungsmodus: `shared` (Standard), `user` (nur Nutzer) und `agents`. Das Fenster setzt ihn per IPC `control:set` (`{ serial, mode }`) und liest ihn per `control:state` (`{ serial, mode, holding }`). Wenn der Nutzer ein Gerät bedient, ist `holding` zwei Sekunden nach der letzten Eingabe wahr; Eingabeaktionen von Agenten auf diesem Gerät liefern 409 mit einer Meldung, die `held by user` enthält, während Lesen weiterläuft. Eine Antwort `needs_user` bedeutet, dass eine Einmal-Aktion einen Klick in Ghosthands braucht; beantworte die Abfrage oder bitte den Nutzer darum und versuche es dann erneut. Einmal-Aktionen bekommen nie always-allow.

Makro-Endpunkte (`GET /api/v1/macros`, `POST /api/v1/run-macro`, `POST /api/v1/save-macro`, `POST /api/v1/update-macro`,
`POST /api/v1/delete-macro`, `GET /api/v1/export-macro` und `POST /api/v1/import-macro`) stehen unter
[Makros](../macros/). Raum-Endpunkte stehen unter [Räume und viele Handys](../rooms-and-many-phones/).

Koordinaten sind Pixel des neuesten Screenshots, mit `(0, 0)` oben links. Punkte außerhalb des Screenshots werden
abgelehnt. Jede Aktion gibt `{ "device": ... }` zurück. Mit `then_ui_tree: true` enthält die Antwort zusätzlich
`ui_tree` mit einer frischen Liste im MCP-Format, sobald die Seite zur Ruhe gekommen ist (höchstens nach 5 Sekunden). `wait-for-element` gibt `found` und passende Elemente
mit Grenzen zurück.

Skripte haben kein Roh-Shell-Tool. `install-apk`, `clear-app-data` und `logcat` sind feste Tools mit geprüften
Argumenten und Berechtigungen. Die Zwischenablage-Endpunkte berühren nur die Zwischenablage des Handys hinter der
eigenen clipboard-Berechtigung und lesen oder ändern nie die PC-Zwischenablage.

## Fehler

Fehler sind JSON-Objekte mit einer Nachricht in `error`:

| Status | Bedeutung                                                                     |
| ------ | ----------------------------------------------------------------------------- |
| 400    | Ungültige Query oder ungültiger JSON-Body.                                   |
| 401    | Token fehlt oder ist ungültig.                                                |
| 403    | Falscher Host-Header oder eine Anfrage von einer Webseiten-Origin.            |
| 404    | Unbekannter Endpunkt.                                                         |
| 405    | Falsche Methode für einen bekannten Endpunkt.                                 |
| 409    | Ghosthands ist pausiert, der Nutzer hat Rechte verweigert, die Abfrage ist noch offen, eine Einmal-Aktion braucht einen Klick (`needs_user`), oder der Nutzer bedient das Gerät (`held by user`). |
| 500    | Ein anderer Fehler, etwa kein bereites Gerät oder ein Punkt außerhalb des Screenshots. |

## SDKs

Fertige TypeScript- und Python-Clients decken jeden Endpunkt ab: [SDKs](../sdks/).

## OpenAPI

Die OpenAPI-3.1-Datei wird aus der gemeinsamen Aktions-Registry erzeugt und beschreibt jeden Endpunkt, das Bearer-Token und den Header für den Namen:
[openapi.yaml](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml). Führe nach Änderungen an der Registry `pnpm openapi` aus; der Paritätstest schlägt fehl, wenn die Datei veraltet ist.

Weiter mit: [Architektur](../architecture/).
