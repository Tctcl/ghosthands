# Ghosthands website

The marketing site for Ghosthands: plain HTML, CSS and a little vanilla
JavaScript. There are no npm dependencies, no build step and no third-party
requests. Fonts, logos and styles are served from this folder.

## Preview locally

Open `index.html` in a browser. Everything works from the file system, apart
from copying commands to the clipboard on browsers that only allow clipboard
access on secure origins (the button falls back where it can).

For a closer match to production, serve this folder with any static file
server and open the local address it prints.

## Deployment

Coolify serves the `website/` folder as a static site: no build command and no
output directory beyond this folder.

## Files

- `index.html` — the page, people first: Use, Play, Camera and mic, Automate,
  Agents, Many phones, Compare, Download and FAQ. The headline and descriptive
  line live in `.hero__title` and `.hero__tagline`.
- `styles.css` — brand tokens from `src/renderer/src/styles/tokens.css`,
  including the light theme, self-hosted `@font-face` rules and layout. Motion
  is disabled under `prefers-reduced-motion: reduce`.
- `site.js` — progressive enhancement only: adds the `js` class, wires the
  copy buttons for commands and switches between the dark and light themes.
  The page reads fine without it.
- `assets/` — copies of the logo SVGs from `docs/brand/`. The app icon is also
  the favicon and Open Graph image.
- `assets/screens/` — placeholders for real screenshots and a short video. The
  page uses sized boxes with `img` alt text and TODO comments; add real
  captures only, never mockups. See `assets/screens/README.md`.
- `fonts/` — the latin variable woff2 files copied from
  `node_modules/@fontsource-variable/{bricolage-grotesque,geist,geist-mono}`,
  with each package's `LICENSE-*.txt` (SIL Open Font License 1.1).

## Copy rules

Say what works in the app today, and label every coming or planned feature
plainly (Coming, First release pending, Not built yet). No hype words, no
emoji, no exclamation marks, no invented numbers or quotes, and no
testimonials. The Download section covers Windows 10, Windows 11 and Linux
installers once the first release is published, plus winget, Scoop and the AUR
package. The footer links the Impressum and Datenschutz pages on tctcl.de.
