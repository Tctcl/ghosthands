# AGENTS.md

Standing instructions for anyone, human or AI agent, working on Ghosthands.

Ghosthands is an Electron desktop app that lets AI agents see and control
Android devices through adb and scrcpy, and shows the user everything they do.
The design is in [docs/architecture.md](docs/architecture.md), the brand in
[docs/brand/README.md](docs/brand/README.md), open decisions in
[QUESTIONS.md](QUESTIONS.md).

## Non-negotiables

- **The agent is never hidden.** Every agent action is drawn (cursor, ripple,
  trail), every capability in use is shown (presence badges), and the user can
  pause all agents at once. A feature that would let an agent act unseen
  doesn't ship.
- **Electron security stays on:** `contextIsolation: true`, `sandbox: true`,
  `nodeIntegration: false`, a strict CSP. The renderer reaches the main
  process only through the typed `window.ghosthands` API from the preload
  script. Validate every IPC message in main.
- **Only the main process runs adb, starts browsers or opens sockets.** adb runs through
  `execFile` with an argument array and a timeout, or, for the long-running
  scrcpy server, `spawn` with an argument array that the session kills when
  it stops. Never a shell string. Validate every serial with `serialSchema`.
- **Screens start only when the user asks**, or later when an agent with
  permission does. Never on their own because a phone is plugged in.
- **The MCP server listens on `127.0.0.1` only** and every agent needs its own
  token. The OBS pages under `/obs/` on the same port need the random key in
  their address instead, and serve video only.
- **`src/main/config.ts` is the only module that reads `process.env`.**
- **No secrets anywhere.** No `.env` files, tokens or keys in the repo.
- **Dependencies:** add new ones only after discussion. Use `pnpm add`, never
  type versions into `package.json`, never hand-edit `pnpm-lock.yaml`.
- **Third-party code and binaries** (scrcpy-server, code borrowed from
  JuanCF/scrcpy-mcp, fonts) get a NOTICE entry in the same change.

## Commands

```sh
pnpm install      # dependencies (CI: --frozen-lockfile)
pnpm dev          # run the app with hot reload
pnpm typecheck    # tsc for main/preload/shared and for the renderer
pnpm lint         # oxlint
pnpm test         # vitest
pnpm test:browser # the browser driver against an installed Chrome, Edge or Chromium
pnpm build        # electron-vite build to out/
pnpm preview      # run the built app
```

`typecheck`, `lint`, `test` and `build` must all pass before a change is done.
Toolchain: Node 26.15.0 (`.node-version`), pnpm 12.29.0 (`packageManager`).

## Layout

```
src/main/       main process: the hub (adb, sessions, MCP, permissions)
src/preload/    the window.ghosthands bridge (CommonJS, sandboxed)
src/renderer/   the UI (React)
src/shared/     types and pure functions used on both sides
docs/           architecture and brand
site/           the project page on tctcl.de (Markdown only)
```

## TypeScript style

- ESM, bundler resolution. Strict mode with `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes`: handle `undefined` explicitly.
- `verbatimModuleSyntax`: use `import type` for types.
- **Forbidden:** `as any`, `@ts-ignore` / `@ts-expect-error`, non-null
  assertions (`!`). Narrow instead.
- Parse in pure functions (in `src/shared` when the UI needs them too), kept
  apart from code that runs processes.
- Errors say what the user can do next ("adb was not found. Install Android
  platform tools, or set ADB_PATH.").

## UI and copy

- Use the tokens in `src/renderer/src/styles/tokens.css`; never hard-code a
  colour, size or radius the tokens already cover.
- Follow the brand voice in docs/brand/README.md: plain, concrete, sentence
  case, no hype words, no emoji, no exclamation marks.
- Respect `prefers-reduced-motion`: cursors move without trails or ripples.
- Text meets 4.5:1 contrast in both themes. Focus rings are 2px solid `focus`.

## Testing

- Vitest, globals off. Tests sit next to the code as `*.test.ts`.
- Unit-test parsers with realistic adb output: no devices, unauthorized,
  several devices, odd states.
- Tests never need a real device, adb or Electron. Inject fakes.
- A new driver passes the conformance suite (`src/main/drivers/conformance.ts`).
- **Before any release,** try a screen, a tap and the camera on a real phone by
  hand.

## Background workers

These rules are mandatory for the agent that leads the work.

- **The lead does only the critical part:** planning, hard design, anything that
  touches safety or permissions, review and merging. **Everything else goes to a
  worker:** code with a clear spec, tests, fixes, docs. The lead reads every diff
  and runs the checks before merging it.
- **Workers run only on `opencode-go/deepseek-v4.1-flash`.** No other model or
  provider, and no other kind of subagent, unless Luke asks for it.
- **At most five at once.** One task, one worktree outside the repo, one branch,
  one writer.
- **Start them only with `node scripts/worker.ts <worktree> <task.md>`.** It
  enforces the model, the limit and the worktree. Never call `opencode run`
  directly for a worker. The benchmarks in `bench/` start their own.
- Workers never start workers, push or merge.
- Never pipe `git commit` into `head` or anything else that stops reading. On
  Windows Git accepts the commit when the hook is killed that way.

## Git

- [Conventional Commits](https://www.conventionalcommits.org/) for commits and
  PR titles. commitlint checks commits, CI checks PR titles.
- PRs are rebase-merged. Keep each commit meaningful.
- Versions and CHANGELOG.md come from release-please. Don't edit them by hand.
- **Local commits on work branches are always fine. Pushing, and merging to
  main, need sign-off from the orchestrator. No releases unless explicitly
  asked.**
