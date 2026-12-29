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
export const PULL_D = 0.5, PULL_MIN = 0.04, PULL_MAX = 60;
const num = v => typeof v === 'number' && Number.isFinite(v), r4 = v => Math.round(v * 1e4) / 1e4;
const ease = x => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };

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

/* in time order, each from what the one before went to; one that goes nowhere is left out. focusOn is always who is sharp first */
export function linkPulls(c) {
  if (!Array.isArray(c.pulls)) return;
  c.pulls.sort((a, b) => a.t - b.t);
  if (c.pulls.length) { const f = c.pulls[0].from; if (typeof f === 'string') c.focusOn = f; else if (f == null) c.pulls[0].from = c.focusOn || null; else delete c.focusOn; }
  let was = c.pulls.length ? c.pulls[0].from : null;
  c.pulls = c.pulls.filter(p => { p.from = was; if (p.to === was) return false; was = p.to; return true; });
  if (!c.pulls.length) delete c.pulls;
}

/* a loaded camera's focus fields, repaired; none is added where there was none. has(id): the item is in the file; inTime(t): a usable time */
export function cleanFocus(c, has, inTime) {
  if ('focusOn' in c) { if (has(c.focusOn)) c.focusOn = String(c.focusOn); else delete c.focusOn; }
  const src = v => (num(v) && v > 0 ? v : has(v) ? String(v) : null);
  if ('pulls' in c) {
    c.pulls = (Array.isArray(c.pulls) ? c.pulls : []).filter(p => p && typeof p === 'object' && inTime(p.t) && src(p.to) != null)
      .map(p => ({ ...p, from: src(p.from), to: src(p.to), t: Math.max(0, p.t), d: num(p.d) && p.d > 0 ? Math.min(PULL_MAX, Math.max(PULL_MIN, p.d)) : PULL_D }));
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
export function thinFds(rows, keep) {
  const is = r => keep.some(t => Math.abs(t - r.t) < 1e-6), out = [], add = r => out.push({ t: r4(r.t), fd: r4(r.fd), ...(is(r) ? {} : { mid: true }) });
  const cut = rows.map((r, i) => i).filter(i => i === 0 || i === rows.length - 1 || is(rows[i])), stack = [];
  add(rows[0]);
  for (let n = cut.length - 1; n > 0; n--) stack.push([cut[n - 1], cut[n]]);
  while (stack.length) {
    const [a, b] = stack.pop(), A = rows[a], B = rows[b]; let at = -1, worst = 0.002;
    for (let i = a + 1; i < b; i++) { const w = A.fd + (B.fd - A.fd) * (rows[i].t - A.t) / (B.t - A.t), e = Math.abs(rows[i].fd - w) / rows[i].fd; if (e > worst) { worst = e; at = i; } }
    if (at < 0) add(B); else stack.push([at, b], [a, at]);
  }
  return out;
}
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
/* every time in it through map(t) */
export function retimeFocus(c, map, least) {
  for (const p of c.pulls || []) { const a = map(p.t), b = map(p.t + p.d); p.t = a; p.d = Math.max(least, r4(b - a)); }
  for (const k of c.fds || []) k.t = r4(map(k.t));
}
