---
title: Agent verbinden
description: Wie du einen MCP-Client mit Ghosthands verbindest, Rechte erteilst und siehst, was der Agent tut.
sidebar:
  order: 3
  label: Agent verbinden
---

Ghosthands betreibt einen MCP server innerhalb der App, nur auf `127.0.0.1`. Agenten verbinden sich per Streamable
HTTP. Über einen Cloud-Dienst läuft dabei nichts.

## Die Agents-Karte

Öffne in Ghosthands **Agents**. Die Infokarte zeigt die zwei Dinge, die ein Client braucht:

- **MCP-URL:** `http://127.0.0.1:47110/mcp`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
  anderen Port zu nutzen.
- **Token:** ein Token für alle Agenten. Mit **Show** und **Copy** liest du es aus, mit **Regenerate** ersetzt du es.
  Das alte Token funktioniert danach sofort nicht mehr. Ghosthands bewahrt das Token im Datenordner der App auf,
  verschlüsselt mit dem sicheren Speicher des Betriebssystems, wenn es ihn gibt. Gib es nicht weiter: Wer das Token
  hat, kann als Agent handeln.

## Configure agents

Klick auf **Configure agents** und wähle deinen Client: Claude Code, Codex, OpenCode, Cursor, VS Code oder Gemini CLI.
Ghosthands trägt seinen MCP server in die Konfiguration des Clients ein. Bevor es eine vorhandene Datei ändert, legt
es daneben eine Sicherung als `<file>.ghosthands-backup` an.

Claude Desktop wird noch nicht unterstützt. Es startet nur lokale Befehle, und die stdio-Brücke, mit der es die
laufende App erreichen würde, ist noch nicht gebaut. Nutze vorerst einen der Clients oben.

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

## Namen, Rechte und Präsenz

- **Name.** Jede neue Verbindung ist ein eigener Agent. Er startet mit dem Namen des MCP-Clients und kann mit
  `set_nickname` einen klareren wählen. Ghosthands zeigt den Namen in Rechte-Abfragen, in der Aktivitätsliste und am
  Cursor des Agenten und gibt jedem Agenten eine Farbe.
- **Rechte.** Erteilt wird pro Agent und pro Gerät, für zwei Fähigkeiten: **view** (screenshot, screen_state, ui_tree, list_packages)
  und **control** (Eingaben und Apps starten). Control schließt view ein. Beim ersten Mal fragt dich die App. Deine
  Antwort gilt, bis die App beendet wird. Ein wartender Aufruf wartet etwa 50 Sekunden auf deine Antwort, gibt dann
  zurück und bittet den Agenten, es neu zu versuchen. Die Abfrage bleibt offen.
- **Cursor und Badges.** Während ein Agent arbeitet, zeichnet sein Cursor in seiner Farbe auf der Gerätekachel: ein
  Ring für einen Tap, eine Spur für einen Wisch. Präsenz-Badges auf der Kachel zeigen, welche Agenten in den letzten
  zwei Minuten aktiv waren.
- **Pause.** Drück **Strg+Alt+P** oder den Pause-Button, um alle Agenten auf einmal zu pausieren. Aufrufe warten, bis
  du fortsetzt.
- **Aktionsprotokoll.** Jede Aktion landet in `logs/actions.jsonl` im Datenordner von Ghosthands, mit Agent, Gerät,
  Zeit, Tool und Argumenten. Getippter Text wird nie protokolliert, nur seine Länge.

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
| `ui_tree`       | Gibt den Bedienbaum des Bildschirms mit Text, IDs, Beschreibungen und Element-Mittelpunkten zurück. |
| `list_packages` | Listet die Paketnamen installierter Apps.                                                   |
| `tap`           | Tippt auf eine Pixelposition.                                                               |
| `tap_element`   | Tippt auf die Mitte eines Elements aus dem letzten `ui_tree` des Agenten.                   |
| `long_press`    | Drückt und hält auf einer Pixelposition.                                                    |
| `swipe`         | Wischt zwischen zwei Pixelpositionen; ein langsamer Wisch zieht.                            |
| `scroll`        | Scrollt nach oben, unten, links oder rechts um 25% oder 60% des Bildschirms, optional ab einem angegebenen Punkt. |
| `type_text`     | Schreibt Text in das fokussierte Feld.                                                      |
| `clear_text`    | Leert den Text im fokussierten Feld.                                                        |
| `key`           | Sendet eine Taste wie Back, Home, Enter oder Delete.                                        |
| `launch_app`    | Startet eine App über ihren Paketnamen.                                                     |
| `open_uri`      | Öffnet einen Deep Link oder eine Web-URL mit Androids VIEW-Intent.                          |
| `open_settings` | Öffnet eine häufige Einstellungsseite von Android.                                          |
| `set_nickname`  | Legt den Namen fest, der in Abfragen, Aktivitätsliste und am Cursor erscheint.              |

`tap`, `tap_element`, `swipe`, `scroll`, `type_text`, `key` und `launch_app` akzeptieren ein optionales `then_ui_tree: true`: Sie warten 400 ms und hängen dann eine frische `ui_tree`-Liste an das Ergebnis an.

Es gibt kein Roh-Shell-Tool, und Agenten haben keinen Zugriff auf die Zwischenablage.

Weiter mit: [Architektur](../architecture/).
