// Start Working Pontremoli: everything the pages do.
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const make = (tag, props) => Object.assign(document.createElement(tag), props);
const icon = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const side = (e) => ({ ArrowLeft: -1, ArrowRight: 1 })[e.key]; // ← → as a step
const onLang = [];

/* Language: the pages are in Italian; window.EN (inlined by the build) maps each Italian text to its English */
const EN = window.EN || {};
let lang = localStorage.lang || (navigator.language.startsWith('en') ? 'en' : 'it');
const T = (it, en) => (lang === 'en' && (en || EN[it])) || it;
const texts = [], walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
for (let n; (n = walker.nextNode());) if (EN[n.nodeValue.trim()]) texts.push([n, n.nodeValue]);
const attrs = $$('[alt],[placeholder],[aria-label],[title],meta[content]').flatMap((el) =>
  ['alt', 'placeholder', 'aria-label', 'title', 'content'].filter((a) => EN[el.getAttribute(a)]).map((a) => [el, a, el.getAttribute(a)]));
const setLang = (l) => {
  lang = localStorage.lang = document.documentElement.lang = l;
  texts.forEach(([node, it]) => (node.nodeValue = it.replace(it.trim(), T(it.trim()))));
  attrs.forEach(([el, a, it]) => el.setAttribute(a, T(it)));
  $$('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === l));
  $$('article[lang]').forEach((a) => (a.hidden = a.lang !== l));
  onLang.forEach((f) => f());
};
$$('[data-lang]').forEach((b) => (b.onclick = () => setLang(b.dataset.lang)));

/* Menu: the button opens it, a click anywhere but the language switch closes it. The button steps aside while the page
   scrolls and comes back 1 second after it stops, never while a finger is still on the screen */
const menuBtn = $('#menu-btn'), menu = $('#menu');
const toggleMenu = (open) => {
  menu.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', open);
  menuBtn.ariaLabel = open ? T('Chiudi menu', 'Close menu') : T('Apri menu');
  document.body.style.overflow = open ? 'hidden' : '';
};
if (menuBtn) {
  let still, touching = false;
  const back = () => { clearTimeout(still); still = setTimeout(() => touching || menuBtn.classList.remove('away'), 1000); };
  addEventListener('scroll', () => { menuBtn.classList.add('away'); back(); }, { passive: true });
  addEventListener('touchstart', () => { touching = true; clearTimeout(still); }, { passive: true });
  addEventListener('touchend', (e) => { touching = e.touches.length > 0; if (!touching && menuBtn.classList.contains('away')) back(); }, { passive: true });
  menuBtn.onclick = () => toggleMenu(!menu.classList.contains('open'));
  menu.onclick = (e) => e.target.closest('[data-lang]') || toggleMenu(false);
  addEventListener('keydown', (e) => e.key === 'Escape' && toggleMenu(false));
}

/* The first video and the calendar follow the language; the video wall sits on the first video's blurred thumbnail */
onLang.push(() => {
  const video = $('[data-en]'), cal = $('#calendar'), v = video && `https://www.youtube.com/embed/${video.dataset[lang]}`;
  if (video && video.src !== v) video.src = v;
  video?.closest('section').style.setProperty('--bg', `url(https://i.ytimg.com/vi/${video.dataset[lang]}/hqdefault.jpg)`);
  if (cal && !cal.src.includes('hl=' + lang)) cal.src = cal.src.replace(/hl=\w+/, 'hl=' + lang);
});

/* The photo viewer: a click on a carousel's photo or video opens it full screen, with its caption. The buttons, ← →, a swipe
   or a click on either half of the photo step through that carousel; a click anywhere else closes */
const box = $('#lightbox');
if (box) {
  const img = $('img', box);
  let shots = [], shot = 0, x, swiped;
  const dropFilm = () => $('iframe', box)?.remove(); // also stops a playing video
  const view = (n) => {
    shot = (n + shots.length) % shots.length;
    const card = shots[shot], pic = $('img', card), film = $('iframe', card);
    img.hidden = !pic;
    dropFilm();
    if (pic) Object.assign(img, { src: pic.src, alt: pic.alt });
    else img.after(make('iframe', { src: film.src, title: film.title, allow: 'autoplay; fullscreen', allowFullscreen: true }));
    $('p', box).innerHTML = $(':scope > figcaption, :scope > span', card)?.innerHTML || '';
  };
  $$('.rail').forEach((rail) => {
    const cards = $$(':scope > figure, :scope > li > button', rail);
    cards.forEach((c, i) => c.addEventListener('click', (e) => { if (!e.target.closest('a')) { shots = cards; view(i); box.showModal(); } }));
  });
  for (const [cls, d, onclick] of [['prev', 'M15 5l-7 7 7 7', () => view(shot - 1)], ['next', 'M9 5l7 7-7 7', () => view(shot + 1)], ['close', 'M6 6l12 12M18 6L6 18', () => box.close()]])
    Object.assign($('.' + cls, box), { innerHTML: icon(d, 1.5), onclick });
  box.onclose = dropFilm;
  box.onkeydown = (e) => side(e) && view(shot + side(e));
  box.onpointerdown = (e) => { x = e.clientX; swiped = false; };
  box.onpointerup = (e) => { if (Math.abs(e.clientX - x) > 50) { swiped = true; view(shot + (e.clientX < x ? 1 : -1)); } };
  box.onclick = (e) => {
    if (swiped || e.target.closest('button')) return;
    const r = img.getBoundingClientRect();
    e.target === img ? view(shot + (e.clientX < r.left + r.width / 2 ? -1 : 1)) : box.close();
  };
}

/* Where we come from: a world map, shaded by how many of us came from each country. A click on a country lists who came
   from there (‹ › step through the countries, × closes). The page scrolls over the map as over any picture: Ctrl/⌘ + wheel
   or a pinch zooms, the mouse or two fingers pan. A prompt says how, and steps aside while the map is in use */
const map = $('#map');
if (map) {
  const tip = $('#tip'), prompt = $('#map-prompt'), W = 1000, H = 651, MIN = 30; // the map in SVG units, and the closest zoom
  let svg, byId = {}, pinned = null, vb, busyUntil = 0, idle;
  const country = (code) => new Intl.DisplayNames([lang], { type: 'region' }).of(code);
  const fill = (id) => {
    const g = byId[id], list = Object.keys(byId).sort((a, b) => country(byId[a][0].c).localeCompare(country(byId[b][0].c), lang)), i = list.indexOf(id);
    const btn = (className, ariaLabel, d, onclick) => make('button', { className, ariaLabel, innerHTML: icon(d), onclick });
    const bar = make('div', { className: 'tip-bar' }), names = make('div', { className: 'tip-list' });
    bar.append(make('b', { textContent: `${country(g[0].c)} (${g.length})` }),
      btn('prev', T('Paese precedente', 'Previous country'), 'M19 12H5M11 6l-6 6 6 6', () => pin(list.at(i - 1), true)),
      btn('next', T('Paese successivo', 'Next country'), 'M5 12h14M13 6l6 6-6 6', () => pin(list[(i + 1) % list.length], true)),
      btn('close', T('Chiudi'), 'M6 6l12 12M18 6L6 18', () => pin(null)));
    names.append(...[...g].sort((a, b) => a.city.localeCompare(b.city) || a.n.localeCompare(b.n)).map((p) => make('p', { textContent: `${p.n}, ${p.a} · ${p.city}` })));
    tip.replaceChildren(bar, names);
  };
  const showPrompt = () => prompt.classList.toggle('gone', !!pinned || Date.now() < busyUntil);
  const hidePrompt = () => { busyUntil = Date.now() + 1500; showPrompt(); clearTimeout(idle); idle = setTimeout(showPrompt, 1550); };
  const pin = (id, keep) => { // a second click on the open country closes it, unless it comes from the arrows
    $$('.on', svg).forEach((p) => p.classList.remove('on'));
    pinned = byId[id] && (keep || id !== pinned) ? id : null;
    tip.hidden = !pinned;
    showPrompt();
    if (!pinned) return;
    tip.style.height = map.offsetHeight + 'px';
    $$(`[data-id="${id}"]`, svg).forEach((p) => p.classList.add('on'));
    hidePrompt();
    fill(id);
  };
  onLang.push(() => pinned && fill(pinned));
  // The view takes the box's shape. Fully zoomed out the whole world fits; zoomed in, the view may pass the map's edge onto empty paper
  const clamp = ([x, y, w]) => {
    const r = map.clientHeight / map.clientWidth;
    w = Math.min(Math.max(W, H / r), Math.max(MIN, w));
    const h = w * r, fit = (c, v, M) => { if (v >= M) return M / 2; const m = v / 2 * Math.sqrt(1 - v / M); return Math.min(M - v / 2 + m, Math.max(v / 2 - m, c)); };
    return [fit(x + w / 2, w, W) - w / 2, fit(y + h / 2, h, H) - h / 2, w, h];
  };
  const draw = (v) => svg.setAttribute('viewBox', (vb = clamp(v)).join(' '));
  const toSvg = ([cx, cy]) => { const p = new DOMPoint(cx, cy).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  const pan = (a, b) => { const [x0, y0] = toSvg(a), [x1, y1] = toSvg(b); draw([vb[0] - x1 + x0, vb[1] - y1 + y0, vb[2]]); };
  const zoomAt = (c, k) => { const [px, py] = toSvg(c); draw([px - (px - vb[0]) * k, py - (py - vb[1]) * k, vb[2] * k]); hidePrompt(); }; // k > 1 zooms out
  new IntersectionObserver(async ([e], io) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const [markup, data] = await Promise.all([fetch('img/world-map.svg').then((r) => r.text()), fetch('data/people.json').then((r) => r.json())]);
    map.innerHTML = markup;
    map.removeAttribute('aria-busy');
    svg = $('svg', map);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    data.people.forEach((p) => (byId[p.id] ||= []).push(p));
    const most = Math.max(...Object.values(byId).map((g) => g.length));
    $$('path', svg).forEach((p) => {
      const g = byId[p.dataset.id];
      if (!g) return;
      p.style.setProperty('--w', 0.35 + 0.65 * Math.sqrt(g.length / most)); // square root, so a few people still show
      p.tabIndex = 0;
      p.onkeydown = (e) => e.key === 'Enter' && pin(p.dataset.id);
    });
    svg.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt([e.clientX, e.clientY], Math.exp(e.deltaY * 0.01)); } }, { passive: false });
    svg.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
    // The mouse drags (captured, so it keeps going across countries); one finger scrolls the page; two pinch and pan. A drag isn't a tap
    const pts = new Map();
    let last = null, moved = 0, downOn = null;
    const mid = () => { const [a, b] = pts.values(); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
    svg.onpointerdown = (e) => {
      if (e.pointerType === 'mouse') { e.preventDefault(); svg.setPointerCapture(e.pointerId); }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { moved = 0; downOn = e.target.dataset.id; }
      last = pts.size === 2 ? mid() : null;
    };
    svg.onpointermove = (e) => {
      const p = pts.get(e.pointerId), now = [e.clientX, e.clientY];
      if (!p) return;
      if (pts.size === 1) {
        moved += Math.hypot(now[0] - p[0], now[1] - p[1]);
        if (e.pointerType !== 'touch') { pan(p, now); if (moved > 5) hidePrompt(); }
      }
      pts.set(e.pointerId, now);
      if (pts.size === 2) {
        const m = mid();
        if (last) { pan(last, m); zoomAt(m, last[2] / m[2]); }
        last = m;
        moved = 99;
      }
    };
    svg.onpointerup = (e) => { if (pts.size === 1 && moved < 5) pin(downOn); pts.delete(e.pointerId); last = pts.size === 2 ? mid() : null; };
    svg.onpointercancel = (e) => { pts.delete(e.pointerId); last = null; moved = 99; };
    draw([408, 300 - 120 * map.clientHeight / map.clientWidth, 240]); // the first view: Europe, 240 units wide
    addEventListener('resize', () => draw(vb));
  }, { rootMargin: '600px 0px' }).observe(map);
}

/* How to join: the letter is postmarked with today's date and flies off when sent (FormSubmit) */
const form = $('#form');
if (form) {
  onLang.push(() => {
    const d = Object.fromEntries(new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Rome' })
      .formatToParts(new Date()).map((p) => [p.type, p.value]));
    $('#pm-day').textContent = d.day;
    $('#pm-month').textContent = d.month.replace('.', '').toUpperCase();
    $('#pm-year').textContent = d.year;
  });
  const btn = $('[type=submit]', form), status = $('#status'), thanks = $('#thanks');
  form.onsubmit = async (e) => {
    e.preventDefault();
    btn.disabled = true;
    status.textContent = T('La stiamo imbucando…', 'Posting it…');
    form.classList.add('posted');
    try {
      const res = await fetch(form.action.replace('.co/', '.co/ajax/'), { method: 'POST', headers: { Accept: 'application/json' }, body: new FormData(form) });
      if (String((await res.json()).success) !== 'true') throw 0;
      status.textContent = '';
      setTimeout(() => form.classList.add('sent'), 500);
      setTimeout(() => { btn.disabled = false; form.hidden = true; thanks.hidden = false; form.reset(); }, 1400);
    } catch {
      form.classList.remove('posted');
      status.textContent = T('Qualcosa è andato storto. Riprova o scrivici a info@start-working.it.', 'Something went wrong. Please try again or email us at info@start-working.it.');
      btn.disabled = false;
    }
  };
  $('#again').onclick = () => { form.classList.remove('posted', 'sent'); form.hidden = false; thanks.hidden = true; };
}

setLang(lang);

/* Carousels: swipe, scroll, click a neighbour or use ‹ ›. The item in place is .active, those wholly in view are .seen and
   take clicks. With the mouse over a carousel's section, ← → turn it */
let hoverStep = null;
$$('.rail').forEach((rail) => {
  const items = [...rail.children], left = (el) => el.getBoundingClientRect().left;
  const snap = () => left(rail) + (parseFloat(getComputedStyle(rail).scrollPaddingLeft) || 0); // where an item in place starts
  // scrolls only the rail sideways, never the page (as scrollIntoView would)
  const go = (i) => rail.scrollBy({ left: left(items[Math.max(0, Math.min(items.length - 1, i))]) - snap(), behavior: 'smooth' });
  // one item at a time, or a whole page when several are in view at once (the press grid)
  const step = (s) => (items.filter((it) => it.classList.contains('seen')).length > 1 ? rail.scrollBy({ left: s * rail.clientWidth, behavior: 'smooth' }) : go(items.indexOf($(':scope > .active', rail)) + s));
  const btn = (cls, ariaLabel, d, s) => make('button', { className: 'rail-btn ' + cls, ariaLabel, innerHTML: icon(d, 1.6), onclick: () => step(s) });
  const prev = btn('prev', 'Precedente', 'M15 5l-7 7 7 7', -1), next = btn('next', 'Successivo', 'M9 5l7 7-7 7', 1), nav = make('div', { className: 'rail-nav' });
  const wrap = make('div', { className: 'rail-wrap' });
  rail.before(wrap);
  nav.append(prev, next);
  wrap.append(rail, nav);
  const mark = () => {
    const r = rail.getBoundingClientRect(), s = snap(), near = items.reduce((a, b) => (Math.abs(left(b) - s) < Math.abs(left(a) - s) ? b : a));
    items.forEach((it) => {
      const b = it.getBoundingClientRect();
      it.classList.toggle('active', it === near);
      it.classList.toggle('seen', b.left >= r.left - 2 && b.right <= r.right + 2);
    });
    prev.disabled = near === items[0];
    next.disabled = items.at(-1).classList.contains('seen');
  };
  rail.addEventListener('scroll', mark, { passive: true });
  addEventListener('resize', mark);
  items.forEach((it, i) => it.addEventListener('click', (e) => { if (!it.matches('.active, .seen')) { e.preventDefault(); e.stopPropagation(); go(i); } }, true));
  rail.tabIndex = 0;
  rail.onkeydown = (e) => e.key.startsWith('Arrow') && (e.preventDefault(), go(items.indexOf($(':scope > .active', rail)) + (e.key === 'ArrowLeft' ? -1 : 1)));
  const sec = wrap.closest('section');
  sec.addEventListener('mouseenter', () => (hoverStep = step));
  sec.addEventListener('mouseleave', () => hoverStep === step && (hoverStep = null));
  mark();
});
addEventListener('keydown', (e) => {
  if (!hoverStep || !side(e) || e.altKey || e.metaKey || e.ctrlKey || e.target.closest?.('input, textarea, select, [contenteditable], .rail, dialog[open]')) return;
  e.preventDefault();
  hoverStep(side(e));
});

/* Beside the menu button, the name of the chapter on screen (from the menu); a click scrolls back to that chapter's start */
const chapter = $('#chapter');
if (chapter) {
  let here = null;
  const show = () => {
    const a = here && $$('#menu a').find((l) => l.hash === '#' + here.id);
    chapter.textContent = a ? a.textContent : '';
    chapter.hidden = !a;
  };
  const io = new IntersectionObserver((es) => { es.forEach((e) => e.isIntersecting && (here = e.target)); show(); }, { rootMargin: '-40% 0px -59% 0px' });
  $$('.hero, header#lunigiana, main > section').forEach((s) => io.observe(s)); // the heroes have no chapter: the pill hides there
  onLang.push(show);
  chapter.onclick = () => here?.scrollIntoView({ behavior: 'smooth' });
}

/* Every photo: its address for the blurred copy behind it (--bg), and where it sits in its frame once fitted whole (--px/--py,
   --pw/--ph), so a credit can lie on the photo itself */
const place = (img) => {
  if (!img.naturalWidth) return;
  const cw = img.clientWidth, ch = img.clientHeight, ar = img.naturalWidth / img.naturalHeight, s = img.parentElement.style;
  let w = cw, h = cw / ar;
  if (h > ch) { h = ch; w = ch * ar; }
  Object.entries({ pw: w, ph: h, px: img.offsetLeft + (cw - w) / 2, py: img.offsetTop + (ch - h) / 2 }).forEach(([k, v]) => s.setProperty('--' + k, v + 'px'));
};
// Stories: the photo at the top of the frame, whole, as large as leaves room under it for the quote across the full width; the
// rest of the frame below is the quote's black. On one column the photo never gets narrower than 4/5 of the frame: the frame grows
const story = (card) => {
  const img = $('img', card), quote = $('span', card), ar = img.naturalWidth / img.naturalHeight, W = card.clientWidth;
  if (!ar) return;
  card.style.height = '';
  quote.style.flex = 'none'; // its own height, before it stretches to fill
  const H = card.clientHeight, qh = quote.offsetHeight, min = matchMedia('(min-width: 1024px)').matches ? 0 : W * .8;
  const w = Math.max(min, Math.min(W, (H - qh) * ar));
  img.style.width = w + 'px';
  quote.style.flex = '';
  if (w / ar + qh > H) card.style.height = Math.ceil(w / ar + qh) + 'px';
};
const ro = new ResizeObserver((es) => es.forEach((e) => (e.target.matches('img') ? place : story)(e.target)));
$$(':is(main, .hero) :is(figure, #gallery button) > img').forEach((img) => {
  const card = img.parentElement, fit = () => (card.matches('button') ? story(card) : place(img));
  card.style.setProperty('--bg', `url("${img.getAttribute('src')}")`);
  ro.observe(card.matches('button') ? card : img);
  img.addEventListener('load', fit);
  fit();
});
document.fonts?.ready.then(() => $$('#gallery button').forEach(story));

/* Desktop: every section as tall as the tallest, so one whose words need more room doesn't stand out. Whole pixels: no hairlines */
const secs = $$('main > section'), wide = matchMedia('(min-width: 1024px)');
const even = () => {
  secs.forEach((s) => (s.style.minHeight = ''));
  const h = wide.matches && Math.ceil(Math.max(...secs.map((s) => s.getBoundingClientRect().height)));
  if (h > 0) secs.forEach((s) => (s.style.minHeight = h + 'px'));
};
even();
addEventListener('resize', even);
addEventListener('load', even);
document.fonts?.ready.then(even);
onLang.push(even); // the other language may need more or less room
