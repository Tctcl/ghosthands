---
title: SDKs
description: Typisierte TypeScript- und Python-Clients für die Ghosthands-Script-API, mit allen Endpunkten.
sidebar:
  order: 8
  label: SDKs
---

Ghosthands hat zwei kleine Clients für die [Script-API](../script-api/): ein TypeScript-Paket (`@ghosthands/sdk`) und
ein Python-Paket (`ghosthands`). Beide decken jeden Endpunkt der
[OpenAPI-Datei](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml) ab, nutzen dasselbe Token und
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

Das SDK kann das Token nicht aus dem verschlüsselten Speicher von Ghosthands lesen. Kopiere das Token aus der Karte
**Agents** in der App und übergib es an den Client, oder setze die Umgebungsvariable `GHOSTHANDS_TOKEN`.

Lege den Namen des Aufrufers mit der Option `agent` (TypeScript) oder dem Argument `agent` (Python) fest. Der Client
sendet ihn als `X-Ghosthands-Agent`. Ghosthands behandelt jeden Namen wie einen Agenten: Er bekommt eine eigene Farbe,
einen Cursor, Rechte-Abfragen, Aktivitätseinträge und Zeilen im Aktionsprotokoll. Ohne Angabe lautet er `script`.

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

Der Client hat eine Methode pro Endpunkt: `listDevices`, `screenshot`, `uiTree`, `screenState`, `listPackages`, `tap`,
`tapElement`, `longPress`, `swipe`, `scroll`, `typeText`, `clearText`, `key`, `launchApp`, `openUri` und
`openSettings`. Aktionsmethoden nehmen die Body-Felder aus OpenAPI, etwa `then_ui_tree` und `duration_ms`.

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

Der Python-Client hat dieselben Methoden in Snake Case: `list_devices`, `screenshot`, `ui_tree`, `screen_state`,
`list_packages`, `tap`, `tap_element`, `long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`,
`launch_app`, `open_uri` und `open_settings`. Antworten sind typisierte Dataclasses, optionale Aktionsargumente sind
Keyword-Argumente.

## Fehler

Beide Clients lösen `GhosthandsError` mit einem `code`, dem HTTP-`status`, falls es eine Antwort gab, und einer
Nachricht aus, die sagt, was als Nächstes zu tun ist. Die häufigen Fälle:

- **Ghosthands läuft nicht:** Code `unreachable`. Starte die App und prüfe den Port.
- **Falsches oder fehlendes Token:** Code `unauthorized`. Kopiere das Token erneut aus der Agents-Karte.
- **Rechte-Abfrage noch offen:** Code `permission_pending`. Beantworte die Abfrage in Ghosthands und versuche es dann
  erneut.
- **Pausiert oder abgelehnt:** Codes `paused` und `denied`.

Weiter mit: [adb](../adb/).
