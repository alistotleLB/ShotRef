/* Who is sharp, and when (UX review of 1.21, findings 8, 12 and 13). Pure: no DOM, no three.js, no app state.
   The camera's focus fields, and the order in which they win at a moment t (only while depth of field is on):
   1. pulls: [{ from, to, t, d }] (Pull focus). Until the first one starts its `from` is sharp (null: whatever the points below give), during a pull the
      distance goes from the one to the other, after it `to` stays sharp. Two in a row, or overlapping: each starts from where the focus then is.
   2. focusOn: an item's id (Follow Focus): that item is sharp the whole shot.
   3. dof.auto: what the camera aims at.
   4. fds: [{ t, fd, mid? }], a fixed distance that changes over the shot, kept from an older move whose keys had it (a new move replaces those keys).
      mid: a point in between, only there so the way from one distance to the next stays exactly what it was.
   5. keys[].fd and base.fd: the fixed distance (Advanced, and files from before the fields above).
   from and to are an item's id, or a number: metres (what somebody deleted leaves behind, or a spot that was clicked).
   An item that is gone, or that the camera sits on, is skipped, never an error. */
export const PULL_D = 0.5;
const num = v => typeof v === 'number' && Number.isFinite(v), r4 = v => Math.round(v * 1e4) / 1e4;
const ease = x => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };

/* where a pull can start and how long it can last, the one rule for the editor, a new length, another frame rate and the loader: at least a frame, and there
   by `end` (the shot's last frame; for what a shorter shot hides, the latest time a file holds). lo, hi: it starts from lo on and a frame before hi */
export function fitPull(t, d, { fps, end, lo = 0, hi = end, snap = true }) {
  const f1 = 1 / fps, on = v => (snap ? Math.round(v * fps) / fps : v); t = on(Math.max(lo, Math.min(t, Math.min(hi, end) - f1)));
  return [t, Math.max(f1, Math.min(on(d), end - t))];
}
/* the same for a list of new ones: each starts on a frame of its own (two on one frame would be one), and one that had to make room is there when the next one starts */
export function fitPulls(ps, { fps, end }) {
  const f1 = 1 / fps, l = ps.slice().sort((a, b) => a.t - b.t), at = l.map(p => Math.round(p.t * fps)), last = Math.round(end * fps);
  for (let i = 1; i < l.length; i++) at[i] = Math.max(at[i], at[i - 1] + 1);
  for (let i = l.length - 1, most = last - 1; i >= 0; i--, most--) most = at[i] = Math.max(0, Math.min(at[i], most));
  return l.map((p, i) => { const [t, d] = fitPull(at[i] * f1, p.d, { fps, end }), moved = Math.abs(t - p.t) > f1 / 2 + 1e-9; return { ...p, t, d: moved && i < l.length - 1 ? Math.min(d, Math.max(1, at[i + 1] - at[i]) * f1) : d }; });
}

/* the distance at t. depth(source) gives an item's or a number's distance now (null: can't be), rest() what counts without either */
export function focusMix(c, t, depth, rest) {
  const ps = c.pulls || [], on = c.focusOn ? depth(c.focusOn) : null;
  let i = 0, d = null;
  for (let j = ps.length - 1; j >= 0 && d == null; j--) if (t >= ps[j].t + ps[j].d) { d = depth(ps[j].to); i = j + 1; } /* (over: nothing before it counts any more) */
  if (d == null) { i = 0; d = ps.length && ps[0].from != null ? depth(ps[0].from) : null; if (d == null) d = on; if (d == null) d = rest(); }
  for (; i < ps.length; i++) if (t > ps[i].t) { const e = depth(ps[i].to); if (e != null) d += (e - d) * ease((t - ps[i].t) / ps[i].d); }
  return d;
}

/* what is sharp first: an id, metres, null (the aim, or the fixed distance) */
export const firstSharp = c => (c.pulls && c.pulls.length && c.pulls[0].from != null ? c.pulls[0].from : c.focusOn || null);
/* the last pull that has started by t (-1: none yet), and what is sharp then */
export const pullAt = (c, t) => (c.pulls || []).reduce((n, p, i) => (t > p.t + 1e-6 ? i : n), -1);
export const sharpAt = (c, t) => { const i = pullAt(c, t); return i < 0 ? firstSharp(c) : c.pulls[i].to; };

/* is a pull under way at t? (then what is sharp is a distance between the two, not the one it goes to). One that a later pull has overtaken is over (focusMix) */
export const pulling = (c, t) => { const ps = c.pulls || [], over = ps.findLastIndex(p => t >= p.t + p.d); return ps.some((p, i) => i > over && t > p.t); };
/* is this pull as good as there by t? */
export const pullThere = (p, t) => ease((t - p.t) / p.d) > 0.97;
/* does the focus of this camera change over time by its own fields: a pull, or a kept distance that is in use */
export const timedFocus = c => !!c && ((Array.isArray(c.pulls) && c.pulls.length > 0) || (!c.focusOn && !(c.dof && c.dof.auto) && Array.isArray(c.fds) && c.fds.some(k => Math.abs(k.fd - c.fds[0].fd) > 0.01)));

/* in time order, each from what the one before went to; one that goes nowhere is left out. focusOn is always who is sharp first */
export function linkPulls(c) {
  if (!Array.isArray(c.pulls)) return;
  c.pulls.sort((a, b) => a.t - b.t);
  if (c.pulls.length) { const f = c.pulls[0].from; if (typeof f === 'string') c.focusOn = f; else if (f == null) c.pulls[0].from = c.focusOn || null; else delete c.focusOn; }
  let was = c.pulls.length ? c.pulls[0].from : null;
  c.pulls = c.pulls.filter(p => { p.from = was; if (p.to === was) return false; was = p.to; return true; });
  if (!c.pulls.length) delete c.pulls;
}

/* a loaded camera's focus fields, repaired; none is added where there was none. has(id): the item is in the file; inTime(t): a usable time; most: the latest one.
   A pull may run on past the shot's end: that is what a shorter shot hides */
export function cleanFocus(c, has, inTime, fps, most) {
  if ('focusOn' in c) { if (has(c.focusOn)) c.focusOn = String(c.focusOn); else delete c.focusOn; }
  const src = v => (num(v) && v > 0 ? v : has(v) ? String(v) : null);
  if ('pulls' in c) {
    c.pulls = (Array.isArray(c.pulls) ? c.pulls : []).filter(p => p && typeof p === 'object' && inTime(p.t) && src(p.to) != null)
      .map(p => { const [t, d] = fitPull(p.t, num(p.d) && p.d > 0 ? p.d : PULL_D, { fps, end: most, snap: false }); return { ...p, from: src(p.from), to: src(p.to), t, d }; });
    linkPulls(c);
  }
  if ('fds' in c) {
    c.fds = (Array.isArray(c.fds) ? c.fds : []).filter(k => k && typeof k === 'object' && inTime(k.t) && num(k.fd) && k.fd > 0).map(k => { const q = { ...k }; if (q.mid !== true) delete q.mid; return q; }).sort((a, b) => a.t - b.t);
    if (!c.fds.length) delete c.fds;
  }
}

/* the kept distance at t: straight from point to point */
export function fdsAt(fds, t) {
  if (t <= fds[0].t) return fds[0].fd; let a = 0, b = fds.length - 1; if (t >= fds[b].t) return fds[b].fd;
  while (b - a > 1) { const m = (a + b) >> 1; if (fds[m].t <= t) a = m; else b = m; }
  return fds[a].fd + (fds[b].fd - fds[a].fd) * (t - fds[a].t) / Math.max(1e-9, fds[b].t - fds[a].t);
}
/* a distance for every frame (rows of { t, fd }) as few points: those picked at the times `keep`, and as many in between as keep it within 2 mm in a metre */
export function thinFds(rows, keep, near = 0.002) {
  const is = r => keep.some(t => Math.abs(t - r.t) < 1e-6), out = [], add = r => out.push({ t: r4(r.t), fd: r4(r.fd), ...(is(r) ? {} : { mid: true }) });
  const cut = rows.map((r, i) => i).filter(i => i === 0 || i === rows.length - 1 || is(rows[i])), stack = [];
  add(rows[0]);
  for (let n = cut.length - 1; n > 0; n--) stack.push([cut[n - 1], cut[n]]);
  while (stack.length) {
    const [a, b] = stack.pop(), A = rows[a], B = rows[b]; let at = -1, worst = near;
    for (let i = a + 1; i < b; i++) { const w = A.fd + (B.fd - A.fd) * (rows[i].t - A.t) / (B.t - A.t), e = Math.abs(rows[i].fd - w) / rows[i].fd; if (e > worst) { worst = e; at = i; } }
    if (at < 0) add(B); else stack.push([at, b], [a, at]);
  }
  return out;
}
/* the moments of a distance that somebody's or the camera's way gave (nobody set any): where it starts, turns, and gets to. thinFds keeps them as points of their own */
export const fdMoments = rows => { const l = new Set(thinFds(rows, [], 0.05).map(k => k.t)); return rows.filter(r => l.has(r4(r.t))).map(r => r.t); };
/* a distance set by hand at t: a point of its own; the in-between ones up to its neighbours were the old way there */
export function putFd(fds, t, fd, half) {
  const near = fds.find(k => !k.mid && Math.abs(k.t - t) < half), at = near ? near.t : t;
  const lo = Math.max(-Infinity, ...fds.filter(k => !k.mid && k.t < at - half).map(k => k.t)), hi = Math.min(Infinity, ...fds.filter(k => !k.mid && k.t > at + half).map(k => k.t));
  return [...fds.filter(k => k.t !== at && !(k.mid && k.t > lo && k.t < hi)), { t: at, fd }].sort((a, b) => a.t - b.t);
}
/* when the focus changes: a pull's start, or the moment a kept distance arrives at a new one */
export function changeTimes(c) {
  if (c.pulls && c.pulls.length) return c.pulls.map(p => p.t);
  if (c.focusOn || !c.fds || (c.dof && c.dof.auto)) return [];
  const own = c.fds.filter(k => !k.mid); return own.filter((k, i) => i && Math.abs(k.fd - own[i - 1].fd) > 0.01).map(k => k.t);
}
/* the kept distances without their own point at t: the way there goes with it. null: that was the last one */
export function dropFd(fds, t) {
  const own = fds.filter(k => !k.mid), i = own.findIndex(k => k.t === t); if (i < 0) return fds; if (own.length < 2) return null;
  const lo = i ? own[i - 1].t : -Infinity, hi = i < own.length - 1 ? own[i + 1].t : Infinity; return fds.filter(k => k.t <= lo || k.t >= hi);
}
/* every time in it through map(t), at another length or frame rate (fps: the new one). was, end: the last frame before and now; most: the latest time a file holds.
   What was over by `was` is over by `end`; what ran on past it still does */
export function retimeFocus(c, map, { fps, was, end, most }) {
  for (const p of c.pulls || []) {
    const a = map(p.t), d = map(p.t + p.d) - a, inside = p.t + p.d <= was + 1e-6;
    [p.t, p.d] = fitPull(a, d, inside ? { fps, end } : p.t < was - 1e-6 ? { fps, end: most, hi: end } : { fps, end: most, lo: end });
  }
  if (!c.fds) return; for (const k of c.fds) k.t = k.t <= was + 1e-6 ? Math.min(map(k.t), end) : map(k.t);
  c.fds = c.fds.filter((k, i, l) => { const n = l[i + 1], b = l[i - 1]; return !(n && n.t - k.t < 1e-6 && (k.mid || !n.mid)) && !(k.mid && b && k.t - b.t < 1e-6 && !b.mid); }); /* (two at one moment: the one that was set, else the later) */
}
