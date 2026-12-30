/* ShotRef part colours for imported models: finding the parts of a painted texture and repainting them. Pure, import-free.

   A model is coloured two ways (found 2026-12-16 on seven Poly Pizza models):
     plain materials   one colour per material ("Shirt", "White"…): main.js recolours the material itself, nothing here
     a painted image   one material whose colours come from a picture: either a palette of strips that fade from light to dark
                       (Kay and Isa Lousberg) or real painted artwork with each body part laid flat (Polygonal Mind)
   For a painted image, analyzeTexture() finds the parts the person would call parts:
     1. faces whose areas of the image overlap go together (one window's glass, one strip of a palette)
     2. groups that are slices of one palette strip (same columns, a short gap, the same colour family) join; the exact pixels each
        group's faces cover are found (each triangle filled, plus a 1 px edge so texture filtering never shows an old colour)
     3. each island splits by colour (shades of one colour stay together: lightness counts for little), then colours that fade smoothly
        into each other in the image join again (a strip's shades, painted shading) while colours that meet at a sharp edge stay apart
        (skin against a collar)
     4. the same colour in another group is the same paint (skin on the face and on the legs): one part
   Each part carries its weight: the model surface (m², from the faces' real size) it colours, so main.js can leave out what is too
   small to matter. paintTexture() repaints parts with new colours keeping each pixel's light and shade.

   Colours: sRGB bytes in the image; maths in linear light; grouping in OKLab. */

export const PAINT_SIZE = 1024;      /* the longest side an image is analysed and repainted at */
export const PAINT_DETAIL = 24;      /* a painted image with more parts than this is too detailed to recolour (a realistic texture) */
export const PAINT_WORK = 6e7;       /* steps analyzeTexture may spend sorting faces before it calls an image too detailed */
export const PAINT_SMALL = 0.01;     /* parts under this share of the model's surface stay out of the list (pupils, outlines) */

const T_COLOUR = 0.035;              /* OKLab distance that separates two colours (lightness weighted by L_WEIGHT) */
const L_WEIGHT = 0.3;
const SMOOTH_STEP = 0.015;           /* a pixel-to-pixel change smaller than this is a fade, not an edge */
const SAME_PAINT = 0.006;            /* parts on two islands closer than this are the same paint */

const lin = new Float32Array(256);
for (let i = 0; i < 256; i++) { const v = i / 255; lin[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
export const toByte = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)));
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export function oklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720453 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dist = (A, B) => Math.hypot((A[0] - B[0]) * L_WEIGHT, A[1] - B[1], A[2] - B[2]);
export const hexOf = (r, g, b) => '#' + [r, g, b].map(v => toByte(v).toString(16).padStart(2, '0')).join('');   /* linear in */
export function linOf(hex) { const n = parseInt(String(hex).slice(1), 16); return [lin[(n >> 16) & 255], lin[(n >> 8) & 255], lin[n & 255]]; }
/* how far apart two #rrggbb colours look (OKLab, lightness weighted as for grouping) */
export const hexDist = (a, b) => dist(oklab(...linOf(a)), oklab(...linOf(b)));

/* img: { width, height, data } (RGBA bytes, the image as the model reads it: row 0 = v 0);
   tris: Float64Array of [x0, y0, x1, y1, x2, y2, m²] per face, corners in pixels of img.
   Returns { label: Int16Array (part per pixel, -1 none), parts: [{ hex, ref (mean light), weight (m²), px }], detailed } */
export function analyzeTexture(img, tris, limit = PAINT_WORK) {
  const W = img.width, H = img.height, d = img.data, N = tris.length / 7;
  const labOf = i => oklab(lin[d[i * 4]], lin[d[i * 4 + 1]], lin[d[i * 4 + 2]]);
  /* 1. faces whose areas of the image overlap belong together, until no two groups overlap (one window's glass, one strip) */
  const face = [];
  for (let f = 0; f < N; f++) {
    const t = f * 7, xs = [tris[t], tris[t + 2], tris[t + 4]], ys = [tris[t + 1], tris[t + 3], tris[t + 5]];
    if (![...xs, ...ys].every(Number.isFinite)) continue;
    const cx = Math.min(W - 1, Math.max(0, Math.floor((xs[0] + xs[1] + xs[2]) / 3))), cy = Math.min(H - 1, Math.max(0, Math.floor((ys[0] + ys[1] + ys[2]) / 3)));
    face.push({ t, x0: Math.max(0, Math.floor(Math.min(...xs)) - 1), y0: Math.max(0, Math.floor(Math.min(...ys)) - 1), x1: Math.min(W - 1, Math.ceil(Math.max(...xs)) + 1), y1: Math.min(H - 1, Math.ceil(Math.max(...ys)) + 1), mid: cy * W + cx });
  }
  /* too much to sort out (thousands of separate pieces, or faces piled over the same picture): it would hold the app for seconds, and a
     model like that is too detailed to recolour anyway. Work is counted, not timed, so every computer decides the same */
  let work = 0; const tooMuch = { label: new Int16Array(0), parts: [], detailed: true, limited: true };
  for (const fc of face) work += (fc.x1 - fc.x0 + 1) * (fc.y1 - fc.y0 + 1);
  if (work > limit) return tooMuch;
  const hit = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  let groups = face.map(fc => ({ x0: fc.x0, y0: fc.y0, x1: fc.x1, y1: fc.y1, faces: [fc] }));
  for (let merged = true; merged;) {
    merged = false; const out = [];
    for (const g of groups) {
      if ((work += out.length) > limit) return tooMuch;
      const into = out.find(q => hit(q, g));
      if (into) { into.x0 = Math.min(into.x0, g.x0); into.y0 = Math.min(into.y0, g.y0); into.x1 = Math.max(into.x1, g.x1); into.y1 = Math.max(into.y1, g.y1); for (const fc of g.faces) into.faces.push(fc); merged = true; }
      else out.push(g);
    }
    groups = out;
  }
  /* 2. slices of one palette strip: columns mostly shared, a short gap up or down, the same colour family (both greys, or close hues) */
  const avgLab = g => { const s2 = [0, 0, 0]; for (const fc of g.faces) { const L = labOf(fc.mid); s2[0] += L[0]; s2[1] += L[1]; s2[2] += L[2]; } return s2.map(v => v / g.faces.length); };
  const family = (A, B) => { const cA = Math.hypot(A[1], A[2]), cB = Math.hypot(B[1], B[2]); if (cA < 0.04 || cB < 0.04) return cA < 0.04 && cB < 0.04; let dh = Math.abs(Math.atan2(A[2], A[1]) - Math.atan2(B[2], B[1])); if (dh > Math.PI) dh = 2 * Math.PI - dh; return dh < 40 * Math.PI / 180; };
  for (const g of groups) g.lab = avgLab(g);
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      if (++work > limit) return tooMuch;
      const A = groups[a], B = groups[b];
      const ov = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), narrow = Math.min(A.x1 - A.x0, B.x1 - B.x0), gap = Math.max(A.y0, B.y0) - Math.min(A.y1, B.y1);
      if (gap <= 48 && ov >= 0.5 * narrow && family(A.lab, B.lab)) {
        A.x0 = Math.min(A.x0, B.x0); A.y0 = Math.min(A.y0, B.y0); A.x1 = Math.max(A.x1, B.x1); A.y1 = Math.max(A.y1, B.y1);
        for (const fc of B.faces) A.faces.push(fc); A.lab = avgLab(A); groups.splice(b, 1); merged = true; break outer;
      }
    }
  }
  /* the exact pixels each group's faces cover (plus a 1 px edge, so texture filtering never shows an old colour), and each face's
     surface spread over its pixels */
  const mask = new Uint8Array(W * H), owner = new Int32Array(W * H).fill(-1), wpx = new Float32Array(W * H);
  const inTri = (px, py, t) => {
    const ax = tris[t], ay = tris[t + 1], bx = tris[t + 2], by = tris[t + 3], cx = tris[t + 4], cy = tris[t + 5];
    const e0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), e1 = (cx - bx) * (py - by) - (cy - by) * (px - bx), e2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
    return (e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0);
  };
  const cover = [];
  groups.forEach((g, gi) => {
    for (const fc of g.faces) {
      cover.length = 0;
      for (let y = fc.y0; y <= fc.y1; y++) for (let x = fc.x0; x <= fc.x1; x++) if (inTri(x + 0.5, y + 0.5, fc.t)) cover.push(y * W + x);
      if (!cover.length) cover.push(fc.mid); /* a sliver: its middle */
      const share = tris[fc.t + 6] / cover.length;
      for (const i of cover) { mask[i] = 2; owner[i] = gi; wpx[i] += share; }
    }
  });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (mask[i] !== 2) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && !mask[yy * W + xx]) { mask[yy * W + xx] = 1; owner[yy * W + xx] = owner[i]; } }
  }
  /* 3 and 4: colours within each group, then the same paint across groups */
  const label = new Int16Array(W * H).fill(-1), paints = [];
  for (const [gi, g] of groups.entries()) {
    const bins = new Map(), px = [];
    for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) {
      const i = y * W + x; if (owner[i] !== gi) continue;
      const L = labOf(i), key = Math.round(L[0] * 20) * 1e6 + Math.round((L[1] + 0.5) * 50) * 1e3 + Math.round((L[2] + 0.5) * 50);
      let bn = bins.get(key); if (!bn) bins.set(key, bn = { n: 0, s: [0, 0, 0] }); bn.n++; bn.s[0] += L[0]; bn.s[1] += L[1]; bn.s[2] += L[2];
      px.push(i, key);
    }
    if (!px.length) continue;
    const cl = [];
    for (const bn of [...bins.values()].sort((a, b) => b.n - a.n)) {
      const c = bn.s.map(v => v / bn.n); let best = null, bd = T_COLOUR;
      for (const k of cl) { const dd = dist(c, k.c); if (dd < bd) { bd = dd; best = k; } }
      if (best) { best.c = best.c.map((v, q) => (v * best.n + c[q] * bn.n) / (best.n + bn.n)); best.n += bn.n; } else { best = { c, n: bn.n }; cl.push(best); }
      bn.cl = best;
    }
    const total = px.length / 2, keep = cl.filter(k => k.n >= Math.max(30, total * 0.003));
    if (!keep.length) keep.push(cl[0]);
    const nearest = c => { let b2 = keep[0], bd = Infinity; for (const k of keep) { const dd = dist(c, k.c); if (dd < bd) { bd = dd; b2 = k; } } return b2; };
    for (const bn of bins.values()) if (!keep.includes(bn.cl)) bn.cl = nearest(bn.cl.c);
    /* fades join, sharp edges part: look at every neighbouring pair of pixels in the island's box (gaps included: a strip's
       unused shades still show it is one fade) */
    if (keep.length > 1) {
      const bw = g.x1 - g.x0 + 1, bh = g.y1 - g.y0 + 1, labs = new Float32Array(bw * bh * 3), lk = new Int16Array(bw * bh);
      keep.forEach((k, n) => { k.ix = n; k.up = k; });
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const j = y * bw + x, L = labOf((g.y0 + y) * W + g.x0 + x); labs[j * 3] = L[0]; labs[j * 3 + 1] = L[1]; labs[j * 3 + 2] = L[2]; lk[j] = nearest(L).ix;
      }
      const pairs = new Map();
      const note = (a, b) => {
        if (lk[a] === lk[b]) return;
        const key = Math.min(lk[a], lk[b]) * 4096 + Math.max(lk[a], lk[b]); let st = pairs.get(key); if (!st) pairs.set(key, st = { n: 0, s: 0 });
        st.n++; if (Math.hypot(labs[a * 3] - labs[b * 3], labs[a * 3 + 1] - labs[b * 3 + 1], labs[a * 3 + 2] - labs[b * 3 + 2]) < SMOOTH_STEP) st.s++;
      };
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const j = y * bw + x; if (x < bw - 1) note(j, j + 1); if (y < bh - 1) note(j, j + bw); }
      const root = k => { while (k.up !== k) k = k.up = k.up.up; return k; };
      for (const [key, st] of pairs) if (st.n >= 3 && st.s / st.n > 0.7) {
        const a = root(keep[Math.floor(key / 4096)]), b = root(keep[key % 4096]); if (a === b) continue;
        a.c = a.c.map((v, q) => (v * a.n + b.c[q] * b.n) / (a.n + b.n)); a.n += b.n; b.up = a;
      }
      for (const bn of bins.values()) bn.cl = root(bn.cl);
      keep.splice(0, keep.length, ...keep.filter(k => k.up === k));
    }
    for (const k of keep) { k.id = paints.findIndex(q => dist(q.c, k.c) < SAME_PAINT); if (k.id < 0) { k.id = paints.length; paints.push({ c: k.c, px: 0, r: 0, g: 0, b: 0, l: 0, w: 0 }); } }
    for (let q = 0; q < px.length; q += 2) {
      const i = px[q], pt = paints[label[i] = bins.get(px[q + 1]).cl.id];
      const r = lin[d[i * 4]], gg = lin[d[i * 4 + 1]], b = lin[d[i * 4 + 2]];
      pt.px++; pt.r += r; pt.g += gg; pt.b += b; pt.l += lum(r, gg, b); pt.w += wpx[i];
    }
  }
  /* biggest first (by model surface); a part's number is its place in this order */
  const order = paints.map((q, k) => k).filter(k => paints[k].px > 0).sort((a, b) => paints[b].w - paints[a].w || paints[b].px - paints[a].px);
  const remap = new Int16Array(paints.length).fill(-1); order.forEach((k, n) => { remap[k] = n; });
  for (let i = 0; i < label.length; i++) if (label[i] >= 0) label[i] = remap[label[i]];
  /* the unused pixels around a part that carry on its fade join it for repainting (never for its measures): from a distance the
     GPU draws a face from smaller, averaged copies of the image (mipmaps), and a face that uses a 3 px sliver of a strip (a roof)
     would blend in its old colour. Sharp edges stop the spread; it goes at most SPREAD pixels. */
  const SPREAD = 32, far = new Uint8Array(W * H), q = [];
  for (let i = 0; i < label.length; i++) if (label[i] >= 0) q.push(i);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, n = far[i] + 1; if (n > SPREAD) continue;
    const L = labOf(i);
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i + W < W * H ? i + W : -1]) {
      if (j < 0 || label[j] >= 0) continue;
      const M = labOf(j); if (Math.hypot(L[0] - M[0], L[1] - M[1], L[2] - M[2]) >= SMOOTH_STEP) continue;
      label[j] = label[i]; far[j] = n; q.push(j);
    }
  }
  const parts = order.map(k => { const q = paints[k]; return { hex: hexOf(q.r / q.px, q.g / q.px, q.b / q.px), ref: Math.max(1e-4, q.l / q.px), weight: q.w, px: q.px }; });
  return { label, parts, detailed: parts.length > PAINT_DETAIL };
}

/* the image with the given parts repainted: each pixel keeps its light and shade relative to its part's mean; targets maps a part
   number to '#rrggbb'. Writes into out (RGBA bytes, same size), copying the rest from img. */
export function paintTexture(img, an, targets, out) {
  const d = img.data; out.set(d);
  const cols = an.parts.map((p, k) => targets[k] ? linOf(targets[k]) : null);
  if (!cols.some(Boolean)) return out;
  const { label, parts } = an;
  for (let i = 0; i < label.length; i++) {
    const k = label[i]; if (k < 0 || !cols[k]) continue;
    const c = cols[k], l = lum(lin[d[i * 4]], lin[d[i * 4 + 1]], lin[d[i * 4 + 2]]) / parts[k].ref;
    out[i * 4] = toByte(c[0] * l); out[i * 4 + 1] = toByte(c[1] * l); out[i * 4 + 2] = toByte(c[2] * l);
  }
  return out;
}

/* a creator's material name as a label, or null when it says nothing ("Material.001", "mat_0", "_006_Cappy" stays "Cappy") */
export function partName(name) {
  if (/^(?:#|(?=[a-f0-9]*\d))(?:[a-f0-9]{3,6}|[a-f0-9]{8})(?:\.\d+)?$/i.test( /* a colour code has a # or a digit: "Facade" and "Decade" are words */String(name || '').trim())) return null;
  let s = String(name || '').replace(/[._-]?\d+$/, '').replace(/^[\W_\d]+/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 28 || /^(material|mat|default|lambert|phong|standard|surface|blinn|initial ?shading ?group|none|color|colour|texture|atlas|palette)\b/i.test(s)) return null;
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}
