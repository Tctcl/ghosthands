---
title: Makros
description: Zeichne Schritte auf einem Handy, in einem Browser oder in einem Programm auf, bearbeite sie und starte sie aus der Makros-Seitenleiste, von Agenten oder über die Script-API.
sidebar:
  order: 9
  label: Makros
---

Ein Makro ist eine gespeicherte Schrittfolge mit einem Namen. Es läuft ohne KI, jedes Mal auf dieselbe Weise. Jeder
Schritt sucht, was er bedienen soll, über den Namen, etwa eine Schaltfläche und ihre Rolle, deshalb funktioniert er
auch, wenn sich das Layout ändert. Ein Makro kann ein Handy, einen Browser, ein Programm auf diesem Computer oder
mehrere davon in einem Lauf nutzen. Ein Makro mit einem Schritt, den sein Gerät nicht kann, wird nicht gespeichert.

:::note
Getestet auf einem Pixel 7 Pro und unter Windows 11 (2026-12-30): Makros auf Handys, in einem Browser und in einem
kleinen Testprogramm; aufnehmen, bearbeiten und abspielen; die letzten Schritte eines Agenten speichern; mit einem
Passwort aufzeichnen; Stop und Übernehmen. Zeitpläne sind in einem Browser getestet. Gebaut, noch nicht auf echten
Geräten getestet: Makros auf mehreren Handys zugleich.
:::

## Die Makros-Seitenleiste öffnen

Klick in der linken Leiste auf **Macros**. Sie öffnet sich als Seitenleiste rechts, nicht als Seite. Eine rote
Markierung am Knopf erscheint, solange ein Makro aufzeichnet, auch wenn die Seitenleiste zu ist. Du kannst sie auch
aus der Befehlsleiste öffnen oder unter **Settings**, **Shortcuts** ein Tastenkürzel zuweisen.

Die Liste zeigt zuerst die Makros, die zum ausgewählten Panel passen (gleiche Geräteart und ein Bereich wie eine
Website oder ein Programm), dann **Other macros**. Jede Zeile zeigt die Gerätesymbole, den Namen, wohin es gehört, die
Schrittzahl und wer es gemacht hat, mit **Run** rechts. Die Suche erscheint, wenn es mehr als 8 Makros gibt.

## Aufzeichnen

1. Drück im Makros-Panel auf **Record**.
2. Bediene die Panels beliebiger Geräte: ein Handy, einen Browser oder ein Programm. Schritte erscheinen beim Arbeiten
   im Panel. Du kannst auf mehreren Geräten in einem Makro aufzeichnen; jedes Gerät bekommt seinen eigenen Platz.
3. Nutze die Tastatur deines Computers, wenn du auf einem Handy schreibst. Berührungen auf der Tastatur des Handys
   selbst werden mit einem Hinweis weggelassen.
4. Drück **Stop**. Prüfe die Schritte, hak ab, was du nicht behalten willst, gib einen Namen in **Name** und optional
   eine **Description** ein und drück **Save** oder **Discard**.

Text in einem Passwort- oder Kartenfeld wird nie gespeichert. Der Schritt bekommt einen Platzhalter namens `password`,
`password2` und so weiter, und das Panel sagt, dass dein Passwort weggelassen wurde. Eingaben in ein Feld, das
Ghosthands nicht erkennen kann, werden ebenfalls weggelassen und zu einem Platzhalter. Schritte, die ein Makro nicht
kann, etwa eine Datei hochladen oder einen Dialog beantworten, werden mit einem Hinweis weggelassen.

Eine Aufzeichnung beginnt mit der Seite oder App, auf der sie angefangen hat: Eine Browser-Aufzeichnung öffnet diese
Adresse, eine Handy-Aufzeichnung öffnet diese App (oder drückt Home, wenn sie auf dem Startbildschirm begann). Ein
Programm muss beim Start des Makros schon offen sein. Der erste Schritt wird einmal pro Handy oder Browser der
Aufzeichnung eingefügt.

## Die letzten Schritte nutzen

Ghosthands merkt sich die letzten 100 Schritte, die auf jedem Gerät geklappt haben, nur im Speicher. Sie werden nicht
auf die Platte oder ins Aktionsprotokoll geschrieben. Wähl ein Panel auf der Arbeitsfläche und drück **Use the last
steps**. Du bekommst einen Entwurf für dieses Gerät mit denselben Möglichkeiten zum Abhaken, Benennen und Speichern
wie bei einer Aufzeichnung. Text, den ein Agent dort getippt hat, wird zu einem Platzhalter, weil er privat sein kann.
Ein Passwort wird immer zu einem Platzhalter. Ein Agent kann seine eigenen letzten Schritte mit `save_macro` und
`last` speichern.

## Platzhalter

Ein Text-, Fill-, Select- oder Open-Schritt kann einen Platzhalter wie `{{query}}` enthalten. Vor dem Lauf fragt das
Panel jeden Platzhalter ab. Ein Name, der wie ein Passwort oder Geheimnis klingt, nutzt ein Passwortfeld. Werte gelten
nur für diesen Lauf und werden nie gespeichert. Platzhalter in einem Makro, das ein Schritt startet, werden auch
abgefragt.

## Ein Makro starten

Drück bei einem Makro auf **Run**. Ghosthands wählt für jeden Platz ein Gerät, wenn das ausgewählte Panel passt oder
nur ein Gerät passt. Sonst fragt ein kleines Formular:

- **Phone:** ein bereites, verbundenes Handy.
- **Browser:** ein offener Browser, **Empty browser** oder **Saved session:** mit dem Namen der Sitzung. Ein leerer
  Browser oder eine gespeicherte Sitzung wird für den Lauf geöffnet; eine gespeicherte Sitzung behält ihre
  Anmeldungen. Ein Browser, den das Makro geöffnet hat, schließt am Ende des Laufs, außer du behältst ihn.
- **Program:** ein Programm, das schon offen ist und in Ghosthands angezeigt wird.

Füll die Platzhalter aus und drück im Formular **Run**. Hat das Makro mehr als einen Platz, braucht jeder Platz sein
eigenes Gerät.

Das Panel zeigt `Step 3 of 7: ...` mit einem Fortschrittsbalken und **Stop**. Ein beendeter Lauf sagt Done oder nennt
den Schritt, der gescheitert ist, und den Grund, mit **Open the step**. Jedes Gerät kann nur ein Makro gleichzeitig
starten; ein zweiter Lauf auf demselben Gerät wird mit einer Meldung abgelehnt. Drück **Stop**, um einen Lauf zu
beenden, oder den globalen **Pause**-Knopf bzw. Strg+Alt+P, um Makros und Agenten zu stoppen.

Wenn du ein Gerät selbst benutzt, während dessen Makro läuft, stoppt das Makro und sagt das: wenn du in seinem Panel
klickst oder tippst, einen Browser behältst oder Maus und Tastatur in einem Programm nutzt. Finger auf dem Bildschirm
des Handys selbst sieht Ghosthands nicht, drück dann **Stop**. Makros zeichnen einen
Cursor mit dem Makronamen, folgen denselben Rechten und demselben Aktionsprotokoll wie Agentenschritte und schreiben
nur die Länge getippten Texts ins Protokoll.

## Ein Makro bearbeiten

Öffne ein Makro in der Liste. Klick auf den Namen, um es umzubenennen. Es zeigt seine Schritte in einfachen Worten,
Platzhalter als kleine Marken und Gerätesymbole, wenn es mehrere Geräte nutzt. Sein Menü hat **Export** und **Delete**
(mit einer Rückfrage vor dem Löschen).

Drück **Edit**, um Schritte oder Beschreibung zu ändern. Jeder Schritt ist eine Zeile mit Pfeilen nach oben und unten
und einem Löschen-Knopf. Klick auf eine Zeile, um ihre Felder zu öffnen. **More** enthält zusätzliche Felder, wo das
Gerät sie hat, etwa Ressourcen-ID, Klasse, Position, Wiederholungen (0 bis 10) und ein Zeitlimit (bis 300000 ms). Füge
einen Schritt mit den Listen **Device** und **Step kind** und **Add step** hinzu. Drück **Save changes** oder
**Cancel**.

Tap-, Fill-, Select-, Press-, Scroll-, Open-, Wait-, wait_for_element-, Assert-, Checkpoint-, Helper- und
Macro-Schritte funktionieren auf Handys, in Browsern und in Programmen. Select funktioniert in Browsern und
Programmen, nicht auf Handys. Type, Key, Swipe, Voice, Game, Goal, go_to, Photo und launch_app funktionieren nur auf
Handys.

## Mehrere Geräte in einem Makro

Ein Makro kann bis zu 6 Geräte nennen. Jedes Gerät hat einen kurzen Platznamen wie `phone` oder `shop-tab`, eine Art
(Handy, Browser oder Programm) und optional einen Bereich wie `web:example.com`. Ein Schritt sagt mit seinem Feld
`on`, für welchen Platz er ist; ohne `on` nutzt er den ersten Platz. Eine Aufzeichnung auf mehreren Panels legt diese
Plätze an und setzt `on` an ihre Schritte. Dasselbe Gerät kann nicht zwei Plätze füllen.

## Zeitpläne

Öffne ein Makro und nutze seinen Bereich **Schedule**. Drück **Add a schedule**, wähl **Daily at a time** oder **Every
N minutes** (1 bis 1440), wähl die Geräte und drück **Add schedule**. Handys werden angehakt, so kann ein Zeitplan
mehrere Handys umfassen. Für einen Browser wählst du **Empty browser** oder eine gespeicherte Sitzung, nie einen
offenen Browser. Jeder gespeicherte Zeitplan ist eine Zeile wie `Daily at 09:00 on Pixel 7 Pro` mit einem Schalter und
**Delete**. Ein Makro mit mehreren Plätzen bekommt einen Zeitplan für jede Kombination von Geräten, bis zu 32
Zeitpläne. Zeitpläne laufen nur, solange Ghosthands offen ist, in Ortszeit. Ein pausiertes Ghosthands überspringt den
Lauf, und eine schlafende App holt einen Lauf nach, keinen Schwall. Jedes Handy in einem Zeitplan bekommt seinen
eigenen Lauf.

Ein Programm auf diesem Computer kann nicht geplant werden, weil sich die ID eines Programms ändert, wenn es schließt
und wieder öffnet. Das Zeitplan-Formular sagt das; ein Makro mit einem Programm-Platz kann nicht geplant werden. Ein
älterer Zeitplan, der einen geschlossenen Browser nennt, zeigt **A browser that was closed** und lässt sich nicht
wieder einschalten.

## Wer was gefragt wird

Ein Makro, das du gemacht und zuletzt geändert hast, fragt vor riskanten Schritten nicht; **Run** zu drücken ist dein
OK. Es zählt auch als deins, wenn jedes Makro, das es startet, deins ist. Ein Makro, das ein Agent gemacht oder
geändert hat oder das aus einer Datei importiert wurde, fragt vor einem riskanten Schritt, etwa bezahlen, ein Konto
löschen, Daten löschen, viele Dinge löschen, ein Passwort oder eine Sicherheitseinstellung ändern, etwas veröffentlichen
oder Nachrichten senden. Ein aus einer Datei importiertes Makro gilt als von `file` gemacht, egal was in der Datei
steht. Agenten laufen mit ihren eigenen Rechten und Fragen: Auf der Stufe **Ask** fragen sie vor der Nutzung eines
Geräts oder einer Website, und auf **Ask** und **YOLO light** fragen sie vor riskanten Schritten, während **YOLO** nie
fragt. Startet ein Agent ein Makro, braucht er die Steuerungsberechtigung für jedes Gerät, und das Makro folgt Pause,
Fragen, Cursor und Protokoll des Agenten. Skripte und Agenten bekommen dieselben Regeln unter ihren eigenen Namen.

## Importieren und exportieren

Importiere ein Makro über das Menü des Makros-Panels (**Import macro**); exportiere eins über das Menü des Makros
(**Export**). Die Datei ist JSON. Ein Makro, dessen ID schon existiert, bekommt beim Import eine neue ID, statt das
alte zu ersetzen. Makros liegen außerdem als JSON-Dateien im Ordner `macros` im Datenordner von Ghosthands, eine Datei
pro Makro.

Hier ist ein kurzes JSON-Makro für einen Browser:

```json
{
  "schemaVersion": 2,
  "id": "search-example-shop",
  "name": "Search example shop",
  "createdBy": "user",
  "devices": [
    { "id": "browser", "kind": "browser", "scope": "web:example.com" }
  ],
  "steps": [
    { "kind": "open", "what": "https://example.com" },
    { "kind": "fill", "target": { "role": "textbox", "name": "Search" }, "text": "{{query}}" },
    { "kind": "press", "key": "Enter" }
  ]
}
```

Version-1-Dateien laden weiterhin und werden als Version 2 gelesen.

## Agenten und Skripte

Agenten und Skripte haben diese MCP-Tools und passende Endpunkte der Script-API:

| MCP-Tool       | Endpunkt der Script-API        | Was es tut                                                            |
| -------------- | ------------------------------ | --------------------------------------------------------------------- |
| `list_macros`  | `GET /api/v1/macros`           | Listet gespeicherte Makros mit ID, Name, Ersteller, Geräten, Platzhaltern und Schritten. |
| `run_macro`    | `POST /api/v1/run-macro`       | Startet ein Makro per Name oder ID mit `devices` und `params`.        |
| `save_macro`   | `POST /api/v1/save-macro`      | Speichert ein neues Makro des Aufrufers aus `steps` oder `last`.      |
| `update_macro` | `POST /api/v1/update-macro`    | Ändert Name, Beschreibung, Geräte oder Schritte.                      |
| `delete_macro` | `POST /api/v1/delete-macro`    | Löscht ein Makro per ID.                                              |
| `export_macro` | `GET /api/v1/export-macro`     | Gibt ein Makro als JSON zurück.                                       |
| `import_macro` | `POST /api/v1/import-macro`    | Speichert ein exportiertes Makro als neues Makro des Aufrufers.       |

`save_macro` nimmt `last`, um zu speichern, was der Agent gerade auf einem Gerät getan hat, zum Beispiel
`{"name":"Search shop","last":{"device":"browser-1"}}`. Es sieht nur die eigenen letzten Schritte dieses Agenten auf
diesem Gerät. Getippte Texte werden zu Platzhaltern, und Hinweise sagen, was weggelassen wurde. `last` kann auch
`steps` haben, um nur die letzten N Schritte zu behalten oder Schritte anzuhängen.

`run_macro` nimmt `devices` mit einem Eintrag pro Platz und `params`. Zum Beispiel:
`{"name":"Search shop","devices":[{"slot":"browser","device":"new"}],"params":{"query":"lamp"}}`. Für einen Browser
öffnet `"device":"new"` einen leeren Browser und `"saved:name"` eine gespeicherte Sitzung; die ID eines offenen
Browsers geht auch. Ein Makro mit einem Handy-Platz kann weiterhin `serial` statt `devices` übergeben. Bricht ein Lauf
früh ab, nennt das Ergebnis den gescheiterten Schritt, und das MCP-Tool fügt für ein Handy einen Screenshot hinzu.

Weiter mit: [Architektur](../architecture/).
