---
title: Agent verbinden
description: Wie du einen MCP-Client mit Ghosthands verbindest, Rechte erteilst und siehst, was der Agent tut.
sidebar:
  order: 3
  label: Agent verbinden
---

Ghosthands betreibt einen MCP server innerhalb der App, nur auf `127.0.0.1`. Agenten verbinden sich per Streamable
HTTP. Über einen Cloud-Dienst läuft dabei nichts.

:::note
Getestet auf dem Android-Emulator (2026-12-21): MCP-Agentenverbindung, Rechte-Abfrage und Pending-Ablauf. Agenten-Tools,
Cursor, Aktionsprotokoll, benannte Tokens, dauerhafte Freigaben, QA-Tools, Zwischenablage für Agenten und die
Stdio-Bridge sind gebaut, aber auf Hardware noch ungetestet.
:::

## Die Agents-Karte

Öffne in Ghosthands **Agents**. Die Infokarte zeigt, was ein Client braucht:

- **MCP-URL:** `http://127.0.0.1:47110/mcp`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
  anderen Port zu nutzen.
- **Gemeinsames Token:** ein Token für alle Agenten. Mit **Show** und **Copy** liest du es aus, mit **Regenerate**
  ersetzt du es. Das alte Token funktioniert danach sofort nicht mehr; benannte Tokens funktionieren weiter.
  Ghosthands bewahrt das Token im Datenordner der App auf, verschlüsselt mit dem sicheren Speicher des
  Betriebssystems, wenn es ihn gibt. Gib es nicht weiter: Wer das Token hat, kann als Agent handeln.
- **Benannte Tokens:** Lege ein Token mit einem Namen wie `nightly-check` an. Jedes bekommt eine eigene Farbe, ein
  Erstelldatum und ein eigenes Geheimnis und wird wie das gemeinsame Token gespeichert. Pro Token gibt es **Show**,
  **Copy** und **Revoke**. Eine Anfrage mit einem benannten Token nutzt diesen festen Namen und diese Farbe statt
  `X-Ghosthands-Agent` oder `set_nickname` und erscheint in der Agentenliste, in Rechte-Abfragen und in der Aktivität
  als **verified**.

## Configure agents

Klick auf **Configure agents** und wähle deinen Client: Claude Code, Codex, OpenCode, Cursor, VS Code, Gemini CLI
oder Claude Desktop. Ghosthands trägt seinen MCP server in die Konfiguration des Clients ein. Bevor es eine
vorhandene Datei ändert, legt es daneben eine Sicherung als `<file>.ghosthands-backup` an.

Claude Desktop startet nur lokale Befehle, deshalb schreibt Ghosthands einen Eintrag für die stdio-Brücke, die
`npx -y ghosthands-mcp` mit `GHOSTHANDS_TOKEN` und `GHOSTHANDS_MCP_URL` startet. Das Brücken-Paket liegt unter
`packages/mcp-bridge` und ist noch nicht auf npm veröffentlicht. Baue es dort, bis es veröffentlicht ist, und
verweise den Befehl auf `packages/mcp-bridge/dist/index.js`, oder installiere es mit
`npm install -g ./packages/mcp-bridge`. Die Brücke leitet an die laufende App auf `127.0.0.1` weiter; die App muss
also laufen.

## Von Hand einrichten

Andere Clients, die Streamable HTTP mit eigenen Headern unterstützen, kannst du von Hand eintragen. Üblich ist diese
Form:

```json
{
  "mcpServers": {
    "ghosthands": {
      "type": "http",
      "url": "http://127.0.0.1:47110/mcp",
      "headers": {
        "Authorization": "Bearer <your token>"
      }
    }
  }
}
```

Ersetze `<your token>` durch den Wert hinter **Show**. Trag ein echtes Token nicht in eine geteilte Datei, ein Issue
oder einen Chat ein.

Clients, die nur stdio-Server starten, können die Brücke nutzen:

```json
{
  "mcpServers": {
    "ghosthands": {
      "command": "npx",
      "args": ["-y", "ghosthands-mcp"],
      "env": {
        "GHOSTHANDS_TOKEN": "<your token>"
      }
    }
  }
}
```

Setze `GHOSTHANDS_MCP_URL`, wenn Ghosthands einen anderen Port nutzt.

## Namen, Rechte und Präsenz

- **Name.** Jede neue Verbindung mit dem gemeinsamen Token ist ein eigener Agent. Er startet mit dem Namen des
  MCP-Clients und kann mit `set_nickname` einen klareren wählen. Ein benanntes Token setzt Name und Farbe selbst, lässt
  sich nicht umbenennen und erscheint als **verified**. Ghosthands zeigt den Namen in Rechte-Abfragen, in der
  Aktivitätsliste und am Cursor des Agenten und gibt jedem Agenten eine Farbe.
- **Rechte.** Erteilt wird pro Agent und pro Gerät, für **view** (screenshot, screen_state, ui_tree, find_element,
  wait_for_element, list_packages und logcat), **control** (Eingaben, Apps starten, install_apk und clear_app_data) und
  eine eigene **clipboard**-Berechtigung für Lesen und Setzen der Zwischenablage des Smartphones. **files** gilt
  für Dateien und **notifications** für Benachrichtigungen des Smartphones. Kamera-Tools fragen
  getrennt nach vorderer Kamera, hinterer Kamera, Mikrofon oder Geräteaudio. Control schließt
  view ein. Beim ersten Mal fragt dich die App. **Allow** gilt, bis die App beendet wird; **Always allow for this
  device** wird über Neustarts hinweg gespeichert und steht in der Agents-Karte unter **Saved permissions**, wo du es
  widerrufen kannst. So kannst du ein Skript mit benanntem Token ohne Fenster vorab erlauben. Ein wartender Aufruf
  wartet etwa 50 Sekunden auf deine Antwort, gibt dann zurück und bittet den Agenten, es neu zu versuchen. Die Abfrage
  bleibt offen.
- **Cursor und Badges.** Während ein Agent arbeitet, zeichnet sein Cursor in seiner Farbe auf der Gerätekachel: ein
  Ring für einen Tap, eine Spur für einen Wisch. Präsenz-Badges auf der Kachel zeigen, welche Agenten in den letzten
  zwei Minuten aktiv waren.
- **Steuerungsmodi.** Jedes Gerät hat einen Steuerungsmodus: **Shared** (Standard, du und berechtigte Agenten dürfen handeln), **You** (nur du: Agenten werden mit `held by user` abgelehnt, bis du freigibst) und **Agent** (Agenten dürfen handeln). Wenn du auf einem Gerät tippst, schreibst, wischst oder einfügst, warten Agenten auf diesem Gerät zwei Sekunden nach deiner letzten Eingabe; Lesen wie Screenshots und `ui_tree` läuft weiter. Ein abgelehnter Aufruf meldet `held by user` und bittet den Agenten, es erneut zu versuchen. Den Modus änderst du im Fenster oder per IPC `control:set`; `control:state` liefert `{ serial, mode, holding }`.
- **Aktionen, die deinen Klick brauchen.** Ein neues Smartphone per WLAN koppeln, einen ganzen Smartphone-Ordner auf den PC kopieren, aus Fastboot neu starten sowie Tokens oder Rechte ändern brauchen jedes Mal einen Klick von dir. Agenten und Skripte sehen diese Aktionen in MCP, Script-API und SDKs, aber ein Aufruf liefert `needs_user` und öffnet eine Abfrage in Ghosthands. Für diese Aktionen gibt es nie **Always allow**.
- **Pause.** Drück **Strg+Alt+P** oder den Pause-Button, um alle Agenten auf einmal zu pausieren, auch gespeicherte
  Rechte. Aufrufe werden abgelehnt, bis du fortsetzt. Unter **Settings**, **Agents and permissions** kannst du auch
  einen einzelnen Agenten pausieren, auf bestimmte Smartphones beschränken oder trennen. Siehe
  [Sicherheit](../security/).
- **Aktionsprotokoll.** Jede Aktion landet in `logs/actions.jsonl` im Datenordner von Ghosthands, mit Agent, Gerät,
  Zeit, Tool und Argumenten. Getippter Text wird nie protokolliert, nur seine Länge; Änderungen an der
  Zwischenablage protokollieren nur die Änderung, nie den Inhalt.

## Koordinaten

Agenten arbeiten in Screenshot-Pixeln. Ein Screenshot ist das neueste Bild des Smartphone-Bildschirms, skaliert so,
dass die längste Seite höchstens 1280 Pixel misst. `ui_tree` gibt den Mittelpunkt jedes Elements in denselben Pixeln
zurück, und die Eingabe-Tools rechnen diese Punkte auf den Bildschirm zurück. Punkte außerhalb des Screenshots werden
abgelehnt.

## Tools

| Tool            | Was es tut                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------- |
| `list_devices`  | Listet die Android-Geräte, die adb erreicht, mit Status, Modell und Verbindung.             |
| `screenshot`    | Gibt das neueste Bild des Gerätebildschirms als Bild zurück, längste Seite höchstens 1280 px. |
| `screen_state`  | Meldet Vordergrund-App und Activity, Tastatur, Aufwachzustand, Sperrbildschirm, Ausrichtung und ob Screenshots blockiert sind. |
| `camera_status` | Meldet, ob Kamera- oder Audio-only-Modus läuft, wer ihn gestartet hat und welche virtuellen Backends verfügbar sind. |
| `ui_tree`       | Gibt den Bedienbaum des Bildschirms mit Text, IDs, Beschreibungen und Element-Mittelpunkten zurück. |
| `find_element`  | Findet Elemente per Text, Ressourcen-ID, Beschreibung oder Klasse, mit Grenzen in Screenshot-Pixeln. |
| `wait_for_element` | Wartet bis zu einem Timeout darauf, dass ein Element erscheint.                                  |
| `list_packages` | Listet die Paketnamen installierter Apps.                                                   |
| `tap`           | Tippt auf eine Pixelposition.                                                               |
| `tap_element`   | Tippt auf ein Element per Nummer aus dem letzten `ui_tree` des Agenten oder per Text, Ressourcen-ID, Beschreibung oder Klasse. |
| `long_press`    | Drückt und hält auf einer Pixelposition.                                                    |
| `swipe`         | Wischt zwischen zwei Pixelpositionen; ein langsamer Wisch zieht.                            |
| `scroll`        | Scrollt nach oben, unten, links oder rechts um 25% oder 60% des Bildschirms, optional ab einem angegebenen Punkt. |
| `type_text`     | Schreibt Text in das fokussierte Feld.                                                      |
| `clear_text`    | Leert den Text im fokussierten Feld.                                                        |
| `key`           | Sendet eine Taste wie Back, Home, Enter oder Delete.                                        |
| `launch_app`    | Startet eine App über ihren Paketnamen.                                                     |
| `open_uri`      | Öffnet einen Deep Link oder eine Web-URL mit Androids VIEW-Intent.                          |
| `open_settings` | Öffnet eine häufige Einstellungsseite von Android.                                          |
| `install_apk`   | Installiert eine APK von einem vollständigen Pfad auf diesem PC mit adb install. Braucht control und wird protokolliert. |
| `clear_app_data` | Löscht die Daten einer App mit `pm clear`. Braucht control und wird protokolliert.          |
| `logcat`        | Gibt einmalig die letzten N Logcat-Zeilen zurück, optional gefiltert nach Tag oder App-Paket. Braucht view und streamt nie endlos. |
| `get_clipboard` / `set_clipboard` | Liest oder setzt die Zwischenablage des Smartphones, hinter der clipboard-Berechtigung. Die PC-Zwischenablage wird nie gelesen oder geändert. |
| `start_camera`  | Startet die Smartphone-Kamera oder den Audio-only-Modus, mit Kameraausrichtung, Auflösung, Bildrate und Audiooptionen. Fragt nach Kamera- oder Audio-Berechtigung und zeigt ein Live-Badge mit dem Namen des Aufrufers. |
| `stop_camera`   | Stoppt die laufende Kamera- oder Audio-only-Sitzung. Braucht Kamera-Berechtigung und wird protokolliert. |
| `set_nickname`  | Legt den Namen fest, der in Abfragen, Aktivitätsliste und am Cursor erscheint (nur mit gemeinsamem Token). |
| `device_health` | Liest Verbindung, Bildschirm- und Akkuzustand für ein Gerät oder alle Geräte, ohne einen Bildschirm zu öffnen. |
| `start_screen` / `stop_screen` / `set_screen_quality` | Öffnet oder schließt einen Gerätebildschirm im Fenster oder fragt scrcpy nach geringerer Qualität für Grid-Kacheln. |
| `broadcast_input` | Sendet einen Tap, Wisch, Scroll, eine Taste oder Text an mehrere ausgewählte Bildschirme zugleich. |
| `update_macro` / `delete_macro` / `export_macro` / `import_macro` | Bearbeitet, löscht, exportiert und importiert gespeicherte Makros. |
| `list_named_tokens` / `create_named_token` / `revoke_named_token` / `regenerate_token` / `get_token` / `revoke_permission` | Admin-Tools für benannte Tokens, das gemeinsame Token und gespeicherte Rechte. Jeder Aufruf braucht einen Klick von dir. |
| `wifi_pair` / `wifi_connect` | Koppelt ein neues Smartphone per WLAN und verbindet sich mit einem gekoppelten Smartphone. Koppeln braucht jedes Mal einen Klick von dir. |
| `fastboot_identify` / `fastboot_reboot` | Liest ein Smartphone im Fastboot oder startet es aus dem Bootloader neu. Neustarten braucht einen Klick von dir. |
| `emulator_info` / `emulator_create` | Liest das Android-SDK und erstellt und startet den Emulator-Zwilling. |
| `rescue_list_folders` / `rescue_choose_folder` / `rescue_pull_folder` | Listet Ordner unter `/sdcard`, lässt dich einen PC-Ordner wählen und kopiert einen Ordner hinein. Agenten können keinen PC-Pfad wählen, und jeder Kopiervorgang braucht einen Klick von dir. |
| `speech_info` / `speak` | Prüft die Sprachausgabe des PCs und spricht einen Sprachschritt. |
| `rehearsal_record` / `rehearsal_run` / `rehearsal_export` | Speichert Tastenschritte, führt eine Probe auf dem Zwilling oder einem Gerät aus und protokolliert sie, und exportiert druckbare Markdown- und HTML-Schritte. |
| `rescue_progress` | Meldet Fortschritt von Kopieren, Probe und Emulator. |

Die gemeinsame Aktions-Registry in `src/shared/actions/` definiert jede Aktion einmal (ID, Titel, Beschreibung, Eingabeschema, Ausgabeform, Berechtigung, Modi und ob sie einen Klick vom Nutzer braucht). MCP-Tools, Script-API-Routen, `docs/api/openapi.yaml` und die TypeScript- und Python-SDK-Methoden werden daraus erzeugt oder dagegen geprüft; ein Paritätstest schlägt fehl, wenn eine Oberfläche abweicht.

`tap`, `tap_element`, `swipe`, `scroll`, `type_text`, `key` und `launch_app` akzeptieren ein optionales `then_ui_tree: true`: Sie warten 400 ms und hängen dann eine frische `ui_tree`-Liste an das Ergebnis an.

Es gibt kein Roh-Shell-Tool. `install_apk`, `clear_app_data` und `logcat` sind feste Tools mit geprüften Argumenten, control- oder view-Berechtigung und einem Eintrag im Aktionsprotokoll. Der Zugriff auf die Zwischenablage beschränkt sich auf die des Smartphones und hat eine eigene Berechtigung.

## Benachrichtigungen

`list_notifications` liefert die aktuellen Benachrichtigungen, die neuesten zuerst, optional nach `package` gefiltert und mit `limit` (1 bis 50, Standard 20). `wait_for_notification` wartet bis zu `timeout_ms` (1000 bis 50000, Standard 30000) auf eine neue oder geänderte Benachrichtigung, optional gefiltert nach `package` und `contains`. Läuft die Zeit ab, kommt `found: false`. Beide brauchen die eigene **notifications**-Berechtigung, und der Inhalt landet nie im Protokoll.

## Dateien auf dem Smartphone

Mit der eigenen **files**-Berechtigung arbeiten Agenten mit Dateien unter `/sdcard`:

- `list_files` listet bis zu 500 Einträge eines Ordners.
- `read_file` liefert Text bis 200 KB oder ein Bild bis 4 MB.
- `copy_file_to_pc` kopiert eine Datei bis 2 GB in den Ordner `Ghosthands` in deinem Download-Ordner und ersetzt dort nie eine Datei.
- `copy_file_to_phone` kopiert eine Datei aus diesem Ordner oder einen Text auf das Smartphone. Eine vorhandene Datei wird nur mit `overwrite: true` ersetzt.

Die Tools können nichts löschen, verschieben oder umbenennen. Eine gestoppte Kopie lässt nichts zurück, und eine Datei, die ersetzt wird, bleibt erhalten, bis die neue vollständig ist.

Weiter mit: [Architektur](../architecture/).
