#!/usr/bin/env node
/* Street chase: open samples/street-chase.shotref in the built page and measure it against the design's targets.
 *   node scripts/check-street-chase.cjs            measure S1 to S8 and S13 (the way through the police car), exit 1 if a target fails
 *   node scripts/check-street-chase.cjs --bake     save the file back as the app itself writes it (items settled on road and pavement); never with --set, nor after a page error
 *   node scripts/check-street-chase.cjs --frames   save dist/chase/sheet.jpg (one frame a second) and six full frames
 *   node scripts/check-street-chase.cjs --at 12.5,16 --w 1280   save single frames at those times
 *   node scripts/check-street-chase.cjs --video    export the MP4 once and report its size (S9); --name <file name without .mp4>
 *   node scripts/check-street-chase.cjs --natural  how far Natural motion moves the picture, in five bands, per part of the take
 *   node scripts/check-street-chase.cjs --calm     the same second by second, each layer on its own, split at 2 Hz (--trace 3,5 for every frame between two times;
 *                                                  --flow <json> adds the picture's own movement, one number a second, measured from an exported clip)
 *   --set '{"camera":{"natural":0,"shake":0}}'     try settings or camera fields on top of the file's, for looking only (refused with --bake)
 * Written for this one sample, and it knows it: S6 allows police car 1 and the crates by their ids; S5 leaves police car 1 and its two officers to S13 while the camera is over or inside that car; S7 assumes a 16:9 picture and
 * ignores the camera's roll; a moving item that is not a car, a van or a person and is turned off a right angle at 0 s is measured
 * as a 1 m box. Change the sample's cast or shape, and check these still hold.
 * Needs `npm run build` first. Browser: SHOTREF_BROWSER, else Edge, else Chrome (as test/smoke.cjs).
 * Design: docs/superpowers/specs/2026-11-27-street-chase-sample-design.md
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { launchBrowser } = require('../test/edge.cjs'); /* the one browser launcher: offline switches */

const ROOT = path.resolve(__dirname, '..'), DIST = path.join(ROOT, 'dist'), OUT = path.join(DIST, 'chase'), SAMPLE = path.join(ROOT, 'samples', 'street-chase.shotref');
const has = k => process.argv.includes(k), arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const R2D = 180 / Math.PI;

function serve() {
  const srv = http.createServer((req, res) => { fs.readFile(path.join(DIST, 'ShotRef.html'), (e, buf) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(buf); }); });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
const DL = `(() => { window.__dl = []; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.hasAttribute('download')) return orig.call(this); const name = this.getAttribute('download'); fetch(this.href).then(r => r.blob()).then(b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res({ name, size: b.size, b64: String(fr.result).split(',')[1] || '' }); fr.readAsDataURL(b); })).then(d => window.__dl.push(d)); }; })();`;

/* ---- maths on plain arrays ---- */
const sub = (a, b) => a.map((v, i) => v - b[i]), len = a => Math.hypot(...a), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
/* how far a point is from a box turned by yaw (degrees) about Y: c = centre, h = half sizes */
function distToBox(p, c, h, yaw) {
  const a = -yaw / R2D, dx = p[0] - c[0], dz = p[2] - c[2], lx = dx * Math.cos(a) + dz * Math.sin(a), lz = -dx * Math.sin(a) + dz * Math.cos(a), ly = p[1] - c[1];
  return Math.hypot(Math.max(0, Math.abs(lx) - h[0]), Math.max(0, Math.abs(ly) - h[1]), Math.max(0, Math.abs(lz) - h[2]));
}
/* do two turned boxes overlap (flat on the ground: separating axes in XZ, plus their heights)? */
function boxesOverlap(A, B) {
  if (Math.abs(A.c[1] - B.c[1]) >= A.h[1] + B.h[1]) return false;
  const ax = b => { const a = b.yaw / R2D; return [[Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]]; }; /* local X and Z as (x, z) */
  const axes = [...ax(A), ...ax(B)], d = [B.c[0] - A.c[0], B.c[2] - A.c[2]];
  const reach = (b, n) => { const [u, w] = ax(b); return Math.abs(u[0] * n[0] + u[1] * n[1]) * b.h[0] + Math.abs(w[0] * n[0] + w[1] * n[1]) * b.h[2]; };
  return axes.every(n => Math.abs(d[0] * n[0] + d[1] * n[1]) < reach(A, n) + reach(B, n) - 0.02);
}

/* S8's playback: pictures ShotRef drew a second (its own count, not the browser's frames), and the playhead keeping up with the clock */
const playback = r => { const fps = r.draws / r.wall; return { fps, ok: fps >= 30 && r.shot >= 0.9 * r.wall }; };
module.exports = { playback };

async function main() {
  if (has('--bake') && has('--set')) { console.error('--bake writes the sample, and --set is for looking only: use one or the other.'); process.exit(2); }
  if (!fs.existsSync(path.join(DIST, 'ShotRef.html'))) { console.error('dist/ShotRef.html is missing. Run: npm run build'); process.exit(2); }
  const fileText = fs.readFileSync(SAMPLE, 'utf8'), file = JSON.parse(fileText);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(DL); await ctx.addInitScript(() => { try { localStorage.setItem('shotref.seenHelp', '1'); localStorage.setItem('shotref.version', '{"last":"999.0.0"}'); } catch (e) { } });
  const page = await ctx.newPage(), errors = []; page.setDefaultTimeout(30000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(base + 'ShotRef.html'); await page.waitForFunction(() => window.__shotref && window.__shotref.state);
  await page.setInputFiles('#fOpen', { name: 'street-chase.shotref', mimeType: 'application/json', buffer: Buffer.from(fileText) });
  await page.waitForTimeout(500);
  if (await page.evaluate(() => { const m = document.querySelector('#mConfirm'); return !!m && !m.classList.contains('hidden'); })) await page.click('#cfOk');
  await page.waitForFunction(() => window.__shotref.state.meta && window.__shotref.state.meta.name === 'Street chase');
  await page.waitForTimeout(1500); /* the ground rule settles items after a load */
  /* --set '{"sunEl":20}' tries settings on top of the file's, and '{"camera":{"natural":1}}' camera fields (for looking at frames and clips only; never written back) */
  if (arg('--set')) await page.evaluate(patch => { const S = window.__shotref, { clouds, camera, ...rest } = patch; Object.assign(S.state.settings, rest); if (camera) Object.assign(S.state.camera, camera); S.setClouds(clouds || {}); }, JSON.parse(arg('--set')));
  let failed = 0; const line = (id, ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + id + '  ' + msg); if (!ok) failed++; };
  const done = async () => { await browser.close(); srv.close(); process.exit(failed ? 1 : 0); };

  if (has('--bake')) {
    const state = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shotref.stateForSave())));
    const moved = state.objects.filter((o, i) => JSON.stringify(o) !== JSON.stringify(file.state.objects[i])).length;
    if (errors.length) { console.error('The page had errors, so the sample was not written:'); errors.forEach(e => console.error('  ' + e)); failed++; return done(); }
    fs.writeFileSync(SAMPLE, JSON.stringify({ app: 'ShotRef', version: 2, state, assets: {} }));
    console.log(`baked: ${state.objects.length} items (${moved} settled by the app), ${fs.statSync(SAMPLE).size} bytes`);
    return done();
  }

  /* one frame of the shot as a JPEG data URL, rendered by the app's own export renderer */
  const frame = (t, w) => page.evaluate(([t, w]) => { const S = window.__shotref; S.shotPixels(t, w); return S._exportCanvas().toDataURL('image/jpeg', 0.9); }, [t, w]);
  const save = (name, url) => fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  if (has('--at')) {
    const w = Number(arg('--w')) || 1280;
    const tag = arg('--name') ? arg('--name') + '-' : 'at-';
    for (const t of arg('--at').split(',').map(Number)) { save(`${tag}${t.toFixed(2)}.jpg`, await frame(t, w)); console.log(`saved dist/chase/${tag}${t.toFixed(2)}.jpg`); }
    errors.forEach(e => console.log('  ' + e)); return done();
  }
  if (has('--frames')) {
    const from = Number(arg('--from')) || 0, step = Number(arg('--step')) || 1, cols = 6, rows = 5, fw = 480, fh = 270;
    const url = await page.evaluate(async ([from, step, cols, rows, fw, fh]) => {
      const S = window.__shotref, c = document.createElement('canvas'); c.width = cols * fw; c.height = rows * fh; const g = c.getContext('2d'); g.font = 'bold 18px sans-serif';
      for (let i = 0; i < cols * rows; i++) {
        const t = Math.min(S.state.settings.duration - 0.02, from + i * step); S.shotPixels(t, fw);
        const x = (i % cols) * fw, y = Math.floor(i / cols) * fh; g.drawImage(S._exportCanvas(), x, y, fw, fh);
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x, y, 62, 24); g.fillStyle = '#fff'; g.fillText(t.toFixed(1) + ' s', x + 6, y + 18);
      }
      return c.toDataURL('image/jpeg', 0.85);
    }, [from, step, cols, rows, fw, fh]);
    const name = arg('--name') || 'sheet'; save(name + '.jpg', url); console.log('saved dist/chase/' + name + '.jpg');
    if (!has('--sheet-only')) for (const t of [2, 9, 12, 16, 22, 29]) save(`full-${String(t).padStart(2, '0')}.jpg`, await frame(t, 1280));
    errors.forEach(e => console.log('  ' + e)); return done();
  }
  /* --natural: how far the Natural motion layer moves the picture, in pixels of a 1920-wide frame, at 24 frames a second (looking only) */
  if (has('--natural')) {
    const rows = await page.evaluate(() => {
      const S = window.__shotref, out = [], FPS = 24, BANDS = [[0.3, 1], [1, 2], [2, 4], [4, 8], [8, 12]], R2D = 180 / Math.PI;
      /* RMS in each band of a pan/tilt track given in pixels, by a plain DFT: the same measure the reference clip was put through */
      const bands = (xs, ys) => BANDS.map(([lo, hi]) => { let s = 0; for (const sig of [xs, ys]) { const n = sig.length, m = sig.reduce((a, b) => a + b, 0) / n; for (let k = 1; k <= n / 2; k++) { const f = k * FPS / n; if (f < lo || f >= hi) continue; let a = 0, b = 0; for (let t = 0; t < n; t++) { a += (sig[t] - m) * Math.cos(2 * Math.PI * k * t / n); b -= (sig[t] - m) * Math.sin(2 * Math.PI * k * t / n); } s += (a * a + b * b) * 2 / (n * n); } } return Math.sqrt(s).toFixed(2); }).join('  ');
      out.push('RMS pixels per band (0.3-1, 1-2, 2-4, 4-8, 8-12 Hz), 1920-wide frame, 24 frames a second');
      out.push('reference clip: handheld shots 5.9-22  2.6-6.7  0.8-2.4  0.45-0.86  0.29-0.51; its gentle move 0.89  0.56  0.37  0.36  0.17; locked off under 0.1');
      for (const amount of [1, 2]) {
        for (const load of [0, 1]) { const xs = [], ys = []; for (let i = 0; i < 720; i++) { const o = S.floatOffsets(i / FPS, amount, load), k = 960 * 30 / 18; xs.push(o.yaw * k); ys.push(o.pitch * k); } out.push(`natural ${amount}, float only, 30 mm, load ${load}: ${bands(xs, ys)}`); }
        /* the take: each layer's track runs 2 s past both ends (the camera's own movement held there) and is split into the five bands by one DFT
           of the whole of it; a part of the take then reads the RMS of each band inside its own seconds. (A DFT of a few seconds alone leaks the
           slow float and the weight's swing into every faster band: until 2026-11-28 the parts were measured that way and read too high.) */
        const PAD = 2 * FPS, tk = { fx: [], fy: [], ax: [], ay: [] }, inf = [];
        for (let i = -PAD; i < 720 + PAD; i++) {
          const t = i / FPS, tc = Math.max(0, Math.min(719 / FPS, t)), h = S.camHistory(tc), fl = S.floatOffsets(t, amount, h.load), we = S.weightOffsets(amount, h), lens = S.evalCam(tc).f, k = 960 * lens / 18;
          tk.fx.push(fl.yaw * k); tk.fy.push(fl.pitch * k); tk.ax.push((fl.yaw + we.yaw) * k); tk.ay.push((fl.pitch + we.pitch) * k); inf.push({ lens, speed: h.speed, load: h.load, we });
        }
        const split = sig => { const n = sig.length, m = sig.reduce((a, b) => a + b, 0) / n, parts = BANDS.map(() => new Array(n).fill(0)); for (let q = 1; q <= n / 2; q++) { const f = q * FPS / n, j = BANDS.findIndex(([lo, hi]) => f >= lo && f < hi); if (j < 0) continue; let a = 0, b = 0; for (let t = 0; t < n; t++) { a += (sig[t] - m) * Math.cos(2 * Math.PI * q * t / n); b -= (sig[t] - m) * Math.sin(2 * Math.PI * q * t / n); } const g = q === n / 2 ? 1 : 2; for (let t = 0; t < n; t++) parts[j][t] += g * (a * Math.cos(2 * Math.PI * q * t / n) - b * Math.sin(2 * Math.PI * q * t / n)) / n; } return parts; };
        const B = {}; for (const key in tk) B[key] = split(tk[key]);
        for (const [name, a, b] of [['whole take', 0, 30], ['waiting, 0 to 5 s', 0, 5], ['by the woman, 4 to 7 s', 4, 7], ['chase, 8 to 13 s', 8, 13], ['inside the car', 13.7, 16], ['beside the car', 17, 20.5], ['junction, 20.5 to 24 s', 20.5, 24], ['finale', 26, 30]]) {
          let sum = 0, n = 0, fs = 0, vs = 0, ls = 0, c = 0; const w = { yaw: 0, pitch: 0, roll: 0 }, i0 = PAD + Math.round(a * FPS), i1 = Math.min(PAD + 719, PAD + Math.round(b * FPS));
          for (let i = i0; i <= i1; i++) {
            fs += inf[i].lens; vs += inf[i].speed; ls += inf[i].load; c++; for (const q of ['yaw', 'pitch', 'roll']) w[q] = Math.max(w[q], Math.abs(inf[i].we[q]) * R2D);
            if (i > i0) { sum += (tk.ax[i] - tk.ax[i - 1]) ** 2 + (tk.ay[i] - tk.ay[i - 1]) ** 2; n++; }
          }
          const rms = (X, Y) => BANDS.map((_, j) => { let s = 0; for (let i = i0; i <= i1; i++) s += X[j][i] ** 2 + Y[j][i] ** 2; return Math.sqrt(s / c).toFixed(2); }).join('  ');
          out.push(`natural ${amount}, ${name} (${(fs / c).toFixed(0)} mm, ${(vs / c).toFixed(1)} m/s, load ${(ls / c).toFixed(2)}): float ${rms(B.fx, B.fy)}; with the weight ${rms(B.ax, B.ay)}; ${Math.sqrt(sum / n).toFixed(1)} px a frame; weight at most: aim ${w.yaw.toFixed(2)}, tilt and nod ${w.pitch.toFixed(2)}, bank ${w.roll.toFixed(2)} deg`);
        }
      }
      return out;
    });
    rows.forEach(r => console.log(r)); errors.forEach(e => console.log('  ' + e)); return done();
  }
  /* --calm: second by second, what the clean camera does and how far each layer moves the picture (pixels of a 1920-wide frame, 24 frames a second),
     split at 2 Hz: "quiet picture, visible jitter" is a second with little picture movement and a large fast part. With --flow <json> (per-second
     picture movement measured from an exported clip, an array of pixels a frame) that column is added. Looking only. */
  if (has('--calm')) {
    const flow = arg('--flow') ? JSON.parse(fs.readFileSync(arg('--flow'), 'utf8')) : null;
    const rows = await page.evaluate(trace => {
      const S = window.__shotref, FPS = 24, N = 720, cam = S.state.camera, k = cam.shake || 0, nat = cam.natural || 0;
      const hh = (t, s) => Math.sin(t * 1.7 + s) * 0.5 + Math.sin(t * 3.13 + s * 2.1) * 0.3 + Math.sin(t * 7.37 + s * 3.7) * 0.2; /* Handheld's sway, as main.js noise() */
      /* tracks run 2 s past each end of the take (the float and Handheld are defined at any time; the camera's own movement is held at the ends),
         so the split at 2 Hz has no edge to leak from. fx, fy: the float's turn; sx, sy: its sideways and up-down part, seen on something at the
         aim point's distance; wx, wy: the weight; hx, hy and gx, gy: Handheld's turn and its sideways part */
      const PAD = 2 * FPS, tr = { fx: [], fy: [], sx: [], sy: [], wx: [], wy: [], hx: [], hy: [], gx: [], gy: [], dx: [], dy: [] }, info = [];
      for (let i = -PAD; i < N + PAD; i++) {
        const t = i / FPS, tc = Math.max(0, Math.min((N - 1) / FPS, t)), h = S.camHistory(tc), fl = S.floatOffsets(t, nat, h.load), we = S.weightOffsets(nat, h), c = S.evalCam(tc), px = 960 * c.f / 18;
        const d = Math.hypot(c.tg[0] - c.p[0], c.tg[1] - c.p[1], c.tg[2] - c.p[2]) || 1;
        tr.fx.push(fl.yaw * px); tr.fy.push(fl.pitch * px); tr.sx.push(fl.x / d * px); tr.sy.push(fl.y / d * px); tr.wx.push(we.yaw * px); tr.wy.push(we.pitch * px);
        tr.hx.push(hh(t, 3) * 0.014 * k * px); tr.hy.push(hh(t, 4) * 0.011 * k * px); tr.gx.push(hh(t, 1) * 0.02 * k / d * px); tr.gy.push(hh(t, 2) * 0.015 * k / d * px);
        info.push({ lens: c.f, speed: h.speed, accel: h.accel, turn: h.turn, load: h.load, near: h.near, d, high: c.p[1] });
        /* the proof: where the camera that draws the picture really aims at that time, against the clean camera (all the layers together) */
        const q = S.renderCamAt(tc).q, fr = [-2 * (q[0] * q[2] + q[3] * q[1]), -2 * (q[1] * q[2] - q[3] * q[0]), -(1 - 2 * (q[0] * q[0] + q[1] * q[1]))];
        const fc = [(c.tg[0] - c.p[0]) / d, (c.tg[1] - c.p[1]) / d, (c.tg[2] - c.p[2]) / d], rl = Math.hypot(fc[0], fc[2]) || 1, rt = [-fc[2] / rl, 0, fc[0] / rl], up = [rt[1] * fc[2] - rt[2] * fc[1], rt[2] * fc[0] - rt[0] * fc[2], rt[0] * fc[1] - rt[1] * fc[0]];
        tr.dx.push((fr[0] * rt[0] + fr[2] * rt[2]) * px); tr.dy.push((fr[0] * up[0] + fr[1] * up[1] + fr[2] * up[2]) * px);
      }
      /* the part of a track at or above a frequency, by a plain DFT */
      const above = (sig, hz) => { const n = sig.length, m = sig.reduce((a, b) => a + b, 0) / n, out = new Array(n).fill(0); for (let q = 1; q <= n / 2; q++) { if (q * FPS / n < hz) continue; let a = 0, b = 0; for (let t = 0; t < n; t++) { a += (sig[t] - m) * Math.cos(2 * Math.PI * q * t / n); b -= (sig[t] - m) * Math.sin(2 * Math.PI * q * t / n); } const g = q === n / 2 ? 1 : 2; for (let t = 0; t < n; t++) out[t] += g * (a * Math.cos(2 * Math.PI * q * t / n) - b * Math.sin(2 * Math.PI * q * t / n)) / n; } return out; };
      const F = {}; for (const key in tr) F[key] = above(tr[key], 2);
      const W4 = { x: above(tr.wx, 4), y: above(tr.wy, 4) };
      const out = [];
      if (trace) { /* frame by frame between two times: where each layer puts the picture (px across, px up) */
        for (let i = Math.round(trace[0] * FPS); i <= Math.round(trace[1] * FPS) && i < N; i++) { const j = PAD + i; out.push({ t: i / FPS, load: info[j].load, f: [tr.fx[j], tr.fy[j]], w: [tr.wx[j], tr.wy[j]], h: [tr.hx[j] + tr.gx[j], tr.hy[j] + tr.gy[j]] }); }
        return out;
      }
      for (let s = 0; s < 30; s++) {
        const a = PAD + s * FPS, b = a + FPS, avg = f => { let v = 0; for (let i = a; i < b; i++) v += f(i); return v / FPS; }, rms = (x, y) => Math.sqrt(avg(i => x[i] * x[i] + y[i] * y[i]));
        const mean = (x, y) => { const mx = avg(i => x[i]), my = avg(i => y[i]); return Math.sqrt(avg(i => (x[i] - mx) ** 2 + (y[i] - my) ** 2)); };
        const step = Math.sqrt(avg(i => (F.fx[i] - F.fx[i - 1]) ** 2 + (F.fy[i] - F.fy[i - 1]) ** 2));
        out.push({ s, lens: avg(i => info[i].lens), speed: avg(i => info[i].speed), accel: avg(i => info[i].accel), turn: avg(i => info[i].turn), load: avg(i => info[i].load), near: avg(i => info[i].near == null ? NaN : info[i].near), d: avg(i => info[i].d), high: avg(i => info[i].high),
          floatAll: mean(tr.fx, tr.fy), floatFast: rms(F.fx, F.fy), step, sideAll: mean(tr.sx, tr.sy), sideFast: rms(F.sx, F.sy), weightFast: rms(F.wx, F.wy), weight4: rms(W4.x, W4.y), handAll: mean(tr.hx, tr.hy), handSide: mean(tr.gx, tr.gy), handFast: Math.hypot(rms(F.hx, F.hy), rms(F.gx, F.gy)), drawnFast: rms(F.dx, F.dy) });
      }
      return out;
    }, arg('--trace') ? arg('--trace').split(',').map(Number) : null);
    const f = (v, n = 2, w = 6) => (Number.isFinite(v) ? v.toFixed(n) : '-').padStart(w);
    if (arg('--trace')) {
      console.log('     t  load |   float x      y |  weight x      y | handheld x      y   (px of a 1920-wide frame; handheld = its turn and its sideways part at the aim point)');
      for (const r of rows) console.log(`${f(r.t)} ${f(r.load, 2, 5)} | ${f(r.f[0], 2, 9)} ${f(r.f[1])} | ${f(r.w[0], 2, 9)} ${f(r.w[1])} | ${f(r.h[0], 2, 10)} ${f(r.h[1])}`);
      errors.forEach(e => console.log('  ' + e)); return done();
    }
    console.log('per second of the take; px = pixels of a 1920-wide frame (RMS); "fast" = the part at or above 2 Hz; step = the fast turn from one frame to the next;');
    console.log('aim = metres to the aim point, high = metres above the floor, near = the speed as the picture shows it (m/s; what the load counts); "side" = the sideways part, seen on something at the aim point');
    console.log('  s  lens speed accel  turn    aim  high  near  load | float turn fast  step  side  fast | weight fast  >4Hz | handheld turn  side  fast | drawn fast' + (flow ? ' | picture px a frame' : ''));
    console.log('("drawn fast" = the fast part of where the drawing camera really aims, all layers together: it should be close to the float\'s and the weight\'s fast parts combined)');
    for (const r of rows) console.log(`${String(r.s).padStart(3)} ${f(r.lens, 0, 5)} ${f(r.speed, 1, 5)} ${f(r.accel, 1, 5)} ${f(r.turn, 0, 5)} ${f(r.d, 1)} ${f(r.high, 1, 5)} ${f(r.near, 2, 5)} ${f(r.load, 2, 5)} |${f(r.floatAll, 2, 10)} ${f(r.floatFast, 2, 5)} ${f(r.step, 2, 5)} ${f(r.sideAll, 2, 5)} ${f(r.sideFast, 2, 5)} |${f(r.weightFast, 2, 11)} ${f(r.weight4, 2, 5)} |${f(r.handAll, 2, 13)} ${f(r.handSide, 2, 5)} ${f(r.handFast, 2, 5)} |${f(r.drawnFast, 2, 10)}` + (flow ? ` |${f(flow[r.s], 1, 8)}` : ''));
    errors.forEach(e => console.log('  ' + e)); return done();
  }
  if (has('--video')) {
    const t0 = Date.now(); await page.evaluate(() => { window.__dl.length = 0; window.__over = false; Promise.resolve(window.__shotref.exportVideo()).finally(() => setTimeout(() => { window.__over = true; }, 5000)); });
    let got = null; while (!got && Date.now() - t0 < 900000) { got = (await page.evaluate(() => window.__dl.map(d => ({ name: d.name, size: d.size })))).find(d => /\.(mp4|webm)$/.test(d.name)); if (!got) { if (await page.evaluate(() => window.__over)) break; await page.waitForTimeout(1000); } } /* the export ended without a file: no use waiting */
    if (got) { const b64 = await page.evaluate(n => window.__dl.find(d => d.name === n).b64, got.name), out = (arg('--name') || 'street-chase') + path.extname(got.name); fs.writeFileSync(path.join(OUT, out), Buffer.from(b64, 'base64')); got.saved = 'dist/chase/' + out; got.mp4 = /\.mp4$/.test(got.name) && Buffer.from(b64.slice(0, 16), 'base64').toString('latin1', 4, 8) === 'ftyp'; }
    line('S9', !!got && got.mp4 && got.size > 500000, got ? `exported ${got.name}, ${(got.size / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s, saved as ${got.saved}` + (got.mp4 ? '' : '; not an MP4, which is the target: this browser could not write one') : 'no video came out (it failed, or took over 15 minutes)'); errors.forEach(e => console.log('  ' + e));
    return done();
  }

  /* ---------------- S1: opens with no repairs ---------------- */
  const live = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shotref.stateForSave())));
  const diffs = []; (function walk(a, b, at) { if (diffs.length > 6) return; if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b)) { diffs.push(at); return; } if (a && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], at + '.' + k); } else if (typeof a === 'number' ? Math.abs(a - b) > 1e-6 : a !== b) diffs.push(at + ` (${JSON.stringify(a)} -> ${JSON.stringify(b)})`); })(file.state, live, 'state');
  line('S1', !diffs.length && !errors.length && live.settings.duration === 30 && live.settings.fps === 24, diffs.length ? 'the app changed the file on load: ' + diffs.slice(0, 5).join('; ') : `no repairs, ${errors.length} page errors, ${live.settings.duration} s at ${live.settings.fps} fps`);
  errors.forEach(e => console.log('  ' + e));

  /* ---------------- the flight, 48 samples a second ---------------- */
  const HZ = 48, N = 30 * HZ;
  /* when the getaway car passes the woman (the one whip pan is allowed around this moment), found from the scene itself */
  const T_PASS = await page.evaluate(() => { const S = window.__shotref; let best = 0, bd = 1e9; for (let i = 0; i <= 720; i++) { const a = S.shownObj('hero', i / 24).p, b = S.shownObj('woman', i / 24).p, d = Math.hypot(a[0] - b[0], a[2] - b[2]); if (d < bd) { bd = d; best = i / 24; } } return best; });
  const camS = await page.evaluate(([N, HZ]) => { const S = window.__shotref, out = []; for (let i = 0; i <= N; i++) { const c = S.evalCam(i / HZ); out.push([c.p, c.tg, c.f, c.roll]); } return out; }, [N, HZ]);
  const P = camS.map(c => c[0]), D = camS.map(c => { const d = sub(c[1], c[0]), l = len(d); return d.map(v => v / l); }), dt = 1 / HZ;
  const m = { speed: 0, accel: 0, accelAt: 0, turn: 0, turnAt: 0, whip: 0, whipFor: 0, roll: 0, lens: 0 };
  for (let i = 1; i < N; i++) {
    const t = i * dt, v = len(sub(P[i + 1], P[i - 1])) / (2 * dt), a = len(P[i].map((_, k) => (P[i + 1][k] - 2 * P[i][k] + P[i - 1][k]) / (dt * dt)));
    const turn = Math.acos(Math.min(1, Math.max(-1, dot(D[i + 1], D[i - 1])))) * R2D / (2 * dt), whip = Math.abs(t - T_PASS) < 1.2;
    m.speed = Math.max(m.speed, v); if (a > m.accel) { m.accel = a; m.accelAt = t; } m.roll = Math.max(m.roll, Math.abs(camS[i][3])); m.lens = Math.max(m.lens, Math.abs(camS[i + 1][2] - camS[i - 1][2]) / (2 * dt));
    if (whip) { m.whip = Math.max(m.whip, turn); if (turn > 90) m.whipFor += dt; } else if (turn > m.turn) { m.turn = turn; m.turnAt = t; }
  }
  line('S2', m.accel <= 9 && m.speed <= 28, `acceleration ${m.accel.toFixed(1)} m/s2 at ${m.accelAt.toFixed(1)} s (9 at most), speed ${m.speed.toFixed(1)} m/s (28 at most)`);
  line('S3', m.turn <= 90 && m.whip <= 240 && m.whipFor <= 0.8, `turning ${m.turn.toFixed(0)} deg/s at ${m.turnAt.toFixed(1)} s (90 at most); the whip ${m.whip.toFixed(0)} deg/s, over 90 for ${m.whipFor.toFixed(2)} s (240 and 0.8 at most)`);
  line('S4', m.roll <= 12 && m.lens <= 12, `roll ${m.roll.toFixed(1)} deg (12 at most), lens ${m.lens.toFixed(1)} mm/s (12 at most)`);

  /* ---------------- police car 1's own frame, 48 times a second: where the camera is inside it ---------------- */
  const CABIN = { rearGlassZ: -1.217, screenZ: 0.358, yLow: 1.16, yHigh: 1.40, half: 0.2, deck: 0.93 }; /* the closed car's cabin (car space, front +Z): see src/main.js BUILD.car */
  const p1 = await page.evaluate(([N, HZ]) => { const S = window.__shotref, out = []; for (let i = 0; i <= N; i++) { const tr = S.shownObj('police1', i / HZ); out.push([tr.p, tr.r]); } return out; }, [N, HZ]);
  const inCar = i => { /* the camera's place in the car's frame: the car's turn (order Y, X, Z) undone */
    const [p, r] = p1[i], a = r.map(v => v / R2D); let [x, y, z] = sub(P[i], p);
    const cy = Math.cos(-a[1]), sy = Math.sin(-a[1]); [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    const cx = Math.cos(-a[0]), sx = Math.sin(-a[0]); [y, z] = [y * cx - z * sx, y * sx + z * cx];
    const cz = Math.cos(-a[2]), sz = Math.sin(-a[2]); [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const L = P.map((_, i) => inCar(i)), withCar = i => Math.abs(L[i][0]) < 1.15 && Math.abs(L[i][2]) < 3.4 && L[i][1] < 2.1; /* over or inside police car 1 */
  /* ---------------- boxes: every item, 24 times a second for the ones that move ---------------- */
  const boxes = await page.evaluate(() => {
    const S = window.__shotref, O = S.state.objects, byId = new Map(O.map(o => [o.id, o]));
    const moves = o => { for (let q = o, n = 0; q && n < 9; q = q.parent ? byId.get(q.parent) : null, n++) if (q.keys.length) return true; return false; };
    const movers = O.filter(moves), still = O.filter(o => !moves(o));
    /* a mover's own size, measured once with its turn taken off: half sizes and how high its middle is above its origin */
    const dims = {}; S.applyAll(0);
    for (const o of movers) { const tr = S.shownObj(o.id, 0), v = S.viewOf(o.id); if (!v) continue; const a = Math.abs((tr.r[1] % 90 + 90) % 90) < 1 || Math.abs((tr.r[1] % 90 + 90) % 90 - 90) < 1, sw = Math.round(tr.r[1] / 90) % 2 !== 0; dims[o.id] = { size: a ? (sw ? [v.size[2], v.size[1], v.size[0]] : v.size) : null, type: o.type }; }
    const fixed = still.filter(o => o.visible !== false && !['plane', 'road', 'mark'].includes(o.type)).map(o => { const v = S.viewOf(o.id), tr = S.shownObj(o.id, 0); return v ? { id: o.id, type: o.type, c: [tr.p[0], tr.p[1] + v.size[1] / 2, tr.p[2]], h: v.size.map(x => x / 2), yaw: 0, name: o.name } : null; }).filter(Boolean);
    const frames = []; for (let i = 0; i <= 720; i++) { const t = i / 24, f = {}; for (const o of movers) { const tr = S.shownObj(o.id, t); f[o.id] = [tr.p[0], tr.p[1], tr.p[2], tr.r[1]]; } frames.push(f); }
    return { dims, fixed, frames, movers: movers.map(o => ({ id: o.id, type: o.type, name: o.name, parent: o.parent || null, s: o.base.s, height: o.opts.height || 0, seated: o.opts.seated || null })) };
  });
  const SIZE = { car: [1.9, 1.62, 4.36], van: [2.05, 2.5, 5.6] };
  const halfOf = q => { const d = boxes.dims[q.id], s = q.type === 'person' ? [0.5, q.height || 1.75, 0.5] : SIZE[q.type] || (d && d.size) || [1, 1, 1]; return s.map(v => v / 2); };
  const boxAt = (q, f) => { const h = halfOf(q), a = f[q.id]; return { c: [a[0], a[1] + h[1], a[2]], h, yaw: a[3], id: q.id }; };
  /* S5: the camera's distance from the ground and from every item */
  let low = 99, near = { d: 99 };
  for (let i = 0; i <= 720; i++) {
    const p = P[i * 2], f = boxes.frames[i]; low = Math.min(low, p[1]);
    for (const b of boxes.fixed) { const d = distToBox(p, b.c, b.h, 0); if (d < near.d) near = { d, id: b.id, t: i / 24 }; }
    for (const q of boxes.movers) { if (withCar(i * 2) && (q.id === 'police1' || q.parent === 'police1')) continue; /* the fly-through: judged by S13 instead */ const b = boxAt(q, f), d = distToBox(p, b.c, b.h, b.yaw); if (d < near.d) near = { d, id: q.id, t: i / 24 }; }
  }
  line('S5', low >= 0.4 && near.d >= 0.6, `lowest ${low.toFixed(2)} m above the road (0.4 at least); nearest thing ${near.d.toFixed(2)} m, ${near.id} at ${near.t.toFixed(2)} s (0.6 at least)`);
  /* S13: through police car 1. Inside the cabin the camera keeps to the middle and clear of the officers' heads; over the boot and the bonnet it keeps above them */
  {
    const inside = [], over = []; for (let i = 0; i <= N; i++) if (withCar(i)) (L[i][2] > CABIN.rearGlassZ - 0.2 && L[i][2] < CABIN.screenZ + 0.2 ? inside : over).push(i);
    const side = Math.max(0, ...inside.map(i => Math.abs(L[i][0]))), lo = Math.min(9, ...inside.map(i => L[i][1])), hi = Math.max(0, ...inside.map(i => L[i][1])), deck = Math.min(9, ...over.map(i => L[i][1] - CABIN.deck));
    const heads = await page.evaluate(times => { const S = window.__shotref, out = []; for (const t of times) { S.applyAll(t); out.push(['officer1', 'officer2'].map(id => { const j = S.joints(id); return j ? j.head : null; })); } S.applyAll(S.T); return out; }, inside.filter(i => i % 2 === 0).map(i => i / HZ));
    let head = 9; inside.filter(i => i % 2 === 0).forEach((i, k) => { for (const h of heads[k]) if (h) head = Math.min(head, len(sub(P[i], h))); });
    const secs = inside.length / HZ, ok = inside.length > 0 && secs >= 1.2 && side <= CABIN.half && lo >= CABIN.yLow && hi <= CABIN.yHigh && head >= 0.25 && deck >= 0.25;
    line('S13', ok, inside.length ? `inside police car 1 for ${secs.toFixed(2)} s (${(inside[0] / HZ).toFixed(2)} to ${(inside[inside.length - 1] / HZ).toFixed(2)} s; 1.2 at least); off the centre line ${side.toFixed(2)} m (${CABIN.half} at most); height ${lo.toFixed(2)} to ${hi.toFixed(2)} m (${CABIN.yLow} to ${CABIN.yHigh}); nearest officer's head ${head.toFixed(2)} m (0.25 at least); over the boot and bonnet by ${deck.toFixed(2)} m (0.25 at least)` : 'the camera never goes through police car 1');
  }
  /* S6: movers against everything else. Allowed: people riding or sitting, police car 1 and the crates, crates on crates */
  const hits = new Map(), isCrate = id => /^crate/.test(id), ok = (a, b) => (isCrate(a) && (isCrate(b) || b === 'police1')) || (isCrate(b) && a === 'police1');
  const rides = q => q.parent || q.seated;
  for (let i = 0; i <= 720; i++) {
    const f = boxes.frames[i], M = boxes.movers.filter(q => !rides(q)).map(q => boxAt(q, f));
    for (let a = 0; a < M.length; a++) {
      for (let b = a + 1; b < M.length; b++) if (!ok(M[a].id, M[b].id) && boxesOverlap(M[a], M[b])) { const k = M[a].id + ' x ' + M[b].id; if (!hits.has(k)) hits.set(k, i / 24); }
      for (const s of boxes.fixed) if (!(isCrate(M[a].id) && isCrate(s.id)) && !ok(M[a].id, s.id) && boxesOverlap(M[a], s)) { const k = M[a].id + ' x ' + s.id; if (!hits.has(k)) hits.set(k, i / 24); }
    }
  }
  line('S6', !hits.size, hits.size ? [...hits].slice(0, 8).map(([k, t]) => `${k} at ${t.toFixed(2)} s`).join('; ') + (hits.size > 8 ? ` (+${hits.size - 8} more)` : '') : 'no moving car or person overlaps anything (police car 1 and the crates aside)');

  /* ---------------- S7: each beat's subject stays inside the middle 80% of the picture ---------------- */
  const beats = [['woman', 4.8, T_PASS - 1], ['hero', T_PASS - 1, 24], ['hero', 24, 30]], shares = [];
  for (const [id, a, b] of beats) {
    let inside = 0, n = 0;
    for (let i = Math.round(a * 24); i <= Math.round(b * 24); i++) {
      const c = camS[i * 2], q = boxes.frames[i][id], aim = [q[0], q[1] + (id === 'woman' ? 1.4 : 0.9), q[2]], fwd = D[i * 2], rel = sub(aim, c[0]);
      const right = [-fwd[2], 0, fwd[0]].map(v => v / Math.hypot(fwd[2], fwd[0])), up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
      const z = dot(rel, fwd), ty = 10.125 / c[2], tx = ty * 16 / 9, nx = dot(rel, right) / (z * tx), ny = dot(rel, up) / (z * ty);
      n++; if (z > 0 && Math.abs(nx) <= 0.8 && Math.abs(ny) <= 0.8) inside++;
    }
    shares.push([id, a, b, inside / n]);
  }
  line('S7', shares.every(s => s[3] >= 0.95), shares.map(s => `${s[0]} ${s[1].toFixed(1)} to ${s[2].toFixed(1)} s: ${(s[3] * 100).toFixed(0)}%`).join(', ') + ' (95% at least)');

  /* --slow 6: the processor runs 6 times slower for the playback measurement (the graphics card is not slowed) */
  if (arg('--slow')) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(arg('--slow')) }); console.log(`processor slowed ${arg('--slow')} times for S8`); }
  /* ---------------- S8: size and playback speed ---------------- */
  const gl = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'), e = c && c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
  const run = await page.evaluate(async () => {
    const S = window.__shotref; S.setView('camera'); S.setT(0); await new Promise(r => setTimeout(r, 400));
    document.querySelector('#bPlay').click(); const d0 = S.renderStats().draws;
    const t0 = S.T, w0 = performance.now(); await new Promise(r => setTimeout(r, 5000)); const shot = S.T - t0, wall = (performance.now() - w0) / 1000, draws = S.renderStats().draws - d0; if (S.playing) document.querySelector('#bPlay').click();
    return { draws, shot, wall, calls: S.renderStats().calls };
  });
  const played = playback(run), bytes = fs.statSync(SAMPLE).size, soft = /swiftshader|software|llvmpipe|basic render/i.test(gl);
  line('S8', live.objects.length <= 160 && bytes <= 300000 && (soft || played.ok), `${live.objects.length} items (160 at most), ${(bytes / 1000).toFixed(0)} KB (300 at most), playback ${played.fps.toFixed(0)} pictures drawn a second (30 at least), ${run.shot.toFixed(1)} s of shot in ${run.wall.toFixed(1)} s, ${run.calls} draw calls, on "${gl}"` + (soft ? ' (software drawing: the 30 frames a second target is NOT checked here)' : ''));
  await done();
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(2); });
