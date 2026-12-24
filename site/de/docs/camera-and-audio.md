---
title: Kamera, Mikrofon und Lautsprecher
description: "Kamera und Ton in Ghosthands unter Windows 10, Windows 11 und Linux: Handy-Kameras als virtuelle Kamera, das Handy-Mikrofon als PC-Mikrofon und Audio-Routing."
sidebar:
  order: 5
  label: Kamera, Mikrofon und Lautsprecher
---

:::caution
Status: **Gebaut, noch nicht auf echten Geräten getestet.** Der Kamera-Kern und beide Backends der virtuellen Kamera sind gebaut.
Front- und Rückkamera gleichzeitig anzuzeigen, ist auf einem Pixel 7 Pro und einem Nothing Phone (A059) getestet. Die
virtuelle Kamera unter Windows funktioniert in OBS unter Windows 11, mit einer Handy-Kamera zur Zeit. Andere
Programme und Windows 10 wurden noch nicht ausprobiert. Fehlt der Helfer, die DLL oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies
und verlinkt diese Seite.
:::

:::caution
Ton ist noch nicht auf einem echten Handy getestet. Für Ton vom Handy zum PC, etwa vom Handy-Mikrofon, brauchst du
0.1.0-alpha.5 oder neuer. Davor hat er nie funktioniert.
:::

## Was es kann

- Zeigt die vordere oder hintere Handy-Kamera live als Panel. Klick links auf das Handy und wähle eine Kamera.
  Objektiv, Auflösung, Bildrate und Ton stehen im Einstellungsmenü des Panels. Eine laufende Kamera startet mit der neuen
  Auswahl neu.
- Hat einen Nur-Ton-Modus, der das Handy als Mikrofon oder Audioquelle nutzt, ohne die Kamera zu starten.
  Mikrofon und Handy-Audio werden als eine Audioquelle gewählt, weil scrcpy einen Audiostream pro Sitzung hat.
- Nutzt das Mikrofon des Handys als virtuelles Mikrofon und kann den Handy-Lautsprecher an den PC leiten.
- Nutzt die Handy-Kamera als virtuelle Kamera, die Discord, Teams, OBS und Browser auswählen können, wenn das
  Backend der Plattform verfügbar ist. Die Namen der virtuellen Kamera und des Mikrofons enthalten das Handymodell,
  etwa `Ghosthands Camera (Pixel 7 Pro)` und `Ghosthands Microphone (Pixel 7 Pro)`.
- Wandelt die 48-kHz-Stereo-Audio des Handys in die gewählte Abtastrate (48, 44,1, 32 oder 16 kHz), Kanalzahl
  (Mono oder Stereo) und Puffergröße (40, 80 oder 160 ms) um. Die Umwandlung bleibt über ungleiche Pakete hinweg
  zusammenhängend.
- Zeigt eine Treiber-Checkliste für die aktuelle Plattform und das gewählte Handy, mit kopierbaren Befehlen und
  Links. Ghosthands führt diese Befehle nie selbst aus.

Soll die Kamera deine Webcam sein, starte sie, klick an ihrem Panel auf **Share** und wähle **Use as webcam**. Ton hat
eine eigene Seite: Klick oben auf **Audio routing**.

## Bildschirme und Kameras in OBS

Jeder Handy-Bildschirm und jede Kamera kann eine eigene Quelle in OBS sein, auch von mehreren Handys zugleich und ohne
Treiber.

1. Klick am Panel auf **Share** und wähle **Copy address for OBS**.
2. Füge in OBS eine **Browser**-Quelle hinzu und setz die Adresse als URL ein.

Solange OBS das Bild zeigt, steht **In OBS** am Panel. Die Adresse funktioniert nur auf diesem PC, und wer sie dort kennt,
kann zusehen, solange Bildschirm oder Kamera läuft. **Renew addresses** auf der Seite Audio routing macht alle alten
ungültig. Die Quelle überträgt nur das Bild, keinen Ton.

Getestet in OBS unter Windows 11 mit dem Android-Emulator (2026-12-24), noch nicht mit einem echten Handy.

## Kombinierte Kamera

Die kombinierte Kamera zeigt mehrere Bildschirme und Kameras in einem Bild. Klick an einem Panel auf **Share** und wähle
**Add to combined camera**, oder such sie in der Befehlsleiste (Strg+K). Hak an, was ins Bild soll, wähle **Side by
side**, **Grid** oder **Corner** und klick auf **Start combined camera**.

Danach kopierst du ihre Adresse für OBS oder schaltest für andere Programme **Use as webcam** ein. Als Webcam hat sie noch
niemand ausprobiert.

## Agenten und Skripte

Agenten haben fünf MCP-Tools, und die Script-API hat passende Endpunkte:

| MCP-Tool         | Script-API-Endpunkt          | Was er tut                                                       |
| ---------------- | ---------------------------- | ---------------------------------------------------------------- |
| `camera_status`  | `GET /api/v1/camera-status`  | Meldet die laufende Kamera- oder Nur-Ton-Sitzung und die Backends. |
| `start_camera`   | `POST /api/v1/start-camera`  | Startet Kamera, Nur-Ton-Modus oder beides, mit Auflösung, Bildrate und Audiooptionen. |
| `stop_camera`    | `POST /api/v1/stop-camera`   | Stoppt die laufende Kamera- oder Nur-Ton-Sitzung.             |
| `camera_picture` | `GET /api/v1/camera-picture` | Liefert ein Bild von einer laufenden Kamera. |
| `listen` | `POST /api/v1/listen` | Nimmt 1 bis 30 Sekunden vom Mikrofon oder vom Handy-Ton auf. |

Kamera und Audio fragen jeweils zuerst nach Berechtigung: vordere Kamera, hintere Kamera, Mikrofon oder Geräteaudio.
Solange eine Kamera läuft, zeigt das Panel ein Live-Zeichen. Diese Tools und Endpunkte sind gebaut, aber noch nicht auf echten Geräten getestet.

## Plattformen und Backends

Dieselben Funktionen sind für Windows 10, Windows 11 und Linux (x64) gebaut, wurden auf echter Hardware aber noch
nicht getestet. Das Backend der virtuellen Kamera hängt vom Betriebssystem ab:

- **Windows 10 und 11 (DirectShow):** Ghosthands Camera erscheint in der Kameraliste anderer Programme, so wie die
  virtuelle Kamera von OBS. Setze im Installer den Haken bei **Add the virtual camera** oder wähle in der App **Add
  virtual camera**. Administratorrechte sind nicht nötig. Starte Programme neu, die schon offen waren. Unter Windows 11
  funktioniert die Kamera in OBS; Windows 10 und andere Programme sind noch nicht ausprobiert. Die Windows-Kamera-App,
  32-Bit-Programme und als Administrator gestartete Programme sehen sie nicht.
- **Linux (v4l2loopback und ffmpeg):** Ghosthands startet `ffmpeg` als Kindprozess und schreibt in ein
  v4l2loopback-Gerät. v4l2loopback und ffmpeg installierst du selbst. Fehlt eines davon oder gibt es kein
  `/dev/videoN`-Gerät mit der Bezeichnung `Ghosthands`, nennt die Karte **Virtuelle Kamera**, was fehlt, und verlinkt
  diese Anleitung.

Audio nutzt VB-Cable von VB-Audio unter Windows und virtuelle PipeWire-Geräte unter Linux. Ghosthands bündelt oder
installiert keinen Treiber. Fehlt das Backend, nennt die Karte **Virtuelles Mikrofon**, was fehlt, und verlinkt diese
Seite.

## Audio unter Windows 10 und Windows 11: VB-Cable

VB-Cable ist Donationware: Die Nutzung ist kostenlos. Die Lizenz erlaubt anderen Apps nicht, VB-Cable mitzuliefern.
Deshalb bündelt oder installiert Ghosthands keinen Treiber. Du installierst ihn selbst. Ghosthands sucht nach dem
Gerät `CABLE Input`, um zu prüfen, ob VB-Cable installiert ist.

1. Lade das **VB-CABLE Driver Pack** von der offiziellen Seite herunter: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Entpacke die Zip-Datei.
3. Klicke mit der rechten Maustaste auf `VBCABLE_Setup_x64.exe` und starte es als Administrator.
4. Klicke auf **Install Driver**.
5. Starte Windows neu.

Danach erscheinen **CABLE Input** (Wiedergabe) und **CABLE Output** (Aufnahme) in den Windows-Soundeinstellungen. In
anderen Apps wählst du **CABLE Output** als Mikrofon aus.

## Linux: v4l2loopback, ffmpeg und PipeWire

Installiere v4l2loopback aus den Paketen deiner Distribution (zum Beispiel `v4l2loopback-dkms` unter Debian und Ubuntu
oder `v4l2loopback` unter Arch) und lade das Modul mit der Bezeichnung `Ghosthands`:

```sh
sudo modprobe v4l2loopback video_nr=10 card_label=Ghosthands exclusive_caps=1
```

Installiere `ffmpeg` aus den Paketen deiner Distribution. Ghosthands findet `ffmpeg` auf `PATH` und sucht ein
`/dev/videoN`-Gerät mit der Bezeichnung `Ghosthands`.

Für Audio nutzt Ghosthands PipeWire über `pw-cat` oder greift auf `pactl` mit einem Null-Sink zurück. Installiere die
PipeWire-Werkzeuge (zum Beispiel `pipewire-bin` unter Debian und Ubuntu oder `pipewire` unter Arch; `pactl` kommt aus
`pulseaudio-utils`). Ghosthands prüft, ob sie vorhanden sind, und zeigt sonst einen Hinweis mit einem Link zu dieser
Seite.

## Der Windows-Kamera-Helfer

Die virtuelle Windows-Kamera nutzt einen nativen Helfer (`ghosthands-camera-helper.exe`) und eine Kamera-DLL
(`ghosthands_camera_helper.dll`). Der Helfer dekodiert das Video des Handys mit dem in Windows eingebauten Decoder und
teilt die Bilder im Speicher mit der DLL, die in dem Programm läuft, das die Kamera anzeigt. Ist die Kamera des Handys
aus, zeigt das Programm Schwarz. Windows-N-Editionen brauchen das Media Feature Pack. Das Protokoll steht in
`docs/camera-helper.md` im Repository.

Von Hand fügst du die Kamera mit `ghosthands-camera-helper register` hinzu; `unregister` entfernt sie wieder. Fehlt der
Helfer oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies und verlinkt diese Seite.

Fehlt VB-Cable, v4l2loopback, ffmpeg oder eines der PipeWire-Werkzeuge, zeigt der Modus einen Hinweis mit einem Link
zu dieser Seite.
