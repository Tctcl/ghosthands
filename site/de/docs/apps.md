---
title: Wie Agenten deine Apps lernen
description: Mit Adaptern, gespeichertem Wissen und Helfern lesen Agenten die Werte einer App und nutzen benannte Aktionen, statt aus Screenshots zu raten.
sidebar:
  order: 17
  label: Apps und Helfer
---

Die meisten Agenten machen einen Screenshot, denken nach, tippen und schauen wieder. Mit Ghosthands lesen sie stattdessen
die App, und was sie gelernt haben, bleibt fürs nächste Mal. Alles davon steht unter **Settings**, **Apps and websites**.

:::note
Status: **Gebaut und auf einem Handy ausprobiert**, einem Pixel 7 Pro (2026-12-25). Helfer für Handy-Apps brauchen
0.1.0-alpha.6 oder neuer. Helfer für Websites und Programme sind gebaut und im Code getestet; sie brauchen
0.1.0-alpha.7 oder neuer.
:::

## Was ein Agent nutzen kann

Vom Günstigsten zum Teuersten:

1. **Benannte Aktionen.** `read_state` liefert die Werte der App als Text, etwa wer am Zug ist, und `do_actions` tut etwas
   beim Namen, etwa `play Nf3`. Dafür braucht die App einen Adapter oder einen Helfer. Für eine Website oder ein
   Programm nutzen `browser_state` und `browser_do` oder `desktop_state` und `desktop_do` den Helfer auf dieselbe Art.
2. **Die Elemente auf dem Bildschirm.** `ui_tree` listet mit Nummern auf, was zu sehen ist, und `tap_element` tippt darauf.
3. **Text in Bildern.** `read_text` liest Text in Spielen und Videos, auf deinem PC. Beim ersten Mal lädt es 13 MB herunter.
4. **Ein Screenshot** für alles andere.

## Adapter

Ein Adapter ist eine kleine Datei, die sagt, wo die Werte einer App stehen und was auf jeder Seite möglich ist. Agenten
schreiben sie mit `save_adapter`. Du kannst sie lesen, ändern, exportieren und importieren. Adapter sind für Handys;
Websites und Programme nutzen Helfer und gespeichertes Wissen.

Während Agenten normale Apps nutzen, merkt sich Ghosthands außerdem, welcher Tipp zu welcher Seite führt. So kommt `go_to`
später in einem Schritt wieder dorthin. Gespeichert werden nur Fingerabdrücke der Seiten, nie Namen, Nachrichten oder
anderer Text.

## Wissen

Agenten speichern mit `save_knowledge`, was geklappt hat, was nicht und was sie nachgeschlagen haben. Der nächste Agent,
der die App öffnet, bekommt es. Eine Seite kann zu einer App, einer Website oder einem Programm gehören, zu einer Art
von App wie Schach, zu einer Firma, zu einem Handyhersteller oder zu allem.

Die Seiten sind einfache Markdown-Dateien auf deinem PC. Du kannst auch hineinschreiben, und Agenten können deine Zeilen
nicht ändern. Ein Agent, der eine Seite liest, schickt sie an seinen KI-Anbieter. Lass also Privates weg.

## Helfer

Manche Seiten sind zu viel für einen Adapter, etwa ein ganzes Spielbrett. Dann kann ein Agent einen Helfer schreiben: ein
wenig Code, der eine App, eine Website oder ein Programm liest und Aktionen vorschlägt.

- **Nichts läuft, bevor du es erlaubst.** Unter Settings, Apps and websites siehst du den ganzen Code. Ändert ein Agent
  einen Helfer, siehst du, was sich geändert hat, und die erlaubte Version läuft weiter, bis du zustimmst.
- **Er läuft eingesperrt:** kein Internet, keine Dateien, keine anderen Apps, und er wird gestoppt, wenn er zu lange braucht.
- **Seine Aktionen laufen über die Schritte des Agenten,** mit denselben Rechten, demselben Cursor, derselben Pause und
  derselben Aktivitätsliste.
- **Du kannst hineinschauen.** Während ein Helfer arbeitet, zeigt die Seitenleiste, was er liest und welche Teile im
  Hintergrund liefen, wie oft und wie lange.

Ein Helfer kann eine App trotzdem falsch lesen oder darin auf das Falsche tippen. Erlaube nur Code, den du verstehst, oder
einen Agenten, dem du vertraust.

Ein Helfer ist schon dabei: für Schach in der Lichess-App. Er ist für Partien gegen den Computer. Lichess verbietet Hilfe
gegen andere Menschen, wie die meisten Spiele.

## Tokens

Agenten bezahlen für alles, was sie lesen. Deshalb bekommen sie beim Verbinden nur eine kurze Liste von Tools, etwa 2.000
Tokens, und fragen mit `more_tools` nach den anderen. **Settings**, **Agents and permissions** zeigt Aufrufe und Tokens
jedes Agenten.

Die Zahlen sind geschätzt: Vier Zeichen zählen als ein Token, Bilder zählen nach ihrer Größe. Sie umfassen, was Ghosthands
und der Agent austauschen, nicht was das Modell denkt.

Weiter mit: [Script-API](../script-api/).
