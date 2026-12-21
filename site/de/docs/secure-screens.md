---
title: Geschützte Bildschirme
description: Warum Banking-Apps und andere FLAG_SECURE-Fenster in Ghosthands schwarz bleiben und was möglich ist.
sidebar:
  order: 16
  label: Geschützte Bildschirme
---

Manche Apps, darunter viele Banking-Apps, Passwort-Manager, Zahlungsseiten und DRM-Videoplayer, bitten Android, ihr
Fenster zu schützen. Android nennt das Flag `FLAG_SECURE`. Das System blockiert dann Screenshots, Bildschirmaufnahmen
und Bildschirmspiegelung für dieses Fenster. Auch andere Apps auf demselben Smartphone können es nicht erfassen. Das
ist eine Funktion von Android, keine Einstellung in einer App.

## Warum der Bildschirm schwarz ist

Ghosthands erfasst den Bildschirm über den Geräteserver von scrcpy und zeigt diesen Stream im Fenster. Hat das
aktive Fenster `FLAG_SECURE`, liefert Android dafür eine schwarze oder leere Oberfläche. Der Bildschirm des
Smartphones zeigt die App weiterhin normal, die gespiegelte Kachel und jeder Screenshot bleiben für das geschützte
Fenster aber schwarz oder leer. Der Rest des Bildschirms kann noch erscheinen, wenn das geschützte Fenster ihn nicht
ganz bedeckt.

Ein schwarzer Bildschirm bei Banking-, Zahlungs- oder DRM-Seiten ist deshalb zu erwarten. Die App schützt ihren
Inhalt, die Sitzung und das Smartphone sind nicht kaputt.

## Was Ghosthands tut

- Die Live-Kachel und `screenshot` zeigen das schwarze oder leere Bild, das Android liefert.
- `screen_state` meldet `secure: yes`, wenn es das Flag am aktiven Fenster lesen kann, und `unknown`, wenn es das
  nicht kann.
- Das MCP-Tool `screenshot` und der Endpunkt `screenshot` der Script-API hängen eine Warnung an (die Script-API
  schickt sie im Antwort-Header `X-Ghosthands-Warning`), wenn das aktive Fenster geschützt ist. So weiß der Agent,
  dass das Bild nicht brauchbar ist.
- `ui_tree`, `find_element` und `wait_for_element` lesen den Bedienbaum von Android. Dieser Baum kann Text,
  Ressourcen-IDs und Buttons eines geschützten Fensters enthalten, je nach App. Garantiert ist das nicht: Manche
  Apps verstecken Inhalte vor Bedienungshilfen oder blockieren sie.
- Eingabe-Tools senden weiterhin Taps, Wische, Tastatureingaben und Tasten an ein geschütztes Fenster, solange die
  App sie nicht selbst ablehnt. Cursor und Rechte-Abfragen erscheinen weiterhin in Ghosthands, aber du und der
  Agent sehen den Inhalt der App nicht im Spiegel.
- Ein Raum ist ein virtuelles Display. Manche Apps laufen darin nicht, und geschützte Fenster können dafür sorgen,
  dass der Raum auf den Hauptbildschirm zurückfällt. Siehe [Räume und viele Smartphones](../rooms-and-many-phones/).

## Was nicht möglich ist

Ghosthands umgeht `FLAG_SECURE` nicht, und es gibt keine unterstützte Einstellung in Ghosthands, adb oder scrcpy, um
die Bildschirmspiegelung für ein geschütztes Fenster einzuschalten. Die App nutzt kein Root, patcht Android nicht und
liefert keine Aufnahme-Module oder andere Umgehungen mit. Es gibt keinen zuverlässigen Weg, den Bildschirm einer
Banking-App über adb zu erfassen.

Manche Apps haben zusätzlich eigene Prüfungen neben `FLAG_SECURE`, etwa die Erkennung von Bildschirmspiegelung,
USB-Debugging oder Bedienungshilfen. Diese Apps zeigen möglicherweise eine Warnung, öffnen sich nicht oder melden
dich ab, selbst wenn Ghosthands nur den Bildschirm geöffnet hat. Dieses Verhalten kommt von der App.

## Was du tun kannst

- Nutze den Bildschirm des Smartphones für Banking, Zahlungen und andere geschützte Seiten.
- Wenn ein Agent in einer App mit geschützten Bildschirmen arbeiten soll, prüfe zuerst `screen_state`. Die Antwort
  `secure: yes` warnt den Agenten, dass Screenshots schwarz sind. Nutze `ui_tree` oder `find_element` nur, wenn die
  App lesbare Elemente freigibt, und prüfe das Ergebnis auf dem Smartphone, wenn es darauf ankommt.
- Wenn du eine Android-App entwickelst und das testen willst, setze oder entferne `FLAG_SECURE` in deinem eigenen
  Debug-Build. Prüfe, wie sich die App mit und ohne Flag verhält, bevor du es änderst.
- Verweigert eine App die Spiegelung nur wegen erkanntem USB-Debugging, schalte USB-Debugging aus, wenn du
  Ghosthands nicht nutzt. Den Schutz von `FLAG_SECURE` hebt das nicht auf.

Weiter mit: [FAQ](../faq/). Siehe auch [Sicherheit](../security/) und [Agent verbinden](../agents/).
