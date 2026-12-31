# ghosthands

Typed Python client for the Ghosthands script API on `http://127.0.0.1:47110`.
It uses only the Python standard library (`urllib`).

The client talks to the Ghosthands app over HTTP on localhost. Every call goes
through the same hub as the MCP tools, so permission prompts, cursors, pause and
the action log apply. The client cannot read the token from the app's encrypted
store; copy the token from the Agents card in Ghosthands.

## Install

The package lives in this repository at `packages/sdk-python`. Install it from
there until it is published to PyPI:

```sh
pip install ./packages/sdk-python
```

## Use

Pass the token as `token` or set the `GHOSTHANDS_TOKEN` environment variable.
Set the caller name with `agent`; it is sent as `X-Ghosthands-Agent`. Ghosthands
treats each name as its own agent identity.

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

Pass `serial` when more than one device is connected. Leave it out when exactly
one ready device is connected.

## Methods

Every endpoint in `docs/api/openapi.yaml` has a method:

| Method                                   | Endpoint                     |
| ---------------------------------------- | ---------------------------- |
| `list_devices()`                         | `GET /api/v1/devices`        |
| `screenshot(serial=None)`                | `GET /api/v1/screenshot`     |
| `ui_tree(serial=None)`                   | `GET /api/v1/ui-tree`        |
| `find_element(...)`                      | `GET /api/v1/find-element`   |
| `screen_state(serial=None)`              | `GET /api/v1/screen-state`   |
| `list_packages(serial=None, ...)`        | `GET /api/v1/packages`       |
| `logcat(...)`                            | `GET /api/v1/logcat`         |
| `get_clipboard(serial=None)`             | `GET /api/v1/clipboard`      |
| `list_files(serial=None, path=None)`     | `GET /api/v1/files`          |
| `read_file(path, serial=None)`           | `GET /api/v1/read-file`      |
| `tap(x, y, ...)`                         | `POST /api/v1/tap`           |
| `tap_element(index=None, ...)`           | `POST /api/v1/tap-element`   |
| `wait_for_element(...)`                  | `POST /api/v1/wait-for-element` |
| `long_press(x, y, ...)`                  | `POST /api/v1/long-press`    |
| `swipe(x1, y1, x2, y2, ...)`             | `POST /api/v1/swipe`         |
| `scroll(direction, amount, ...)`         | `POST /api/v1/scroll`        |
| `type_text(text, ...)`                   | `POST /api/v1/type-text`     |
| `clear_text(serial=None)`                | `POST /api/v1/clear-text`    |
| `key(key, ...)`                          | `POST /api/v1/key`           |
| `launch_app(package, ...)`               | `POST /api/v1/launch-app`    |
| `open_uri(uri, ...)`                     | `POST /api/v1/open-uri`      |
| `open_settings(page, ...)`               | `POST /api/v1/open-settings` |
| `install_apk(path, ...)`                 | `POST /api/v1/install-apk`   |
| `clear_app_data(package, ...)`           | `POST /api/v1/clear-app-data` |
| `set_clipboard(text, ...)`               | `POST /api/v1/clipboard`     |
| `copy_file_to_pc(path, serial=None)`     | `POST /api/v1/copy-file-to-pc` |
| `copy_file_to_phone(...)`                | `POST /api/v1/copy-file-to-phone` |
| `list_adapters(...)`                     | `GET /api/v1/adapters`       |
| `save_adapter(adapter)`                  | `POST /api/v1/save-adapter`  |
| `save_helper(...)`                       | `POST /api/v1/save-helper`   |
| `read_state(...)`                        | `GET /api/v1/state`          |
| `wait_state(condition, ...)`             | `POST /api/v1/wait-state`    |
| `do_actions(moves, ...)`                 | `POST /api/v1/do-actions`    |
| `set_rules(on, ...)`                     | `POST /api/v1/set-rules`     |
| `rules_replay(...)`                      | `POST /api/v1/rules-replay`  |
| `go_to(destination, ...)`                | `POST /api/v1/go-to`         |
| `achieve(goal, done_when, ...)`          | `POST /api/v1/achieve`       |
| `play_game(moves, ...)`                  | `POST /api/v1/play-game`     |
| `read_knowledge(...)`                    | `GET /api/v1/knowledge`      |
| `save_knowledge(...)`                    | `POST /api/v1/save-knowledge` |
| `teach_adapter(...)`                     | `POST /api/v1/teach-adapter` |

Action methods use keyword arguments for optional fields, such as
`then_ui_tree`, `duration_ms`, `serial` and `third_party_only`. `run_macro`
takes `devices`, `params`, `serial`, `display` and `device`. A device choice
names a slot and a device; a browser can use `new` or `saved:<name>`.
`save_macro` takes `about`, `devices`, `steps` and `last`, and its answer
includes `notes`. `update_macro` takes `about` and `devices`. Macro steps cover
every kind, and `Macro` includes `about`, `devices`, `changedBy` and
`schemaVersion`. The macro types are exported from the package. `save_helper`
takes either `scope` (such as `web:example.com` or `desktop:notes.exe`) or an
Android `package`; its answer names the scope and whether the user's YOLO
setting allowed it. A named token from the Agents card fixes the caller name
and colour; `agent` is ignored for it.

## Options

- `token`: bearer token from the Agents card. Defaults to `GHOSTHANDS_TOKEN`.
- `agent`: caller name for `X-Ghosthands-Agent`. Defaults to `script`.
- `base_url`: server root, default `http://127.0.0.1:47110`. Set
  `GHOSTHANDS_MCP_PORT` in Ghosthands to change the port.
- `timeout`: seconds for the default transport. Defaults to 60.
- `transport`: a callable `TransportRequest -> TransportResponse` used for HTTP.
  The default uses `urllib`.

## Errors

Failed calls raise `GhosthandsError` with a `code`, an optional HTTP `status`
and a message that says what to do next. Common codes are `unreachable` (the app
is not running), `unauthorized` (wrong or missing token), `permission_pending`
(the prompt in Ghosthands is still open), `paused`, `denied` and `server_error`.

## Tests

The tests use a fake transport and need no device or running app:

```sh
python -m unittest discover -s packages/sdk-python/tests
```
