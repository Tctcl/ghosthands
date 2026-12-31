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
Getestet auf dem Android-Emulator (2026-12-21): MCP-Agentenverbindung, Rechte-Abfrage und Ablauf bei offenen Anfragen. Agenten-Tools,
Cursor, Aktionsprotokoll, benannte Tokens, dauerhafte Freigaben, QA-Tools, Zwischenablage für Agenten und die
Stdio-Bridge sind gebaut, aber noch nicht auf echten Geräten getestet.
:::

## Chatten in der Seitenleiste

Klick links auf **Agent** oder drück Strg+Alt+A. Rechts öffnet sich ein Chat, neben dem, was du gerade offen hast. Bitte
um etwas, und der Agent arbeitet auf deinen verbundenen Handys. Blendest du die Seitenleiste aus, arbeitet er weiter.

Wer antwortet, wählst du einmal unter **Settings**, **Agents and permissions**, im Bereich **Agent in the sidebar**:
OpenCode, Claude Code, Gemini oder Codex. Der Agent muss auf diesem PC installiert sein und nutzt sein eigenes Konto und
Modell.

Die Seitenleiste ist neu in 0.1.0-alpha.4. Eine vollständige Antwort darin ist noch nicht getestet.

## Einen Agenten von außen verbinden

Läuft der Agent in seinem eigenen Fenster, öffne **Settings**, **Agents and permissions**. Dort findest du:

- **MCP-URL:** `http://127.0.0.1:47110/mcp`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
  anderen Port zu nutzen.
- **Gemeinsames Token:** ein Token für alle Agenten. Mit **Show** und **Copy** liest du es aus, mit **Regenerate**
  ersetzt du es. Das alte Token funktioniert danach sofort nicht mehr; benannte Tokens funktionieren weiter.
  Ghosthands bewahrt das Token im Datenordner der App auf, verschlüsselt mit dem sicheren Speicher des
  Betriebssystems, wenn es ihn gibt. Gib es nicht weiter: Wer das Token hat, kann als Agent handeln.
- **Benannte Tokens:** Füge einen Agenten von außen mit einem Namen wie `nightly-check` hinzu und klick auf **Create
  token**. Das Token wird nur einmal angezeigt, kopier es also gleich. Eine Anfrage mit einem benannten Token nutzt
  diesen festen Namen und seine Farbe statt `X-Ghosthands-Agent` oder `set_nickname` und erscheint in Rechte-Abfragen
  und in der Aktivität als **verified**.

## Einen Client einrichten

Such auf derselben Seite unter **Supported clients** deinen Client: Claude Code, Codex, OpenCode, Cursor, VS Code,
Gemini CLI oder Claude Desktop. Ghosthands zeigt, was es in dessen Konfiguration ändern würde. **Write changes**
speichert es. Bevor es eine vorhandene Datei ändert, legt es daneben eine Sicherung als `<file>.ghosthands-backup` an.

Claude Desktop startet nur lokale Programme, deshalb startet sein Eintrag unser kleines npm-Paket `ghosthands-mcp`,
das alles an die App weitergibt. Dafür brauchst du [Node.js](https://nodejs.org), und Ghosthands muss geöffnet sein.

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

Clients, die nur lokale Programme starten, können dasselbe Paket nutzen:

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
  eine eigene **clipboard**-Berechtigung für Lesen und Setzen der Zwischenablage des Handys. **files** gilt
  für Dateien und **notifications** für Benachrichtigungen des Handys. Kamera-Tools fragen
  getrennt nach vorderer Kamera, hinterer Kamera, Mikrofon oder Geräteaudio. Control schließt
  view ein. Beim ersten Mal fragt dich die App. **Allow** gilt, bis die App beendet wird; **Always allow for this
  device** wird über Neustarts hinweg gespeichert und steht unter **Settings**, **Agents and permissions**, wo
  du es zurücknehmen kannst. So kannst du ein Skript mit benanntem Token ohne Fenster vorab erlauben. Ein wartender Aufruf
  wartet etwa 50 Sekunden auf deine Antwort, gibt dann zurück und bittet den Agenten, es neu zu versuchen. Die Abfrage
  bleibt offen.
- **Cursor.** Während ein Agent arbeitet, erscheint sein Cursor in seiner Farbe auf dem Panel des Handys: ein Ring beim
  Tippen, eine Spur beim Wischen. Die Aktivitätsliste zeigt, was jeder Agent getan hat.
- **Steuerungsmodi.** Jedes Gerät hat einen Steuerungsmodus: **Shared** (Standard, du und berechtigte Agenten dürfen handeln), **You** (nur du: Agenten werden mit `held by user` abgelehnt, bis du freigibst) und **Agent** (Agenten dürfen handeln). Wenn du auf einem Gerät tippst, schreibst, wischst oder einfügst, warten Agenten auf diesem Gerät zwei Sekunden nach deiner letzten Eingabe; Lesen wie Screenshots und `ui_tree` läuft weiter. Ein abgelehnter Aufruf meldet `held by user` und bittet den Agenten, es erneut zu versuchen. Den Modus änderst du im Fenster oder per IPC `control:set`; `control:state` liefert `{ serial, mode, holding }`.
- **Handys nur ansehen.** Öffne oben das Steuerungsmenü und schalte **Read-only for agents** ein. Agenten und Skripte
  sehen dann den Bildschirm dieses Handys, können es aber nicht bedienen, Kamera und Mikrofon nicht nutzen und
  Zwischenablage und Dateien nicht ändern. Das bleibt so, bis du es ausschaltest.
- **Aktionen, die deinen Klick brauchen.** Ein neues Handy per WLAN koppeln, einen ganzen Handy-Ordner auf den PC kopieren, aus Fastboot neu starten sowie Tokens oder Rechte ändern brauchen jedes Mal einen Klick von dir. Agenten und Skripte sehen diese Aktionen in MCP, Script-API und SDKs, aber ein Aufruf liefert `needs_user` und öffnet eine Abfrage in Ghosthands. Für diese Aktionen gibt es nie **Always allow**.
- **Pause.** Drück **Strg+Alt+P** oder den Pause-Button, um alle Agenten auf einmal zu pausieren, auch gespeicherte
  Rechte. Aufrufe werden abgelehnt, bis du fortsetzt. Unter **Settings**, **Agents and permissions** kannst du auch
  einen einzelnen Agenten pausieren, auf bestimmte Handys beschränken oder trennen. Siehe
  [Sicherheit](../security/).
- **Aktionsprotokoll.** Jede Aktion landet in `logs/actions.jsonl` im Datenordner von Ghosthands, mit Agent, Gerät,
  Zeit, Tool und Argumenten. Getippter Text wird nie protokolliert, nur seine Länge; Änderungen an der
  Zwischenablage protokollieren nur die Änderung, nie den Inhalt.

## Koordinaten

Agenten arbeiten in Screenshot-Pixeln. Ein Screenshot ist das neueste Bild des Handy-Bildschirms, skaliert so,
dass die längste Seite höchstens 1280 Pixel misst. `ui_tree` gibt den Mittelpunkt jedes Elements in denselben Pixeln
zurück, und die Eingabe-Tools rechnen diese Punkte auf den Bildschirm zurück. Punkte außerhalb des Screenshots werden
abgelehnt.

## Tools

Beim Verbinden sieht ein Agent etwa 20 Tools, die für die meisten Aufgaben reichen. `more_tools` nennt alle anderen und
erklärt die, nach denen er fragt, und `use_tool` führt sie aus. So bleibt die Liste bei etwa 2.000 Tokens (geschätzt).
Jedes Tool lässt sich auch direkt beim Namen aufrufen. Für einen Client, der selbst nach Tools sucht, häng `?tools=all` an
die Adresse, dann stehen alle in der Liste.

`ui_tree` antwortet in kurzen Zeilen: Nummer, Text oder (Beschreibung) und Mittelpunkt, etwa `3 "Anmelden" 270,600`.

| Tool            | Was es tut                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------- |
| `more_tools` / `use_tool` | Listet und erklärt die Tools, die nicht in der kurzen Liste stehen, und führt sie aus. |
| `read_state` / `do_actions` / `wait_state` | Liest die Werte einer App, führt benannte Aktionen aus und wartet auf einen Wert, wo es einen Adapter oder Helfer gibt. Siehe [Wie Agenten deine Apps lernen](../apps/). |
| `go_to` | Geht zu einer Seite einer App, die Ghosthands schon kennt. |
| `read_text` | Liest Text im Bild, für Spiele und Videos. |
| `read_knowledge` / `save_knowledge` | Liest und speichert, was Agenten über eine App gelernt haben. |
| `save_adapter` / `teach_adapter` / `list_adapters` / `save_helper` | Schreibt und lehrt Adapter und Helfer. Ein Helfer wartet auf dein OK. |
| `list_devices`  | Listet die Android-Geräte, die adb erreicht, mit Status, Modell und Verbindung.             |
| `screenshot`    | Gibt das neueste Bild des Gerätebildschirms als Bild zurück, längste Seite höchstens 1280 px. |
| `screen_state`  | Meldet Vordergrund-App und Activity, Tastatur, Aufwachzustand, Sperrbildschirm, Ausrichtung und ob Screenshots blockiert sind. |
| `camera_status` | Meldet, ob Kamera- oder Nur-Ton-Modus läuft, wer ihn gestartet hat und welche virtuellen Backends verfügbar sind. |
| `ui_tree`       | Gibt den Bedienbaum des Bildschirms mit Text, IDs, Beschreibungen und Element-Mittelpunkten zurück. |
| `find_element`  | Findet Elemente per Text, Ressourcen-ID, Beschreibung oder Klasse, mit Grenzen in Screenshot-Pixeln. |
| `wait_for_element` | Wartet bis zu einem Timeout darauf, dass ein Element erscheint.                                  |
| `list_packages` | Listet die Paketnamen installierter Apps.                                                   |
| `tap`           | Tippt auf eine Pixelposition.                                                               |
| `tap_element`   | Tippt auf ein Element per Nummer aus dem letzten `ui_tree` des Agenten oder per Text, Ressourcen-ID, Beschreibung oder Klasse. |
| `phone_act`     | Macht bis zu 20 Schritte auf einem Handy in einem Aufruf: click, fill, type, press, scroll, open und wait_for. Gib jeden sichtbaren Schritt in einem Aufruf an; `tap_element` ist für einen einzelnen Tipp. Stoppt beim ersten Fehler und liefert den aktuellen Bildschirm. |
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
| `get_clipboard` / `set_clipboard` | Liest oder setzt die Zwischenablage des Handys, hinter der clipboard-Berechtigung. Die PC-Zwischenablage wird nie gelesen oder geändert. |
| `start_camera`  | Startet die Handy-Kamera oder den Nur-Ton-Modus, mit Kameraausrichtung, Auflösung, Bildrate und Audiooptionen. Fragt nach Kamera- oder Audio-Berechtigung. |
| `stop_camera`   | Stoppt die laufende Kamera- oder Nur-Ton-Sitzung. Braucht Kamera-Berechtigung und wird protokolliert. |
| `camera_picture` | Liefert ein Bild von einer laufenden Handy-Kamera. Braucht die Berechtigung für diese Kamera. |
| `listen` | Nimmt 1 bis 30 Sekunden vom Mikrofon oder vom Ton des Handys auf und liefert eine WAV-Datei. Braucht Audio-Berechtigung, und du siehst es, solange es läuft. |
| `list_game_profiles` / `play_game` | Listet deine Spielsteuerung auf und nutzt sie mit Namen, auch mehrere Elemente zugleich. Zum Spielen braucht es das Recht zu steuern. |
| `set_nickname`  | Legt den Namen fest, der in Abfragen, Aktivitätsliste und am Cursor erscheint (nur mit gemeinsamem Token). |
| `device_health` | Liest Verbindung, Bildschirm- und Akkuzustand für ein Gerät oder alle Geräte, ohne einen Bildschirm zu öffnen. |
| `start_screen` / `stop_screen` / `set_screen_quality` | Öffnet oder schließt einen Gerätebildschirm im Fenster oder fragt scrcpy nach geringerer Bildqualität. |
| `broadcast_input` | Sendet einen Tap, Wisch, Scroll, eine Taste oder Text an mehrere ausgewählte Bildschirme zugleich. |
| `list_macros` / `run_macro` / `save_macro` / `update_macro` / `delete_macro` / `export_macro` / `import_macro` | Listet, startet, speichert, bearbeitet, exportiert und importiert gespeicherte Makros. Siehe [Makros](../macros/) für Geräte, Platzhalter und `last`. |
| `list_named_tokens` / `create_named_token` / `revoke_named_token` / `regenerate_token` / `get_token` / `revoke_permission` | Admin-Tools für benannte Tokens, das gemeinsame Token und gespeicherte Rechte. Jeder Aufruf braucht einen Klick von dir. |
| `wifi_pair` / `wifi_connect` | Koppelt ein neues Handy per WLAN und verbindet sich mit einem gekoppelten Handy. Koppeln braucht jedes Mal einen Klick von dir. |
| `fastboot_identify` / `fastboot_reboot` | Liest ein Handy im Fastboot oder startet es aus dem Bootloader neu. Neustarten braucht einen Klick von dir. |
| `emulator_info` / `emulator_create` | Liest das Android-SDK und erstellt und startet den Emulator-Zwilling. |
| `rescue_list_folders` / `rescue_choose_folder` / `rescue_pull_folder` | Listet Ordner unter `/sdcard`, lässt dich einen PC-Ordner wählen und kopiert einen Ordner hinein. Agenten können keinen PC-Pfad wählen, und jeder Kopiervorgang braucht einen Klick von dir. |
| `speech_info` / `speak` | Prüft die Sprachausgabe des PCs und spricht einen Sprachschritt. |
| `rehearsal_record` / `rehearsal_run` / `rehearsal_export` | Speichert Tastenschritte, führt eine Probe auf dem Zwilling oder einem Gerät aus und protokolliert sie, und exportiert druckbare Markdown- und HTML-Schritte. |
| `rescue_progress` | Meldet Fortschritt von Kopieren, Probe und Emulator. |

Die gemeinsame Aktions-Registry in `src/shared/actions/` definiert jede Aktion einmal (ID, Titel, Beschreibung, Eingabeschema, Ausgabeform, Berechtigung, Modi und ob sie einen Klick vom Nutzer braucht). MCP-Tools, Script-API-Routen, `docs/api/openapi.yaml` und die TypeScript- und Python-SDK-Methoden werden daraus erzeugt oder dagegen geprüft; ein Paritätstest schlägt fehl, wenn eine Oberfläche abweicht.

`tap`, `tap_element`, `swipe`, `scroll`, `type_text`, `key` und `launch_app` akzeptieren ein optionales `then_ui_tree: true`: Sie warten, bis sich die neue Seite beruhigt hat (höchstens 5 Sekunden), und hängen dann eine frische `ui_tree`-Liste an das Ergebnis an.

Es gibt kein Roh-Shell-Tool. `install_apk`, `clear_app_data` und `logcat` sind feste Tools mit geprüften Argumenten, control- oder view-Berechtigung und einem Eintrag im Aktionsprotokoll. Der Zugriff auf die Zwischenablage beschränkt sich auf die des Handys und hat eine eigene Berechtigung.

## Benachrichtigungen

`list_notifications` liefert die aktuellen Benachrichtigungen, die neuesten zuerst, optional nach `package` gefiltert und mit `limit` (1 bis 50, Standard 20). `wait_for_notification` wartet bis zu `timeout_ms` (1000 bis 50000, Standard 30000) auf eine neue oder geänderte Benachrichtigung, optional gefiltert nach `package` und `contains`. Läuft die Zeit ab, kommt `found: false`. Beide brauchen die eigene **notifications**-Berechtigung, und der Inhalt landet nie im Protokoll.

## Dateien auf dem Handy

Mit der eigenen **files**-Berechtigung arbeiten Agenten mit Dateien unter `/sdcard`:

- `list_files` listet bis zu 500 Einträge eines Ordners.
- `read_file` liefert Text bis 200 KB oder ein Bild bis 4 MB.
- `copy_file_to_pc` kopiert eine Datei bis 2 GB in den Ordner `Ghosthands` in deinem Download-Ordner und ersetzt dort nie eine Datei.
- `copy_file_to_phone` kopiert eine Datei aus diesem Ordner oder einen Text auf das Handy. Eine vorhandene Datei wird nur mit `overwrite: true` ersetzt.

Die Tools können nichts löschen, verschieben oder umbenennen. Eine gestoppte Kopie lässt nichts zurück, und eine Datei, die ersetzt wird, bleibt erhalten, bis die neue vollständig ist.

Weiter mit: [Wie Agenten deine Apps lernen](../apps/).
