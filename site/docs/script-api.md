---
title: Script API
description: Call Ghosthands from scripts and cron jobs over HTTP on localhost, with the same token and rules as agents.
sidebar:
  order: 6
  label: Script API
---

Ghosthands has an HTTP API next to MCP, for scripts written by agents or people: a cron job, a Python script or a CI
test. It runs inside the app on `127.0.0.1` only. Nothing goes through a cloud service.

## Address and token

The base URL is `http://127.0.0.1:47110/api/v1`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another
port. Use the same token as MCP from the Agents card (see [Connect an agent](../agents/)). Send it as
`Authorization: Bearer <token>`.

As with MCP, the request must go to `127.0.0.1` or `localhost`, and it must not carry an `Origin` header. Web pages
cannot call the API. Keep the token private: anyone with it can act as an agent.

## Caller names

Send `X-Ghosthands-Agent` with a name such as `nightly-check`. Ghosthands lowercases it and turns everything else into
single hyphens, at most 32 characters, like agent nicknames. If the header is missing or empty, the name is `script`.

Each caller name is an agent identity. It gets its own colour, cursor, permission prompts, activity entries and action
log lines, and it appears in the Agents list while Ghosthands runs. Its permissions are remembered per name and device
until the app quits, and its latest `ui-tree` is used by `tap-element` on later requests. The pause button and
Ctrl+Alt+P stop script calls too.

## Reading

| Endpoint                    | What it returns                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /devices`              | `{ "devices": [...] }` with serial, state, model and connection fields.                      |
| `GET /screenshot?serial=`   | A JPEG body with `X-Screen-Width` and `X-Screen-Height` headers in pixels.                   |
| `GET /ui-tree?serial=`      | `{ "device", "width", "height", "elements": [...] }` with the elements on screen.            |
| `GET /screen-state?serial=` | Foreground app and activity, keyboard, wakefulness, lock screen, orientation and screenshot blocking. |
| `GET /packages?serial=`     | `{ "device", "packages": [...] }`. Pass `third_party_only=false` to include system apps.     |

`serial` is optional when exactly one ready device is connected. The screenshot opens the device screen in Ghosthands
if it is not open. When the focused app blocks screenshots, the screenshot response has an
`X-Ghosthands-Warning` header.

Each element from `ui-tree` has `index`, `text`, `desc`, `id`, `class`, `center` (`{ "x", "y" }` in screenshot
pixels) and `flags`. The index matches `tap-element` and the MCP `ui_tree` list.

## Acting

Send JSON with `POST`. The body fields match the MCP tool arguments.

| Endpoint              | Body fields                                                                          |
| --------------------- | ------------------------------------------------------------------------------------ |
| `POST /tap`           | `x`, `y`, optional `serial`, `then_ui_tree`.                                         |
| `POST /tap-element`   | `index`, optional `serial`, `then_ui_tree`.                                          |
| `POST /long-press`    | `x`, `y`, optional `serial`, `duration_ms` (default 600).                            |
| `POST /swipe`         | `x1`, `y1`, `x2`, `y2`, optional `serial`, `duration_ms` (default 300), `then_ui_tree`. |
| `POST /scroll`        | `direction`, `amount`, optional `serial`, `x` and `y` together, `then_ui_tree`.      |
| `POST /type-text`     | `text`, optional `serial`, `then_ui_tree`.                                           |
| `POST /clear-text`    | Optional `serial`.                                                                   |
| `POST /key`           | `key`, optional `serial`, `then_ui_tree`.                                            |
| `POST /launch-app`    | `package`, optional `serial`, `then_ui_tree`.                                        |
| `POST /open-uri`      | `uri`, optional `serial`.                                                            |
| `POST /open-settings` | `page`, optional `serial`.                                                           |

Coordinates are pixels of the latest screenshot, with `(0, 0)` at the top left. Points outside the screenshot are
refused. Each action returns `{ "device": ... }`. With `then_ui_tree: true`, it also returns `ui_tree` with a fresh
MCP-style list after a 400 ms settle.

Scripts have no raw shell tool and no clipboard access.

## Errors

Errors are JSON objects with an `error` message:

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| 400    | Bad query or JSON body.                                                 |
| 401    | Missing or invalid token.                                               |
| 403    | Wrong Host header, or a request from a web page Origin.                 |
| 404    | Unknown endpoint.                                                       |
| 405    | Wrong method for a known endpoint.                                      |
| 409    | Ghosthands is paused, the user denied permission, or the prompt is still open. |
| 500    | Another error, such as no ready device or a point outside the screen.   |

## SDKs

Ready-to-use TypeScript and Python clients cover every endpoint: [SDKs](../sdks/).

## OpenAPI

The OpenAPI 3.1 file describes every endpoint, the bearer token and the caller header:
[openapi.yaml](https://github.com/Tctcl/ghosthands/blob/main/docs/api/openapi.yaml).

Next: [Architecture](../architecture/).
