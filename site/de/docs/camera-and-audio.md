---
title: Kamera, Mikrofon und Lautsprecher
description: "Kamera- und Audio-Modus für Ghosthands unter Windows 10, Windows 11 und Linux: Smartphone-Kameras als virtuelle Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing."
sidebar:
  order: 5
  label: Kamera, Mikrofon und Lautsprecher
---

:::caution
Status: **Built, not yet tested on hardware.** Der Kamera-Kern und beide Backends der virtuellen Kamera sind gebaut.
Front- und Rückkamera gleichzeitig live sind auf einem Pixel 7 Pro und einem Nothing Phone (A059) getestet. Die
virtuelle Kamera unter Windows funktioniert noch nicht: Andere Programme können das Smartphone nicht als Webcam
nutzen. Ton wurde noch nicht auf echter Hardware getestet. Fehlt der Helfer, die DLL oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies
und verlinkt diese Seite.
:::

## Was der Modus tut

- Zeigt im Modus Kamera und Audio eine Live-Vorschau der vorderen oder hinteren Smartphone-Kamera. Wähle Smartphone,
  Kamera, Auflösung, Bildrate, Mikrofon und die Option für den Smartphone-Lautsprecher.
- Hat einen Audio-only-Modus, der das Smartphone als Mikrofon oder Audioquelle nutzt, ohne die Kamera zu starten.
  Mikrofon und Smartphone-Audio werden als eine Audioquelle gewählt, weil scrcpy einen Audiostream pro Sitzung hat.
- Nutzt das Mikrofon des Smartphones als virtuelles Mikrofon und kann den Smartphone-Lautsprecher an den PC leiten.
- Nutzt die Smartphone-Kamera als virtuelle Kamera, die Discord, Teams, OBS und Browser auswählen können, wenn das
  Backend der Plattform verfügbar ist. Die Namen der virtuellen Kamera und des Mikrofons enthalten das Handymodell,
  etwa `Ghosthands Camera (Pixel 7 Pro)` und `Ghosthands Microphone (Pixel 7 Pro)`.
- Wandelt die 48-kHz-Stereo-Audio des Smartphones in die gewählte Abtastrate (48, 44,1, 32 oder 16 kHz), Kanalzahl
  (Mono oder Stereo) und Puffergröße (40, 80 oder 160 ms) um. Die Umwandlung bleibt über ungleiche Pakete hinweg
  zusammenhängend.
- Zeigt eine Treiber-Checkliste für die aktuelle Plattform und das gewählte Smartphone, mit kopierbaren Befehlen und
  Links. Ghosthands führt diese Befehle nie selbst aus.

Der Modus zeigt immer zwei Statuskarten: **Virtuelle Kamera** und **Virtuelles Mikrofon**. Jede sagt, ob das Backend
verfügbar ist, warum nicht, wenn es fehlt, und verlinkt diese Anleitung.

## Agenten und Skripte

Agenten haben drei MCP-Tools, und die Script-API hat passende Endpunkte:

| MCP-Tool         | Script-API-Endpunkt          | Was er tut                                                       |
| ---------------- | ---------------------------- | ---------------------------------------------------------------- |
| `camera_status`  | `GET /api/v1/camera-status`  | Meldet die laufende Kamera- oder Audio-only-Sitzung und die Backends. |
| `start_camera`   | `POST /api/v1/start-camera`  | Startet Kamera, Audio-only-Modus oder beides, mit Auflösung, Bildrate und Audiooptionen. |
| `stop_camera`    | `POST /api/v1/stop-camera`   | Stoppt die laufende Kamera- oder Audio-only-Sitzung.             |

Kamera und Audio fragen jeweils zuerst nach Berechtigung: vordere Kamera, hintere Kamera, Mikrofon oder Geräteaudio.
Das Live-Badge auf der Kachel und in diesem Modus nennt den Aufrufer, der die Sitzung gestartet hat. Diese Tools und
Endpunkte sind gebaut, aber auf Hardware noch nicht getestet.

## Plattformen und Backends

Dieselben Funktionen sind für Windows 10, Windows 11 und Linux (x64) gebaut, wurden auf echter Hardware aber noch
nicht getestet. Das Backend der virtuellen Kamera hängt vom Betriebssystem ab:

- **Windows 11 (Media Foundation):** der native Helfer registriert eine virtuelle Kamera mit der eingebauten
  Virtual-Camera-API (`MFCreateVirtualCamera`) und liefert Bilder über eine Media-Foundation-Media-Source, daher kein
  Fremdtreiber für die Kamera. Helfer und COM-DLL sind im Windows-Packaging enthalten, der Installer ist so
  konfiguriert, dass er sie einmal mit Administratorrechten registriert. Ob Apps die Kamera sehen, ist noch nicht auf
  echter Hardware geprüft. Fehlt der Helfer oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies.
- **Windows 10 (DirectShow):** ein DirectShow-Filter für virtuelle Kameras (im Stil von OBS), der laut Konfiguration
  bei der Installation einmal mit Administratorrechten registriert wird. Apps, die nur Media Foundation nutzen, etwa
  die Windows-Kamera-App, sehen ihn nicht. Helfer und DLL sind im Windows-Packaging enthalten; ob Apps die Kamera
  sehen, ist noch nicht auf echter Hardware geprüft. Fehlt der Helfer oder die Registrierung, nennt die Karte
  **Virtuelle Kamera** dies.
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

Die virtuellen Windows-Kameras nutzen einen nativen Helfer und eine COM-DLL (`ghosthands-camera-helper.exe` und
`ghosthands_camera_helper.dll`) mit einem kleinen stdin/stdout-Protokoll: JSON-Steuerzeilen und längenpräfixierte rohe
NV12-Bilder. Das Protokoll steht in `docs/camera-helper.md` im Repository. Ghosthands startet den Helfer unter
Windows 11 mit `--backend mf` und unter Windows 10 mit `--backend directshow`. Der Helfer schreibt die Bilder in einen
benannten Shared-Memory-Ring, den die Media-Foundation-Media-Source oder der DirectShow-Filter liest.

Der Windows-Installer ist so konfiguriert, dass er die Kamera einmal mit Administratorrechten registriert. Von Hand
registrierst du sie mit `ghosthands-camera-helper register` in einer Eingabeaufforderung als Administrator;
`unregister` entfernt sie wieder. Der Helfer kompiliert und Protokoll und Frame-Ring sind durch Unit-Tests
abgedeckt. Ob Apps die Kamera sehen, der Frame-Server-Pfad, der DirectShow-Pfad und die Registrierung durch den
Installer sind noch nicht auf echter Hardware geprüft. Fehlt der Helfer oder die Registrierung, nennt die Karte
**Virtuelle Kamera** dies und verlinkt diese Seite.

Fehlt VB-Cable, v4l2loopback, ffmpeg oder eines der PipeWire-Werkzeuge, zeigt der Modus einen Hinweis mit einem Link
zu dieser Seite.
