---
title: SDKs
description: Typisierte TypeScript- und Python-Clients für die Ghosthands-Script-API, mit allen Endpunkten.
sidebar:
  order: 8
  label: SDKs
---

:::note
Status: **Gebaut, noch nicht auf echten Geräten getestet.** Die SDK-Pakete sind noch nicht veröffentlicht.
:::

Ghosthands hat zwei kleine Clients für die [Script-API](../script-api/): ein TypeScript-Paket (`@ghosthands/sdk`) und
ein Python-Paket (`ghosthands`). Beide decken die unten genutzten Endpunkte der Script-API ab, einschließlich der
Makro-Endpunkte, und das TypeScript-Paket ergänzt den Testläufer `ghosthands-run`. Sie nutzen dasselbe Token und
denselben Namen und haben keine Laufzeit-Abhängigkeiten.

Die Pakete liegen im Repository unter `packages/sdk-ts` und `packages/sdk-python`. Sie sind noch nicht auf npm oder
PyPI veröffentlicht. Installiere sie aus dem Repository:

```sh
npm install ./packages/sdk-ts
```

```sh
pip install ./packages/sdk-python
```

## Token und Name des Aufrufers

Das SDK kann das Token nicht aus dem verschlüsselten Speicher von Ghosthands lesen. Kopiere das gemeinsame Token oder
ein benanntes Token unter **Settings**, **Agents and permissions** und übergib es an den Client, oder setze die Umgebungsvariable
`GHOSTHANDS_TOKEN`. Ein benanntes Token legt den Namen und die Farbe des Aufrufers fest und erscheint als verified; die
Option `agent` wird dafür ignoriert.

Lege den Namen des Aufrufers für ein gemeinsames Token mit der Option `agent` (TypeScript) oder dem Argument `agent`
(Python) fest. Der Client sendet ihn als `X-Ghosthands-Agent`. Ghosthands behandelt jeden Namen wie einen Agenten: Er
bekommt eine eigene Farbe, einen Cursor, Rechte-Abfragen, Aktivitätseinträge und Zeilen im Aktionsprotokoll. Ohne
Angabe lautet er `script`.

Die Standardadresse ist `http://127.0.0.1:47110`. Setze `GHOSTHANDS_MCP_PORT` vor dem Start von Ghosthands, wenn die
App auf einem anderen Port lauscht, und gib die neue Adresse als `baseUrl` (TypeScript) oder `base_url` (Python) an.

## TypeScript

```ts
import { Ghosthands } from "@ghosthands/sdk";

const gh = new Ghosthands({ token: process.env.GHOSTHANDS_TOKEN, agent: "nightly-check" });

const { devices } = await gh.listDevices();
const device = devices.find((candidate) => candidate.state === "device");
if (device === undefined) throw new Error("No ready device.");

const shot = await gh.screenshot({ serial: device.serial });
console.log(shot.width, shot.height, shot.data.byteLength);

const tree = await gh.uiTree({ serial: device.serial });
const signIn = tree.elements.find((element) => element.text === "Sign in");
if (signIn !== undefined) await gh.tapElement({ serial: device.serial, index: signIn.index });
```

Der Client hat eine Methode pro Aktion in der gemeinsamen Registry: `listDevices`, `deviceHealth`, `setNickname`, `screenshot`, `uiTree`, `findElement`, `screenState`, `listPackages`, `logcat`, `tap`, `tapElement`, `waitForElement`, `longPress`, `swipe`, `scroll`, `typeText`, `clearText`, `key`, `launchApp`, `openUri`, `openSettings`, `installApk`, `clearAppData`, `getClipboard`, `setClipboard`, `openRoom`, `listRooms`, `closeRoom`, `cameraStatus`, `startCamera`, `stopCamera`, `listMacros`, `runMacro`, `saveMacro`, `updateMacro`, `deleteMacro`, `exportMacro`, `importMacro`, `startScreen`, `stopScreen`, `setScreenQuality`, `broadcastInput`, `listNamedTokens`, `createNamedToken`, `revokeNamedToken`, `regenerateToken`, `getToken`, `revokePermission`, `wifiPair`, `wifiConnect`, `fastbootIdentify`, `fastbootReboot`, `emulatorInfo`, `emulatorCreate`, `rescueListFolders`, `rescueChooseFolder`, `rescuePullFolder`, `speechInfo`, `speak`, `rehearsalRecord`, `rehearsalRun`, `rehearsalExport` und `rescueProgress`. Aktionsmethoden nehmen die Body-Felder aus OpenAPI, etwa `then_ui_tree` und `duration_ms`. `findElement` und `waitForElement` nehmen `text`, `resource_id`, `content_description` oder `class` und geben passende Elemente mit `bounds` zurück; `tapElement` nimmt `index` oder dieselben Auswahlfelder.

`runMacro` nimmt `devices`, `params`, `serial`, `display` und `device`. `saveMacro` nimmt `about`, `devices`, `steps` und `last`, und seine Antwort enthält `notes`. `updateMacro` nimmt `about` und `devices`. Makro-Schritte decken jede Art ab, und `Macro` enthält `about`, `devices`, `changedBy` und `schemaVersion`. Eine Geräteauswahl nennt einen Platz und ein Gerät; ein Browser kann `new` oder `saved:<name>` nutzen.

Rettungsaufrufe folgen denselben Regeln wie MCP: `wifiPair`, `rescueChooseFolder` und `rescuePullFolder` brauchen jedes Mal einen Klick vom Nutzer, und `rescuePullFolder` kopiert nur in den Ordner, den der Nutzer in der App gewählt hat. Agenten können keinen PC-Pfad übergeben. Während der Nutzer ein Gerät bedient, scheitern Eingabeaufrufe mit `held_by_user`; versuche es nach einem Moment erneut. Die SDK-Methodenliste wird durch einen Paritätstest gegen die gemeinsame Aktions-Registry geprüft. Felder für Makros stehen unter [Makros](../macros/).

## Testläufer

Das TypeScript-Paket installiert außerdem `ghosthands-run`, das gespeicherte Makros oder SDK-Testdateien gegen die
laufende App ausführt und JUnit-XML für CI schreibt:

```sh
ghosthands-run --macro "Order coffee" --serial SERIAL1 --junit reports/ghosthands.xml
ghosthands-run nightly.json tests/login-flow.mjs
```

Es braucht die laufende App und ein Token aus den Agenten-Einstellungen oder `GHOSTHANDS_TOKEN`. Testdateien exportieren eine
Standardfunktion `(gh, context)` oder ein Array aus `{ name, run }`-Fällen. Optionen sind `--macro` (mehrfach
möglich), `--serial`, `--device`, `--param`, `--junit`, `--token`, `--base-url`, `--agent`, `--timeout-ms` und
`--help`. `--device <slot>=<device>` ist mehrfach möglich und wählt ein Gerät für einen Makro-Platz, etwa
`--device browser=new`, `--device browser=saved:work` oder `--device phone=SERIAL1`. Ein Makro mit einem Browser-Platz
und ohne Auswahl nutzt `new`, und eine fehlende Auswahl scheitert mit einer Meldung, die den Platz nennt. `--serial`
funktioniert weiter für ein Handy. `--param <name>=<value>` füllt eine Lücke und ist mehrfach möglich. Eine JSON-Datei
mit einem Makro wird vollständig importiert, samt seinen Geräten. JSON-Dateien können ein exportiertes Makro, eine Liste
von Makronamen oder `{ "macros": [...] }` enthalten. Er ist gebaut, aber noch nicht auf echten Geräten getestet.

## Python

```python
import os

from ghosthands import Ghosthands

gh = Ghosthands(token=os.environ["GHOSTHANDS_TOKEN"], agent="nightly-check")

devices = gh.list_devices()
ready = next((device for device in devices.devices if device.state == "device"), None)
if ready is None:
    raise SystemExit("No ready device.")

shot = gh.screenshot(ready.serial)
print(shot.width, shot.height, len(shot.data))

tree = gh.ui_tree(ready.serial)
sign_in = next((element for element in tree.elements if element.text == "Sign in"), None)
if sign_in is not None:
    gh.tap_element(sign_in.index, serial=ready.serial)
```

Der Python-Client hat dieselben Methoden in Snake Case: `list_devices`, `device_health`, `set_nickname`, `screenshot`,
`ui_tree`, `find_element`, `screen_state`, `list_packages`, `logcat`, `tap`, `tap_element`, `wait_for_element`,
`long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`, `launch_app`, `open_uri`, `open_settings`,
`install_apk`, `clear_app_data`, `get_clipboard`, `set_clipboard`, `open_room`, `list_rooms`, `close_room`,
`camera_status`, `start_camera`, `stop_camera`, `list_macros`, `run_macro`, `save_macro`, `update_macro`,
`delete_macro`, `export_macro`, `import_macro`, `start_screen`, `stop_screen`, `set_screen_quality`, `broadcast_input`,
`list_named_tokens`, `create_named_token`, `revoke_named_token`, `regenerate_token`, `get_token`, `revoke_permission`,
`wifi_pair`, `wifi_connect`, `fastboot_identify`, `fastboot_reboot`, `emulator_info`, `emulator_create`,
`rescue_list_folders`, `rescue_choose_folder`, `rescue_pull_folder`, `speech_info`, `speak`, `rehearsal_record`,
`rehearsal_run`, `rehearsal_export` und `rescue_progress`. Antworten sind typisierte Dataclasses, wo der Endpunkt eine
gemeinsame Form hat, und optionale Aktionsargumente sind Keyword-Argumente. Wo die API das Feld `class` nennt, heißt
der Parameter `class_name`. Der Python-Client nimmt dieselben Makro-Felder wie der TypeScript-Client.

## Fehler

Beide Clients lösen `GhosthandsError` mit einem `code`, dem HTTP-`status`, falls es eine Antwort gab, und einer
Nachricht aus, die sagt, was als Nächstes zu tun ist. Die häufigen Fälle:

- **Ghosthands läuft nicht:** Code `unreachable`. Starte die App und prüfe den Port.
- **Falsches oder fehlendes Token:** Code `unauthorized`. Kopiere das Token erneut aus den Agenten-Einstellungen.
- **Rechte-Abfrage noch offen:** Code `permission_pending`. Beantworte die Abfrage in Ghosthands und versuche es dann
  erneut.
- **Pausiert, abgelehnt, gehalten oder wartend auf einen Klick:** Codes `paused`, `denied`, `held_by_user` und
  `needs_user`. `held_by_user` bedeutet, dass der Nutzer das Gerät bedient; versuche es nach zwei Sekunden erneut.
  `needs_user` bedeutet, dass die Aktion einen Klick in Ghosthands braucht; bitte den Nutzer um Freigabe und versuche es dann erneut.

Weiter mit: [adb](../adb/).
