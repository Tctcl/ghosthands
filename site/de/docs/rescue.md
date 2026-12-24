---
title: Ein Handy mit defektem Bildschirm retten
description: Mit einer OTG-Tastatur, Sprachbefehlen, TalkBack und WLAN-Kopplung Wireless Debugging auf einem Handy mit kaputtem Bildschirm einschalten und Dateien mit Ghosthands herunterkopieren.
sidebar:
  order: 15
  label: Rettung bei defektem Bildschirm
---

Diese Anleitung ist für ein Handy, dessen Bildschirm und Touch nicht mehr funktionieren und bei dem USB-Debugging nie eingeschaltet war. Der Weg führt über die Tastatur: OTG-Tastatur anstecken, blind über den Sperrbildschirm kommen, mit Sprache und TalkBack zu den Entwickleroptionen gelangen, Wireless Debugging einschalten, über WLAN koppeln und die Dateien vom PC herunterkopieren. Kein Schritt braucht den Handybildschirm.

Ghosthands hilft beim Koppeln, beim Erkennen des Handys im Fastboot-Modus, beim Üben der Tastenfolge auf einem Emulator-Zwilling und beim Herunterkopieren der Dateien. Ghosthands umgeht keinen Sperrbildschirm, entfernt kein Google-Konto und entschlüsselt kein Handy ohne PIN, Muster oder Passwort.

:::note
Status: Die Rettungswerkzeuge sind **Gebaut, noch nicht auf echten Geräten getestet**. Das siebenstufige Rescue-Panel und das
QR-Koppeln im Connect-Assistenten sind gebaut, aber noch nicht auf echten Geräten getestet.
:::

## Was du brauchst

- Einen USB-OTG-Adapter und eine USB-Tastatur für das Handy. Eine kabelgebundene Tastatur oder eine Tastatur mit 2,4-GHz-Dongle geht am besten. Bluetooth-Tastaturen brauchen einen funktionierenden Bildschirm oder eine Sprachsteuerung zum Koppeln.
- Die PIN, das Muster oder das Passwort des Handys. Ein verschlüsseltes Handy braucht sie nach jedem Neustart. Ohne sie kommt niemand hinein.
- Einen PC mit Ghosthands und adb sowie ein USB-Kabel für die Fastboot-Prüfung.
- Handy und PC im selben WLAN, wenn du über WLAN koppeln willst.
- Optional: Mikrofon und Lautsprecher des Handys oder einen PC-Lautsprecher in der Nähe des Handys für Assistant- oder Gemini-Sprachbefehle.
- Optional: ein Android-SDK mit einem Play-Store-Systemabbild, wenn du den Weg auf dem Emulator-Zwilling von Ghosthands üben willst.

## Erste Prüfungen

1. Lade das Handy eine Weile und prüfe, ob es beim Start noch vibriert oder ein Geräusch macht.
2. Stecke die Tastatur mit dem OTG-Adapter ans Handy. Viele Handys wachen auf, wenn du eine Taste drückst. Hat die Tastatur eine Caps-Lock- oder Num-Lock-Leuchte, prüfe, ob sie angeht. Dann hat die Tastatur Strom.
3. Unter Android wecken Leertaste oder Eingabetaste das Handy oft, und die PIN mit Eingabetaste kann den Sperrbildschirm öffnen. Achte auf Vibration oder einen Bestätigungston. Viele Handys nehmen Tastatureingaben auf dem Sperrbildschirm erst an, nachdem das Handy geweckt wurde. Drück notfalls zuerst die Power-Taste.
4. Ein Mustersperre lässt sich in der Regel nicht mit der Tastatur eingeben. Nutzt das Handy ein Muster ohne PIN-Ausweichlösung, endet der Tastaturweg hier.

## Der Weg mit der OTG-Tastatur

Die genauen Bildschirme hängen von Android-Version und Hersteller ab. Geh langsam vor und nutze Vibration, Geräusche und TalkBack statt des Bildschirms.

1. **Über den Sperrbildschirm kommen.** Wecke das Handy, tippe die PIN auf der OTG-Tastatur und drück die Eingabetaste. Funktioniert der Fingerabdrucksensor noch, kannst du auch ihn nutzen.
2. **TalkBack einschalten.** Sag "Hey Google, schalte TalkBack ein" oder "Hey Google, öffne die Bedienungshilfen" und folge den gesprochenen Ansagen. Bei manchen Handys lässt sich TalkBack auch durch längeres Halten beider Lautstärketasten einschalten, das ist aber je nach Hersteller verschieden. TalkBack liest vor, was den Fokus hat, so kannst du ohne Bildschirm navigieren.
3. **Einstellungen öffnen.** Sag "Hey Google, öffne die Einstellungen" oder drück die Home-Taste und suche die Einstellungen mit TalkBack.
4. **Zu Über das Handy gehen.** Bewege dich in den Einstellungen mit Alt+Pfeil rechts und Alt+Pfeil links oder tippe im Suchfeld der Einstellungen. Öffne Über das Handy.
5. **Entwickleroptionen einschalten.** Suche unten unter Über das Handy die Build-Nummer und aktiviere sie siebenmal mit Alt+Eingabe. TalkBack sagt an, wie viele Berührungen noch fehlen. Gib die PIN ein, falls danach gefragt wird.
6. **Entwickleroptionen öffnen.** Geh zurück zu den Einstellungen, dann zu System und dann zu Entwickleroptionen. Bei manchen Handys stehen sie direkt in den Einstellungen.
7. **Wireless Debugging einschalten.** Suche Wireless Debugging und aktiviere den Schalter mit Alt+Eingabe. Dafür brauchst du Android 11 oder neuer. Handy und PC müssen im selben WLAN sein.
8. **Mit Code koppeln.** Öffne Pair with code. Das Handy zeigt eine IP-Adresse, einen Kopplungsport und einen 6-stelligen Code. Auf dem Hauptbildschirm von Wireless Debugging steht der Verbindungsport. Der Code läuft nach wenigen Minuten ab. Öffne den Dialog dann einfach neu.

### TalkBack-Tastenkürzel

TalkBack unterstützt ab Android 12 eine externe Tastatur. Die üblichen Tasten sind:

| Tasten                     | Aktion                                             |
| -------------------------- | -------------------------------------------------- |
| Alt+Pfeil rechts           | Zum nächsten Element wechseln                      |
| Alt+Pfeil links            | Zum vorherigen Element wechseln                    |
| Alt+Pfeil oben oder unten  | Lesesteuerung wechseln oder zwischen Gruppen gehen |
| Alt+Eingabe                | Das fokussierte Element aktivieren                 |
| Alt+Rücktaste oder Escape  | Zurück                                             |

Die Kürzel unterscheiden sich je nach Android-Version, Hersteller und TalkBack-Version. Prüfe in den Einstellungen von TalkBack die Seite zu den Tastenkürzeln, wenn eine Taste nichts tut. Im Übungsbildschirm des Rescue-Modus sendet Ghosthands die Tasten über die UHID-Tastatur von scrcpy, deshalb funktionieren Alt-Kürzel unabhängig vom Tastaturlayout des PCs.

### Sprachbefehle und Gemini-Hinweise

Sprache kann Apps öffnen und Einstellungsseiten starten, ist aber kein zuverlässiger Vorleser für jeden Dialog:

- Der Google Assistant auf Android folgt Befehlen wie "Hey Google, öffne die Einstellungen" oder "Hey Google, öffne die Entwickleroptionen", wenn diese Verknüpfung auf dem Handy vorhanden ist. Das Handy braucht eine Netzwerkverbindung und einen Assistant mit passender Sprache und passendem Konto.
- Gemini auf neueren Handys hat eine andere Oberfläche, fragt oft nach einer Bestätigung, kann den Bildschirm lesen und öffnet nicht jede Einstellungsseite direkt. Was mit dem Assistant ging, kann nach einem Update anders laufen.
- Manche Befehle werden abgelehnt, solange der Sperrbildschirm sichtbar ist. Komm zuerst über den Sperrbildschirm.
- Ist das Mikrofon des Handys kaputt, kann die Sprachausgabe des PCs in Ghosthands Sprachschritte über den PC-Lautsprecher in der Nähe des Handys sprechen. Die PC-Sprachausgabe ist optional und wird nur erkannt, wenn Windows PowerShell oder unter Linux espeak-ng oder spd-say vorhanden ist.
- Sprache ist eine Hilfe, keine Garantie. Die Tastaturnavigation mit TalkBack ist der Teil, den du aufnehmen und wiederholen kannst.

## Das Rescue-Panel

Der Rescue-Modus ist ein Panel mit sieben Schritten neben der Bühne in der Mitte. Es ist immer ein Schritt sichtbar, mit
seinem Prüftext, **Back** und **Next** sowie einem Fortschrittsbalken. Klick in der Liste auf einen Schritt, um direkt
dorthin zu springen.

1. **What is wrong.** Prüfe, ob das Handy lädt, auf eine Taste aufwacht und noch reagiert. Mustersperren und
   verschlüsselte Handys brauchen weiterhin die PIN oder das Passwort des Handys.
2. **Identify via fastboot.** Schalte das Handy aus, halte Power und Lautstärke runter, verbinde es per USB und klick
   auf **Identify**.
3. **Build the twin.** Erstelle den Android-Emulator-Zwilling aus dem SDK und dem Play-Store-Abbild, das zum Handy passt.
4. **Rehearse.** Nimm Tasten und Prüfpunkte auf dem Bildschirm des Zwillings in der Mitte auf.
5. **Type it on your phone.** Wähle das Handy, führe das gespeicherte Makro aus und exportiere druckbare Anweisungen.
6. **Pair over Wi-Fi.** Koppel mit IP-Adresse, Kopplungsport, 6-stelligem Code und Verbindungsport.
7. **Copy files.** Wähle Ordner unter `/sdcard`, wähle einen PC-Ordner und kopiere mit Fortschrittsanzeige.

Die Bühne in der Mitte zeigt beim Üben den Bildschirm des Zwillings und nach dem Verbinden das echte Handy. Ohne
Bildschirm zeigt sie eine Handy-Skizze mit dem aktuellen Schritt. Das Rescue-Panel nutzt denselben Code im
Hauptprozess für Koppeln, Fastboot, Emulator, Sprache und Dateikopieren wie vorher.

## Über WLAN in Ghosthands koppeln

Am einfachsten ist der Tab **Wireless** im **Connect**-Assistenten. Er zeigt einen QR-Code für das kabellose Debugging
von Android. Öffne ab Android 11 Wireless Debugging, wähle **Pair device with QR code** und scanne den Bildschirm mit
dem Handy. Ghosthands beobachtet `adb mdns services` nach dem `_adb-tls-pairing`-Dienst mit dem QR-Namen, koppelt mit
dem QR-Passwort und verbindet sich danach über `_adb-tls-connect`.

Mit Code geht es im Connect-Assistenten oder in Rescue Schritt 6:

1. Öffne in Ghosthands den Tab **Wireless** im **Connect**-Assistenten oder den Modus **Rescue**.
2. Klick in Rescue auf **Pair over Wi-Fi** oder im Connect-Assistenten auf **Use a pairing code instead**.
3. Gib die IP-Adresse vom Handy, den Kopplungsport und den 6-stelligen Kopplungscode aus Pair with code ein.
4. Gib den Verbindungsport vom Hauptbildschirm von Wireless Debugging ein. Android zeigt dort meist einen anderen Port als beim Koppeln.
5. Klick auf **Pair and connect**. Ghosthands führt `adb pair` mit einem Argument-Array und einer Zeitgrenze aus und danach `adb connect` auf dem Verbindungsport. Nach Erfolg erscheint das Handy als WLAN-Gerät in der Geräteliste.

Ghosthands merkt sich jedes WLAN-Gerät, mit dem es sich verbindet, und verbindet es bei einem Abbruch automatisch neu.
Öffne **Check connection** in der Seitenleiste oder Raster-Ansicht oder die Liste der gemerkten WLAN-Geräte im
Connect-Assistenten, um die Wiederverbindung aus- oder einzuschalten, ein Gerät zu vergessen oder die letzte
Verbindungszeit und den letzten Fehler zu sehen. Gemerkte WLAN-Geräte und die automatische Wiederverbindung sind
gebaut, aber noch nicht auf echten Geräten getestet.

Scheitert das Koppeln, prüfe ob beide Geräte im selben Netz sind, ob der Code noch gültig ist und ob du den Kopplungsport für den Code und den Verbindungsport für die Verbindung benutzt hast. Ein Router, der WLAN-Clients voneinander trennt, blockiert das.

Von Hand im Terminal gehen dieselben Schritte:

```sh
adb pair 192.168.1.20:37099 123456
adb connect 192.168.1.20:5555
```

## Das Handy im Fastboot-Modus erkennen

Modell, Codename, Bootloader-Version und Slot lassen sich ohne Bildschirm auslesen:

1. Schalte das Handy aus.
2. Halte Power und Lautstärke runter zusammen gedrückt, bis der Bootloader-Bildschirm erscheint. Android zeigt oft ein kleines Menü oder ein Logo.
3. Verbinde das Handy per USB mit dem PC und klick im Rescue-Modus auf **Identify**. Ghosthands führt `fastboot devices` und `fastboot getvar all` mit der fastboot-Datei aus, die neben adb im selben platform-tools-Ordner liegt.
4. Das Rescue-Panel zeigt das Modell für gängige Pixel-Codenamen, die Bootloader-Version und den aktuellen Slot.

Um den Bootloader zu verlassen und Android zu starten, führ `fastboot reboot` aus oder klick auf **Reboot phone**. Liegt fastboot nicht neben adb, installiere das vollständige Android SDK Platform-Tools-Paket oder setze `ADB_PATH` auf die adb aus platform-tools, damit fastboot im selben Ordner gefunden wird.

## Auf einem Emulator-Zwilling üben

Den Weg am defekten Handy aus dem Kopf zu tippen ist mühsam. Ghosthands kann einen Android-Emulator anlegen, der zur Android-Version und zum Pixel-Hardwareprofil des Handys passt:

1. Erkenne das Handy im Fastboot-Modus, damit Ghosthands den Codenamen kennt. Du kannst diesen Schritt auch überspringen und das allgemeine Pixel-Profil nutzen.
2. Installiere das passende Play-Store-Systemabbild. Fehlt es, zeigt der Rescue-Modus den genauen Befehl, zum Beispiel:

   ```sh
   sdkmanager "system-images;android-33;google_apis_playstore;x86_64"
   ```

3. Klick auf **Create and start twin**. Ghosthands findet das Android-SDK über `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `%LOCALAPPDATA%\Android\Sdk` unter Windows oder `~/Android/Sdk` unter Linux, führt `avdmanager create avd` mit dem Pixel-Profil und dem Abbild `google_apis_playstore` aus und startet den Emulator mit der Emulator-Datei.
4. Klick in **Rehearse** auf **Record** und nutze den Bildschirm des Zwillings in der Mitte mit der Tastatur. Die Tasten gehen über die UHID-Tastatur von scrcpy, die auch auf dem Sperrbildschirm funktioniert. Mit **Add checkpoint** hältst du den Text fest, den du sehen oder hören erwartest, etwa `Developer options`, und mit **Add voice step** einen Befehl wie `Hey Google, open developer options`.
5. Speichere das Makro und klick in **Type it on your phone** auf **Export instructions**, um druckbare Markdown- oder HTML-Anweisungen zu erhalten. Nimm den Ausdruck mit zum defekten Handy und tippe dieselben Tasten.

Checkpoints werden beim Ausführen eines Makros gegen den Bedienbaum des Bildschirms geprüft. Ist der erwartete Text nicht sichtbar, stoppt das Makro und meldet, welcher Schritt gescheitert ist. Sprachschritte werden auf dem PC über die Sprachausgabe gesprochen, wenn sie vorhanden ist. Sonst sagen dir die exportierten Anweisungen, was du sprechen sollst.

## Dateien herunterkopieren

Sobald das Handy per USB oder WLAN verbunden und Debugging erlaubt ist:

1. In Rescue Schritt 7, **Copy files**, nutzt du das Handy, das du in **Type it on your phone** gewählt hast.
2. Wähle Ordner wie DCIM, Pictures, Download, Documents oder WhatsApp-Medien unter `/sdcard` aus.
3. Klick auf **Choose PC folder** und wähle, wohin die Kopie soll.
4. Klick auf **Copy files off**. Ghosthands führt `adb pull` für jeden gewählten Ordner aus, zeigt den Fortschritt Ordner für Ordner und fasst am Ende die kopierten Dateien und Fehler zusammen.

Auf dem Handy wird nichts gelöscht und nichts geändert. Ghosthands führt keinen Löschbefehl aus. Große Ordner können lange brauchen. Lass das Handy verbunden und wach und den PC im selben Netz.

## Grenzen

- **Mustersperre.** Eine Tastatur kann kein Muster zeichnen. Akzeptiert das Handy nur ein Muster, funktioniert dieser Weg nicht.
- **Verschlüsselte Handys brauchen die PIN.** Android verschlüsselt Nutzerdaten standardmäßig. Nach einem Neustart braucht ein verschlüsseltes Handy die PIN, das Muster oder das Passwort, bevor Daten und Einstellungen lesbar sind. Ghosthands kann es ohne diese Angabe nicht entschlüsseln.
- **Kein Weg an einem gesperrten Handy vorbei ohne die Angabe.** Es gibt keinen unterstützten Trick an PIN, Muster, Passwort, Google-Konto oder Factory Reset Protection vorbei. Ein Zurücksetzen auf Werkseinstellungen löscht das Handy und hilft nicht beim Retten der Dateien.
- **USB-Debugging war nie an.** Der Weg braucht ein Handy, das bis Android und zu den Entwickleroptionen kommt, über Sprache und TalkBack. Startet Android nicht oder funktioniert Sprache nicht, helfen nur Reparatur- oder Datenrettungsdienste.
- **Wireless Debugging braucht Android 11 oder neuer.** Auf älterem Android aktiviere stattdessen USB-Debugging und nutze ein USB-Kabel. Auch dafür brauchst du den Bildschirm oder TalkBack, um die Abfrage zu bestätigen.
- **Manche Hersteller beschränken OTG auf dem Sperrbildschirm oder verstecken die Entwickleroptionen.** Das Ergebnis hängt vom Handy und Android-Stand ab. Ein Google Pixel hat den vorhersehbarsten Weg.
- **Sprachassistenten ändern sich.** Oberfläche, Formulierungen und Einschränkungen von Assistant und Gemini unterscheiden sich je nach Region, Sprache, Konto und Update. Behandle Sprachbefehle als optionale Hilfe.
- **Fastboot ist hier nur lesend.** Der Rescue-Modus erkennt das Handy und kann es neu starten. Er installiert keine Images, wechselt keine Slots, löscht keine Daten und umgeht keinen gesperrten Bootloader.
- **Ein defekter Bildschirm braucht trotzdem Strom und einen funktionierenden Anschluss.** Ist auch der USB-Anschluss kaputt, lädt eine kabellose Ladestation das Handy, aber OTG und adb brauchen eine funktionierende USB-Verbindung.

Weiter mit: [adb und Platform-Tools](../adb/).
