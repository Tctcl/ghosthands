---
title: Agent verbinden
description: Ein Agent für Handys, Browser und Programme. Verbinde einen MCP-Client, erteile Rechte und sieh, was der Agent tut.
sidebar:
  order: 3
  label: Agent verbinden
---

Ghosthands betreibt einen MCP-Server in der App, nur auf `127.0.0.1`. Agenten verbinden sich per Streamable HTTP. Über
einen Cloud-Dienst läuft dabei nichts.

Ein Agent arbeitet mit Handys, Browsern und Programmen auf deinem PC. Du siehst seinen Cursor, seine Schritte und jede
Frage, die er stellt. Du kannst jederzeit übernehmen.

:::note
Getestet auf dem Android-Emulator (2026-12-21): MCP-Agentenverbindung und Rechte-Abfrage. Getestet auf einem Pixel 7 Pro:
Fragen, Benachrichtigungen, Dateien und Regler pro Agent (2026-12-23); Cursor, `phone_act` und die Chat-Seitenleiste mit
OpenCode (2026-12-30). Getestet unter Windows 11 (2026-12-30): Cursor, Übernehmen, der Betrieb in der Taskleiste mit dem
kleinen Live-Fenster, ein Browser, den Ghosthands startet, und Programme am PC mit einem kleinen Testprogramm. Getestet
in Firefox unter Windows 11 (2026-12-30): dein eigener Tab. Gebaut, aber noch nicht auf echten Geräten getestet: alle
Agenten auf einmal pausieren, das Aktionsprotokoll, benannte Tokens, dauerhafte Freigaben, QA-Tools, die Zwischenablage
für Agenten und die Stdio-Bridge.
:::

## Ein Agent für jedes Gerät

Agenten arbeiten in einem Fenster mit drei Arten von Geräten:

- **Handys.** Bildschirm sehen, antippen, tippen, scrollen, Apps öffnen und die Kamera nutzen.
- **Browser.** Einen Browser nutzen, den Ghosthands startet, oder einen Tab aus deinem eigenen Browser. Mehr dazu unter
  [Browser](#browser).
- **Programme auf diesem Computer.** Ein Fenster lesen und Maus und Tastatur nutzen, unter Windows. Mehr dazu unter
  [Programme auf diesem Computer](#programme-auf-diesem-computer).

Du siehst jedes Gerät als Panel, und der Cursor des Agenten wird auf dem Handy-Bildschirm, der Browserseite oder dem
Programmfenster gezeichnet. Wenn ein Agent zum ersten Mal an ein Handy, eine Website oder ein Programm will, fragt dich
Ghosthands. Strg+Alt+P pausiert alle Agenten auf einmal.

## Browser und Programme einschalten

Browser und Programme auf diesem Computer sind noch früh und standardmäßig aus. Programme laufen nur unter Windows.

So schaltest du etwas ein:

1. Öffne **Connect** und wähle den Tab **Browser** oder **This computer**, oder öffne **Settings**, **Agents and
   permissions**.
2. Schalte **Browsers** oder **Apps on this computer** ein. In den Einstellungen stehen die Schalter unter **Browser
   and desktop control (early)**.
3. Klick auf **Restart Ghosthands**, oder starte die App selbst neu. Deine Wahl gilt nach einem Neustart.

Du kannst Ghosthands auch mit einer Umgebungsvariable starten. `GHOSTHANDS_BROWSER=1` oder `GHOSTHANDS_DESKTOP=1`
schaltet eines ein, `=0` hält es aus, egal was in den Einstellungen steht. Wenn eine Variable entscheidet, ist der
Schalter fest und sagt dir, warum. Mit `GHOSTHANDS_BROWSER_PATH` wählst du einen anderen Browser als den ersten Chrome,
Edge oder Chromium, den Ghosthands findet.

## Browser

Ein Agent kann einen Browser auf drei Arten nutzen. Er fragt bei jeder Website zuerst, und Lesen und Bedienen sind zwei
getrennte Fragen.

### Leerer Browser

Ghosthands startet Chrome, Edge oder Chromium mit einem eigenen Profil. Niemand ist angemeldet. Beim Schließen wird
alles vergessen.

- Er hat bis zu 8 Tabs. Der vordere Tab wird im Panel gezeigt.
- Downloads landen im Ordner `Ghosthands` in deinem Download-Ordner. Ghosthands öffnet keine heruntergeladene Datei und
  überschreibt keine andere Datei.
- Uploads fragen dich zuerst und zeigen die echten Dateien.
- Er kommt nur über ein lokales Tor in Ghosthands ins Netz. Das Tor weist diesen Computer und Link-Local-Adressen ab.

### Gespeicherte Sitzung

Eine gespeicherte Sitzung ist ein Browserprofil mit einem Namen, etwa `work`. Es bleibt nach dem Schließen des Browsers
erhalten, mit seinen Anmeldungen und seinem Verlauf.

- Der erste Agent, der einen Namen nutzt, legt die Sitzung an. Dafür fragt Ghosthands zuerst nach der Website.
- Nur ein Browser kann eine Sitzung gleichzeitig nutzen.
- Namen bestehen aus 1 bis 30 kleinen Buchstaben, Ziffern und Bindestrichen. Namen wie `fresh`, `mine`, `chrome`,
  `edge`, `firefox` und `chromium` sind reserviert.
- Lösch eine Sitzung unter **Settings**, **Agents and permissions**, bei **Saved browser sessions**, solange kein
  Browser sie nutzt. Beim Löschen werden alle Anmeldungen auf diesem PC abgemeldet.
- Cookies ohne Ablaufdatum werden in einer gespeicherten Sitzung vergessen.
- Eine Website wird für jede Sitzung, für den leeren Browser und für deinen eigenen Browser getrennt abgefragt.

### Dein eigener Tab

Mit der Ghosthands-Erweiterung nutzt ein Agent einen Tab in deinem eigenen Chrome, Edge oder Firefox, mit deinen
Anmeldungen. Er sieht und nutzt nur Tabs, die du übergibst oder die Ghosthands für ihn öffnet. Andere Tabs sieht er nie,
und Cookies oder gespeicherte Passwörter liest er nie.

Die Erweiterung liegt in `extension/` und wird mit der App ausgeliefert. Sie ist noch in keinem Browser-Store. Chrome
und Edge laden sie als entpackte Erweiterung, Firefox vergisst ein temporäres Add-on beim Schließen.

1. Wähle unter **Settings**, **Agents and permissions**, bei **Your own browsers** den Browser **Chrome**, **Edge** oder
   **Firefox** und klick auf **Open the extension's folder**. Dieselbe Karte steht unter **Connect**, **Browser**. Im
   Repository führst du einmal `pnpm build:extension` oder `pnpm build` aus, damit die Ordner da sind.
2. Lade den Ordner:
   - **Chrome (ab 125):** öffne `chrome://extensions`, schalte **Developer mode** ein, wähl **Load unpacked** und den
     Ordner.
   - **Edge (ab 125):** öffne `edge://extensions`, schalte **Developer mode** ein, wähl **Load unpacked** und denselben
     Ordner.
   - **Firefox (ab 140):** öffne `about:debugging#/runtime/this-firefox`, wähl **Load Temporary Add-on** und
     `manifest.json` im Firefox-Ordner. Firefox vergisst sie beim Schließen, bis das Add-on signiert ist.
3. Klick auf das Ghosthands-Symbol im Browser. Wenn Ghosthands einen anderen Port nutzt, stell denselben Port in der
   Erweiterung ein.
4. Klick in Ghosthands auf **Show the code** und tipp den Code in die Erweiterung ein. Der Code gilt einmal für 2
   Minuten, und drei falsche Versuche beenden ihn.
5. Öffne eine Seite, klick auf das Ghosthands-Symbol und wähl **Hand this tab to agents**. Mit **Take it back** holst du
   ihn zurück.

Unter **Your own browsers** entfernst du einen gekoppelten Browser wieder. Er wird getrennt und muss neu gekoppelt
werden.

So verhält es sich:

- Nur `http`- und `https`-Seiten lassen sich übergeben. Browserseiten, `file://`-Seiten und Web-Stores nicht.
- In Chrome und Edge kommt der Tab in die Gruppe **Ghosthands**. Solange ein Agent arbeitet, zeigt der Browser oben eine
  Leiste, dass Ghosthands diesen Browser debuggt. **Cancel** dort holt alle Tabs zurück.
- In Firefox liest ein Skript der Erweiterung die Seite und handelt darin. Klicks und Tasten sind die eigenen Ereignisse
  der Seite, keine echte Eingabe. Eine Website kann das erkennen, und manche ignorieren sie. Konsole, Anfragen, Dialoge,
  Tabs und Uploads gehen dort nicht.
- Der Tab bleibt in deinem eigenen Browser. Deshalb zeigt das Panel eine Karte mit Agent, Browser und wer gerade
  steuert, kein Bild der Seite.
- Ein Agent nutzt den Tab nur, solange er der aktive Tab ist und sein Fenster nicht minimiert ist.
- Wenn du in den Tab klickst oder tippst, wartet der Agent bis 2 Sekunden nach deiner letzten Eingabe und muss neu
  schauen. Holst du den Tab zurück oder drückst **Cancel** in Chromes Leiste, endet der Browser des Agenten, und der Tab
  bleibt offen.

Von Hand getestet: ein eigener Tab in Firefox unter Windows 11 (2026-12-30). Automatische Tests decken einen
übergebenen Tab in echtem Chrome ab und die echte Erweiterung in kopflosem Chrome und Firefox.

## Programme auf diesem Computer

Programme gehen nur unter Windows und sind standardmäßig aus. Schalte sie wie oben beschrieben ein.

Tools: `desktop_apps`, `desktop_look`, `desktop_act` sowie `desktop_state` und `desktop_do` für den Helfer eines
Programms.

- `desktop_apps` listet offene Apps mit einer ID wie `app-1`, dem Programmnamen, Fenstertiteln und der App im
  Vordergrund.
- `desktop_look` liest das vordere Fenster einer App als nummerierten Text. Ein Bild gibt es auf Wunsch.
- `desktop_act` macht bis zu 20 Schritte: klicken, ausfüllen, Taste drücken, scrollen und warten. Es nutzt deine echte
  Maus und Tastatur und holt das Fenster der App zuerst nach vorn.
- Eine Berechtigung gilt pro Agent und pro Programm und nennt den vollständigen Pfad des Programms. Eine Berechtigung
  deckt alles ab, was das Programm kann. Riskante Knöpfe wie Bezahlen oder Löschen fragen jedes Mal.
- Terminals, Passwortmanager, Browser, Programme mit Administratorrechten und Ghosthands selbst sind für Agenten
  gesperrt.
- Wenn du die Maus bewegst oder tippst, werden alle Apps übernommen, die der Agent nutzt. Er lässt los, wartet bis 2
  Sekunden nach deiner letzten Eingabe und muss neu schauen. Nur ein Agent kann Maus und Tastatur gleichzeitig nutzen.

Der Quellcode des Helfers liegt in `native/desktop-helper/` und hat eigene Rust-Tests. Die Unit-Tests der App nutzen
einen gefälschten Helfer. Von Hand getestet unter Windows 11 mit einem kleinen Testprogramm (2026-12-30).

## Chatten in der Seitenleiste

Klick links auf **Agent** oder drück Strg+Alt+A. Rechts öffnet sich ein Chat neben deinen Bildschirmen. Bitte um etwas,
und der Agent arbeitet auf deinen verbundenen Handys, Browsern und Programmen. Blendest du die Seitenleiste aus, arbeitet
er weiter. Schließen blendet nur den Chat aus: Die Arbeit des Agenten bleibt als Cursor, in der Aktivitätsliste und als
Markierung am Agenten-Knopf sichtbar.

Wer antwortet, wählst du einmal unter **Settings**, **Agents and permissions**, im Bereich **Agent in the sidebar**:
OpenCode, Claude Code, Gemini CLI oder Codex. Der Agent muss auf diesem PC installiert sein und nutzt sein eigenes Konto
und Modell. Ghosthands verbindet ihn für dich. Claude Code und Codex brauchen ihr ACP-Add-on; die Einstellungen zeigen,
wenn es fehlt, und verlinken die Installationsseite.

Der Chat zeigt den Plan, die Aktionen des Agenten und seine Antwort. **Stop** beendet den Zug, **Pause** pausiert alle
Agenten, und **New chat** startet ein neues Gespräch. Getestet mit OpenCode auf einem Pixel 7 Pro (2026-12-30).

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
- **Fragen.** Unter **Settings**, **Agents and permissions** wählst du für jedes Token, wie viel seine Agenten
  fragen. Alle Agenten mit dem gemeinsamen Token teilen sich eine Stufe.
  - **Ask** (die Voreinstellung) fragt einmal pro Gerät oder Website und Nutzung und vor jedem riskanten Schritt.
  - **YOLO light** fragt nur vor riskanten Schritten. Antwortest du nicht innerhalb von etwa 50 Sekunden, wird dem
    Agenten gesagt, dass er den Schritt auslassen und weitergehen soll. Du kannst die Stufe auch in der Frage selbst
    wählen, mit **Only ask before risky steps**.
  - **YOLO** fragt nie. Nutze das mit einem eigenen Konto, PC oder virtuellen Gerät.

  Riskante Schritte sind bezahlen, ein Konto löschen, ein Gerät löschen oder flashen, viele Dinge auf einmal löschen,
  Passwörter oder Sicherheitseinstellungen ändern, öffentlich etwas veröffentlichen und Menschen schreiben. Du kannst
  jeden einzelnen von der Liste nehmen. Was das nicht versprechen kann, steht unter [Sicherheit](../security/).
- **Browser-Formulare.** Ghosthands merkt sich in einem gesalzenen Hash im Arbeitsspeicher jedes Formular, das ein
  Browser-Agent pro Browser abschickt, und lehnt denselben Inhalt innerhalb von 30 Minuten noch einmal ab. Suche und
  GET-Formulare zählen nicht. Der Agent erfährt, wann er es abgeschickt hat, und soll zuerst auf die Seite schauen. Mit
  `again: true` kann er den Schritt absichtlich noch einmal senden. Das gilt auf jeder Stufe, auch bei YOLO, und
  blockiert nie deine eigene Eingabe.
- **Rechte.** Auf der Stufe Ask wird pro Agent und Gerät erteilt, für **view** (screenshot, screen_state, ui_tree,
  find_element, wait_for_element, list_packages und logcat), **control** (Eingaben, Apps starten, install_apk und
  clear_app_data) und eine eigene **clipboard**-Berechtigung für Lesen und Setzen der Zwischenablage des Handys.
  **files** gilt für Dateien und **notifications** für Benachrichtigungen des Handys. Kamera-Tools fragen getrennt nach
  vorderer Kamera, hinterer Kamera, Mikrofon oder Geräteaudio. Control schließt view ein. Beim ersten Mal fragt dich
  die App. **Allow** gilt, bis die App beendet wird; **Always allow for this device** wird über Neustarts hinweg
  gespeichert und steht unter **Settings**, **Agents and permissions**, wo du es zurücknehmen kannst. So kannst du ein
  Skript mit benanntem Token ohne Fenster vorab erlauben. Ein wartender Aufruf wartet etwa 50 Sekunden auf deine
  Antwort, gibt dann zurück und bittet den Agenten, es neu zu versuchen. Die Abfrage bleibt offen.
- **Browser-Rechte.** Eine Berechtigung gilt pro Agent, Browserart und Website. Lesen und Bedienen sind zwei getrennte
  Fragen. Ein Klick auf einen riskanten Knopf, das Beantworten eines Seitendialogs und das Hochladen von Dateien fragen
  jedes Mal. Bei einem Upload zeigt die Frage die echten Dateien auf diesem PC. Der Helfer einer Website läuft unter
  denselben Rechten.
- **Rechte für Programme.** Eine Berechtigung gilt pro Agent und Programm und nennt den vollständigen Pfad des
  Programms. Eine Berechtigung für eine App deckt alles ab, was die App kann. Ein riskanter Knopf fragt jedes Mal.
- **Cursor.** Während ein Agent arbeitet, erscheint sein Cursor in seiner Farbe auf dem Panel des Handys, der
  Browserseite oder dem Programmfenster: ein Ring beim Tippen, eine Spur beim Wischen. Die Aktivitätsliste zeigt, was
  jeder Agent getan hat.
- **Steuerungsmodi.** Jedes Handy hat einen Steuerungsmodus: **Shared** (Standard, du und berechtigte Agenten dürfen
  handeln), **You only** (nur du: Agenten werden mit `held by user` abgelehnt, bis du freigibst) und **Agents** (Agenten
  dürfen handeln). Wenn du auf einem Handy tippst, schreibst, wischst oder einfügst, warten Agenten auf diesem Handy
  zwei Sekunden nach deiner letzten Eingabe; Lesen wie Screenshots und `ui_tree` läuft weiter. Ein abgelehnter Aufruf
  meldet `held by user` und bittet den Agenten, es erneut zu versuchen. Den Modus änderst du im Fenster oder per IPC
  `control:set`; `control:state` liefert `{ serial, mode, holding }`.
- **Handys nur ansehen.** Öffne oben das Steuerungsmenü und schalte **Read-only for agents** ein. Agenten und Skripte
  sehen dann den Bildschirm dieses Handys, können es aber nicht bedienen, Kamera und Mikrofon nicht nutzen und
  Zwischenablage und Dateien nicht ändern. Das bleibt so, bis du es ausschaltest.
- **Aktionen, die deinen Klick brauchen.** Ein neues Handy per WLAN koppeln, einen ganzen Handy-Ordner auf den PC kopieren, aus Fastboot neu starten sowie Tokens oder Rechte ändern brauchen jedes Mal einen Klick von dir. Auf den höheren Stufen bleiben nur Koppeln, Ordner wählen und Tokens oder Rechte ändern. Agenten und Skripte sehen diese Aktionen in MCP, Script-API und SDKs, aber ein Aufruf liefert `needs_user` und öffnet eine Abfrage in Ghosthands. Für diese Aktionen gibt es nie **Always allow**.
- **Pause.** Drück **Strg+Alt+P** oder den Pause-Knopf, um alle Agenten, Makros und Skripte auf allen Geräten auf
  einmal zu pausieren, auch gespeicherte Rechte. Aufrufe werden abgelehnt, bis du fortsetzt. Unter **Settings**, **Agents
  and permissions** kannst du auch einen einzelnen Agenten pausieren, auf bestimmte Handys beschränken oder trennen.
  Siehe [Sicherheit](../security/).
- **Aktionsprotokoll.** Jede Aktion landet in `logs/actions.jsonl` im Datenordner von Ghosthands, mit Agent, Gerät,
  Zeit, Tool und Argumenten. Getippter Text wird nie protokolliert, nur seine Länge; Änderungen an der
  Zwischenablage protokollieren nur die Änderung, nie den Inhalt.

## Übernehmen

Deine Eingabe hat Vorrang. Du kannst ein Gerät mitten in einer Aufgabe übernehmen, und der Agent wartet oder hört auf.

- **Handys.** Klick, tipp, schreib, wisch oder füg in einem Handy-Panel ein. Agenten auf diesem Handy warten, solange du
  handelst, und zwei Sekunden nach deiner letzten Eingabe. Lesen wie Screenshots und `ui_tree` läuft weiter, andere
  Geräte sind nicht betroffen. Das Steuerungsmenü oben in der Leiste setzt **Shared**, **You only** oder **Agents** für
  das gewählte Handy. **Strg+Alt+T** übernimmt das gewählte Handy oder gibt es wieder frei. In **You only** wartet das
  Handy, bis du es freigibst. Die Kopfzeile des Panels sagt, wer steuert.
- **Browser.** Klick in ein Browser-Panel und klick oder tippe. Der Agent wartet bis zwei Sekunden nach deiner letzten
  Eingabe und schaut neu. Im Einstellungsmenü des Panels schaltest du **Agents allowed** aus, um selbst zu steuern,
  etwa zum Anmelden. Wieder einschalten gibt den Browser zurück. Für einen Tab in deinem eigenen Browser nimm **Take it
  back** in der Erweiterung oder **Cancel** in Chromes oder Edges Debug-Leiste. Der Tab bleibt offen, und der Browser des
  Agenten endet.
- **Programme.** Beweg die Maus oder tippe. Alle Apps, die ein Agent nutzt, werden übernommen. Er lässt los, wartet bis
  zwei Sekunden nach deiner letzten Eingabe und muss neu schauen. Einen Knopf zum Behalten der Steuerung gibt es nicht.
- **Ein Handy für einen Agenten.** Du kannst einem Agenten ein eigenes Handy geben, damit er es ohne Nachfrage nutzt.
  Hol es im Steuerungsmenü mit **Take back from** und dem Namen des Agenten zurück. Danach muss der Agent wieder fragen.
- **Pause ist etwas anderes.** Strg+Alt+P oder **Pause** stoppt jeden Agenten, jedes Makro und jedes Skript auf allen
  Geräten, und du kannst alle Geräte weiter selbst nutzen. Der Steuerungsmodus bleibt, wie er ist.

## Viele Schritte auf einem Handy

`phone_act` macht 1 bis 20 Schritte auf einem Handy in einem Aufruf: `click`, `fill`, `type`, `press`, `scroll`, `open`
und `wait_for`. Gib jeden sichtbaren Schritt in einem Aufruf an; `tap_element` ist für einen einzelnen Tipp.

- `click` nimmt eine Elementnummer aus deinem letzten `ui_tree` oder einen Namen auf dem Bildschirm. Es kann auch ein
  langer Druck oder ein Doppelklick sein.
- `fill` setzt den Text eines Feldes. `type` tippt in das aktive Feld.
- `press` sendet eine Taste wie Back, Home oder Enter.
- `scroll` scrollt in eine Richtung, optional ab einem Element.
- `open` öffnet ein Paket, eine URI oder eine Adresse.
- `wait_for` wartet bis `timeoutMs` auf einen Text.

`phone_act` stoppt beim ersten gescheiterten Schritt und führt den Rest nicht aus. Es liefert den Bildschirm, wie er
jetzt ist: den neuen `ui_tree`, Grenzen, Breite, Höhe und Elemente. Getestet auf einem Pixel 7 Pro (2026-12-30).

## In der Taskleiste und das Live-Fenster

Schalte unter **Settings**, **General** den Schalter **Keep running in the tray** ein. Schließt du dann das
Hauptfenster, läuft Ghosthands in der Taskleiste weiter, und Agenten können weitermachen. Rechtsklick auf das Symbol und
**Quit** beendet die App. Das Menü zeigt verbundene Agenten und wartende Anfragen und hat **Pause all agents**, **Open
Ghosthands** und **Quit**.

Arbeitet ein Agent ohne das Hauptfenster, bleibt ein kleines Live-Fenster im Vordergrund. Es zeigt den Handy-Bildschirm,
die Browserseite oder das Programmfenster, das der Agent gerade nutzt, mit seinem Cursor und seinem letzten Schritt. Es
hat **Pause** oder **Resume**, **Open full app** und den Schließen-Knopf. Rechte-Fragen erscheinen dort. Eine Frage, die
eine getippte Antwort braucht, öffnet das Hauptfenster.

Das Live-Fenster verschwindet nach zwei ruhigen Minuten und kommt mit dem nächsten Schritt zurück. Schließt du es,
werden alle Agenten pausiert, damit nichts unsichtbar weiterläuft. Öffnest du die volle App, schließt sich das
Live-Fenster. Startet ein Agent Ghosthands von außen, öffnet sich die App mit dem Live-Fenster und endet fünf Minuten
nach dem letzten Agenten, außer **Keep running in the tray** ist an. Getestet unter Windows 11 (2026-12-30).

## Koordinaten

Agenten arbeiten in Screenshot-Pixeln. Ein Screenshot ist das neueste Bild des Gerätebildschirms, skaliert so,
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
| `read_knowledge` / `save_knowledge` | Liest und speichert, was Agenten über eine App, Website oder ein Programm gelernt haben. |
| `save_adapter` / `teach_adapter` / `list_adapters` / `save_helper` | Schreibt und lehrt Adapter und Helfer. Ein Helfer wartet auf dein OK. |
| `list_devices`  | Listet die Android-Geräte, die adb erreicht, mit Status, Modell und Verbindung.             |
| `screenshot`    | Gibt das neueste Bild des Gerätebildschirms als Bild zurück, längste Seite höchstens 1280 px. |
| `screen_state`  | Meldet Vordergrund-App und Activity, Tastatur, Aufwachzustand, Sperrbildschirm, Ausrichtung und ob Screenshots blockiert sind. |
| `camera_status` | Meldet, ob Kamera- oder Nur-Ton-Modus läuft, wer ihn gestartet hat, Objektiv und manuelle Einstellungen sowie die verfügbaren virtuellen Backends. |
| `camera_lenses` / `set_camera` | Listet die Objektive des Handys und was sie können, und ändert Objektiv, Zoom, ISO, Belichtungszeit, Fokus, Weißabgleich, Licht, Videogröße, Bildrate und Bitrate einer laufenden Kamera. |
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
| `start_camera`  | Startet die Handy-Kamera oder den Nur-Ton-Modus, mit Kameraausrichtung, Objektiv, Auflösung, Bildrate, manuellen Einstellungen und Audiooptionen. Fragt nach Kamera- oder Audio-Berechtigung. |
| `stop_camera`   | Stoppt die laufende Kamera- oder Nur-Ton-Sitzung. Braucht Kamera-Berechtigung und wird protokolliert. |
| `camera_picture` | Liefert ein Bild von einer laufenden Handy-Kamera. Braucht die Berechtigung für diese Kamera. |
| `take_photo` | Macht ein oder mehrere Fotos in voller Größe mit einer laufenden Kamera, als JPEG, RAW (DNG) oder beides, mit Serie, Belichtungsreihe oder Blitz, und speichert sie im Ordner Ghosthands Camera. |
| `record_camera` | Startet oder stoppt die Aufnahme von Video und Ton der laufenden Kamera in eine MP4-Datei im Ordner Ghosthands Camera. |
| `listen` | Nimmt 1 bis 30 Sekunden vom Mikrofon oder vom Ton des Handys auf und liefert eine WAV-Datei. Braucht Audio-Berechtigung, und du siehst es, solange es läuft. |
| `transcribe` | Hört zu wie `listen` und schreibt die Sprache auf diesem PC mit. |
| `list_game_profiles` / `play_game` | Listet deine Spielsteuerung auf und nutzt sie mit Namen, auch mehrere Elemente zugleich. Zum Spielen braucht es das Recht zu steuern. |
| `browser_open` / `browser_look` / `browser_act` / `browser_read` / `browser_log` / `browser_close` | Nutzt einen Browser, den Ghosthands startet (leer oder mit gespeicherter Sitzung), oder einen übergebenen Tab deines eigenen Chrome, Edge oder Firefox. `browser_read` liest bis zu 10 Seiten in einem Aufruf. `browser_log` liest Konsolenmeldungen oder Anfragen, wo der Browser es kann. |
| `browser_state` / `browser_do` | Führt den erlaubten Helfer einer Website aus. Dieselben Rechte, derselbe Cursor, dieselbe Pause und dasselbe Protokoll gelten. |
| `desktop_apps` / `desktop_look` / `desktop_act` | Listet offene Programme unter Windows, liest das vordere Fenster eines davon und klickt, tippt, scrollt oder drückt Tasten mit der echten Maus und Tastatur. |
| `desktop_state` / `desktop_do` | Führt den erlaubten Helfer eines Programms aus. |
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

Der MCP-Prompt `compare_products` gibt Agenten einen kurzen Leitfaden, um Produkte anhand von Tests und Angeboten mit
Quellen und Datum zu vergleichen. `read_knowledge` mit `guide: "compare-products"` liefert denselben Leitfaden.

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
