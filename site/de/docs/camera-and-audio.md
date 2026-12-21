---
title: Kamera, Mikrofon und Lautsprecher
description: Geplanter Kamera- und Audio-Modus für Ghosthands unter Windows 10, Windows 11 und Linux: Smartphone-Kameras als virtuelle Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing.
sidebar:
  order: 5
  label: Kamera, Mikrofon und Lautsprecher
---

:::caution
Dieser Modus ist geplant und noch nicht gebaut.
:::

## Was der Modus tun wird

- Die Kameras deines Smartphones als virtuelle Kamera nutzen, sodass Discord, Teams, OBS und Browser sie auswählen
  können.
- Das Mikrofon deines Smartphones als PC-Mikrofon nutzen.
- Audio zwischen Smartphone und PC weiterleiten.

## Plattformen und Backends

Der Modus hat vollen Funktionsumfang unter Windows 10, Windows 11 und Linux (x64). Das Backend der virtuellen Kamera
hängt vom Betriebssystem ab:

- **Windows 11:** die eingebaute Virtual-Camera-API (Media Foundation, `MFCreateVirtualCamera`), daher kein
  Fremdtreiber für die Kamera.
- **Windows 10:** ein DirectShow-Filter für virtuelle Kameras (im Stil von OBS), der bei der Installation einmal mit
  Administratorrechten registriert wird. Apps, die nur Media Foundation nutzen, etwa die Windows-Kamera-App, sehen ihn
  nicht.
- **Linux:** v4l2loopback. Das installierst du selbst; fehlt es, zeigt die App einen Hinweis und verlinkt diese
  Anleitung.

Audio nutzt VB-Cable von VB-Audio unter Windows und virtuelle PipeWire-Geräte unter Linux. Ghosthands bündelt oder
installiert keinen Treiber. Fehlt das Backend, zeigt der Modus einen Hinweis mit einem Link zu dieser Seite.

## VB-Cable unter Windows installieren

VB-Cable ist Donationware: Die Nutzung ist kostenlos. Die Lizenz erlaubt anderen Apps nicht, VB-Cable mitzuliefern.
Deshalb bündelt oder installiert Ghosthands keinen Treiber. Du installierst ihn selbst.

1. Lade das **VB-CABLE Driver Pack** von der offiziellen Seite herunter: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Entpacke die Zip-Datei.
3. Klicke mit der rechten Maustaste auf `VBCABLE_Setup_x64.exe` und starte es als Administrator.
4. Klicke auf **Install Driver**.
5. Starte Windows neu.

Danach erscheinen **CABLE Input** (Wiedergabe) und **CABLE Output** (Aufnahme) in den Windows-Soundeinstellungen. In
anderen Apps wählst du **CABLE Output** als Mikrofon aus.

## v4l2loopback und virtuelle PipeWire-Geräte unter Linux installieren

Installiere v4l2loopback aus den Paketen deiner Distribution (zum Beispiel `v4l2loopback-dkms` unter Debian und Ubuntu
oder `v4l2loopback` unter Arch) und lade das Modul. Für Audio legst du die benötigten virtuellen PipeWire-Geräte in
deiner PipeWire-Konfiguration an. Ghosthands prüft, ob sie vorhanden sind, und zeigt sonst einen Hinweis mit einem Link
zu dieser Seite.

Fehlt VB-Cable, v4l2loopback oder eines der virtuellen PipeWire-Geräte, zeigt der Modus einen Hinweis mit einem Link
zu dieser Seite.
