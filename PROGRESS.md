# Progress

**Summary (from the repo, 2026-12-21)**
1. What: Ghosthands, an Electron desktop app that will let AI agents see and control Android devices through adb and scrcpy, and show the user everything they do.
2. For: people who run AI agents (MCP clients) against Android phones or emulators and want to watch them; for now, anyone who wants to see and use a phone from their PC.
3. Run: from source for now (Node 26.15.0, pnpm 12.29.0, `pnpm install`, `pnpm dev`), with adb from the Android platform tools or the in-app one-click download. Installers are configured for Windows 10, Windows 11 and Linux; the first release is pending.
4. State: early. Built: screens, input, clipboard, agents over MCP, permissions, script API, SDKs (unpublished), macros, Use mode, one-click adb. Not built yet: installers (configured, first release pending), camera and audio mode, games mode, rooms/virtual displays, multi-phone grid.
5. License: MIT, Copyright 2026 Luke Hohlin (tctcl).

## Website setup

- Step 1 (site/, English): rewrote site/index.md (today vs not yet, docs links), added site/docs/install.md, getting-started.md, architecture.md, updated site/project.json links to the docs pages. Check: see step 4.
- Step 2 (German pages): rewrote site/de/index.md, added site/de/docs/install.md, getting-started.md, architecture.md (du, German docs style). Check: see step 4.
- Step 3 (repository files): all already existed. Changed README.md only: required status line, link to https://tctcl.de/apps/ghosthands/, platforms stated as tested (Windows) instead of claimed. LICENSE (MIT, Luke Hohlin (tctcl)), CODE_OF_CONDUCT.md (CC 3.0 link + contact), SECURITY.md (private reporting), CONTRIBUTING.md (real commands, Conventional Commits), issue and PR templates (bug asks version, OS, steps) checked and left as they are. Check: PASSED.
- Step 4 (checks): relative links, anchors and trailing slashes in site/: PASSED (8 pages, 0 problems, checked with a temporary script in the scratchpad, not in the repo). Banned words, "!" outside code, emoji: PASSED after rewording two "unlock" lines. project.json is valid JSON and its relative links resolve: PASSED. Every site/de/ page has an English original: PASSED. tctcl.de preview (`TCTCL_LOCAL_PROJECTS="Tctcl/ghosthands=../ghosthands" pnpm build`): the build PASSED (93 pages), but Ghosthands isn't in tctcl.de's projects.json, so its pages weren't rendered (QUESTIONS.md #21). tctcl.de was not edited.

STOP.

## Files

Created: PROGRESS.md, site/docs/install.md, site/docs/getting-started.md, site/docs/architecture.md, site/de/docs/install.md, site/de/docs/getting-started.md, site/de/docs/architecture.md.
Changed: site/index.md, site/de/index.md, site/project.json, README.md, QUESTIONS.md.
Checked and left as they are: LICENSE, CODE_OF_CONDUCT.md, SECURITY.md, CONTRIBUTING.md, .github/ISSUE_TEMPLATE/bug_report.yml, .github/ISSUE_TEMPLATE/feature_request.yml, .github/PULL_REQUEST_TEMPLATE.md.

Open questions and choices: [QUESTIONS.md](QUESTIONS.md), items 21 to 26.
- Follow-up: Ghosthands is live at https://tctcl.de/apps/ghosthands/ (registered in tctcl.de by another agent). All eight pages, both hero buttons and the icon render.
