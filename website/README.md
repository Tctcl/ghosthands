# Ghosthands website

The marketing site for Ghosthands: plain HTML, CSS and a little vanilla
JavaScript. There are no npm dependencies, no build step and no third-party
requests. Fonts, logos and styles are served from this folder.

## Preview locally

Open `index.html` in a browser. Everything works from the file system, apart
from copying the MCP command to the clipboard on browsers that only allow
clipboard access on secure origins (the button falls back where it can).

For a closer match to production, serve this folder with any static file
server and open the local address it prints.

## Deployment

Coolify serves the `website/` folder as a static site: no build command and no
output directory beyond this folder.

## Files

- `index.html` — the page. The working tagline lives in one place, the
  `.hero__tagline` paragraph, so it is easy to change.
- `styles.css` — brand tokens from `src/renderer/src/styles/tokens.css`,
  self-hosted `@font-face` rules, layout and the CSS-only hero animation.
  Motion is disabled under `prefers-reduced-motion: reduce`.
- `site.js` — progressive enhancement only: adds the `js` class and wires the
  copy button for the MCP command. The page reads fine without it.
- `assets/` — copies of the logo SVGs from `docs/brand/`. The app icon is also
  the favicon and Open Graph image.
- `fonts/` — the latin variable woff2 files copied from
  `node_modules/@fontsource-variable/{bricolage-grotesque,geist,geist-mono}`,
  with each package's `LICENSE-*.txt` (SIL Open Font License 1.1).

## Copy rules

Only claim what works in the app today. Anything not built yet is marked
Planned. No hype words, no emoji, no exclamation marks, no numbers or
benchmarks, no download buttons or installers. The footer's Impressum and
Datenschutz links point at `#impressum-todo` until the real pages are linked.
