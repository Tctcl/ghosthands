---
title: Sicherheit
description: Wie Ghosthands das Token speichert, den MCP-Server auf localhost beschränkt, Rechte abfragt, Aktionen protokolliert und Agenten sichtbar hält.
sidebar:
  order: 12
  label: Sicherheit
---

Ghosthands beruht auf einer Regel: Nichts tut auf deinem Handy, in deinem Browser oder in deinen Programmen etwas
unsichtbar. Diese Seite beschreibt die Schutzmaßnahmen, die heute in der App stecken, und was sie noch nicht abdecken.

## Token-Speicherung

Ghosthands erzeugt beim ersten Start ein Token und legt es in der Datei `token` im Datenordner der App ab. Unter
**Settings**, **Agents and permissions** siehst du es mit **Show** und **Copy**, und mit **Regenerate** ersetzt du es. Das alte Token
funktioniert danach sofort nicht mehr.

Wenn Electrons `safeStorage` verfügbar ist, wird das Token im Ruhezustand mit dem sicheren Speicher des
Betriebssystems verschlüsselt. Unter Windows ist das DPAPI. Unter Linux nutzt `safeStorage` den Schlüsselbund des
Desktops über libsecret oder KWallet, je nach Desktop und installiertem Secret Service.

Ist der sichere Speicher nicht verfügbar, speichert Ghosthands das Token als einfache Datei, die nur dein Benutzer
lesen kann (Modus `0600`). Dieselbe Seite zeigt dann eine Warnung:

> Secure storage isn't available on this computer, so the token is saved in a plain file that only your user can read.

Dieser Rückfall schützt das Token vor anderen Benutzerkonten, nicht vor Programmen, die als du laufen, und nicht vor
Personen, die deine Dateien lesen können. Auf einem Linux-System ohne Schlüsselbund installierst du einen Secret
Service wie GNOME Keyring oder KWallet und startest Ghosthands neu. Nach einem Wechsel des Speichers kannst du auch
**Regenerate** verwenden.

Wer das Token und Zugriff auf deinen PC hat, kann als Agent handeln. Bewahre es nicht in geteilten Dateien, Issues
oder Chats auf.

## MCP nur auf 127.0.0.1

Der MCP-Server lauscht nur auf `127.0.0.1`. Er bindet sich nie an `0.0.0.0` oder eine LAN-Adresse. Die
Standardadresse ist `http://127.0.0.1:47110/mcp`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, um einen
anderen Port zu nutzen. Die Script-API läuft auf derselben Loopback-Adresse und demselben Port unter `/api/v1`.

Die Browser-Erweiterung verbindet sich auf derselben Loopback-Adresse und demselben Port, unter
`ws://127.0.0.1:47110/extension`. Angenommen werden nur Ursprünge von Chrome-, Edge- oder Firefox-Erweiterungen, und die
Verbindung muss das Geheimnis aus der Kopplung nachweisen. Die Kopplung nutzt einen kurzen Code, der einmal für zwei
Minuten gilt; drei falsche Versuche beenden ihn. Die Kopplungsgeheimnisse liegen in `paired-browsers.json` im
Datenordner der App und sind mit demselben sicheren Speicher wie das Token verschlüsselt, wenn er verfügbar ist.

Bildschirm und Dateien deines Handys laufen über keinen Cloud-Dienst. Ghosthands selbst startet diese Verbindungen:

- zu deinem Handy, über adb;
- zu Websites in einem Browser, den Ghosthands startet, für den Agenten, der ihn nutzt. Ein lokales Tor prüft, wohin
  jeder Name führt, und weist diesen Computer und Link-Local-Adressen ab;
- zu GitHub, um nach einer neuen Version zu suchen und sie zu laden (die automatische Suche kannst du abschalten);
- zu Google, wenn du unter Windows den Download der Android SDK Platform-Tools mit einem Klick auslöst;
- zu Hugging Face und GitHub, wenn ein Agent zum ersten Mal Texterkennung nutzt oder Sprache mitschreibt. Die Modelle
  werden gegen eine feste Prüfsumme geprüft;
- zu `telemetry.ghosthands.top`, nur wenn du deine Nutzung der App teilen willst (ab Version 0.1.0-alpha.3). Siehe die
  [Datenschutzseite](https://ghosthands.top/de/privacy/).

Ein KI-Agent, den du verbindest, sendet das, was er auf Handys, in Browsern und in Programmen sieht, an das Modell
dahinter. Nutzt du den Agenten in der Seitenleiste, bekommt sein Anbieter auch deine Aufträge und das, was er liest.

### Request-Guard

Jede Anfrage an MCP und die Script-API durchläuft vor dem Handler denselben Guard:

- **Host-Header.** Er muss `127.0.0.1:<port>` oder `localhost:<port>` nennen. Andere Hosts werden mit HTTP 403
  abgelehnt. Das verhindert DNS-Rebinding-Angriffe, bei denen eine Webseite einen Hostnamen auf deinen Rechner
  zeigen lässt.
- **Kein Origin-Header.** Browser senden bei Cross-Origin-Anfragen einen `Origin`-Header und Webseiten können ihn
  nicht weglassen. Anfragen mit `Origin`-Header werden mit HTTP 403 abgelehnt, damit eine Webseite in deinem Browser
  den Server nicht aufrufen kann.
- **Bearer-Token.** Die Anfrage muss `Authorization: Bearer <token>` mit dem aktuellen Token tragen. Ein fehlendes
  oder unbekanntes Token bekommt HTTP 401.

Diese Prüfungen gelten für den MCP-Endpunkt und für jeden Endpunkt der Script-API. Ungültiges JSON und falsche
Query-Werte werden abgelehnt, bevor ein Gerät berührt wird.

## Rechte und der Ablauf bei offenen Anfragen

Rechte werden pro Agent, pro Gerät und pro Fähigkeit erteilt. Die Fähigkeiten sind:

- **view** umfasst `screenshot`, `screen_state`, `ui_tree`, `find_element`, `wait_for_element`, `list_packages` und
  `logcat`.
- **control** umfasst Eingaben, das Starten von Apps, `install_apk` und `clear_app_data`: `tap`, `tap_element`,
  `phone_act`, `long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`, `launch_app`, `open_uri`,
  `open_settings`, `install_apk`, `clear_app_data` und `run_macro`. Control schließt view ein.
- **clipboard** umfasst `get_clipboard` und `set_clipboard` nur auf dem Handy. Die PC-Zwischenablage wird nie
  gelesen oder geändert.
- **notifications** umfasst `list_notifications` und `wait_for_notification`. Ein Agent damit kann jede
  Benachrichtigung auf dem Handy lesen, auch Nachrichten und Anmeldecodes.
- **files** umfasst `list_files`, `read_file`, `copy_file_to_pc` und `copy_file_to_phone`, nur im gemeinsamen Speicher
  des Handys (`/sdcard`). Auf dem PC erreichen diese Tools nur den Ordner `Ghosthands` in deinem Download-Ordner.
- Kamera, Mikrofon und Geräteaudio haben eigene Fähigkeiten.
- **rescue** und **admin** umfassen Rettungswerkzeuge und die Werkzeuge für Tokens und Rechte. Sie brauchen immer einen
  Klick von dir.

Browser haben eigene Rechte, pro Agent, Browserart und Website, für Lesen und Bedienen getrennt. Programme auf dem PC
haben eigene Rechte, pro Agent und vollständigem Pfad des Programms; die Steuerung einer App deckt alles ab, was die
App kann. Helfer für Websites und Programme laufen unter denselben Rechten.

Skripte werden unter ihrem Aufrufernamen genauso geprüft. Ein Makro, das ein Agent oder Skript startet, braucht die
Steuerungs-Berechtigung des Aufrufers auf diesem Gerät.

Beim ersten Mal, wenn ein Agent eine Fähigkeit anfragt, zeigt Ghosthands einen Dialog im Fenster. Er hat die Buttons
**Deny** und **Allow** sowie **Always allow for this device** für gemerkte Freigaben. **Deny** hat den Fokus, damit
Enter nicht versehentlich zustimmt. **Allow** gilt bis zum Beenden von Ghosthands. **Always allow for this device**
wird über Neustarts hinweg gespeichert und lässt sich unter **Settings**, **Agents and permissions** zurücknehmen.

Ein Aufruf wartet etwa 50 Sekunden auf deine Antwort. Hast du dann noch nicht geantwortet, gibt der Aufruf an den
Agenten zurück, dass die Abfrage noch offen ist und er warten und es erneut versuchen soll. Die Abfrage bleibt
offen. Antwortest du später, merkt sich Ghosthands die Antwort für den Rest der Sitzung und der nächste Aufruf
bekommt sie. Gleichzeitige Anfragen für denselben Agenten, dasselbe Gerät und dieselbe Fähigkeit teilen sich eine
Abfrage. Ein abgelehnter Aufruf wird abgewiesen und im Aktionsprotokoll als fehlgeschlagen vermerkt.

## Das Aktionsprotokoll

Jeder Tool-Aufruf von Agenten und Skripten wird als eine JSON-Zeile an `logs/actions.jsonl` im Datenordner von
Ghosthands angehängt:

- Windows: `%APPDATA%\Ghosthands\logs\actions.jsonl`
- Linux: `~/.config/Ghosthands/logs/actions.jsonl`

Jede Zeile enthält Zeit, Namen von Agent oder Skript, Farbslot, Geräteserie, Gerätename, Tool-Namen, eine kurze
Zusammenfassung und ob der Aufruf geklappt hat. Abgelehnte und fehlgeschlagene Aufrufe stehen ebenfalls drin. Die
Zusammenfassung enthält, was die Aktion getan hat, etwa Tap-Koordinaten, einen Tastennamen, einen Paketnamen, eine
URI oder den Makronamen.

Getippter Text landet nie im Aktionsprotokoll, nur seine Länge. Ein `type_text`-Eintrag lautet etwa
`typed 12 characters`. Makro-Parameter, die über `type_text` laufen, folgen derselben Regel: Das Protokoll bekommt
die Länge, nicht den Text. Was in einer Benachrichtigung oder Datei steht, landet nie im Protokoll: nur wie viele
Benachrichtigungen gelesen wurden oder wie die Datei heißt und wohin sie kopiert wurde.

Die Liste **Activity** im Fenster zeigt die letzten Einträge des laufenden Starts. Die Datei auf der Festplatte
bleibt, bis du sie entfernst. Unter **Settings**, **General**, **Action log location** gibt es **Clear log**; der
Button löscht die Datei, sodass frühere Einträge nicht wiederhergestellt werden können. Ghosthands legt Ordner und
Datei beim nächsten protokollierten Aufruf neu an. Die Datei während der laufenden App zu löschen ist nicht
empfehlenswert; schließ die App vorher.

## Protokolle und Berichte

Ghosthands führt außerdem ein App-Protokoll unter `logs/app.log` im Datenordner der App, neben `logs/actions.jsonl`.
Es protokolliert App-Start, adb- und Geräteänderungen, Meilensteine von Bildschirm-, Kamera- und Audiositzungen, den
MCP-Server, Update-Prüfungen, Fehler und sauberes Beenden. Die neuesten Einträge bleiben erhalten, die Datei
rotiert bei 1 MB und behält zwei ältere Dateien, und jede Zeile wird vor dem Schreiben unkenntlich gemacht: Bearer- und
App-Tokens, PINs, Handy-Seriennummern, IP- und MAC-Adressen, E-Mail-Adressen, Benutzername und Home-Ordner des
PCs, der Hostname des PCs und URL-Query-Zeichenketten werden ersetzt. Schlägt ein adb-Befehl fehl, steht nur der Befehl
im Protokoll, nicht der übergebene Text oder Dateiname.

Das App-Protokoll enthält nie getippten Text, Zwischenablage-, Benachrichtigungs- oder Dateiinhalte, Fragen und
Antworten, Agenten-Prompts oder Bildschirminhalte. Es bleibt auf diesem PC, und weder Agenten noch Skripte können es
lesen: Es gibt kein MCP-Tool, keine Route der Script-API und keine Aktion für das Protokoll oder einen Bericht.
Unter **Settings**, **General** gibt es **Open log folder**.

Um ein Problem zu melden, öffne **Settings**, **About** (oder drück **Strg+K** und wähle **Report a problem**, oder
nutz den Button an einem Absturz-Hinweis oder einer Fehlermeldung). **What happened?** ist dein eigener Text. Der
Bericht darunter listet App-Version, Betriebssystem, Installationsart, App-Sprache, adb-Version, Laufzeit, verbundene
Handys mit Modell, Android-Version, Verbindung und Zustand, laufende Funktionen, letzte Fehler, die letzten 200
Protokollzeilen (höchstens 60 KB oder keine, wenn du **Include the app log** abwählst), ob die letzte Sitzung
unerwartet endete, und wie viele native Crash-Dumps es gibt. Crash-Dump-Dateien können Speicherinhalte enthalten und
werden nie eingefügt; nur ihre Anzahl erscheint.

Der Bericht wird noch einmal unkenntlich gemacht und enthält keine Namen, Seriennummern oder Adressen. GitHub-Issues
sind öffentlich. Nichts wird automatisch hochgeladen: **Copy** und **Save as file** lassen ihn lokal, und
**Open on GitHub** kopiert den vollständigen Bericht in deine Zwischenablage und öffnet das vorausgefüllte Bug-Formular
im Browser. Füg den kopierten Bericht in das Feld **Logs** ein. Nur der Browser verbindet sich mit GitHub, und erst
wenn du klickst.

Ghosthands hält während des Betriebs eine Absturzmarkierung und entfernt sie bei sauberem Beenden, auch beim
Herunterfahren oder Abmelden unter Windows. Ist sie beim nächsten Start noch da, zeigt das Fenster einen leisen
Hinweis, dass Ghosthands beim letzten Mal unerwartet geschlossen wurde, mit **Report a problem** und **Dismiss**.
Native Crash-Dumps bleiben auf diesem PC und werden nie hochgeladen.

## Der globale Pause-Kurzbefehl

**Strg+Alt+P** unter Windows und Linux (`CommandOrControl+Alt+P`, unter macOS also Cmd+Alt+P) pausiert alle Agenten,
Skripte und Makros auf einmal. Der Kurzbefehl ist systemweit registriert, solange Ghosthands läuft, funktioniert also
auch, wenn die App nicht im Fokus ist, und wird beim Beenden freigegeben. Der Button **Pause** im Fenster macht
dasselbe. Gibst du der Pause unter **Settings**, **Shortcuts** andere Tasten, gelten sie, solange das Fenster aktiv ist;
Strg+Alt+P funktioniert weiter überall.

Solange pausiert ist, können Agenten und Skripte keine Aktion starten. Ein Aufruf während der Pause wird abgelehnt
und der Agent erfährt, dass du alle Agenten pausiert hast und warten soll. Ein laufendes Makro hält an der nächsten
Schrittgrenze an. Drück den Kurzbefehl oder den Button erneut, um fortzusetzen. Blendest du die Agenten-Seitenleiste
aus, pausiert das keinen Agenten.

## Einzelne Agenten steuern

Unter **Settings**, **Agents and permissions** hat jeder verbundene Agent eigene Regler:

- **Pause** stoppt nur diesen Agenten. Laufendes Warten und Dateikopien enden sofort.
- **Phones** beschränkt ihn auf Handys deiner Wahl. Andere sieht er nicht, und Aufrufe dafür werden abgelehnt. Das gilt
  nur für Handys; Browser und Programme behalten ihre eigenen Rechte.
- **Permissions** zeigt, was du erlaubt oder abgelehnt hast. Nach **Remove** fragt Ghosthands wieder.
- **Disconnect** beendet die Sitzung und vergisst, was du bis zum Beenden erlaubt hast. Der Agent kann sich mit
  demselben Token neu verbinden.

Pausen und Handy-Grenzen merkt sich Ghosthands unter dem Namen des Agenten, auch nach neuem Verbinden und
Neustarts. Agenten und Skripte können sie weder lesen noch ändern. Mit dem gemeinsamen Token wählt ein Agent seinen
Namen selbst. Gib ihm ein benanntes Token, wenn eine Grenze sicher gelten soll.

## Warum es kein Shell-Tool gibt

Agenten und Skripte bekommen eine feste Liste von Tools. Es gibt kein Roh-Shell-Tool, und kein `adb shell`-Tool.
Zwischenablage und Dateien haben je eine eigene Berechtigung, und die Datei-Tools können nichts löschen, verschieben
oder umbenennen.

Ein Shell-Tool würde einem Agenten alles erlauben, was adb kann: Dateien lesen, Apps installieren, Systemeinstellungen
ändern oder Prozesse auf dem Handy starten. Das meiste davon ließe sich nicht als Cursor zeichnen, passte
nicht in eine Rechte-Abfrage und wäre im Aktionsprotokoll schwer zusammenzufassen. Die festen Tools halten jede
Aktion sichtbar, rechtegeprüft und protokolliert.

Der Hauptprozess ist außerdem der einzige Teil von Ghosthands, der adb ausführt, Browser oder Programme startet oder
Sockets öffnet. adb läuft über `execFile` mit einem Argument-Array und einem Timeout, für den scrcpy-Server über
`spawn` mit einem Argument-Array. Es wird nie eine Shell-Zeichenkette gebaut. Geräteserien werden gegen ein strenges
Schema geprüft. Browser und Programme gehen durch denselben Driver-Host mit denselben Prüfungen für Rechte, Risiko,
Protokoll und Halten. Die Browser-Erweiterung nimmt nur Tabs an, die du übergeben hast oder die Ghosthands geöffnet hat,
und in Chrome und Edge nur eine feste Liste von DevTools-Befehlen. Das Fenster läuft in einer Sandbox mit Context Isolation, ohne
Node-Zugriff und mit strenger Content Security Policy. Es erreicht den Hauptprozess nur über die typisierte `window.ghosthands`-API aus
dem Preload-Skript, und der Hauptprozess validiert jede IPC-Nachricht mit zod.

## Die PC-Zwischenablage wird nie offengelegt

Der Zugriff auf die Zwischenablage ist in beide Richtungen ausdrücklich. Auf dem Live-Bildschirm liest Strg+V die
PC-Zwischenablage im Hauptprozess und fügt sie auf dem Handy ein. Strg+C und Strg+X kopieren oder schneiden die
Auswahl des Handys in die PC-Zwischenablage. Das Fenster bekommt den Inhalt der PC-Zwischenablage nie zu sehen.
Die Zwischenablagen von Handy und PC werden nicht automatisch synchronisiert; nichts bewegt sich, solange du
diese Tasten nicht drückst.

Agenten und Skripte können die Zwischenablage des Handys mit `get_clipboard` und `set_clipboard` oder den
Clipboard-Endpunkten der Script-API lesen und setzen, hinter einer eigenen **clipboard**-Berechtigung mit eigener
Abfrage. In einem Browser-Panel, das Ghosthands gestartet hat, nutzen Strg+C, Strg+X und Strg+V die PC-Zwischenablage
nur für diesen Tastendruck. Agenten können in einem Browser keine Strg- oder Cmd-Tastenkürzel nutzen. Die
PC-Zwischenablage wird Agenten und Skripten weiterhin nie offengelegt.
