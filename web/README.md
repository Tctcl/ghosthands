# Ghosthands website

The site for ghosthands.top: the start page, one page per use, devices, status, download and the docs in English and
German. Built with [Fumadocs](https://fumadocs.dev) on Next.js and exported as plain files, so it needs no server.

It replaced the hand-written page in `website/`, which is no longer served.

## Commands

Run these in `web/`. It has its own lockfile and is not part of the app's workspace.

```sh
pnpm install
pnpm dev           # local preview with reload
pnpm build         # static site in out/
pnpm check:links   # after a build: fails on broken internal links
pnpm types:check
pnpm lint
```

## Where things are

- `../site/docs` and `../site/de/docs`: the docs. Edit them there. tctcl.dev builds from the same files.
  `scripts/sync-docs.mjs` copies them into `content/` (not in git) before every build.
- `src/data/features.ts`: every claim with its status, the tested phones and the devices on the shelf. A feature is
  `tested` only after it ran on the device named next to it. Keep it in step with the status table in `../README.md`
  and with `../docs/device-support.md`.
- `src/data/use-cases.ts`: the text of the use pages.
- `src/data/release.ts`: the version and files on the download page. Change it after a new release is on GitHub.
- `src/components/shelf.tsx`: the shelf. A device lights up when `works` is true.
- `src/components/parts.tsx`: `Placeholder` marks where a real recording goes. Don't fill it with mockups.
- `src/app/global.css`: brand tokens, copied from `../src/renderer/src/styles/tokens.css`, and the layout.

## Deploy

Every push to `main` deploys. Coolify builds `web/Dockerfile` from the repository root (base directory `/`, Dockerfile `/web/Dockerfile`), because
the build also reads `../site`. nginx serves the result. A failed build leaves the running site as it is.

The imprint needs three build variables in Coolify: `IMPRINT_STREET`, `IMPRINT_CITY` and `IMPRINT_EMAIL`. They never belong in
this repository, because it is public. Without them the page links to the imprint of tctcl.dev.
