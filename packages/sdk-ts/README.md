# @ghosthands/sdk

Typed TypeScript client for the Ghosthands script API on `http://127.0.0.1:47110`.
It uses `fetch` and has no runtime dependencies.

The client talks to the Ghosthands app over HTTP on localhost. Every call goes
through the same hub as the MCP tools, so permission prompts, cursors, pause and
the action log apply. The client cannot read the token from the app's encrypted
store; copy the token from the Agents card in Ghosthands.

## Install

The package lives in this repository at `packages/sdk-ts`. Install it from there
until it is published to npm:

```sh
npm install ./packages/sdk-ts
```

## Use

Pass the token with the `token` option or set the `GHOSTHANDS_TOKEN` environment
variable. Set the caller name with `agent`; it is sent as `X-Ghosthands-Agent`.
Ghosthands treats each name as its own agent identity.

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
if (signIn !== undefined) {
  await gh.tapElement({ serial: device.serial, index: signIn.index });
}
```

Pass `serial` when more than one device is connected. Leave it out when exactly
one ready device is connected.

## Methods

Every endpoint in `docs/api/openapi.yaml` has a method:

| Method                       | Endpoint                    |
| ---------------------------- | --------------------------- |
| `listDevices()`              | `GET /api/v1/devices`       |
| `screenshot({ serial? })`    | `GET /api/v1/screenshot`    |
| `uiTree({ serial? })`        | `GET /api/v1/ui-tree`       |
| `findElement(query)`         | `GET /api/v1/find-element`  |
| `screenState({ serial? })`   | `GET /api/v1/screen-state`  |
| `listPackages(options)`      | `GET /api/v1/packages`      |
| `logcat(query)`              | `GET /api/v1/logcat`        |
| `getClipboard(options)`      | `GET /api/v1/clipboard`     |
| `tap(request)`               | `POST /api/v1/tap`          |
| `tapElement(request)`        | `POST /api/v1/tap-element`  |
| `waitForElement(request)`    | `POST /api/v1/wait-for-element` |
| `longPress(request)`         | `POST /api/v1/long-press`   |
| `swipe(request)`             | `POST /api/v1/swipe`        |
| `scroll(request)`            | `POST /api/v1/scroll`       |
| `typeText(request)`          | `POST /api/v1/type-text`    |
| `clearText(request?)`        | `POST /api/v1/clear-text`   |
| `key(request)`               | `POST /api/v1/key`          |
| `launchApp(request)`         | `POST /api/v1/launch-app`   |
| `openUri(request)`           | `POST /api/v1/open-uri`     |
| `openSettings(request)`      | `POST /api/v1/open-settings`|
| `installApk(request)`        | `POST /api/v1/install-apk`  |
| `clearAppData(request)`      | `POST /api/v1/clear-app-data` |
| `setClipboard(request)`      | `POST /api/v1/clipboard`    |

Action methods take the JSON body fields from the OpenAPI file directly, such
as `then_ui_tree`, `duration_ms` and `third_party_only`. A named token from the
Agents card fixes the caller name and colour; the `agent` option is ignored for
it.

## Options

- `token`: bearer token from the Agents card. Defaults to `GHOSTHANDS_TOKEN`.
- `agent`: caller name for `X-Ghosthands-Agent`. Defaults to `script`.
- `baseUrl`: server root, default `http://127.0.0.1:47110`. Set
  `GHOSTHANDS_MCP_PORT` in Ghosthands to change the port.
- `fetch`: a custom fetch function. The default is `globalThis.fetch`.

## Errors

Failed calls throw `GhosthandsError` with a `code`, an optional HTTP `status`
and a message that says what to do next. Common codes are `unreachable` (the app
is not running), `unauthorized` (wrong or missing token), `permission_pending`
(the prompt in Ghosthands is still open), `paused`, `denied` and `server_error`.
