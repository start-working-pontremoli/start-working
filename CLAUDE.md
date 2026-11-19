# CLAUDE.md

## Build

- Sources live in `src/`; `npm run build` (runs `build.mjs`) writes the site to `dist/`.
- After every change to the site, run `npm run build` so the user can check the result directly in `./dist`.

## Source conventions

- Translations sit next to the Italian: `Italiano||English` in a text or in an `alt`/`aria-label`/`placeholder`/`title`/meta `content` attribute. A text translated once is translated everywhere it appears. The legal pages keep a full `<article lang="en">`.
- `<!-- include _file.html -->` pulls in a partial (menu, lightbox, footer, rights lists). The build also defaults: a `<figure>` without `<figcaption>` gets its `alt` as caption; `.webp` photos load lazily unless they set `loading`; links to other sites open in a new tab.
- `style.css` uses native nesting; lightningcss flattens, prefixes and minifies it at build time.
