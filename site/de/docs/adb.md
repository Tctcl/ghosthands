---
title: adb und Platform-Tools
description: Wie Ghosthands adb findet und wie du Googles Android SDK Platform-Tools in der App herunterlädst.
sidebar:
  order: 7
  label: adb
---

Ghosthands spricht über `adb` aus Googles Android SDK Platform-Tools mit Android-Handys und Emulatoren. adb
wird nicht mit Ghosthands ausgeliefert. Ghosthands nutzt ein vorhandenes adb oder lädt Googles Kopie in seinen
eigenen Datenordner, wenn du es möchtest.

:::note
Status: Ein vorhandenes adb zu finden ist getestet. Der Download mit einem Klick unter Windows ist **Gebaut, noch nicht auf echten Geräten getestet**. Der Connect-Assistent, die USB-Erkennung und das QR-Koppeln sind gebaut, aber auf Hardware noch
ungetestet.
:::

## Wo Ghosthands nach adb sucht

Ghosthands prüft diese Stellen in dieser Reihenfolge:

1. die Umgebungsvariable `ADB_PATH`,
2. `ANDROID_HOME`, dann `ANDROID_SDK_ROOT`,
3. den Standardordner des Android-SDK von Android Studio (`%LOCALAPPDATA%\Android\Sdk` unter Windows),
4. die von Ghosthands heruntergeladene Kopie im Ordner `platform-tools` im Datenordner der App,
5. `adb` im `PATH`.

Wenn du Android Studio installiert hast, ist adb sehr wahrscheinlich schon unter Punkt 3 dabei.

## Ein Handy mit dem Assistenten verbinden

Klick oben in der Leiste auf **Connect**, um den Verbindungsassistenten zu öffnen. Er hat zwei Tabs, **Wired** und
**Wireless**, und beide nutzen adb auf diesem PC. Ohne deinen Klick verbindet sich nichts mit einem Handy.

### Wired

1. Wähle die Marke des Handys: Pixel, Samsung, Xiaomi / HyperOS, OnePlus / Oppo, Motorola, Sony, Huawei, Nothing oder
   Generic. Der Assistent folgt der Marke, die er an der USB-Hersteller-ID erkennt, sobald ein Handy angesteckt ist,
   noch bevor adb mit dem Handy sprechen darf.
2. Folge den Schritten der Marke, um die Entwickleroptionen und USB-Debugging einzuschalten.
3. Steck das Handy mit einem USB-Kabel an, das Daten überträgt. Der Assistent beobachtet adb und wechselt von selbst
   durch **No device**, **Unauthorized**, **Offline** und **Ready**. Steht das Handy auf Unauthorized, schau auf das
   Handy und tippe auf **Allow USB debugging**. Mit **Always allow from this computer** fragt Android nicht noch
   einmal.
4. Taucht das Handy nicht auf, nennt der Assistent die nächsten Schritte: ein Datenkabel statt eines reinen Ladekabels,
   ein anderer USB-Anschluss oder der USB-Treiber des Herstellers. Unter Windows zeigen Marken außer Pixel einen Link
   zur Treiber-Seite des Herstellers.

### Wireless

Der Tab **Wireless** zeigt einen QR-Code für das kabellose Debugging von Android. Öffne auf dem Handy Einstellungen,
Entwickleroptionen, Wireless Debugging und dann **Pair device with QR code**, und halte die Kamera des Handys vor den
Bildschirm. Ghosthands erzeugt einen zufälligen Dienstnamen und ein Passwort für
`WIFI:T:ADB;S:<name>;P:<password>;;`, beobachtet `adb mdns services` nach dem passenden `_adb-tls-pairing`-Dienst,
führt `adb pair` mit dem QR-Passwort aus, sucht danach den `_adb-tls-connect`-Dienst und verbindet sich damit.

- **Stattdessen mit Code koppeln.** Öffne die Code-Eingabe und gib IP-Adresse, Kopplungsport, 6-stelligen Code und
  Verbindungsport aus Wireless Debugging ein.
- **Dieses angesteckte Handy auf WLAN umschalten.** Ist ein Handy schon per USB verbunden und erlaubt, startet der
  Knopf `adb tcpip 5555`, liest die WLAN-Adresse des Handys und verbindet sich auf Port 5555. Ghosthands merkt sich das
  Handy und verbindet es nach einem Abbruch automatisch neu.
- **Gemerkte WLAN-Geräte.** Gekoppelte und umgeschaltete Handys stehen in der Liste mit Schalter für die automatische
  Wiederverbindung und **Forget**. Dieselben Geräte stehen auch unter **Check connection**.
- **Advanced options.** Zeigt adb-Pfad, Plattform und Version, verbindet mit einer manuellen `ip:port`-Adresse und zeigt
  die rohe adb-Ausgabe des letzten Kopplungs- oder Verbindungsversuchs.

## adb über Ghosthands herunterladen

Das funktioniert unter Windows 10 und Windows 11. Wenn Ghosthands kein adb findet, steht in der Seitenleiste **adb isn't
working.** Unter diesem Hinweis klickst du auf **Download adb**.

Beim ersten Mal zeigt Ghosthands einen Dialog mit dem, was heruntergeladen wird, und woher: Googles Android SDK
Platform-Tools für Windows von
`https://dl.google.com/android/repository/platform-tools-latest-windows.zip`. Android SDK Platform-Tools ist
Googles Software, nicht die von Ghosthands, und wird unter Googles Bedingungen verbreitet. Der Dialog verlinkt auf
die [Seite zu Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools), die sich im
Browser öffnet. Mit **Accept and download** geht es weiter, mit **Cancel** brichst du ab.

Ghosthands merkt sich deine Zustimmung und zeigt die Bedingungen nicht erneut. Es lädt das Archiv über HTTPS, bricht
ab, wenn es größer als 50 MB ist oder länger als zwei Minuten braucht, prüft, dass es ein Zip-Archiv ist, und packt
nur Dateien unter `platform-tools/` aus. Pfade, die aus diesem Ordner herausführen würden, lehnt es ab, auch `..`,
absolute Pfade und Laufwerksbuchstaben. Bevor es die Dateien an ihren Platz verschiebt, prüft es, ob `adb.exe`
vorhanden ist und wie ein Windows-Programm aussieht.

Nach einem erfolgreichen Download nutzt Ghosthands das neue adb sofort und sucht wieder nach Geräten. Ein Neustart
der App ist nicht nötig. Die Dateien liegen in `platform-tools/` im Datenordner von Ghosthands. Wenn du sie loswerden
willst, löschst du diesen Ordner.

## Platform-Tools selbst installieren

Du kannst Android SDK Platform-Tools jederzeit selbst von Google oder über Android Studio installieren und
Ghosthands darauf zeigen lassen:

- Setze `ADB_PATH` auf den vollständigen Pfad deiner `adb` oder `adb.exe`. Das hat Vorrang vor allen anderen
  Möglichkeiten.
- Oder leg adb an die Android-SDK-Position aus der Liste oben.

Um eine heruntergeladene Kopie zu entfernen und neu zu beginnen, schließ Ghosthands, lösche den Ordner
`platform-tools` im Datenordner der App und starte die App neu.

Weiter mit: [Architektur](../architecture/).
