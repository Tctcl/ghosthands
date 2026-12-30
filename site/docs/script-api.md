---
title: Script API
description: Call Ghosthands from scripts and cron jobs over HTTP on localhost, with the same token and rules as agents.
sidebar:
  order: 6
  label: Script API
---

Ghosthands has an HTTP API next to MCP, for scripts written by agents or people: a cron job, a Python script or a CI
test. It runs inside the app on `127.0.0.1` only. Nothing goes through a cloud service.

:::note
Status: **Built, not yet tested on hardware.**
:::

## Address and token

The base URL is `http://127.0.0.1:47110/api/v1`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another
port. Use the shared token from the agent settings (see [Connect an agent](../agents/)), or a named token created there,
as `Authorization: Bearer <token>`.

As with MCP, the request must go to `127.0.0.1` or `localhost`, and it must not carry an `Origin` header. Web pages
cannot call the API. Keep the token private: anyone with it can act as an agent.

## Caller names

Send `X-Ghosthands-Agent` with a name such as `nightly-check`. Ghosthands lowercases it and turns everything else into
single hyphens, at most 32 characters, like agent nicknames. If the header is missing or empty, the name is `script`.

A named token replaces the header: its fixed name and colour identify the caller, the script shows as **verified**, and
the token cannot be renamed. Each caller name is an agent identity. It gets its own colour, cursor, permission prompts,
activity entries and action log lines, and it appears in the Agents list while Ghosthands runs. Its permissions are
remembered per name and device until the app quits, or across restarts when you choose **Always allow for this device**
on a prompt; you can revoke saved permissions in the agent settings. That lets you pre-authorize a headless script with a
named token. Its latest `ui-tree` is used by `tap-element` on later requests. The pause button and Ctrl+Alt+P stop
script calls too, including remembered permissions.

## Reading

| Endpoint                                   | What it returns                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `GET /devices`                             | `{ "devices": [...] }` with serial, state, model and connection fields.                      |
| `GET /health?serial=`                      | `{ "devices": [...] }` with connection, screen wakefulness, battery and last error per device. |
| `GET /camera-status`                       | Camera or audio-only session state, plus virtual camera and microphone availability.         |
| `GET /screenshot?serial=`                  | A JPEG body with `X-Screen-Width` and `X-Screen-Height` headers in pixels.                   |
| `GET /ui-tree?serial=`                     | `{ "device", "width", "height", "elements": [...] }` with the elements on screen.            |
| `GET /find-element?serial=&text=`          | `{ "device", "width", "height", "found", "elements": [...] }` matched by `text`, `resource_id`, `content_description` or `class`, with bounds. |
| `GET /screen-state?serial=`                | Foreground app and activity, keyboard, wakefulness, lock screen, orientation and screenshot blocking. |
| `GET /packages?serial=`                    | `{ "device", "packages": [...] }`. Pass `third_party_only=false` to include system apps.     |
| `GET /logcat?serial=&lines=&tag=&package=` | `{ "device", "lines": [...] }` with the last N logcat lines once. Never streams forever.     |
| `GET /clipboard?serial=`                   | `{ "device", "text": "..." }` with the phone's clipboard. Needs the clipboard permission.     |

`serial` is optional when exactly one ready device is connected. The screenshot opens the device screen in Ghosthands
if it is not open. When the focused app blocks screenshots, the screenshot response has an
`X-Ghosthands-Warning` header.

Each element from `ui-tree` has `index`, `text`, `desc`, `id`, `class`, `center` (`{ "x", "y" }` in screenshot
pixels) and `flags`. The index matches `tap-element` and the MCP `ui_tree` list. Each element from `find-element` also
has `bounds` (`left`, `top`, `right`, `bottom` in screenshot pixels).

## Acting

Send JSON with `POST`. The body fields match the MCP tool arguments.

| Endpoint               | Body fields                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `POST /tap`            | `x`, `y`, optional `serial`, `then_ui_tree`.                                         |
| `POST /tap-element`    | `index` from the latest `ui-tree`, or selector fields `text`, `resource_id`, `content_description`, `class`; optional `serial`, `then_ui_tree`. |
| `POST /wait-for-element` | Selector fields, optional `serial`, `timeout_ms` (default 5000, max 30000).       |
| `POST /long-press`     | `x`, `y`, optional `serial`, `duration_ms` (default 600).                            |
| `POST /swipe`          | `x1`, `y1`, `x2`, `y2`, optional `serial`, `duration_ms` (default 300), `then_ui_tree`. |
| `POST /scroll`         | `direction`, `amount`, optional `serial`, `x` and `y` together, `then_ui_tree`.      |
| `POST /type-text`      | `text`, optional `serial`, `then_ui_tree`.                                           |
| `POST /clear-text`     | Optional `serial`.                                                                   |
| `POST /key`            | `key`, optional `serial`, `then_ui_tree`.                                            |
| `POST /launch-app`     | `package`, optional `serial`, `then_ui_tree`.                                        |
| `POST /open-uri`       | `uri`, optional `serial`.                                                            |
| `POST /open-settings`  | `page`, optional `serial`.                                                           |
| `POST /install-apk`    | `path`, optional `serial`. Path must be absolute on the PC, end in `.apk` and exist. Needs control permission and is logged. |
| `POST /clear-app-data` | `package`, optional `serial`. Runs `pm clear`. Needs control permission and is logged. |
| `POST /clipboard`      | `text`, optional `serial`. Sets the phone's clipboard without pasting. Needs the clipboard permission. |
| `POST /start-camera`   | Optional `serial`, `camera` (`front` or `back`), `audio_only`, `audio_source` (`mic`, `output` or `none`), `width`, `height`, `fps`, `sample_rate`, `channels` and `buffer_ms`. Needs camera or audio permission. |
| `POST /stop-camera`    | Optional `serial`. Stops the running camera or audio-only session.                     |
| `GET /camera-picture` | Optional `serial` and `camera`. One JPEG picture from a running camera. |
| `POST /listen` | Optional `serial`, `source` (`mic` or `output`) and `seconds` (1 to 30). Returns a WAV file. Needs audio permission. |
| `GET /game-profiles` | The game controls set up on this PC. |
| `POST /play-game` | `moves` with a `control` and optional `direction`, `hold_ms` and `start_ms`. Needs control permission. |
| `POST /start-screen` / `POST /stop-screen` | `serial` and optional `display`. Opens or closes a screen in Ghosthands. |
| `POST /screen-quality` | `serial`, optional `display`, and `quality` (`full` or `grid`).                         |
| `POST /broadcast-input` | `targets` (each `serial` and optional `display`) and one `input` tap, swipe, scroll, key or text. |
| `POST /nickname`       | `nickname`. Changes the caller's display name.                                         |
| `POST /update-macro` / `POST /delete-macro` | `id` and optional `name`, `about`, `devices` and `steps`; or `id` to delete a macro. Fields are in [Macros](../macros/). |

## Rescue actions

Rescue endpoints use the same token, caller identity, activity log and permission rules. They are listed in MCP, the script API and both SDKs:

| Endpoint | What it does |
| -------- | ------------ |
| `POST /rescue/fastboot-identify` | Reads a phone in fastboot (`fastboot devices` and `fastboot getvar all`). Optional `serial`. |
| `POST /rescue/fastboot-reboot` | Reboots a phone out of fastboot. Needs a click from the user. |
| `GET /rescue/emulator-info?product=` | Lists the Android SDK, emulator and images for the emulator twin. |
| `POST /rescue/emulator-create` | Creates and starts the emulator twin. Optional `product` codename. |
| `POST /rescue/wifi-pair` | Pairs with a new phone over Wi-Fi and connects. `host`, `pairingPort`, `code` and `connectPort`. Needs a click from the user every time. |
| `POST /rescue/wifi-connect` | Connects to an already paired phone with `host` and `port`. |
| `GET /rescue/folders?serial=` | Lists folders under `/sdcard`. Never changes the phone. |
| `POST /rescue/choose-folder` | Opens the folder picker for the user. Agents cannot pass a PC path. Needs a click from the user. |
| `POST /rescue/pull-folder` | Copies one `/sdcard` folder into the PC folder the user picked in the app. `serial` and `folder`; a `path` field is rejected. Needs a click from the user for every run. |
| `GET /rescue/speech-info` / `POST /rescue/speak` | Checks optional PC text-to-speech and speaks `text` for a voice step. |
| `POST /rescue/rehearsal/record` | Saves a rehearsal macro from `name` and `steps`. |
| `POST /rescue/rehearsal/run` | Runs a saved rehearsal on the twin or a device with `name` (or id), optional `serial`, `display` and `params`, and records the result. |
| `GET /rescue/rehearsal/export?name=` | Returns `markdown` and `html` instructions for a saved rehearsal. |
| `GET /rescue/progress` | Reports copy, rehearsal and emulator progress. |

## Control modes and holds

Each device has a control mode: `shared` (default), `user` (user only) and `agents`. The window sets it with the `control:set` IPC message (`{ serial, mode }`) and reads it with `control:state` (`{ serial, mode, holding }`). When the user acts on a device, `holding` is true for two seconds after the last input; agent input actions on that device return 409 with a message containing `held by user`, while reads continue. A `needs_user` answer means a one-shot action needs a click in Ghosthands; answer the prompt or ask the user to do it, then retry. One-shot actions never get always-allow.

Macro endpoints (`GET /api/v1/macros`, `POST /api/v1/run-macro`, `POST /api/v1/save-macro`, `POST /api/v1/update-macro`,
`POST /api/v1/delete-macro`, `GET /api/v1/export-macro` and `POST /api/v1/import-macro`) are described in
[Macros](../macros/). Room endpoints are described in [Rooms and many phones](../rooms-and-many-phones/).

Coordinates are pixels of the latest screenshot, with `(0, 0)` at the top left. Points outside the screenshot are
refused. Each action returns `{ "device": ... }`. With `then_ui_tree: true`, it also returns `ui_tree` with a fresh
MCP-style list once the page settles, after at most 5 seconds. `wait-for-element` returns `found` plus any matching elements, with bounds.

Scripts have no raw shell tool. `install-apk`, `clear-app-data` and `logcat` are fixed tools with validated arguments
and permissions. The clipboard endpoints touch only the phone's clipboard behind the separate clipboard permission and
never read or change the PC clipboard.

## Errors

Errors are JSON objects with an `error` message:

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| 400    | Bad query or JSON body.                                                 |
| 401    | Missing or invalid token.                                               |
| 403    | Wrong Host header, or a request from a web page Origin.                 |
| 404    | Unknown endpoint.                                                       |
| 405    | Wrong method for a known endpoint.                                      |
| 409    | Ghosthands is paused, the user denied permission, the prompt is still open, a one-shot action needs a click (`needs_user`), or the user is using the device (`held by user`). |
| 500    | Another error, such as no ready device or a point outside the screen.   |

## SDKs

Ready-to-use TypeScript and Python clients cover every endpoint: [SDKs](../sdks/).

## OpenAPI

The OpenAPI 3.1 file is generated from the shared action registry and describes every endpoint, the bearer token and the caller header:
[openapi.yaml](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml). Run `pnpm openapi` after changing the registry; the parity test fails if the file is stale.

Next: [Architecture](../architecture/).
