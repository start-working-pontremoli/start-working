// Builds src/ into dist/: one minified file per page, with its CSS, JavaScript and English inlined, plus the images and
// data it uses. The English sits next to the Italian in the pages, "Italiano||English", in a text or an attribute; a text
// translated once is translated wherever it appears.
import fs from 'node:fs';
import { minify } from 'html-minifier-terser';
import { minify as terser } from 'terser';
import { transform } from 'lightningcss';

const src = (f) => fs.readFileSync(`src/${f}`, 'utf8');
const ent = { amp: '&', lt: '<', gt: '>', quot: '"', copy: '©', nbsp: '\u00a0' };
const text = (s) => s.replace(/&(\w+);/g, (m, e) => ent[e] ?? m).trim();
const EN = {};
const pages = Object.fromEntries(['index', 'pontremoli', 'privacy', 'cookie'].map((p) => [p, src(p + '.html')
  .replace(/<!-- include (\S+) -->/g, (_, f) => src(f).replaceAll(p === 'index' ? 'index.html#' : '\0', '#'))
  .replace(/<figure>(<img [^>]*alt="([^"]*)"[^>]*>)<\/figure>/g, '<figure>$1<figcaption>$2</figcaption></figure>') // a caption defaults to the alt text
  .replace(/<img (?![^>]*loading)([^>]*\.webp")/g, '<img loading="lazy" $1') // photos load lazily, unless they say otherwise
  .replace(/<a ([^>]*href="https?:\/\/(?!www\.start-working)[^>]*)>/g, (m, a) => (a.includes('target=') ? m : `<a ${a} target="_blank" rel="noopener">`)) // other sites open in a new tab
  .replace(/(>|(?:alt|placeholder|aria-label|title|content)=")([^<>"]*?)\|\|([^<>"]*)/g, (_, a, it, en) => {
    const [ws] = en.match(/\s*$/);
    EN[text(it)] = text(en);
    return a + it + ws;
  })]));
const js = (await terser(src('main.js'), { toplevel: true, compress: { passes: 3, ecma: 2020 }, mangle: true, format: { comments: false } })).code;
const css = transform({ code: Buffer.from(src('style.css')), minify: true, targets: { safari: 16 << 16, chrome: 110 << 16 } }).code;

fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist/data', { recursive: true });
const used = new Set(['data/people.json']);
for (const [p, page] of Object.entries(pages)) {
  const dict = JSON.stringify(Object.fromEntries(Object.entries(EN).filter(([it]) => page.includes(it) || page.includes(it.replaceAll('&', '&amp;')))));
  const out = await minify(page.replace('</body>', () => `<script>window.EN=${dict.replace(/</g, '\\u003c')};${js}</script></body>`)
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
    .replace('href="img/favicon.svg"', () => `href="data:image/svg+xml,${encodeURIComponent(src('img/favicon.svg'))}"`), {
    collapseWhitespace: true, conservativeCollapse: true, removeComments: true, removeRedundantAttributes: true,
    removeScriptTypeAttributes: true, useShortDoctype: true, sortAttributes: true, sortClassName: true,
  });
  fs.writeFileSync(`dist/${p}.html`, out);
  for (const [m] of out.matchAll(/(?:img|data)\/[\w.-]+\.\w+/g)) used.add(m);
  console.log(`${(p + '.html').padEnd(16)} ${(out.length / 1024).toFixed(1)} KB`);
}
fs.mkdirSync('dist/img');
for (const f of used) fs.copyFileSync(`src/${f}`, `dist/${f}`);
console.log(`${used.size} images and data files`);
