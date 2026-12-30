# Contributing

Thanks for your interest in Ghosthands. Issues and pull requests are welcome.
For anything bigger than a fix, open an issue first so we can agree on the
approach.

## Setup

You need Node.js 26.15.0 (see `.node-version`; fnm, nvm or Volta pick it up)
and pnpm 12.29.0 (set in `packageManager`). For trying the app you also want
adb and an Android phone or emulator. The tests need neither.

```sh
git clone https://github.com/Tctcl/ghosthands.git
cd ghosthands
pnpm install      # also installs the git hooks
pnpm dev
```

## Commands

```sh
pnpm dev          # the app with hot reload
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

The pre-commit hook runs `typecheck`, `lint` and `test`, except when every
staged file is Markdown (`.md`), in which case it skips them. CI runs all four
gates on every pull request.

`pnpm test:browser` runs the browser driver against a real Chrome, Edge or
Chromium on your computer. Run it when you change `src/main/drivers`. CI runs
it on windows-latest with the installed Chrome; it isn't part of the hook.
`GHOSTHANDS_BROWSER_PATH` picks the browser.

[bench/browser](bench/browser/README.md) compares the browser driver with
Playwright MCP.

## Code and design

Read [AGENTS.md](AGENTS.md) for the project rules: Electron security settings,
no `as any`, adb only through `execFile`, and more. The design is in
[docs/architecture.md](docs/architecture.md), the brand voice and tokens in
[docs/brand/README.md](docs/brand/README.md).

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/):
  `feat: show live screen tiles`, `fix: parse offline devices`.
  commitlint checks every commit message.
- The pull request title must be a Conventional Commit too. A CI check
  enforces it.
- Pull requests are merged with rebase merges, so keep commits tidy.

## Releases

[release-please](https://github.com/googleapis/release-please) reads the
commits on `main` and keeps a release PR open with the changelog and version
bump. Merging it tags the release. Installers will be built from those tags
once packaging is set up. Don't bump versions or edit `CHANGELOG.md` by hand.
