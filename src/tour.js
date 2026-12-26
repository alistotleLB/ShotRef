/* Tour engine: a dimmed screen with viewfinder corners around one target and a small bubble beside it.
 * Pure DOM, no app state. main.js owns the stop lists and the guards (export, open dialogs).
 *
 * stop: { id, target: string | () => Element | null | [string | () => Element], title, text, before?: () => void,
 *         keep?: () => boolean, corner?: 'tl' | 'tr' | 'bl' | 'br',
 *         waitFor?: (snap) => boolean, snap?: () => any, done?: string, interactive?: boolean }
 *   target   a CSS selector, a function returning an element, null for a centred bubble, or a list of
 *            selectors/functions: the corners frame their union (and a hands-on tour lets clicks through all of it).
 *   before   set-up run when the stop begins (also after Back).
 *   keep     checked on every tick; when it returns false `before` runs again (a key moved the screen away from the stop's view).
 *   corner   which inside corner of a very large target the bubble takes (default 'tl').
 *   snap     taken when the stop begins; waitFor(snap) must report a change since then (hands-on stops).
 *   done     the confirmation word shown with the tick once waitFor passes; the tour moves on 700 ms later.
 *   interactive: false  makes a stop of an interactive tour block clicks like a basic one.
 * ui: { next, back, end, finish, skip, progress(n, total) }, the labels (src/tour-copy.js). A label left out hides its button (the first-run
 *   guide has only End, labelled Skip, and no Next: its steps move on when done); no progress() hides the progress line.
 * light: a Show me pointer (Help's How do I... rows): no buttons, and the first click anywhere ends it (a click on the target still reaches it).
 * A stop with an empty title or text hides that line.
 * onEnd(reason): 'finish' | 'end' | 'esc' | 'external'.
 * canKey(e): true when an app key must reach the app (Esc while there is something to cancel).
 * paused(): true while something else owns the screen (an open dialog): the tour hides, ignores every key and does not measure or advance;
 *   it shows again, re-measured, on the same stop when paused() turns false.
 * clear(): true while the whole picture matters (the shot plays): nothing is darkened then.
 * tourTick() runs from main.js frame() while a tour is active: it re-measures and evaluates waitFor. */

const PAD = 6;       /* gap between the target and the corners */
const GAP = 12;      /* gap between the corners and the bubble */
const MARGIN = 12;   /* clearance from the window edge */
const LARGE = 0.4;   /* a target covering more than this share of the window gets the bubble inside its top-left corner */
const NARROW = 900;  /* below this width the bubble pins to the bottom */
const DONE_MS = 700; /* how long the tick shows before a hands-on stop moves on */
const MISSING_MS = 400; /* a target that is still missing after this shows as a centred bubble, with a warning */

let cur = null;

function el(tag, cls, attrs, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}

const tourActive = () => !!cur;

function runTour({ stops, ui, interactive = false, onEnd = null, canKey = null, paused = null, clear = null, light = false }) {
  if (!stops || !stops.length) return null;
  if (cur) cur.end('external');
  const prevFocus = document.activeElement;
  const root = el('div', null, { id: 'tour' });
  const dim = el('div', 'tour-dim'); let wasLit = false;
  const corners = el('div', 'tour-corners');
  /* each corner is a small L with round caps, like the logo's frame corners */
  const NS = 'http://www.w3.org/2000/svg';
  for (const [c, d] of [['tl', 'M2 15V6a4 4 0 0 1 4-4h9'], ['tr', 'M1 2h9a4 4 0 0 1 4 4v9'], ['bl', 'M2 1v9a4 4 0 0 0 4 4h9'], ['br', 'M1 14h9a4 4 0 0 0 4-4V1']]) {
    const sv = document.createElementNS(NS, 'svg'), pa = document.createElementNS(NS, 'path');
    sv.setAttribute('class', 'tc ' + c); sv.setAttribute('viewBox', '0 0 16 16'); sv.setAttribute('aria-hidden', 'true');
    pa.setAttribute('d', d); sv.appendChild(pa); corners.appendChild(sv);
  }
  const hits = ['t', 'b', 'l', 'r', 'c'].map(k => el('div', 'tour-hit ' + k));
  const bubble = el('div', 'tour-bubble', { role: 'dialog', 'aria-labelledby': 'tourTitle', 'aria-live': 'polite', tabindex: '-1' });
  const title = el('div', 'tour-title', { id: 'tourTitle' });
  const body = el('div', 'tour-text');
  const prog = el('div', 'tour-prog');
  const path = el('div', 'tour-path');
  const dot = el('i', 'tour-dot');
  const ptS = el('i', 'tour-pt s'), ptE = el('i', 'tour-pt e');
  path.append(ptS, ptE, dot);
  const count = el('span', 'tour-count');
  prog.append(path, count);
  const tick = el('div', 'tour-done'); tick.hidden = true;
  const back = el('button', 'tour-btn quiet', { id: 'tourBack', type: 'button' }, ui.back);
  const end = el('button', 'tour-btn quiet', { id: 'tourEnd', type: 'button' }, ui.end);
  const next = el('button', 'tour-btn main', { id: 'tourNext', type: 'button' });
  const acts = el('div', 'tour-acts');
  acts.append(back, end, el('span', 'tour-sp'), next);
  bubble.append(title, body, prog, tick, acts);
  if (light) { root.classList.add('light'); acts.hidden = true; }
  back.hidden = !ui.back; end.hidden = !ui.end; prog.hidden = !ui.progress || light;
  root.append(dim, corners, ...hits, bubble);
  document.body.appendChild(root);

  const isPaused = () => { try { return !!paused && !!paused(); } catch (e) { return false; } };
  let wasPaused = false;
  let i = -1, snap = null, done = false, doneTimer = 0, stopAt = 0, warned = false, lastKey = '', hadRect = false, ended = false, keepFocus = false;
  const stopOf = () => stops[i];
  const stopInteractive = () => !!interactive && stopOf().interactive !== false;

  function rectOf(x) {
    let t = null;
    try { t = typeof x === 'function' ? x() : x ? document.querySelector(x) : null; } catch (e) { t = null; }
    if (!t || !t.getClientRects || !t.getClientRects().length) return null;
    const r = t.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }
  function resolve(s) {
    if (!Array.isArray(s.target)) return rectOf(s.target);
    const rs = s.target.map(rectOf).filter(Boolean); /* the visible members; none visible means a centred bubble */
    if (!rs.length) return null;
    const left = Math.min(...rs.map(r => r.left)), top = Math.min(...rs.map(r => r.top)), right = Math.max(...rs.map(r => r.right)), bottom = Math.max(...rs.map(r => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  /* where the corners go: the target plus a margin, kept inside the window */
  function cutRect(r) {
    const vw = window.innerWidth, vh = window.innerHeight;
    return { left: Math.max(0, r.left - PAD), top: Math.max(0, r.top - PAD), right: Math.min(vw, r.right + PAD), bottom: Math.min(vh, r.bottom + PAD) };
  }

  function place(c) {
    const vw = window.innerWidth, vh = window.innerHeight, narrow = vw < NARROW;
    bubble.style.width = narrow ? (vw - 16) + 'px' : '';
    bubble.style.maxWidth = narrow ? 'none' : '';
    const w = bubble.offsetWidth, h = bubble.offsetHeight;
    let x, y;
    const pinned = () => { x = narrow ? 8 : (vw - w) / 2; y = vh - (narrow ? 8 : MARGIN) - h; };
    if (!c) { x = (vw - w) / 2; y = (vh - h) / 2; }
    else if (narrow) pinned();
    else if ((c.right - c.left) * (c.bottom - c.top) > LARGE * vw * vh) { /* a target this big leaves no room beside it: the bubble sits inside one of its corners (top-left unless the stop says otherwise) */
      const cn = stopOf().corner || 'tl';
      x = cn[1] === 'r' ? c.right - 16 - w : c.left + 16; y = cn[0] === 'b' ? c.bottom - 16 - h : c.top + 16;
    }
    else {
      const cx = (c.left + c.right) / 2, cy = (c.top + c.bottom) / 2;
      const clampX = v => Math.min(Math.max(v, MARGIN), vw - MARGIN - w);
      const clampY = v => Math.min(Math.max(v, MARGIN), vh - MARGIN - h);
      const tries = [
        () => c.right + GAP + w <= vw - MARGIN && [c.right + GAP, clampY(cy - h / 2)],
        () => c.bottom + GAP + h <= vh - MARGIN && [clampX(cx - w / 2), c.bottom + GAP],
        () => c.left - GAP - w >= MARGIN && [c.left - GAP - w, clampY(cy - h / 2)],
        () => c.top - GAP - h >= MARGIN && [clampX(cx - w / 2), c.top - GAP - h],
      ];
      let hit = null;
      for (const f of tries) { hit = f(); if (hit) break; }
      if (hit) [x, y] = hit; else pinned();
    }
    bubble.style.left = Math.round(x) + 'px'; bubble.style.top = Math.round(y) + 'px';
  }

  function measure(force) {
    if (ended || i < 0) return;
    const s = stopOf(), r = resolve(s);
    let missing = false;
    if (!r && (Array.isArray(s.target) ? s.target.length : s.target)) {
      missing = true;
      if (!warned && performance.now() - stopAt > MISSING_MS) { warned = true; console.warn('tour: target not visible for stop "' + (s.id || i) + '", showing a centred bubble'); }
    }
    const c = r ? cutRect(r) : null;
    const key = (c ? [c.left, c.top, c.right, c.bottom].join() : 'none') + '|' + window.innerWidth + 'x' + window.innerHeight + '|' + stopInteractive() + '|' + (missing ? 'm' : '');
    if (!force && key === lastKey) return;
    lastKey = key;
    const vw = window.innerWidth, vh = window.innerHeight;
    const b = c || { left: vw / 2, top: vh / 2, right: vw / 2, bottom: vh / 2 };
    /* the first rectangle after a centred bubble appears in place instead of flying in from the middle */
    const snapTo = !!c && !hadRect;
    if (snapTo) root.classList.add('nt');
    for (const e of [dim, corners]) {
      e.style.left = b.left + 'px'; e.style.top = b.top + 'px'; e.style.width = (b.right - b.left) + 'px'; e.style.height = (b.bottom - b.top) + 'px';
    }
    corners.classList.toggle('off', !c);
    if (snapTo) { void corners.offsetWidth; root.classList.remove('nt'); }
    hadRect = !!c;
    const [ht, hb, hl, hr, hc] = hits;
    const set = (e, l, t, w, h2) => { e.style.left = l + 'px'; e.style.top = t + 'px'; e.style.width = Math.max(0, w) + 'px'; e.style.height = Math.max(0, h2) + 'px'; };
    set(ht, 0, 0, vw, b.top); set(hb, 0, b.bottom, vw, vh - b.bottom);
    set(hl, 0, b.top, b.left, b.bottom - b.top); set(hr, b.right, b.top, vw - b.right, b.bottom - b.top);
    set(hc, b.left, b.top, b.right - b.left, b.bottom - b.top);
    hc.style.display = stopInteractive() ? 'none' : '';
    if (light) for (const e of hits) e.style.display = 'none'; /* a Show me pointer never blocks a click: the click ends it and still reaches the app */
    place(c);
  }

  function show(n) {
    clearTimeout(doneTimer); doneTimer = 0;
    i = n; done = false; warned = false; stopAt = performance.now(); lastKey = '';
    const s = stopOf();
    try { if (s.before) s.before(); } catch (e) { console.error('tour: before() failed for stop "' + (s.id || i) + '"', e); }
    try { snap = s.snap ? s.snap() : null; } catch (e) { snap = null; }
    title.textContent = s.title || ''; body.textContent = s.text || '';
    title.hidden = !s.title; body.hidden = !s.text;
    if (ui.progress) count.textContent = ui.progress(i + 1, stops.length);
    dot.style.left = 'calc(3px + (100% - 6px) * ' + (stops.length > 1 ? i / (stops.length - 1) : 0) + ')';
    tick.hidden = true;
    back.disabled = i === 0;
    labels();
    measure(true);
    bubble.focus({ preventScroll: true });
  }

  function labels() {
    const last = i === stops.length - 1, wait = stopInteractive() && !!stopOf().waitFor && !done;
    const label = wait ? (last && ui.skipLast) || ui.skip : last ? ui.finish : ui.next;
    next.textContent = label || ''; next.hidden = !label;
  }

  function go(n) { if (n >= 0 && n < stops.length) show(n); }
  function nextStop() { if (i >= stops.length - 1) finish('finish'); else go(i + 1); }
  function backStop() { go(i - 1); }

  function finish(reason) {
    if (ended) return;
    ended = true; clearTimeout(doneTimer);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', onLightDown, true);
    root.remove();
    if (cur === handle) cur = null;
    if (!keepFocus && prevFocus && prevFocus !== document.body && prevFocus.isConnected && prevFocus.focus) { try { prevFocus.focus({ preventScroll: true }); } catch (e) { } }
    if (onEnd) onEnd(reason);
  }

  function tickOnce() {
    if (ended) return;
    const p = isPaused();
    if (p !== wasPaused) { wasPaused = p; root.style.visibility = p ? 'hidden' : ''; if (!p) lastKey = ''; } /* hidden: no hit areas either */
    if (p) return;
    const lit = !!(clear && clear()); if (lit !== wasLit) { wasLit = lit; root.classList.toggle('lit', lit); }
    const s = stopOf();
    if (s.keep && !done) { let kept = true; try { kept = s.keep() !== false; } catch (e) { kept = true; } if (!kept && s.before) { try { s.before(); } catch (e) { console.error('tour: before() failed for stop "' + (s.id || i) + '"', e); } } }
    measure(false);
    if (!done && stopInteractive() && s.waitFor) {
      let yes = false;
      try { yes = !!s.waitFor(snap); } catch (e) { yes = false; }
      if (yes) {
        done = true; labels();
        tick.hidden = false; tick.textContent = '';
        tick.append(el('i', 'tour-tick'), el('span', null, null, s.done || ''));
        measure(true); /* the bubble grew: place it again so it cannot cover its target */
        const later = () => { if (ended) return; if (isPaused()) doneTimer = setTimeout(later, 100); else nextStop(); };
        doneTimer = setTimeout(later, DONE_MS);
      }
    }
  }

  function onResize() { measure(true); }
  /* light: any press ends the pointer; on the target it goes on to the app (the centre hit area is off on interactive stops) */
  function onLightDown(e) { if (!isPaused()) setTimeout(() => { keepFocus = true; finish('end'); }, 0); } /* the click owns the focus now (an opened list, a field) */

  /* capture phase: this runs before the app's own shortcut handler */
  function onKey(e) {
    if (isPaused()) return; /* a dialog owns the keyboard */
    const inBubble = bubble.contains(e.target), k = e.key;
    if (k === 'Escape') {
      if (canKey && canKey(e)) return;
      e.preventDefault(); e.stopPropagation(); finish('esc'); return;
    }
    if (k === 'Tab' && (!interactive || inBubble)) {
      /* keep Tab inside the bubble (hands-on stops leave Tab to the app unless focus is already here) */
      const f = [...bubble.querySelectorAll('button:not(:disabled)')].filter(b => !b.hidden && b.offsetWidth > 0); if (!f.length) return;
      e.preventDefault(); e.stopPropagation();
      const j = f.indexOf(document.activeElement);
      f[j < 0 ? (e.shiftKey ? f.length - 1 : 0) : (j + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      return;
    }
    const onButton = inBubble && e.target.tagName === 'BUTTON';
    if (interactive && !inBubble && (e.target.closest && e.target.closest('input, textarea, select'))) return; /* typing in the app */
    const free = interactive && !inBubble; /* hands-on: the app keeps its shortcuts; arrows and Enter are only ours inside the bubble */
    if (onButton && (k === 'Enter' || k === ' ')) { e.stopPropagation(); return; } /* the button's own click runs */
    /* the keys do what the shown buttons do: none with Next hidden (the guide's steps wait for you), no Back without its button */
    const canNext = !next.hidden && !acts.hidden, canBack = !back.hidden && !acts.hidden;
    if (!free || inBubble) {
      if ((k === 'Enter' || k === 'ArrowRight') && canNext) { e.preventDefault(); e.stopPropagation(); nextStop(); return; }
      if (k === 'ArrowLeft' && canBack) { e.preventDefault(); e.stopPropagation(); backStop(); return; }
    } else if (k === 'Enter' && canNext && (document.activeElement === document.body || document.activeElement === bubble)) {
      e.preventDefault(); e.stopPropagation(); nextStop(); return;
    }
    if (!interactive) e.stopPropagation(); /* basic tour: no app shortcuts at all */
  }

  next.onclick = nextStop; back.onclick = backStop; end.onclick = () => finish('end');
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  if (light) window.addEventListener('pointerdown', onLightDown, true);

  const handle = {
    end: (reason = 'end') => finish(reason), next: nextStop, back: backStop,
    get index() { return i; }, get stop() { return stops[i]; }, light: !!light,
    tick: tickOnce,
  };
  cur = handle;
  show(0);
  return handle;
}

function tourTick() { if (cur) cur.tick(); }

export { runTour, tourActive, tourTick };
