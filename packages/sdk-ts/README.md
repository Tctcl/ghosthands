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

The client covers these endpoints:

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
| `listFiles(query)`           | `GET /api/v1/files`         |
| `readFile(query)`            | `GET /api/v1/read-file`     |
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
| `copyFileToPc(request)`      | `POST /api/v1/copy-file-to-pc` |
| `copyFileToPhone(request)`   | `POST /api/v1/copy-file-to-phone` |
| `listMacros()`               | `GET /api/v1/macros`        |
| `runMacro(request)`          | `POST /api/v1/run-macro`    |
| `saveMacro(request)`         | `POST /api/v1/save-macro`   |
| `exportMacro(query)`         | `GET /api/v1/export-macro`  |
| `importMacro(macro)`         | `POST /api/v1/import-macro` |
| `listAdapters(query)`        | `GET /api/v1/adapters`      |
| `saveAdapter(request)`       | `POST /api/v1/save-adapter` |
| `saveHelper(request)`        | `POST /api/v1/save-helper`  |
| `readState(query)`           | `GET /api/v1/state`         |
| `waitState(request)`         | `POST /api/v1/wait-state`   |
| `doActions(request)`         | `POST /api/v1/do-actions`   |
| `setRules(request)`          | `POST /api/v1/set-rules`    |
| `rulesReplay(request)`       | `POST /api/v1/rules-replay` |
| `goTo(request)`              | `POST /api/v1/go-to`        |
| `achieve(request)`           | `POST /api/v1/achieve`      |
| `playGame(request)`          | `POST /api/v1/play-game`    |
| `readKnowledge(query)`       | `GET /api/v1/knowledge`     |
| `saveKnowledge(request)`     | `POST /api/v1/save-knowledge` |
| `teachAdapter(request)`      | `POST /api/v1/teach-adapter` |

Action methods take the JSON body fields from the OpenAPI file directly, such
as `then_ui_tree`, `duration_ms` and `third_party_only`. `runMacro` takes
`devices`, `params`, `serial`, `display` and `device`. A device choice names a
slot and a device; a browser can use `new` or `saved:<name>`. `saveMacro` takes
`about`, `devices`, `steps` and `last`, and its answer includes `notes`.
`updateMacro` takes `about` and `devices`. Macro steps cover every kind, and
`Macro` includes `about`, `devices`, `changedBy` and `schemaVersion`.
`saveHelper` takes either a `scope` such as `web:example.com` or
`desktop:notes.exe`, or an Android `package`, and its answer says the scope and
whether the user's YOLO setting allowed it. `AdapterReading` carries `scope`,
`rows`, `rowsFrom` and `card` when a helper returns them. A named token from the
Agents card fixes the caller name and colour; the `agent` option is ignored for
it.

## Test runner

The package installs `ghosthands-run`, which runs saved macros or SDK test files
against the running app and writes JUnit XML for CI:

```sh
ghosthands-run --macro "Order coffee" --serial SERIAL1 --junit reports/ghosthands.xml
ghosthands-run nightly.json tests/login-flow.mjs
ghosthands-run shop.json --device shop=saved:work --param code=1234
```

Test files export a default function `(gh, context)` or an array of
`{ name, run }` cases. Options include `--macro` (repeatable), `--serial`,
`--device`, `--param`, `--junit`, `--token`, `--base-url`, `--agent`,
`--timeout-ms` and `--help`. `--device <slot>=<device>` is repeatable and picks
a device for a macro slot, for example `--device browser=new`,
`--device browser=saved:work` or `--device phone=SERIAL1`. A macro with one
browser slot and no choice uses `new`, and a missing choice fails with a message
that names the slot. `--serial` still works for one phone slot.
`--param <name>=<value>` fills a blank and is repeatable. A JSON macro is
imported whole, including its devices. JSON files can hold one exported macro,
a list of macro names, or `{ "macros": [...] }`.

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
