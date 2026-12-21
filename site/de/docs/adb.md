---
title: adb und Platform-Tools
description: Wie Ghosthands adb findet und wie du Googles Android SDK Platform-Tools in der App herunterlädst.
sidebar:
  order: 7
  label: adb
---

Ghosthands spricht über `adb` aus Googles Android SDK Platform-Tools mit Android-Smartphones und Emulatoren. adb
wird nicht mit Ghosthands ausgeliefert. Ghosthands nutzt ein vorhandenes adb oder lädt Googles Kopie in seinen
eigenen Datenordner, wenn du es möchtest.

:::note
Status: Ein vorhandenes adb zu finden ist getestet. Der Download mit einem Klick unter Windows ist **Built, not yet
tested on hardware**.
:::

## Wo Ghosthands nach adb sucht

Ghosthands prüft diese Stellen in dieser Reihenfolge:

1. die Umgebungsvariable `ADB_PATH`,
2. `ANDROID_HOME`, dann `ANDROID_SDK_ROOT`,
3. den Standardordner des Android-SDK von Android Studio (`%LOCALAPPDATA%\Android\Sdk` unter Windows),
4. die von Ghosthands heruntergeladene Kopie im Ordner `platform-tools` im Datenordner der App,
5. `adb` im `PATH`.

Wenn du Android Studio installiert hast, ist adb sehr wahrscheinlich schon unter Punkt 3 dabei.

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
