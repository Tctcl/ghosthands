---
title: Kamera, Mikrofon und Lautsprecher
description: Geplanter Kamera- und Audio-Modus für Ghosthands: Smartphone-Kameras als Windows-Kamera, das Smartphone-Mikrofon als PC-Mikrofon und Audio-Routing.
sidebar:
  order: 5
  label: Kamera, Mikrofon und Lautsprecher
---

:::caution
Dieser Modus ist geplant und noch nicht gebaut.
:::

## Was der Modus tun wird

- Die Kameras deines Smartphones als Windows-Kamera nutzen, sodass Discord, Teams, OBS und Browser sie auswählen
  können.
- Das Mikrofon deines Smartphones als PC-Mikrofon nutzen.
- Audio zwischen Smartphone und PC weiterleiten.

## Voraussetzungen

- Windows 11. Die virtuelle Kamera nutzt die eingebaute Virtual-Camera-API von Windows 11, deshalb wird Windows 10
  für diesen Modus nicht unterstützt.
- Für Audio: VB-Cable von VB-Audio, das du selbst installierst.

## VB-Cable installieren

VB-Cable ist Donationware: Die Nutzung ist kostenlos. Die Lizenz erlaubt anderen Apps nicht, VB-Cable mitzuliefern.
Deshalb bündelt oder installiert Ghosthands keinen Treiber. Du installierst ihn selbst.

1. Lade das **VB-CABLE Driver Pack** von der offiziellen Seite herunter: [VB-Audio VB-Cable](https://vb-audio.com/Cable/).
2. Entpacke die Zip-Datei.
3. Klicke mit der rechten Maustaste auf `VBCABLE_Setup_x64.exe` und starte es als Administrator.
4. Klicke auf **Install Driver**.
5. Starte Windows neu.

Danach erscheinen **CABLE Input** (Wiedergabe) und **CABLE Output** (Aufnahme) in den Windows-Soundeinstellungen. In
anderen Apps wählst du **CABLE Output** als Mikrofon aus.

Fehlt VB-Cable, zeigt der Modus einen Hinweis mit einem Link zu dieser Seite.
