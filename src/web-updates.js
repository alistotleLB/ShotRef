/* The web page's update check: the same contract as the desktop's `updates` object (electron/updater.cjs), so About's update box and the
 * offer in src/main.js serve both. A hosted page asks its own site for version.json (written by build.mjs, published beside the page):
 * { version, notes: [{ version, items }] }. Nothing is downloaded: the new version is the page itself, one reload away.
 *
 *   onState(fn)   fn({ s: 'idle' | 'checking' | 'none' | 'error' | 'ready', version, reason, offer })   offer: bring it forward
 *   act('check')  the person asked: an answer either way       act('about')  About opened: check if nothing is known or it is old
 *   news()        the notes of every version newer than this one, newest first
 *   reloading()   the person chose Reload: the same version is not offered again in this tab if the site still serves the old page
 * A check nobody asked for that finds no list or no network says nothing.
 */
import notes from '../electron/notes.cjs';

const START = 8 * 1000, STALE = 30 * 60 * 1000, WAIT = 15 * 1000, TRIED = 'shotref.updTried';

export function createWebUpdates({ version, url = './version.json', wait = START }) {
  let state = { s: 'idle' }, listener = null, checking = false, last = 0, found = [], offered = null;
  const tell = st => { state = st; if (listener) listener(st); };
  const tried = () => { try { return sessionStorage.getItem(TRIED); } catch (e) { return null; } };
  async function check(asked) {
    if (checking) { if (asked) { checking = 'asked'; tell({ s: 'checking' }); } return; } /* the one under way answers for both */
    checking = asked ? 'asked' : 'quiet'; const before = state;
    if (asked) tell({ s: 'checking' });
    let j = null;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT);
    try { const r = await fetch(url, { cache: 'no-store', signal: stop.signal }); if (r.ok) j = await r.json(); } catch (e) { /* offline, or no such file: j stays null */ }
    clearTimeout(timer); const loud = checking === 'asked'; checking = false; last = Date.now();
    const v = j && typeof j.version === 'string' && /^\d+\.\d+\.\d+$/.test(j.version) ? j.version : null;
    if (!v) { if (loud) tell({ s: 'error', reason: 'Check the internet connection, then try again.' }); else if (state.s === 'checking') tell(before); return; }
    if (notes.verCmp(v, version) <= 0) { found = []; tell({ s: 'none' }); return; }
    found = notes.cleanNotes(j.notes).filter(n => notes.verCmp(n.version, version) > 0 && notes.verCmp(n.version, v) <= 0);
    const offer = !loud && offered !== v && tried() !== v; if (offer) offered = v;
    tell({ s: 'ready', version: v, offer });
  }
  const old = () => Date.now() - last > STALE;
  setTimeout(() => check(false), wait);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && last && old()) check(false); });
  return {
    reload: true, /* the button says "Reload to update" */
    onState(fn) { listener = fn; fn(state); },
    act(name) { if (name === 'check') check(true); else if (name === 'about' && (state.s === 'idle' || old())) check(false); },
    news: () => found,
    quietly: () => check(false), /* tests: the check that runs by itself, now */
    reloading() { try { sessionStorage.setItem(TRIED, state.version || ''); } catch (e) { /* offered again, that's all */ } },
  };
}
