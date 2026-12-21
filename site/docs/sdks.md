---
title: SDKs
description: Typed TypeScript and Python clients for the Ghosthands script API, covering every endpoint.
sidebar:
  order: 8
  label: SDKs
---

Ghosthands has two small clients for the [script API](../script-api/): a TypeScript package
(`@ghosthands/sdk`) and a Python package (`ghosthands`). Both cover every endpoint in the
[OpenAPI file](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml), use the same token and caller
name, and add no runtime dependencies.

The packages are in the repository at `packages/sdk-ts` and `packages/sdk-python`. They are not published to npm or
PyPI yet. Install them from the repository:

```sh
npm install ./packages/sdk-ts
```

```sh
pip install ./packages/sdk-python
```

## Token and caller name

The SDK cannot read the token from Ghosthands' encrypted store. Copy the token from the **Agents** card in the app and
pass it to the client, or set the `GHOSTHANDS_TOKEN` environment variable.

Set the caller name with the `agent` option (TypeScript) or `agent` argument (Python). The client sends it as
`X-Ghosthands-Agent`. Ghosthands treats each name like an agent: it gets its own colour, cursor, permission prompts,
activity entries and action log lines. It defaults to `script`.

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

The client has one method per endpoint: `listDevices`, `screenshot`, `uiTree`, `screenState`, `listPackages`, `tap`,
`tapElement`, `longPress`, `swipe`, `scroll`, `typeText`, `clearText`, `key`, `launchApp`, `openUri` and
`openSettings`. Action methods take the OpenAPI body fields, such as `then_ui_tree` and `duration_ms`.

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

The Python client has the same methods in snake case: `list_devices`, `screenshot`, `ui_tree`, `screen_state`,
`list_packages`, `tap`, `tap_element`, `long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`,
`launch_app`, `open_uri` and `open_settings`. Responses are typed dataclasses, and optional action arguments are
keyword arguments.

## Errors

Both clients raise `GhosthandsError` with a `code`, the HTTP `status` when there was a response, and a message that
says what to do next. The common cases:

- **Ghosthands is not running:** code `unreachable`. Start the app and check the port.
- **Wrong or missing token:** code `unauthorized`. Copy the token from the Agents card again.
- **Permission prompt still open:** code `permission_pending`. Answer the prompt in Ghosthands, then retry.
- **Paused or denied:** codes `paused` and `denied`.

Next: [adb](../adb/).
