# Ghosthands usage stats server

This server receives the usage reports that Ghosthands users choose to share, keeps them for a
limited time, and shows them on a password-protected dashboard. It also publishes rounded totals
for the project website.

The app side is not part of this folder. Nothing here is deployed yet. The reports are described in
`src/shared/usage/`, which both the app and this server use.

## What is stored

Only what the report format allows. Every value comes from a fixed list, a range, a bounded number
or a strict pattern. There is no free text and no serial, file name, app name, typed text or tap
position.

| Where | What | How long |
| --- | --- | --- |
| `runs` | Run code (random, made by the app for each start), day first and last received, time of the newest report, newest part number, final and late flags, cut-off flag, and the state of the newest part (basics, phones, problems, features, agents) | `KEEP_DAYS` after the day it was first received |
| `run_events` | Timeline events: sequence number, seconds since the app opened, kind and fixed fields. At most 20,000 per run. A run past that is marked cut off | Same as `runs` |
| `deleted_runs` | SHA-256 hash of a run code that was deleted by a user, or expired, and the day that happened. Stops later parts of that run from coming back | `KEEP_DAYS` after that day |
| `frozen_*` | Weekly totals, written in full before the first run of that week is deleted | Kept. Only counts, no run codes |

Not stored anywhere: IP addresses, user agents, request logs, cookies other than the dashboard
session. The rate limiter keeps a salted hash of an address in memory only, with a salt that
changes every hour.

The time of the newest report is kept only to show "last heard from 3 minutes ago" for open runs.
Runs are shown by the day they were first received.

## How reports are counted

- A report is one part of a run. A newer part replaces the state of the run. An older part never
  does, but its timeline events are still added. A timeline event is stored once per sequence number.
- Totals are never added up part by part. They are computed from the stored runs, so a run sent in
  12 parts counts exactly once. The test `server/stats/store.test.ts` checks this.
- A deleted run leaves the totals of weeks that are not frozen yet. A frozen week stays as it was
  written, and late parts for it are ignored.

## Endpoints

- `POST /v1/report`: one report, `application/json`, at most 256 KB. Answers `204` whether the report
  was stored, already known, deleted or for a frozen week. Answers `400` for a report that does not
  match the format, and `429` when one address sends too many.
- `DELETE /v1/runs/:run`: deletes one run. Always `204`.
- `GET /v1/public`: rounded totals for the website, cached for an hour. A phone model is listed only
  after 10 reports. Allows any origin. Nothing about a single run.
- `GET /health`: `{"ok":true}`.
- `/`, `/setup`, `/phones`, `/problems`, `/features`, `/runs`, `/runs/:run`: the dashboard, behind a
  sign-in. Refuses to serve when `DASHBOARD_PASSWORD_HASH` is not set.

## Configuration

`server/stats/config.ts` is the only file that reads environment variables.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Address to listen on. Use `0.0.0.0` only inside a container or behind a proxy. |
| `PORT` | `8787` | Port to listen on. `0` picks a free port. |
| `DATA_DIR` | `./stats-data` | Folder with `stats.sqlite`. |
| `DASHBOARD_PASSWORD_HASH` | none | scrypt hash of the dashboard password. Without it the dashboard refuses to serve. |
| `KEEP_DAYS` | `90` | Days runs and timelines are kept, from 1 to 3650. |
| `TRUST_PROXY` | off | Set to `1` only behind a proxy that sets `X-Forwarded-For`. The address is used for rate limits only, never stored. |

Make the password hash. The password is read from stdin and never written anywhere:

```sh
printf '%s' 'your long password' | node server/stats/make-password-hash.ts
```

Keep the hash in an environment file that is not committed.

## Running it

Needs Node 26.15.0, which runs the TypeScript files directly. Run from the repository root.

```sh
pnpm install --frozen-lockfile
DATA_DIR=./stats-data DASHBOARD_PASSWORD_HASH='scrypt$...' node server/stats/main.ts
```

It stops cleanly on SIGTERM and SIGINT.

Demo with made-up data, on `127.0.0.1:8787` with a random password it prints. Its data folder is
deleted when it stops:

```sh
node server/stats/demo.ts
```

With Docker, from the repository root. The image was not built in this change, so check it with
`docker build` before use:

```sh
docker build -f server/stats/Dockerfile -t ghosthands-stats .
docker run -d --name ghosthands-stats \
  -p 127.0.0.1:8787:8787 \
  -v ghosthands-stats-data:/data \
  --env-file ./stats.env \
  ghosthands-stats
```

Publish the port on `127.0.0.1` and put a TLS reverse proxy in front for public access. The
dashboard cookie is marked `Secure` whenever `HOST` is not a local address.

## Backups

The data is one SQLite database in WAL mode. Back up with the server running:

```sh
sqlite3 ./stats-data/stats.sqlite ".backup './backup-$(date +%F).sqlite'"
```

Or stop the server and copy `stats.sqlite` together with `stats.sqlite-wal` and `stats.sqlite-shm`.
To restore, stop the server and put the files back in `DATA_DIR`.

## Update this server together with the app

The server refuses a report that names an action id it does not know, with `400`, and then the whole
report is lost. The action ids come from the app's action registry. When the app adds an action,
deploy this server first, or at the same time. Also keep the zod version in the Dockerfile equal to
the one in `pnpm-lock.yaml`.

## Tests

`pnpm test` runs `server/stats/*.test.ts`. They use real HTTP on port 0 with a temporary folder
and an injected clock. They cover format and size limits, duplicates, out-of-order parts, a 12-part
run, deletion, expiry, the 10-report rule, public output, addresses, sign-in limits, escaping and
every page with and without data.
