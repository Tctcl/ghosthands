---
title: SDKs
description: Typed TypeScript and Python clients for the Ghosthands script API, covering every endpoint.
sidebar:
  order: 8
  label: SDKs
---

:::note
Status: **Built, not yet tested on hardware.** The SDK packages are not published yet.
:::

Ghosthands has two small clients for the [script API](../script-api/): a TypeScript package
(`@ghosthands/sdk`) and a Python package (`ghosthands`). Both cover the script API endpoints used below, including the
macro endpoints, and the TypeScript package also adds the `ghosthands-run` test runner. They use the same token and
caller name, and add no runtime dependencies.

The packages are in the repository at `packages/sdk-ts` and `packages/sdk-python`. They are not published to npm or
PyPI yet. Install them from the repository:

```sh
npm install ./packages/sdk-ts
```

```sh
pip install ./packages/sdk-python
```

## Token and caller name

The SDK cannot read the token from Ghosthands' encrypted store. Copy the shared token or a named token from the
**Settings**, **Agents and permissions**, and pass it to the client, or set the `GHOSTHANDS_TOKEN` environment variable. A named token
fixes the caller name and colour and shows as verified; the `agent` option is ignored for it.

Set the caller name for a shared token with the `agent` option (TypeScript) or `agent` argument (Python). The client
sends it as `X-Ghosthands-Agent`. Ghosthands treats each name like an agent: it gets its own colour, cursor, permission
prompts, activity entries and action log lines. It defaults to `script`.

The default server address is `http://127.0.0.1:47110`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands if the
app listens on another port, and pass the new address as `baseUrl` (TypeScript) or `base_url` (Python).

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

The client has one method per action in the shared registry: `listDevices`, `deviceHealth`, `setNickname`, `screenshot`, `uiTree`, `findElement`, `screenState`, `listPackages`, `logcat`, `tap`, `tapElement`, `waitForElement`, `longPress`, `swipe`, `scroll`, `typeText`, `clearText`, `key`, `launchApp`, `openUri`, `openSettings`, `installApk`, `clearAppData`, `getClipboard`, `setClipboard`, `openRoom`, `listRooms`, `closeRoom`, `cameraStatus`, `startCamera`, `stopCamera`, `listMacros`, `runMacro`, `saveMacro`, `updateMacro`, `deleteMacro`, `exportMacro`, `importMacro`, `startScreen`, `stopScreen`, `setScreenQuality`, `broadcastInput`, `listNamedTokens`, `createNamedToken`, `revokeNamedToken`, `regenerateToken`, `getToken`, `revokePermission`, `wifiPair`, `wifiConnect`, `fastbootIdentify`, `fastbootReboot`, `emulatorInfo`, `emulatorCreate`, `rescueListFolders`, `rescueChooseFolder`, `rescuePullFolder`, `speechInfo`, `speak`, `rehearsalRecord`, `rehearsalRun`, `rehearsalExport` and `rescueProgress`. Action methods take the OpenAPI body fields, such as `then_ui_tree` and `duration_ms`. `findElement` and `waitForElement` accept `text`, `resource_id`, `content_description` or `class` and return matched elements with `bounds`; `tapElement` accepts an `index` or the same selector fields.

`runMacro` takes `devices`, `params`, `serial`, `display` and `device`. `saveMacro` takes `about`, `devices`, `steps` and `last`, and its answer includes `notes`. `updateMacro` takes `about` and `devices`. Macro steps cover every kind, and `Macro` includes `about`, `devices`, `changedBy` and `schemaVersion`. A device choice names a slot and a device; a browser can use `new` or `saved:<name>`.

Rescue calls follow the same rules as MCP: `wifiPair`, `rescueChooseFolder` and `rescuePullFolder` need a click from the user every time, and `rescuePullFolder` copies only into the folder the user picked in the app. Agents cannot pass a PC path. While the user is acting on a device, input calls fail with `held_by_user`; retry after a moment. The SDK method list is checked against the shared action registry by a parity test. See [Macros](../macros/) for the macro fields.

## Test runner

The TypeScript package also installs `ghosthands-run`, which runs saved macros or SDK test files against the running
app and writes JUnit XML for CI:

```sh
ghosthands-run --macro "Order coffee" --serial SERIAL1 --junit reports/ghosthands.xml
ghosthands-run nightly.json tests/login-flow.mjs
```

It needs the app open and a token from the agent settings or `GHOSTHANDS_TOKEN`. Test files export a default function
`(gh, context)` or an array of `{ name, run }` cases. Options include `--macro` (repeatable), `--serial`, `--device`,
`--param`, `--junit`, `--token`, `--base-url`, `--agent`, `--timeout-ms` and `--help`. `--device <slot>=<device>` is
repeatable and picks a device for a macro slot, for example `--device browser=new`, `--device browser=saved:work` or
`--device phone=SERIAL1`. A macro with one browser slot and no choice uses `new`, and a missing choice fails with a
message that names the slot. `--serial` still works for one phone slot. `--param <name>=<value>` fills a blank and is
repeatable. A JSON macro is imported whole, including its devices. JSON files can hold one exported macro, a list of
macro names, or `{ "macros": [...] }`. It is built, not yet tested on hardware.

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

The Python client has the same methods in snake case: `list_devices`, `device_health`, `set_nickname`, `screenshot`,
`ui_tree`, `find_element`, `screen_state`, `list_packages`, `logcat`, `tap`, `tap_element`, `wait_for_element`,
`long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`, `launch_app`, `open_uri`, `open_settings`,
`install_apk`, `clear_app_data`, `get_clipboard`, `set_clipboard`, `open_room`, `list_rooms`, `close_room`,
`camera_status`, `start_camera`, `stop_camera`, `list_macros`, `run_macro`, `save_macro`, `update_macro`,
`delete_macro`, `export_macro`, `import_macro`, `start_screen`, `stop_screen`, `set_screen_quality`, `broadcast_input`,
`list_named_tokens`, `create_named_token`, `revoke_named_token`, `regenerate_token`, `get_token`, `revoke_permission`,
`wifi_pair`, `wifi_connect`, `fastboot_identify`, `fastboot_reboot`, `emulator_info`, `emulator_create`,
`rescue_list_folders`, `rescue_choose_folder`, `rescue_pull_folder`, `speech_info`, `speak`, `rehearsal_record`,
`rehearsal_run`, `rehearsal_export` and `rescue_progress`. Responses are typed dataclasses where the endpoint has a
shared shape, and optional action arguments are keyword arguments. Use `class_name` where the API calls the field
`class`. The Python client takes the same macro fields as the TypeScript client.

## Errors

Both clients raise `GhosthandsError` with a `code`, the HTTP `status` when there was a response, and a message that
says what to do next. The common cases:

- **Ghosthands is not running:** code `unreachable`. Start the app and check the port.
- **Wrong or missing token:** code `unauthorized`. Copy the token from the agent settings again.
- **Permission prompt still open:** code `permission_pending`. Answer the prompt in Ghosthands, then retry.
- **Paused, denied, held or waiting for a click:** codes `paused`, `denied`, `held_by_user` and `needs_user`.
  `held_by_user` means the user is using the device; retry after two seconds. `needs_user` means the action needs a
  click in Ghosthands; ask the user to approve it, then retry.

Next: [adb](../adb/).
