---
title: Spiele
description: Spiele Android-Spiele vom PC aus mit Tastenbelegung, Joystick, Maussteuerung, Gamepad-Unterstützung und Profilen pro App.
sidebar:
  order: 10
  label: Spiele
---

Der Modus Games macht aus den Bedienelementen eines Smartphone-Spiels Tasten und ein Gamepad am PC. Lege Bedienelemente
über den Smartphone-Bildschirm, belege jedes mit einer Taste oder einem Gamepad-Button oder einer Achse und spiele im
Fenster. Die Eingabe geht direkt an den Touchscreen des Smartphones; sie ist deine eigene Eingabe, keine Agenten-Aktion.

:::note
Status: **Built, not yet tested on hardware.**
:::

## Bedienelemente

Jedes Bedienelement wird als Anteil des Smartphone-Bildschirms gespeichert und sitzt deshalb auf jeder Auflösung an der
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

1. Öffne **Games** und wähle links ein Gerät. Das Panel zeigt das aktuelle App-Paket, das vom Smartphone gelesen wird.
2. Drück **New profile** und gib das Paket der App (zum Beispiel `com.example.game`) und einen Namen ein. Du kannst
   auch ein vorhandenes Profil aus der Liste wählen.
3. Wechsle zu **Edit controls** und füge Tap points, Joysticks, Swipes, Mouse look oder Repeat taps hinzu.
4. Zieh ein Bedienelement auf dem Smartphone-Bildschirm, um es zu verschieben. Zieh den Kreis am Ende eines Swipes, um
   seinen Endpunkt zu verschieben. Wähle ein Element aus, um es umzubenennen, Tasten oder Gamepad-Eingaben zu binden und
   Radius, Totzone, Zeit, Empfindlichkeit oder Abstand zu ändern.
5. Wähle optional eine **Preferred orientation** für das Profil: Auto, Portrait, Landscape, Reverse portrait oder
   Reverse landscape. Sie wird auf das Smartphone angewendet, sobald das Profil im Modus Games genutzt wird.
6. Drück **Save profile**. Das Profil wird als JSON-Datei mit dem Paketnamen im Ordner `games` im Datenordner von
   Ghosthands gespeichert.

**Import profile** öffnet eine JSON-Datei, prüft sie gegen das Profil-Schema und speichert sie. **Export profile**
schreibt das gewählte Profil in eine JSON-Datei deiner Wahl. Beides nutzt Dateien auf deinem PC, ohne Netzwerk.

## Spielen

Wechsle zu **Play**. Die Bedienelemente werden blass über dem Smartphone-Bildschirm gezeichnet, damit du sie siehst,
ohne das Spiel zu verdecken. Drück die belegten Tasten oder nutze das Gamepad; aktive Elemente werden hervorgehoben.
Hat das Profil ein Mouse-look-Element, klick auf den Bildschirm, um die Maus zu sperren. **Esc** oder die belegte Taste
des Mouse-look-Elements gibt die Maussperre wieder frei.

Das Smartphone wird immer im eigenen Seitenverhältnis in die Bühne eingepasst, sodass das Video nie Panels,
Seitenleiste oder Timeline verdeckt. Die Schaltfläche **Rotate** auf der Bühne und im Games-Panel stellt das
Smartphone auf Auto, Portrait oder Landscape, die umgekehrten Varianten stehen im selben kleinen Menü. Sie nutzt die
Rotationseinstellungen von Android über adb.

Für Spiele füllt **Fullscreen** den Bildschirm nur mit der Bühne. Beweg die Maus, um die kleine Leiste zum Beenden,
Drehen und Pausieren einzublenden; Präsenz-Badges von Agenten bleiben sichtbar. **Esc** oder **F11** beendet den
Vollbildmodus. Ist im Modus Games die Maus gesperrt, gibt das erste **Esc** den Mauszeiger frei und ein zweites **Esc**
beendet den Vollbildmodus. Mit **Pop out** öffnet sich das Smartphone in einem eigenen kleinen Fenster; beim Größe
ändern bleibt das Seitenverhältnis erhalten, eine Option hält das Fenster über anderen Fenstern, und beim Schließen
kehrt die Bühne ins Hauptfenster zurück. Tasten, Gamepad-Eingabe und Agenten-Cursor funktionieren dort weiter.

Agenten werden im Modus Games nicht versteckt. Ihre Cursor, Präsenz-Badges und Rechte-Abfragen erscheinen wie gewohnt
über dem Bildschirm, und **Pause agents** (oder Strg+Alt+P) stoppt weiterhin alle Agenten. Deine eigene Spieleingabe
ist von den Agenten getrennt und funktioniert weiter, während Agenten pausiert sind.

## Grenzen

- Makros für Spielelemente und MCP-Tools für spielende Agenten gibt es noch nicht. Der Modus Games verarbeitet derzeit
  deine eigene Eingabe über Tastatur, Maus und Gamepad.
- Profile gehören zum App-Paket, nicht zum Gerät. Dasselbe Paket auf zwei Smartphones teilt sich also ein Layout.
- Ein Profil mit einem Bedienelement ohne Bindung lässt sich nicht speichern. Füge zuerst eine Taste oder
  Gamepad-Bindung hinzu.
- Mouse look braucht einen Klick auf den Smartphone-Bildschirm, um die Maus zu sperren. Ein Browser kann die Anfrage
  ablehnen, wenn das Fenster nicht fokussiert ist.

Weiter mit: [Architektur](../architecture/).
