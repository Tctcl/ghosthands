---
title: Kamera, Mikrofon und Lautsprecher
description: "Kamera- und Audio-Modus für Ghosthands unter Windows 10, Windows 11 und Linux: Smartphone-Kameras als virtuelle Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing."
sidebar:
  order: 5
  label: Kamera, Mikrofon und Lautsprecher
---

:::caution
Der Windows-Kamera-Helfer ist gebaut und durch Unit-Tests abgedeckt, aber noch keine echte Windows-11- oder
Windows-10-App wurde darauf geprüft, ob sie die Kamera sieht. Fehlt der Helfer, die DLL oder die Registrierung, nennt
die Karte **Virtuelle Kamera** dies und verlinkt diese Seite.
:::

## Was der Modus tut

- Zeigt im Modus Kamera und Audio eine Live-Vorschau der vorderen oder hinteren Smartphone-Kamera. Wähle Smartphone,
  Kamera, Auflösung, Bildrate, Mikrofon und die Option für den Smartphone-Lautsprecher.
- Nutzt das Mikrofon des Smartphones als virtuelles Mikrofon und kann den Smartphone-Lautsprecher an den PC leiten.
- Nutzt die Smartphone-Kamera als virtuelle Kamera, die Discord, Teams, OBS und Browser auswählen können, wenn das
  Backend der Plattform verfügbar ist.

Der Modus zeigt immer zwei Statuskarten: **Virtuelle Kamera** und **Virtuelles Mikrofon**. Jede sagt, ob das Backend
verfügbar ist, warum nicht, wenn es fehlt, und verlinkt diese Anleitung.

## Plattformen und Backends

Der Modus hat vollen Funktionsumfang unter Windows 10, Windows 11 und Linux (x64). Das Backend der virtuellen Kamera
hängt vom Betriebssystem ab:

- **Windows 11 (Media Foundation):** der native Helfer registriert eine virtuelle Kamera mit der eingebauten
  Virtual-Camera-API (`MFCreateVirtualCamera`) und liefert Bilder über eine Media-Foundation-Media-Source, daher kein
  Fremdtreiber für die Kamera. Helfer und COM-DLL kommen mit dem Windows-Installer, die Registrierung passiert einmal
  bei der Installation mit Administratorrechten. Ob Apps die Kamera sehen, ist noch nicht auf echter Hardware geprüft.
  Fehlt der Helfer oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies.
- **Windows 10 (DirectShow):** ein DirectShow-Filter für virtuelle Kameras (im Stil von OBS), der bei der Installation
  einmal mit Administratorrechten registriert wird. Apps, die nur Media Foundation nutzen, etwa die Windows-Kamera-App,
  sehen ihn nicht. Helfer und DLL kommen mit dem Windows-Installer; ob Apps die Kamera sehen, ist noch nicht auf echter
  Hardware geprüft. Fehlt der Helfer oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies.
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

Der Windows-Installer registriert die Kamera einmal mit Administratorrechten. Von Hand registrierst du sie mit
`ghosthands-camera-helper register` in einer Eingabeaufforderung als Administrator; `unregister` entfernt sie wieder.
Der Helfer kompiliert und Protokoll und Frame-Ring sind durch Unit-Tests abgedeckt. Ob Apps die Kamera sehen, der
Frame-Server-Pfad, der DirectShow-Pfad und die Registrierung durch den Installer sind noch nicht auf echter Hardware
geprüft. Fehlt der Helfer oder die Registrierung, nennt die Karte **Virtuelle Kamera** dies und verlinkt diese Seite.

Fehlt VB-Cable, v4l2loopback, ffmpeg oder eines der PipeWire-Werkzeuge, zeigt der Modus einen Hinweis mit einem Link
zu dieser Seite.
