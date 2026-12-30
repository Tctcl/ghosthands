---
title: Spiele
description: Spiele Android-Spiele vom PC aus mit Tastenbelegung, Joystick, Maussteuerung, Gamepad-Unterstützung und Profilen pro App.
sidebar:
  order: 10
  label: Spiele
---

Mit der Spielsteuerung spielst du Handy-Spiele am PC mit Tasten, Maus oder Gamepad. Lege Bedienelemente
über den Handy-Bildschirm, belege jedes mit einer Taste oder einem Gamepad-Button oder einer Achse und spiele im
Fenster. Die Eingabe geht direkt an den Touchscreen des Handys.

:::note
Status: **Gebaut.** Auf dem Android-Emulator getestet (2026-12-24), noch nicht auf einem echten Handy. Braucht
0.1.0-alpha.5 oder neuer.
:::

## Bedienelemente

Jedes Bedienelement wird als Anteil des Handy-Bildschirms gespeichert und sitzt deshalb auf jeder Auflösung an der
richtigen Stelle. Mehrere Bedienelemente lassen sich gleichzeitig halten: Jedes aktive Element bekommt einen eigenen
Touchpunkt in den Touch-Nachrichten von scrcpy, bis zu zehn gleichzeitig.

| Element      | Was es tut                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Tap point    | Hält einen Touch an einer Stelle, solange die Taste oder der Button gedrückt ist.                                   |
| Joystick     | Ein gehaltener Touch bewegt sich in einem Kreis. WASD oder ein Gamepad-Stick steuert ihn, mit Totzone und Radius.   |
| Swipe        | Zieht in einer festgelegten Zeit vom Punkt des Elements zum Endpunkt, für Gesten wie Wischen oder Scrollen.         |
| Mouse look   | Sperrt die Maus und macht relative Mausbewegungen zu einem gehaltenen Touch-Zug. Der Zug wird am Rand neu zentriert. |
| Repeat tap   | Tippt einen Punkt immer wieder an, solange die Taste oder der Button gedrückt ist, in einem festen Abstand.          |

Jedes Bedienelement lässt sich an eine Tastaturtaste, einen Gamepad-Button oder eine Gamepad-Achse binden. Ein
Joystick darf Tasten, Buttons und Achsen mischen und bekommt für Tasten und Buttons eine Richtung. Die
Gamepad-Unterstützung nutzt die Gamepad-API des Browsers, ein übliches Gamepad am PC funktioniert also ohne zusätzliche
Software.

## Ein Profil bearbeiten

1. Öffne das Spiel im Panel des Handys und wähle im Einstellungsmenü des Panels **Game controls**. Du findest sie auch in
   der Befehlsleiste (Strg+K). Die Seitenleiste zeigt, welche App auf dem Handy offen ist.
2. Drück **New profile** und gib das Paket der App (zum Beispiel `com.example.game`) und einen Namen ein. Du kannst
   auch ein vorhandenes Profil aus der Liste wählen.
3. Wechsle zu **Mapping** und füge Tap points, Joysticks, Swipes, Mouse look oder Repeat taps hinzu.
4. Zieh ein Bedienelement auf dem Handy-Bildschirm, um es zu verschieben. Zieh den Kreis am Ende eines Swipes, um
   seinen Endpunkt zu verschieben. Wähle ein Element aus, um es umzubenennen, Tasten oder Gamepad-Eingaben zu binden und
   Radius, Totzone, Zeit, Empfindlichkeit oder Abstand zu ändern.
5. Wähle optional eine **Preferred orientation** für das Profil: Auto, Portrait, Landscape, Reverse portrait oder
   Reverse landscape. So dreht sich das Handy, während du spielst.
6. Drück **Save profile**. Das Profil wird als JSON-Datei mit dem Paketnamen im Ordner `games` im Datenordner von
   Ghosthands gespeichert.

**Import** öffnet eine JSON-Datei, prüft sie gegen das Profil-Schema und speichert sie. **Export**
schreibt das gewählte Profil in eine JSON-Datei deiner Wahl. Beides nutzt Dateien auf deinem PC, ohne Netzwerk.

## Spielen

Geh zurück zum Tab **Profile**. Die Bedienelemente werden blass über dem Handy-Bildschirm gezeichnet, damit du sie siehst,
ohne das Spiel zu verdecken. Drück die belegten Tasten oder nutze das Gamepad; aktive Elemente werden hervorgehoben.
Hat das Profil ein Mouse-look-Element, klick auf den Bildschirm, um die Maus zu sperren. **Esc** oder die belegte Taste
des Mouse-look-Elements gibt die Maussperre wieder frei.

**Input test** zeigt, welche Tasten, Knöpfe und Achsen ankommen. Unter **Versions** im Tab Profile holst du einen
früheren Stand zurück.

**F11** füllt den Bildschirm. Ist die Maus gesperrt, gibt **Esc** sie zuerst frei. **Pop out window** holt das Handy in ein
eigenes kleines Fenster, und deine Spielsteuerung funktioniert auch dort.

Deine eigene Eingabe ist von den Agenten getrennt und läuft weiter, während Agenten pausiert sind.

## Agenten, die spielen

Ein Agent kann die Bedienelemente nutzen, die du angelegt hast, und zwar mit ihrem Namen. `list_game_profiles` listet
sie auf, und `play_game` drückt mehrere zugleich, etwa den Joystick halten und dabei springen, bis zu 30 Sekunden pro
Aufruf. Dafür braucht er das Recht, das Handy zu steuern. Dieselben Züge können auch ein Schritt in einem
Makro auf einem Handy sein; siehe [Makros](../macros/). Das ist bisher nur auf dem Android-Emulator getestet.

## Grenzen

- Manche Online-Spiele verbieten Tastenbelegungen. Sieh vorher in die Regeln des Spiels.
- Profile gehören zum App-Paket, nicht zum Gerät. Dasselbe Paket auf zwei Handys teilt sich also ein Layout.
- Ein Profil mit einem Bedienelement ohne Bindung lässt sich nicht speichern. Füge zuerst eine Taste oder
  Gamepad-Bindung hinzu.
- Mouse look braucht einen Klick auf den Handy-Bildschirm, um die Maus zu sperren. Ein Browser kann die Anfrage
  ablehnen, wenn das Fenster nicht fokussiert ist.

Weiter mit: [Räume und viele Handys](../rooms-and-many-phones/).
