---
title: Vergleich mit anderen Werkzeugen
description: Ein ehrlicher Vergleich von Ghosthands mit scrcpy, Vysor, Microsoft Phone Link, DroidCam, KDE Connect, Appium und mobile-mcp auf Basis ihrer offiziellen Dokumentation.
sidebar:
  order: 13
  label: Vergleich mit anderen Werkzeugen
---

Ghosthands ersetzt nicht die scrcpy-Desktop-App und ist kein Fork davon. Ghosthands bündelt
[den Geräteserver von scrcpy](https://github.com/Genymobile/scrcpy) (Version 5.1) und führt ihn auf dem Handy
aus. Dieser Server erfasst den Bildschirm und spielt Berührungs- und Tasteneingaben ein. Ghosthands ergänzt die
Desktop-App, die Agenten- und Skript-Schicht und die Sicherheitsregeln darum herum.

scrcpy stammt von Genymobile und Romain Vimont und steht unter Apache-2.0. Ghosthands nennt es in seiner NOTICE-Datei
und legt die Lizenz den Releases bei. Der festgepinnte Server wird vor der Nutzung gegen einen SHA-256-Hash geprüft.

## Was scrcpy besser macht

- **Es ist leichter.** scrcpy ist ein kleines natives Programm. Ghosthands ist eine Electron-App, deshalb ist der
  Download größer und der Speicherbedarf höher. Wenn du nur einen Spiegel brauchst und keinen grafischen Agenten-Hub,
  ist scrcpy das kleinere Werkzeug.
- **Es hat mehr Video-Optionen.** scrcpy bietet viele Schalter für Videogröße, Bitrate, Codec, Zuschneiden,
  Aufnahme und mehr. Ghosthands zeigt den Bildschirm im eigenen Fenster mit einfacheren Steuerelementen. Es nimmt
  Bildschirmvideos in der App auf und filmt mit der Handy-Kamera, aber scrcpy hat weiterhin mehr Video-Einstellungen.
- **Es ist ein ausgereiftes Kommandozeilen- und Desktop-Werkzeug.** Das ist praktisch, wenn du Schalter, Skripte um
  scrcpy herum oder ein schlankes Fenster bevorzugst.

## Was Ghosthands hinzufügt

| Funktion | Stand | Was es bedeutet |
| -------- | ----- | --------------- |
| Handy vom PC aus bedienen | Teilweise getestet | Live-Bildschirm, Tippen, Scrollen, Tastatureingabe und Zwischenablage sind auf einem Pixel 7 Pro, einem Nothing Phone (A059) und dem Android-Emulator getestet (2026-12-21). Die Buttons Back, Home und Recents sind gebaut, aber noch nicht auf echten Geräten getestet. |
| Agenten über MCP | Teilweise getestet | MCP auf `127.0.0.1`, mit Agentennamen, Farben, Cursorn, Rechte-Abfragen, Pause und Aktionsprotokoll. Auf dem Android-Emulator getestet (2026-12-21): Verbindung und Rechte-Abfrage. Auf einem Pixel 7 Pro getestet: Cursor, `phone_act`, Fragen, die Chat-Seitenleiste und Regler pro Agent. Unter Windows 11 getestet: Übernehmen und die Taskleiste mit Live-Fenster. Ein Browser, den Ghosthands startet, und Programme unter Windows sind ebenfalls getestet. Alle Agenten auf einmal pausieren, das Aktionsprotokoll und viele Agenten-Tools sind gebaut, aber noch nicht auf echten Geräten getestet. |
| Kein Shell-Tool | Gebaut, noch nicht auf echten Geräten getestet | Agenten bekommen feste Tools, keinen rohen Shell-Zugriff. |
| Makros | Teilweise getestet | Auf einem Pixel 7 Pro und unter Windows 11 (2026-12-30) getestet, in einem Browser und in einem kleinen Testprogramm: Schritte auf Handys, in Browsern und in Programmen aus der **Macros**-Seitenleiste aufzeichnen, bearbeiten und starten, die letzten Schritte eines Agenten speichern, Platzhalter für Passwörter, Stop und Übernehmen. Zeitpläne sind in einem Browser getestet. Makros auf mehreren Handys zugleich sind gebaut, aber noch nicht auf Hardware getestet. |
| Script-API | Gebaut, noch nicht auf echten Geräten getestet | Lokale HTTP-API auf `127.0.0.1` für Cron-Jobs, Skripte und CI. |
| TypeScript- und Python-SDKs | Gebaut, noch nicht auf echten Geräten getestet, nicht veröffentlicht | Typisierte Clients für die Script-API. Beide haben Makro-Methoden. Das TypeScript-Paket ergänzt `ghosthands-run`, das gespeicherte Makros und SDK-Testdateien ausführt und JUnit-XML schreibt. Bis sie auf npm und PyPI sind, installierst du sie aus dem Repository. |
| Spiele | Gebaut, noch nicht auf echten Geräten getestet | Tasten-, Maus- und Gamepad-Zuordnung für Handy-Spiele, mit einem Profil pro App. Agenten können dieselbe Steuerung nutzen. Auf dem Android-Emulator getestet (2026-12-24). |
| Kamera-, Mikrofon- und Lautsprecher-Modus | Teilweise getestet | Front- und Rückkamera gleichzeitig und die Handy-Kamera als Webcam in OBS unter Windows 11 sind auf einem Pixel 7 Pro und einem Nothing Phone (A059) getestet. Die Profi-Kamera (jedes Objektiv hinten, ISO, Belichtungszeit, Fokus und Weißabgleich von Hand, RAW-Fotos, Serien, Belichtungsreihen und Video in 4K mit 60 Bildern pro Sekunde) ist auf einem Pixel 7 Pro getestet. Live-Vorschau, Nur-Ton-Modus, Gerätenamen, Optionen für Abtastrate, Kanäle und Puffer, die Treiber-Checkliste, die virtuelle Linux-Kamera (v4l2loopback mit ffmpeg), das virtuelle Mikrofon, das Handy als Lautsprecher, das Ton-Steckfeld und Audio über VB-Cable unter Windows und PipeWire unter Linux sind gebaut, aber noch nicht auf echten Geräten getestet. Die virtuelle Kamera unter Windows funktioniert in OBS unter Windows 11; Windows 10 und andere Programme sind noch nicht ausprobiert. |
| Kamera- und Audio-Steuerung für Agenten und Skripte | Gebaut, noch nicht auf echten Geräten getestet | MCP-Tools und Script-API-Endpunkte `camera_status`, `start_camera`, `stop_camera`, `camera_picture`, `camera_lenses`, `set_camera`, `take_photo`, `record_camera`, `listen` und `transcribe`, auch im Nur-Ton-Modus, mit Rechte-Abfragen. Kamerabilder und 30 Sekunden Ton sind auf dem Android-Emulator getestet (2026-12-24). |
| Viele Handys | Gebaut, noch nicht auf echten Geräten getestet | Mehrere Handys nebeneinander auf einer Arbeitsfläche, ein Makro oder deine eigene Eingabe auf allen angehakten Bildschirmen und Räume, in denen ein Agent ein virtuelles Display statt des Hauptbildschirms bekommt. |
| Verbindungsprüfung, Gerätezustand und gemerktes WLAN | Teilweise getestet | Gemerkte WLAN-Handys werden wiedergefunden, wenn sich ihre Adresse ändert, getestet auf einem Nothing Phone (A059). Verbindungsdiagnose mit nächsten Schritten, Zustand pro Gerät (Verbindung, Bildschirm und Akku) und automatische Wiederverbindung sind gebaut, aber noch nicht auf echten Geräten getestet. |
| Rettung und WLAN | Gebaut, noch nicht auf echten Geräten getestet | Über WLAN koppeln und verbinden, ein Handy im Fastboot erkennen, den Weg bei totem Display am Emulator üben, mit gespeicherter PIN entsperren und Dateien herunterkopieren. |
| Benannte Tokens, dauerhafte Freigaben, QA-Werkzeuge und Zwischenablage für Agenten | Gebaut, noch nicht auf echten Geräten getestet | Benannte Tokens mit eigener Farbe und verifiziertem Status, gemerkte Freigaben pro Gerät zum Widerrufen, Element-Suche und Warten, Installieren und Leeren, begrenztes logcat sowie Zugriff auf die Zwischenablage des Handys mit eigener Berechtigung. |
| Kamerabilder und Ton für Agenten | Gebaut, noch nicht auf echten Geräten getestet | Ein Bild von einer laufenden Kamera oder bis zu 30 Sekunden Ton, wenn du es erlaubst. Auf dem Android-Emulator getestet (2026-12-24). |
| OBS-Ausgabe | Gebaut, noch nicht auf echten Geräten getestet | Eine Browser-Quelle für jeden Handy-Bildschirm und jede Kamera und eine kombinierte Kamera, ohne Treiber. Nur Bild. In OBS unter Windows 11 mit dem Android-Emulator getestet (2026-12-24). |
| stdio-Brücke | Gebaut, noch nicht auf echten Geräten getestet | Lässt MCP-Clients, die nur lokale Befehle starten, sich mit der laufenden App verbinden. |

Die Kurzfassung: scrcpy ist leichter und hat mehr Video-Optionen. Ghosthands fügt Agenten auf Handys, in Browsern und
in Windows-Programmen, Rechte, Makros, Skripte, die Script-API, eine Arbeitsfläche für mehrere Handys, Kamera und Ton,
Spielsteuerung und Rettung hinzu. iPhone wird nicht unterstützt: Ghosthands funktioniert nur mit Android-Handys und
Android-Emulatoren.

## Vollständiger Vergleich

Die Tabelle wurde am 2026-12-21 aus der offiziellen Dokumentation der Werkzeuge zusammengestellt. Escrcpy,
QtScrcpy und Pinky kamen am 2026-12-23 dazu. Die Antworten von Ghosthands selbst wurden am 2026-12-30 aktualisiert. Die
Quellen stehen unten.

- **Ja:** in der kostenlosen oder Standardversion verfügbar.
- **Teilweise:** eingeschränkt, plattformspezifisch, gebaut aber auf echter Hardware ungetestet oder noch nicht
  veröffentlicht.
- **Bezahlt:** nur in einer bezahlten Stufe verfügbar.
- **Nein:** nicht angeboten oder in den geprüften offiziellen Quellen nicht gefunden.

Bei Ghosthands zählt **Teilweise** gebaute, aber noch nicht auf echten Geräten getestete Funktionen als teilweise, ebenso wie
Funktionen, die nur teilweise verfügbar oder noch nicht veröffentlicht sind.

| Funktion | Ghosthands | scrcpy | Escrcpy | QtScrcpy | Pinky | Vysor | Microsoft Phone Link | DroidCam | KDE Connect | Appium | mobile-mcp |
| -------- | ---------- | ------ | --- | --- | --- | ----- | -------------------- | -------- | ----------- | ------- | ---------- |
| Preis und Lizenz | Ja. Kostenlos, MIT-Lizenz. Alpha-Installer gibt es auf GitHub Releases, Pakete kommen mit 1.0. | Ja. Kostenlos, Apache-2.0. | Teilweise. Kostenlos, Apache-2.0; einige erweiterte Funktionen stecken in der bezahlten Erweiterung EscrcpyX. | Ja. Kostenlos, Apache-2.0. | Ja. Kostenlos, Apache-2.0. Pre-Alpha. | Teilweise. Kostenlose Stufe; Pro ist bezahlt (monatlich, jährlich oder lebenslang). Proprietär. | Ja. Kostenlos mit Windows 10 oder 11. Proprietär. | Teilweise. Kostenlose Standardauflösung; HD und Pro sind bezahlt. Proprietär. | Ja. Kostenlos und Open Source, GPL-2.0-or-later. | Ja. Kostenlos, Apache-2.0. | Ja. Kostenlos, Apache-2.0. Optionaler bezahlter Cloud-Dienst. |
| Open Source | Ja. MIT. | Ja. Apache-2.0. | Teilweise. Apache-2.0; die Erweiterung EscrcpyX ist privat. | Ja. Apache-2.0. | Ja. Apache-2.0. | Nein. Proprietär. | Nein. Proprietär. | Nein. Proprietär. | Ja. GPL-2.0-or-later. | Ja. Apache-2.0. | Ja. Apache-2.0. |
| Windows, Linux und macOS | Teilweise. Windows 10, 11 und Linux (x64). macOS noch nicht gebaut. | Ja. Linux, Windows und macOS. | Ja. Windows, macOS und Linux. | Ja. Windows, macOS und Linux. | Ja. Windows, macOS und Linux. | Ja. Windows, macOS, Linux und Web. | Teilweise. Nur Windows 10 und 11. | Teilweise. Windows 10, 11 und Linux-Client. Kein macOS-Client. | Ja. Desktop-Apps für Windows, macOS und Linux sowie Handy-Apps für Android und iOS. | Ja. Plattformübergreifender Server. iOS-Treiber braucht macOS und Xcode. | Teilweise. Android unter Windows, Linux und macOS. iOS braucht macOS und Xcode. |
| Bildschirm spiegeln und steuern | Ja. Live-Bildschirm, Maus, Tastatur und ausdrückliche Tasten für die Zwischenablage. Getestet auf einem Pixel 7 Pro, einem Nothing Phone (A059) und dem Android-Emulator, 2026-12-21. | Ja. Spiegelt und steuert Android über USB oder TCP/IP. | Ja. Spiegelt und steuert Android, baut auf scrcpy auf. | Ja. Spiegelt und steuert Android, baut auf scrcpy auf. | Ja. Android 10 bis 17 und iPhones ab iOS 16. | Ja. Spiegelt und steuert Android und iOS. | Teilweise. Phone screen auf unterstützten Android-10+-Geräten mit Link zu Windows. | Nein. Nur Kamera-Bild; kein Bildschirmspiegeln. | Nein. Nicht angeboten; kein Bildschirmspiegeln dokumentiert. | Nein. Automatisierungs-Framework; kein Live-Spielfenster. | Teilweise. Screenshots, Bedienbaum und Eingabe-Tools. Live-Fenster über ein Claude-Code-Plugin, kein Desktop-Spiegel. |
| Tastatur und Zwischenablage | Ja. Tastatur und Maus; ausdrückliche Tasten für Zwischenablage mit Ctrl+C, Ctrl+V und Ctrl+X. Getestet auf einem Pixel 7 Pro und dem Android-Emulator, 2026-12-21. | Ja. Tastatur und Maus; Kopieren und Einfügen in beide Richtungen. | Ja. Tastatur und Maus; die Doku beschreibt Kopieren und Einfügen von scrcpy. | Ja. Tastatur und Maus; Kopieren und Einfügen in beide Richtungen. | Teilweise. Tastatur und Maus; Kopieren vom Handy auf den PC nicht gefunden. | Ja. Tastatur und Maus; Kopieren und Einfügen in beide Richtungen. | Teilweise. Maus- und Tastatursteuerung; geräteübergreifendes Kopieren und Einfügen nur auf ausgewählten Geräten. | Nein. Nicht angeboten. | Teilweise. Zwischenablage-Plugin; ab Android 10 ist automatisches Lesen eingeschränkt, Senden geht daher von Hand oder braucht Root. Virtuelle Eingabe steuert den PC vom Handy, nicht umgekehrt. | Teilweise. Texteingabe und Zwischenablage-Befehle über WebDriver; keine interaktive Spiegel-Tastatur. | Ja. Tippt Text, drückt Tasten und liest oder ersetzt die Geräte-Zwischenablage. |
| Audio-Weiterleitung | Teilweise. Gebaut, auf echter Hardware ungetestet. Mikrofon- und Geräteaudio über VB-Cable unter Windows oder PipeWire unter Linux. | Ja. Ab Android 11 standardmäßig. Mikrofonquelle verfügbar. | Ja. Ab Android 11, über scrcpy. | Teilweise. Über sndcpy, ab Android 10. | Nein. Nicht dokumentiert. | Bezahlt. Audio-Spiegelung in Vysor Pro. Android 10+ oder iOS. | Teilweise. Audio-Player für Medien des verknüpften Geräts; kein allgemeiner Bildschirm-Audiostream dokumentiert. | Teilweise. Audioaufnahme vom Handy-Mikrofon; keine Wiedergabe von Geräteaudio. | Nein. Mediensteuerung und Lautstärke, keine Audio-Weiterleitung. | Nein. Nicht angeboten. | Nein. Nicht angeboten. |
| Handy-Kamera als Webcam | Teilweise. Die virtuelle Kamera unter Windows funktioniert in OBS unter Windows 11, mit einer Kamera zur Zeit, getestet mit einem Pixel 7 Pro und einem Nothing Phone (A059); Windows 10 und andere Programme sind noch nicht ausprobiert. Die Profi-Kamera ist auf einem Pixel 7 Pro getestet. Virtuelle Linux-Kamera gebaut, auf echter Hardware ungetestet. | Teilweise. Kamera-Spiegelung ab Android 12. Webcam über V4L2 nur unter Linux. | Teilweise. Zeigt die Handykamera in einem Fenster; keine eigene virtuelle Webcam dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht angeboten. | Ja. Verbundene Kamera unter Windows 11. Android 10+ und Link zu Windows 1.24022+. | Ja. Hauptfunktion. Standardauflösung kostenlos; HD bezahlt. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. |
| Handy-Mikrofon als PC-Mikrofon | Teilweise. Gebaut, auf echter Hardware ungetestet. Braucht VB-Cable unter Windows oder PipeWire unter Linux, von dir installiert. | Teilweise. Nimmt das Handy-Mikrofon mit `--audio-source=mic` auf; kein eingebautes virtuelles Mikrofon. | Nein. Das Mikrofon ist als Audioquelle wählbar; kein virtuelles Mikrofon dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht angeboten. | Ja. Audioaufnahme vom Handy-Mikrofon. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. |
| Spiel-Tastenbelegung und Gamepad | Teilweise. Tasten, Maus und Gamepad mit einem Profil pro App. Läuft auf dem Android-Emulator, auf einem echten Handy noch nicht getestet. | Teilweise. Gamepad-Simulation und Tastatur- oder Mauseingabe; keine Spiel-Tastenbelegungsprofile. | Ja. Tastenbelegung für Berührung, Joystick und Wischen, dazu eine Gamepad-Einstellung. | Ja. Tastenbelegung über Skriptdateien. | Nein. Nicht dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nur Maus und Tastatur; manche Spiele reagieren möglicherweise nicht. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. |
| Makros | Teilweise. Auf einem Pixel 7 Pro und unter Windows 11 (2026-12-30) getestet, in einem Browser und in einem kleinen Testprogramm; Zeitpläne in einem Browser getestet. Schritte auf Handys, in Browsern und in Programmen aus der **Macros**-Seitenleiste aufzeichnen, bearbeiten und starten, über MCP oder über die Script-API. | Nein. Nicht angeboten. | Ja. Visuelle Automatisierung Schritt für Schritt mit Bilderkennung und geplanten Aufgaben. | Nein. Nicht dokumentiert. | Teilweise. Geplante Aufgaben, die ein KI-Modell ausführt; kein Makro-Rekorder dokumentiert. | Nein. Nicht dokumentiert. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Run Commands führt nur vordefinierte Befehle auf dem PC aus. | Nein. Kein Makro-Recorder; Tests sind Code. | Teilweise. Mehrere Tool-Schritte in einem Aufruf; keine gespeicherte Makro-Bibliothek. |
| Script-API und SDKs | Teilweise. Lokale HTTP-Script-API gebaut, auf echter Hardware ungetestet. TypeScript- und Python-SDKs sind im Repository, nicht auf npm oder PyPI veröffentlicht. | Nein. Nur Kommandozeilen-Schalter; keine API und kein SDK. | Nein. Führt Skripte auf Geräten aus; Steuerung über die Kommandozeile ist als in Arbeit markiert. | Nein. Nicht dokumentiert. | Teilweise. Skripte können sich über MCP verbinden; kein SDK dokumentiert. | Nein. Nur MCP und eingebetteter Viewer; keine Script-API und kein SDK dokumentiert. | Nein. Nicht angeboten. | Nein. Nur Kommandozeilenoptionen des Windows-Clients; kein SDK. | Nein. Keine Script-API und kein SDK dokumentiert. | Ja. W3C-WebDriver-API und offizielle Java-, Python-, Ruby- und .NET-Clients. | Teilweise. MCP-Server plus Begleit-CLI mobilecli mit JSON-RPC-API und mobilewright-Testbibliothek. |
| KI-Agenten-Unterstützung (MCP) | Teilweise. Auf dem Android-Emulator getestet (2026-12-21): Verbindung und Rechte-Abfrage. Unter Windows 11 getestet (2026-12-30): Browser-Steuerung, ein eigener Tab in Firefox und Programme mit einem kleinen Testprogramm. MCP-Server auf 127.0.0.1:47110 mit Token; viele Tools, benannte Tokens und die stdio-Brücke sind gebaut, aber noch nicht auf Hardware getestet. | Nein. Kein eingebauter MCP-Server. | Teilweise. Eingebauter KI-Assistent auf MCP-Basis; Anbindung anderer Agenten nicht gefunden. | Nein. Nicht dokumentiert. | Ja. MCP-Server für Claude Code, Codex, Cursor und andere. | Bezahlt. MCP-Server in der Desktop-App, nur Vysor Pro. Eine geheime URL für alle Geräte. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Kein eingebauter MCP-Server. | Ja. Offizieller Appium-MCP-Server, vom Appium-Team gepflegt. | Ja. MCP-Server für Android und iOS. Optionales Bearer-Token im HTTP-Modus. |
| Sichtbare Agenten-Aktionen und Rechte | Teilweise. Getestet: Rechte-Abfrage auf dem Android-Emulator (2026-12-21); Agenten-Cursor und Aktivitätsliste auf einem Pixel 7 Pro und unter Windows 11, Übernehmen und die Taskleiste mit Live-Fenster unter Windows 11 (2026-12-30). Alle pausieren mit Ctrl+Alt+P und ein Aktionsprotokoll sind gebaut, aber noch nicht auf Hardware getestet. Kein Shell-Tool. | Nein. Nicht angeboten. | Nein. Nicht dokumentiert. | Nein. Nicht angeboten. | Ja. Live-Ansicht, Bestätigung riskanter Schritte, Übernehmen, Alles stoppen und ein Protokoll jedes Schritts. | Nein. Keine Bildschirm-Cursor oder Bestätigung pro Aktion dokumentiert. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Keine eingebauten Cursor oder Bestätigungsabfragen. | Nein. Keine Bildschirm-Cursor oder Bestätigungsabfragen; optionales Bearer-Token im HTTP-Modus. |
| Viele Handys gleichzeitig | Teilweise. Mehrere Handys nebeneinander auf einer Arbeitsfläche, mit einem Makro oder deiner eigenen Eingabe auf allen angehakten Bildschirmen. Gebaut, noch nicht auf echten Geräten getestet. | Teilweise. Ein Handy pro Fenster; mehr Instanzen mit `--serial` starten. | Ja. Mehrere Geräte in einem Fenster, mit gemeinsamer Eingabe. | Ja. Gruppensteuerung. | Ja. Ansicht aller verbundenen Handys. | Teilweise. Ein MCP-Server listet alle verbundenen Geräte; Pro zeigt alle Android-Displays. | Teilweise. Verknüpft mehrere Android-Geräte und wechselt zwischen ihnen; nicht nebeneinander. | Ja. Windows-Client verbindet bis zu 3 Handys gleichzeitig. | Teilweise. Kann mehrere Geräte koppeln und zwischen ihnen wechseln; kein Raster oder parallele Steuerung dokumentiert. | Ja. Parallele Server-Prozesse und Treiber-Sitzungen. | Teilweise. Listet mehrere Geräte; kein Raster oder parallele Steuerung dokumentiert. |
| Virtuelle Displays | Teilweise. Räume gebaut, auf echter Hardware ungetestet. Fällt auf den Hauptbildschirm zurück, wenn eine App ablehnt. | Ja. Mit `--new-display`. | Ja. Über den virtuellen Bildschirm von scrcpy. | Nein. Nicht dokumentiert. | Teilweise. Versteckter zweiter Bildschirm für Agenten ab Android 13. | Teilweise. Pro spiegelt alle Android-Displays; keine Erstellung virtueller Displays dokumentiert. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. | Nein. Nicht angeboten. |
| Offline und ohne Konto | Ja. Lokale App, kein Konto. Unter Windows ist der adb-Download mit einem Klick gebaut, aber noch nicht auf echten Geräten getestet; Linux nutzt dein installiertes adb. | Ja. Kein Konto, keine Werbung, kein Internet nötig. | Ja. Läuft über USB oder das lokale Netz; kein Konto gefunden. | Ja. Läuft über USB oder das lokale Netz; kein Konto gefunden. | Teilweise. Kein Konto. Anonyme Nutzungsstatistik ist standardmäßig an und abschaltbar. | Teilweise. Kostenloses USB-Spiegeln läuft lokal; Pro-Lizenz hängt an einem Vysor-Konto. | Nein. Braucht ein Microsoft-Konto auf beiden Geräten und dasselbe WLAN. | Ja. Lokales WLAN oder USB; kein Konto für die kostenlose Version. Pro über den App-Store gekauft. | Ja. Funktioniert im lokalen Netzwerk, kein Konto. | Ja. Läuft lokal; kein Konto. Cloud-Dienste optional. | Teilweise. Läuft lokal, kein Konto. Anonyme Telemetrie standardmäßig an, abschaltbar; Cloud-Dienst optional. |
| Datenrettung bei defektem Bildschirm | Teilweise. Gebaut, noch nicht auf echten Geräten getestet. Sieben geführte Schritte: Erkennen im Fastboot, Üben am Emulator-Zwilling, WLAN-Kopplung und Herunterkopieren von Dateien, ohne den Sperrbildschirm zu umgehen. | Nein. Kein Rettungsmodus. Braucht USB-Debugging und Autorisierung; OTG steuert ohne USB-Debugging, spiegelt aber nicht. | Nein. Nicht dokumentiert. | Nein. Nicht dokumentiert. | Nein. Kann ein Handy mit gespeicherter PIN entsperren; keine Rettung bei defektem Display dokumentiert. | Nein. Kein Rettungsmodus. Braucht USB-Debugging oder Entwicklermodus und Bestätigung auf dem Handy. | Nein. Kein Rettungsmodus. Koppeln braucht den Handy-Bildschirm an und einen QR-Scan oder Code. | Nein. Nur Kamera-Stream. | Nein. Braucht die Handy-App und einen funktionierenden Bildschirm zum Koppeln; keine Rettungs- oder Spiegel-Funktion dokumentiert. | Nein. Keine Rettungsfunktion; braucht ein funktionierendes, autorisiertes Gerät. | Nein. Keine Rettungsfunktion; braucht adb oder Xcode und ein autorisiertes Gerät. |

## Quellen

Die Fakten stammen vom 2026-12-21 und 2026-12-23 aus diesen offiziellen Seiten und Dokumentationen. Fehlt eine Funktion in der
Tabelle, wurde sie in diesen Quellen nicht gefunden; das schließt Erweiterungen von Drittanbietern nicht aus.

- **Ghosthands:** [Architektur](../architecture/) und die Seiten in dieser Dokumentation. Die
  [Website](https://ghosthands.top/de/compare/) zeigt dieselbe Tabelle.
- **Escrcpy:** [README](https://github.com/viarotel-org/escrcpy) und
  [Anleitung](https://github.com/viarotel-org/escrcpy/tree/main/docs/en/guide).
- **QtScrcpy:** [README](https://github.com/barry-ran/QtScrcpy).
- **Pinky:** [README](https://github.com/DIYgod/pinky) und [MCP](https://github.com/DIYgod/pinky/blob/main/docs/mcp.md).
- **KDE Connect:** [KDE UserBase-Wiki](https://userbase.kde.org/KDEConnect), [offizielle Seite](https://kdeconnect.kde.org/)
  und [Android-Repository](https://invent.kde.org/network/kdeconnect-android).
- **scrcpy:** [README](https://github.com/Genymobile/scrcpy),
  [Audio](https://github.com/Genymobile/scrcpy/blob/master/doc/audio.md),
  [Kamera](https://github.com/Genymobile/scrcpy/blob/master/doc/camera.md),
  [V4L2](https://github.com/Genymobile/scrcpy/blob/master/doc/v4l2.md),
  [Gamepad](https://github.com/Genymobile/scrcpy/blob/master/doc/gamepad.md),
  [virtuelles Display](https://github.com/Genymobile/scrcpy/blob/master/doc/virtual-display.md) und
  [FAQ](https://github.com/Genymobile/scrcpy/blob/master/FAQ.md).
- **Vysor:** [Produktseite](https://www.vysor.io/), [Doku](https://docs.vysor.io/),
  [Vysor Pro](https://docs.vysor.io/pro.html), [FAQ](https://docs.vysor.io/faq.html),
  [Audio](https://docs.vysor.io/manual/audio.html),
  [Kopieren und Einfügen](https://docs.vysor.io/manual/copy-paste.html) und
  [MCP](https://docs.vysor.io/manual/mcp.html).
- **Microsoft Phone Link:** [Sync-Seite](https://www.microsoft.com/en-us/windows/sync-across-your-devices),
  [Anforderungen](https://support.microsoft.com/en-us/windows/apps/phonelink/phone-link-requirements-and-setup),
  [unterstützte Geräte](https://support.microsoft.com/en-us/windows/apps/phonelink/supported-devices-for-phone-link-experiences),
  [Phone screen](https://support.microsoft.com/en-us/windows/apps/phonelink/setting-up-and-using-phone-screen-in-the-phone-link),
  [Handy-Kamera als Webcam](https://support.microsoft.com/en-us/windows/apps/phonelink/use-your-mobile-device-s-camera),
  [FAQ](https://support.microsoft.com/en-us/windows/apps/phonelink/frequently-asked-questions-about-the-phone-link) und
  [Kopieren und Einfügen](https://support.microsoft.com/en-us/windows/apps/phonelink/seamlessly-transfer-content-between-your-devices).
- **DroidCam:** [klassische Seite](https://www.dev47apps.com/), [aktuelle App](https://droidcam.app/),
  [Hilfe und FAQ](https://www.dev47apps.com/droidcam/help/),
  [HD-Modus](https://www.dev47apps.com/droidcam/hd-mode/) und
  [Verbindung](https://www.dev47apps.com/droidcam/connect/).
- **Appium:** [Doku](https://appium.io/docs/en/latest/), [Repository](https://github.com/appium/appium),
  [Tools](https://appium.io/docs/en/latest/ecosystem/tools/),
  [Appium MCP](https://github.com/appium/appium-mcp),
  [Zwischenablage setzen](https://appium.github.io/appium.io/docs/en/commands/device/clipboard/set-clipboard/) und
  [UiAutomator2-Endpunkte](https://appium.github.io/appium-uiautomator2-driver/latest/reference/endpoints/).
- **mobile-mcp:** [Repository](https://github.com/mobile-next/mobile-mcp).

## Gleiche Basis, andere Ziele

Beide Werkzeuge brauchen adb und USB-Debugging auf dem Android-Handy, und keines braucht Root. Beide nutzen
scrcpy-server auf dem Handy, deshalb brauchst du für Ghosthands weiterhin kein installiertes scrcpy.

scrcpy will ein kleines, fokussiertes Werkzeug zum Spiegeln und Steuern sein. Ghosthands will ein Hub sein, in dem du
das Handy selbst nutzt, Makros und Skripte laufen lässt und Agenten handeln lässt, während du zusiehst. Diese
zusätzliche Schicht macht Ghosthands schwerer.

## Was soll ich nutzen?

Nimm **scrcpy**, wenn du vor allem einen leichten Spiegel mit vielen Video-Optionen und ohne Agenten-Funktionen
willst. Nimm **Ghosthands**, wenn du eine Desktop-App für Windows oder Linux mit Live-Bildschirm, Agenten über MCP,
Rechten, Cursorn, Makros und Script-API willst und mit einer Electron-App einverstanden bist. Du kannst scrcpy für
andere Aufgaben installiert lassen; Ghosthands nutzt deine scrcpy-Installation nicht.

Weiter mit: [FAQ](../faq/). Siehe auch [Agent verbinden](../agents/) und [Sicherheit](../security/).
